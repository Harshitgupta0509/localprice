import { Decimal } from 'decimal.js';

export const clampDecimal = (value: Decimal, minimum: Decimal, maximum: Decimal): Decimal =>
  Decimal.max(minimum, Decimal.min(value, maximum));

export const decimalMax = (values: Decimal[]): Decimal =>
  values.reduce((maximum, value) => Decimal.max(maximum, value));
