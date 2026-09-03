import { prisma } from '../lib/prisma.js';
import { pricingRulesSchema } from '../schemas/dashboard.schema.js';
import type { CreateQuoteInput, CreateQuoteRequest } from '../schemas/quote.schema.js';
import type { ProductType } from '../domain/pricing/pricing.types.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';

export type ResolvedLocalizedQuoteInput = CreateQuoteInput & {
  pricingMode: 'localized';
  productType: ProductType;
};

export type ResolvedFxQuoteInput = CreateQuoteInput & {
  pricingMode: 'fx';
  productType?: ProductType;
  sellerConstraints?: never;
};

export type ResolvedCreateQuoteInput = ResolvedLocalizedQuoteInput | ResolvedFxQuoteInput;

export const applyProjectPricingDefaults = async (
  input: CreateQuoteRequest,
  auth: AuthContext,
): Promise<ResolvedCreateQuoteInput> => {
  const project = await prisma.project.findFirst({
    where: { id: auth.projectId, organizationId: auth.organizationId, status: 'ACTIVE' },
    select: { pricingConfig: true },
  });
  if (!project) throw new AppError(403, 'PROJECT_INACTIVE', 'Project is not active');

  if (input.pricingMode === 'fx') {
    if (input.sellerConstraints !== undefined) {
      throw new AppError(
        400,
        'CONSTRAINT_NOT_SUPPORTED_FOR_FX_MODE',
        'sellerConstraints are not supported when pricingMode is fx',
      );
    }
    const { sellerConstraints: _unsupported, ...fxInput } = input;
    return { ...fxInput, pricingMode: 'fx' };
  }

  const parsed = pricingRulesSchema.safeParse(project.pricingConfig ?? {});
  if (!parsed.success) {
    throw new AppError(500, 'PROJECT_PRICING_CONFIG_INVALID', 'Project pricing configuration is invalid');
  }

  const productType = input.productType ?? parsed.data.defaultProductType;
  if (!productType) {
    throw new AppError(400, 'PRODUCT_TYPE_REQUIRED', 'productType is required when the project has no default');
  }

  const sellerConstraints = {
    ...(parsed.data.sellerConstraints ?? {}),
    ...(input.sellerConstraints ?? {}),
  };
  return {
    ...input,
    pricingMode: 'localized',
    productType,
    ...(Object.keys(sellerConstraints).length > 0 ? { sellerConstraints } : {}),
  };
};
