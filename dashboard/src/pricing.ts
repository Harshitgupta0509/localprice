import { DashboardApiError } from './api';

// Shapes returned by /strategy, /strategy/preview, /price-list/* (see src/services/pricing-strategy.service.ts).
export type Interval = 'month' | 'year' | 'one_time';
export type TaxDisplay = 'inclusive' | 'exclusive';

export type PlanInput = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  interval: Interval;
  discountPercent?: number;
  minimumPriceINR?: number;
  cost?: { amount: number; currency: string };
  annualOf?: string;
};

export type StrategyInput = {
  productType: string;
  discountPercent: number;
  maximumDiscountPercent?: number;
  minimumMarginPercent?: number;
  taxDisplay: TaxDisplay;
  repricingThresholdPercent: number;
  plans: PlanInput[];
};

export type StoredStrategy = StrategyInput & { version: number; savedAt: string; savedBy: string; hash: string };

export type PlanPrice = {
  planId: string;
  name: string;
  interval: Interval;
  source: { amount: string; currency: string };
  price: { amount: string; net: string; gst: string; currency: 'INR' };
  fx: { rate: string; convertedAmount: string };
  discount: { target: string; actual: string; maximum: string };
  floor: string;
  ceiling: string;
  floorConstraint: string | null;
  adjustments: string[];
  annualSaving: { sourcePercent: string; indiaPercent: string; monthlyPlanId: string } | null;
  cleanPricePoint: boolean;
};

export type PriceList = {
  strategyVersion: number;
  strategyHash: string;
  taxDisplay: TaxDisplay;
  gstPercent: string;
  rates: Record<string, { rate: string; provider: string; asOf: string | null }>;
  plans: PlanPrice[];
  publishedAt: string;
  hash: string;
};

export type DiffRow = { planId: string; published: string | null; next: string; change: string | null };

export type StrategyState = {
  strategy: StoredStrategy | null;
  history: { version: number; savedAt: string; discountPercent: number; planCount: number }[];
  priceList: PriceList | null;
  presets: Record<string, number>;
  gstPercent: string;
};

export type Preview = { plans: PlanPrice[]; rates: PriceList['rates']; diff: DiffRow[] };

export type Drift =
  | { published: false }
  | {
    published: true; lockedAt: string; thresholdPercent: string; largestChangePercent: string; repricingRecommended: boolean;
    strategyChangedSincePublish: boolean; rates: { currency: string; locked: string; current: string; changePercent: string }[];
    diff: DiffRow[]; conflict: string | null;
  };

export const productTypes = [
  ['saas', 'SaaS'], ['ai_tool', 'AI tool'], ['developer_tool', 'Developer tool'],
  ['online_course', 'Online course'], ['creator_tool', 'Creator tool'], ['gaming', 'Game'],
] as const;

export const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'JPY', 'KRW', 'AED'] as const;
export const symbols: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$', SGD: 'S$', JPY: '¥', KRW: '₩', AED: 'AED ', INR: '₹' };
export const intervalLabel: Record<Interval, string> = { month: 'per month', year: 'per year', one_time: 'one-time' };

export const rupees = (value: string | number | null | undefined) =>
  value === null || value === undefined ? '—' : `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const money = (amount: string | number, currency: string) =>
  `${symbols[currency] ?? ''}${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 })}${symbols[currency] ? '' : ` ${currency}`}`;

export const slug = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'plan';
  let id = base; let index = 2;
  while (taken.includes(id)) { id = `${base}-${index}`; index += 1; }
  return id;
};

// Starting points a seller edits, so the first screen already shows real India prices.
export const templates: { id: string; label: string; detail: string; strategy: Omit<StrategyInput, 'discountPercent'> }[] = [
  {
    id: 'saas', label: 'SaaS subscription', detail: 'Starter, Pro, Team + yearly Pro',
    strategy: { productType: 'saas', taxDisplay: 'inclusive', repricingThresholdPercent: 5, plans: [
      { id: 'starter', name: 'Starter', amount: 9, currency: 'USD', interval: 'month' },
      { id: 'pro', name: 'Pro', amount: 29, currency: 'USD', interval: 'month' },
      { id: 'team', name: 'Team', amount: 99, currency: 'USD', interval: 'month' },
      { id: 'pro-yearly', name: 'Pro yearly', amount: 290, currency: 'USD', interval: 'year', annualOf: 'pro' },
    ] },
  },
  {
    id: 'ai', label: 'AI tool', detail: 'Plus and Pro, with a cost floor',
    strategy: { productType: 'ai_tool', taxDisplay: 'inclusive', repricingThresholdPercent: 5, minimumMarginPercent: 30, plans: [
      { id: 'plus', name: 'Plus', amount: 20, currency: 'USD', interval: 'month', cost: { amount: 3, currency: 'USD' } },
      { id: 'pro', name: 'Pro', amount: 60, currency: 'USD', interval: 'month', cost: { amount: 12, currency: 'USD' } },
    ] },
  },
  {
    id: 'course', label: 'Online course', detail: 'One-time course + bundle',
    strategy: { productType: 'online_course', taxDisplay: 'inclusive', repricingThresholdPercent: 5, plans: [
      { id: 'course', name: 'Course', amount: 49, currency: 'USD', interval: 'one_time' },
      { id: 'bundle', name: 'Course + community', amount: 99, currency: 'USD', interval: 'one_time' },
    ] },
  },
];

export const blankStrategy = (presets: Record<string, number>, productType = 'saas'): StrategyInput => ({
  productType, discountPercent: presets[productType] ?? 55, taxDisplay: 'inclusive', repricingThresholdPercent: 5, plans: [],
});

// Turns a 400 validation response into one readable line per problem.
export const describeError = (cause: unknown, plans: PlanInput[], fallback: string) => {
  if (cause instanceof DashboardApiError && cause.code === 'VALIDATION_ERROR' && Array.isArray(cause.details)) {
    return (cause.details as { path?: (string | number)[]; message?: string }[]).slice(0, 4).map((issue) => {
      const path = issue.path ?? [];
      const at = path.indexOf('plans');
      const plan = at >= 0 && typeof path[at + 1] === 'number' ? plans[path[at + 1] as number] : undefined;
      const field = String(path[path.length - 1] ?? '');
      return `${plan ? `${plan.name || 'A plan'}: ` : ''}${field && !plan ? `${field}: ` : ''}${issue.message ?? 'is not valid'}`;
    }).join(' · ');
  }
  return cause instanceof Error && cause.message ? cause.message : fallback;
};

export const adjustmentLabel: Record<string, string> = {
  ladder_order: 'Raised to stay above the cheaper plan',
  annual_saving: 'Set from the monthly India price',
};
export const floorLabel: Record<string, string> = {
  maximum_discount: 'your biggest discount',
  plan_minimum_price: 'your minimum price',
  cost_and_margin: 'your cost + margin',
};
