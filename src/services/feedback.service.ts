import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';

export const feedbackSchema = z.strictObject({
  rating: z.enum(['VERY_USEFUL', 'USEFUL', 'NOT_SURE', 'NOT_USEFUL']),
  comment: z.string().trim().max(2000).optional(),
  projectId: z.uuid().optional(),
  quoteId: z.string().regex(/^quote_[A-Za-z0-9_-]{24,32}$/).optional(),
});
export const submitFeedback = async (organizationId: string, userId: string, input: z.infer<typeof feedbackSchema>) => {
  if (input.projectId && !await prisma.project.findFirst({ where: { id: input.projectId, organizationId } }))
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  if (input.quoteId && !await prisma.quote.findFirst({ where: { publicId: input.quoteId, project: { organizationId }, ...(input.projectId ? { projectId: input.projectId } : {}) } }))
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Quote not found');
  return prisma.feedback.create({ data: { organizationId, userId, ...input } });
};
