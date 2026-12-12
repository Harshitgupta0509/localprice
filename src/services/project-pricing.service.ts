import { prisma } from '../lib/prisma.js';
import { pricingRulesSchema } from '../schemas/dashboard.schema.js';
import type { CreateQuoteInput, CreateQuoteRequest } from '../schemas/quote.schema.js';
import type { ProductType } from '../domain/pricing/pricing.types.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';
import { readPricingConfig, type PublishedPriceList, type StoredStrategy } from './pricing-strategy.service.js';

export type ResolvedLocalizedQuoteInput = CreateQuoteInput & {
  pricingMode: 'localized';
  productType: ProductType;
  // Set when the project uses a v2 pricing strategy saved in the dashboard.
  strategy?: StoredStrategy;
  priceList?: PublishedPriceList;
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

  const config = readPricingConfig(project.pricingConfig);
  const legacyRules = pricingRulesSchema.safeParse(config.legacy);
  if (!legacyRules.success) {
    throw new AppError(500, 'PROJECT_PRICING_CONFIG_INVALID', 'Project pricing configuration is invalid');
  }
  // Rules saved in the dashboard are the final word: a request cannot loosen or replace them.
  const dashboardManaged = config.strategy !== undefined || legacyRules.data.sellerConstraints !== undefined;
  if (dashboardManaged && input.sellerConstraints !== undefined) {
    throw new AppError(
      400,
      'RULES_MANAGED_IN_DASHBOARD',
      "This project's pricing rules are set in the LocalPrice dashboard. Remove sellerConstraints from the request.",
    );
  }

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

  if (config.strategy) {
    return {
      ...input,
      pricingMode: 'localized',
      productType: input.productType ?? config.strategy.productType,
      strategy: config.strategy,
      ...(config.priceList ? { priceList: config.priceList } : {}),
    };
  }

  const parsed = legacyRules;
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
