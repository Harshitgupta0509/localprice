import { z } from 'zod';

export const paidPlanSchema = z.strictObject({ plan: z.enum(['STARTER', 'GROWTH', 'BUSINESS']) });
export type PaidPlanInput = z.infer<typeof paidPlanSchema>;
