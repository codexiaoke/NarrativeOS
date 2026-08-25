import { z } from 'zod';

export const creativeDecisionOptionSchema = z
  .object({
    description: z.string().trim().min(1).max(500),
    impact: z.string().trim().min(1).max(800),
    label: z.string().trim().min(1).max(120),
    optionId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  })
  .strict();

export const creativeDecisionProposalSchema = z
  .object({
    allowCustom: z.boolean(),
    context: z.string().trim().min(1).max(800),
    options: z.array(creativeDecisionOptionSchema).min(2).max(4),
    question: z.string().trim().min(1).max(500),
    recommendationReason: z.string().trim().min(1).max(800),
    recommendedOptionId: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
  })
  .strict()
  .superRefine((proposal, context) => {
    const optionIds = proposal.options.map(({ optionId }) => optionId);
    if (new Set(optionIds).size !== optionIds.length) {
      context.addIssue({
        code: 'custom',
        message: 'Creative decision optionId values must be unique.',
        path: ['options'],
      });
    }
    if (!optionIds.includes(proposal.recommendedOptionId)) {
      context.addIssue({
        code: 'custom',
        message: 'recommendedOptionId must reference one of the decision options.',
        path: ['recommendedOptionId'],
      });
    }
  });

export const creativeBriefDecisionOptionSchema = creativeDecisionOptionSchema;
export const creativeBriefDecisionProposalSchema = creativeDecisionProposalSchema;

export type CreativeDecisionOption = z.infer<typeof creativeDecisionOptionSchema>;
export type CreativeDecisionProposal = z.infer<typeof creativeDecisionProposalSchema>;
export type CreativeBriefDecisionOption = CreativeDecisionOption;
export type CreativeBriefDecisionProposal = CreativeDecisionProposal;
