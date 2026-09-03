export class PricingConstraintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingConstraintError';
  }
}
