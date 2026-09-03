import { Decimal } from 'decimal.js';
import { decimalMax } from './decimal.utils.js';
import { PricingConstraintError } from './pricing.errors.js';
import type { AppliedConstraint, PricingConstraints } from './pricing.types.js';

const ONE_HUNDRED = new Decimal(100);

export type ConstraintBounds = {
  effectiveFloor: Decimal;
  effectiveCeiling: Decimal;
  appliedConstraints: AppliedConstraint[];
  effectiveFloorConstraint: AppliedConstraint['type'] | null;
};

export const calculateConstraintBounds = (
  fxEquivalentAmount: Decimal,
  constraints: PricingConstraints = {},
): ConstraintBounds => {
  const floors: AppliedConstraint[] = [];

  if (constraints.maximumRegionalDiscountPercent !== undefined) {
    floors.push({
      type: 'maximum_regional_discount',
      amount: fxEquivalentAmount.mul(
        new Decimal(1).minus(constraints.maximumRegionalDiscountPercent.div(ONE_HUNDRED)),
      ),
    });
  }

  if (constraints.minimumRevenueRetentionPercent !== undefined) {
    floors.push({
      type: 'minimum_revenue_retention',
      amount: fxEquivalentAmount.mul(constraints.minimumRevenueRetentionPercent.div(ONE_HUNDRED)),
    });
  }

  if (constraints.minimumLocalizedPriceINR !== undefined) {
    floors.push({ type: 'minimum_localized_price', amount: constraints.minimumLocalizedPriceINR });
  }

  if (constraints.sellerCostINR !== undefined && constraints.minimumGrossMarginPercent !== undefined) {
    const margin = constraints.minimumGrossMarginPercent.div(ONE_HUNDRED);
    floors.push({
      type: 'minimum_gross_margin',
      amount: constraints.sellerCostINR.div(new Decimal(1).minus(margin)),
    });
  }

  const effectiveFloor = floors.length === 0 ? new Decimal(0) : decimalMax(floors.map(({ amount }) => amount));
  const effectiveFloorConstraint = floors.find(({ amount }) => amount.eq(effectiveFloor))?.type ?? null;

  const ceilingConstraints: AppliedConstraint[] = [
    { type: 'direct_fx_ceiling', amount: fxEquivalentAmount },
  ];
  if (constraints.maximumLocalizedPriceINR !== undefined) {
    ceilingConstraints.push({ type: 'maximum_localized_price', amount: constraints.maximumLocalizedPriceINR });
  }
  const effectiveCeiling = Decimal.min(...ceilingConstraints.map(({ amount }) => amount));

  if (effectiveFloor.gt(effectiveCeiling)) {
    throw new PricingConstraintError(
      `Seller constraints cannot be satisfied: effective floor ${effectiveFloor.toFixed(2)} INR exceeds effective ceiling ${effectiveCeiling.toFixed(2)} INR`,
    );
  }

  return {
    effectiveFloor,
    effectiveCeiling,
    appliedConstraints: [...floors, ...ceilingConstraints],
    effectiveFloorConstraint,
  };
};
