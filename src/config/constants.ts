export const SUPPORTED_SOURCE_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'JPY', 'KRW', 'AED'] as const;
export const SUPPORTED_TARGET_MARKETS = ['IN'] as const;
export const SUPPORTED_PRICING_MODES = ['localized', 'fx'] as const;
export const SUPPORTED_PRODUCT_TYPES = [
  'saas',
  'ai_tool',
  'developer_tool',
  'creator_tool',
  'online_course',
  'gaming',
] as const;
export const SUPPORTED_SELLER_COST_CURRENCIES = [...SUPPORTED_SOURCE_CURRENCIES, 'INR'] as const;
export const LOCALIZED_CURRENCY = 'INR' as const;
