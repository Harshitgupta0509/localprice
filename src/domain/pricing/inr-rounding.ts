import { Decimal } from 'decimal.js';
import { PRICING_CONFIG } from './pricing.config.js';
import { PricingConstraintError } from './pricing.errors.js';

const addCandidate = (candidates: Decimal[], value: Decimal): void => {
  if (value.gt(0) && !candidates.some((candidate) => candidate.eq(value))) {
    candidates.push(value);
  }
};

const generateNearbyPricePoints = (target: Decimal): Decimal[] => {
  const candidates: Decimal[] = [];

  for (const point of PRICING_CONFIG.lowPricePoints) {
    addCandidate(candidates, new Decimal(point));
  }

  const targetThousands = target.div(1000).floor().toNumber();
  for (let thousands = Math.max(1, targetThousands - 2); thousands <= targetThousands + 2; thousands += 1) {
    for (const ending of PRICING_CONFIG.thousandPriceEndings) {
      addCandidate(candidates, new Decimal(thousands).mul(1000).plus(ending));
    }
  }

  const nearestFiveHundredStep = target.plus(1).div(500).round().toNumber();
  for (let step = Math.max(1, nearestFiveHundredStep - 6); step <= nearestFiveHundredStep + 6; step += 1) {
    addCandidate(candidates, new Decimal(step).mul(500).minus(1));
  }

  const nearestThousandStep = target.plus(1).div(1000).round().toNumber();
  for (let step = Math.max(1, nearestThousandStep - 4); step <= nearestThousandStep + 4; step += 1) {
    addCandidate(candidates, new Decimal(step).mul(1000).minus(1));
  }

  return candidates;
};

export const roundToInrPricePoint = (target: Decimal, floor: Decimal, ceiling: Decimal): Decimal => {
  if (floor.gt(ceiling)) {
    throw new RangeError('Rounding floor cannot exceed ceiling');
  }

  const monetaryFloor = Decimal.max(floor, '0.01').toDecimalPlaces(2, Decimal.ROUND_CEIL);
  const monetaryCeiling = ceiling.toDecimalPlaces(2, Decimal.ROUND_FLOOR);
  if (monetaryFloor.gt(monetaryCeiling)) {
    throw new PricingConstraintError('No positive two-decimal INR price satisfies the effective seller bounds');
  }

  const validPricePoints = generateNearbyPricePoints(target)
    .filter((candidate) => candidate.gte(monetaryFloor) && candidate.lte(monetaryCeiling))
    .sort((left, right) => {
      const distanceComparison = left.minus(target).abs().cmp(right.minus(target).abs());
      return distanceComparison === 0 ? left.cmp(right) : distanceComparison;
    });

  return (validPricePoints[0] ?? Decimal.max(monetaryFloor, Decimal.min(target, monetaryCeiling))).toDecimalPlaces(2);
};
