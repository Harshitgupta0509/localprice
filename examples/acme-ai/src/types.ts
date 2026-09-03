export type DemoQuote = {
  id: string;
  status: 'ACTIVE' | 'EXPIRED' | 'INVALIDATED';
  source: { amount: string; currency: string };
  localized: { amount: string; currency: string };
  expiresAt: string;
};

export type DemoVerification = {
  valid: true;
  quoteId: string;
  checkout: { amount: string; currency: string };
  expiresAt: string;
};

export type LocalPriceClientLike = {
  quotes: {
    create(input: { amount: number; currency: 'USD'; targetMarket: 'IN'; productType: 'ai_tool' }, options?: { idempotencyKey?: string }): Promise<DemoQuote>;
    retrieve(quoteId: string): Promise<DemoQuote>;
    verify(quoteId: string): Promise<DemoVerification>;
  };
};
