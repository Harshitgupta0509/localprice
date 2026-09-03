import type { Decimal } from 'decimal.js';
import type { SellerCostCurrency, SourceCurrency } from '../../domain/pricing/pricing.types.js';

export type FxCurrency = SourceCurrency | SellerCostCurrency | 'INR';

export type FxRate = {
  sourceCurrency: FxCurrency;
  targetCurrency: 'INR';
  rate: Decimal;
  provider: string;
  asOf: Date | null;
};

export interface FxProvider {
  getRate(sourceCurrency: FxCurrency, targetCurrency: 'INR'): Promise<FxRate>;
}
