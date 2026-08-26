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

export const creativeDecisionSchema = z
  .object({
    allowCustom: z.boolean(),
    context: z.string().trim().min(1).max(800).nullable(),
    decisionId: z.string().regex(/^decision:[a-f0-9]{64}$/),
    introducedCandidateId: z.uuid(),
    introducedRevision: z.number().int().min(1),
    kind: z.enum(['choice', 'clarification']),
    options: z.array(creativeDecisionOptionSchema).max(4),
    question: z.string().trim().min(1).max(500),
    recommendationReason: z.string().trim().min(1).max(800).nullable(),
    recommendedOptionId: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,63}$/)
      .nullable(),
    resolution: z.string().trim().min(1).max(4_000).nullable(),
    resolvedCandidateId: z.uuid().nullable(),
    resolvedRevision: z.number().int().min(1).nullable(),
    status: z.enum(['pending', 'resolved']),
  })
  .strict()
  .superRefine((decision, context) => {
    const optionIds = decision.options.map(({ optionId }) => optionId);
    if (decision.kind === 'choice') {
      if (decision.options.length < 2) {
        context.addIssue({
          code: 'custom',
          message: 'Choice decisions require at least two options.',
          path: ['options'],
        });
      }
      if (
        decision.context === null ||
        decision.recommendationReason === null ||
        decision.recommendedOptionId === null ||
        !optionIds.includes(decision.recommendedOptionId)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Choice decision recommendation fields must reference a valid option.',
          path: ['recommendedOptionId'],
        });
      }
    } else if (
      decision.options.length > 0 ||
      decision.recommendedOptionId !== null ||
      decision.recommendationReason !== null
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Clarification decisions cannot contain choice options.',
        path: ['options'],
      });
    }
  });

export const creativeBriefDecisionSchema = creativeDecisionSchema;

export type CreativeDecisionOption = z.infer<typeof creativeDecisionOptionSchema>;
export type CreativeDecisionProposal = z.infer<typeof creativeDecisionProposalSchema>;
export type CreativeDecision = z.infer<typeof creativeDecisionSchema>;
export type CreativeBriefDecisionOption = CreativeDecisionOption;
export type CreativeBriefDecisionProposal = CreativeDecisionProposal;
export type CreativeBriefDecision = CreativeDecision;
