import { Decimal } from 'decimal.js';
import type { ProductType } from './pricing.types.js';

export const PRICING_MODEL_VERSION = 'v1' as const;
export const ROUNDING_STRATEGY = 'nearest_local_price_point' as const;

export const PRICING_CONFIG = Object.freeze({
  indiaAffordabilityFactor: new Decimal('0.35'),
  categoryFactors: Object.freeze<Record<ProductType, Decimal>>({
    saas: new Decimal('1.00'),
    ai_tool: new Decimal('1.00'),
    developer_tool: new Decimal('1.10'),
    creator_tool: new Decimal('0.95'),
    online_course: new Decimal('0.85'),
    gaming: new Decimal('0.80'),
  }),
  rangeLowerFactor: new Decimal('0.90'),
  rangeUpperFactor: new Decimal('1.15'),
  lowPricePoints: Object.freeze(['99', '149', '199', '249', '299', '399', '499', '599', '699', '799', '899', '999']),
  thousandPriceEndings: Object.freeze(['99', '199', '299', '499', '699', '799', '999']),
});
