import {
  creativeBriefAnalysisSchema,
  creativeBriefCandidateContentSchema,
  type CreativeBriefCandidateContent,
} from '@narrativeos/contracts';

const generatedCreativeBriefCandidateSchema = creativeBriefCandidateContentSchema.extend({
  briefAnalysis: creativeBriefAnalysisSchema,
});

export const CREATIVE_BRIEF_OUTPUT_TOOL = {
  description:
    'Submit one reviewable creative brief analysis and Target Narrative Classification proposal. This creates a candidate only and never changes Story Bible facts or completes the workflow.',
  label: '提交创作设定候选',
  name: 'submit_creative_brief_candidate',
  parameters: {
    additionalProperties: false,
    properties: {
      briefAnalysis: {
        additionalProperties: false,
        properties: {
          audienceDescription: {
            anyOf: [{ maxLength: 500, minLength: 1, type: 'string' }, { type: 'null' }],
          },
          avoid: {
            items: { maxLength: 300, minLength: 1, type: 'string' },
            maxItems: 12,
            type: 'array',
          },
          creativePriorities: {
            items: { maxLength: 300, minLength: 1, type: 'string' },
            maxItems: 8,
            type: 'array',
          },
          desiredExperience: { maxLength: 1200, minLength: 1, type: 'string' },
          mustKeep: {
            items: { maxLength: 300, minLength: 1, type: 'string' },
            maxItems: 12,
            type: 'array',
          },
          productionConstraints: {
            items: { maxLength: 300, minLength: 1, type: 'string' },
            maxItems: 12,
            type: 'array',
          },
          researchQuestions: {
            items: {
              additionalProperties: false,
              properties: {
                purpose: { maxLength: 500, minLength: 1, type: 'string' },
                question: { maxLength: 500, minLength: 1, type: 'string' },
              },
              required: ['question', 'purpose'],
              type: 'object',
            },
            maxItems: 12,
            type: 'array',
          },
        },
        required: [
          'desiredExperience',
          'audienceDescription',
          'creativePriorities',
          'mustKeep',
          'avoid',
          'productionConstraints',
          'researchQuestions',
        ],
        type: 'object',
      },
      openQuestions: {
        items: { maxLength: 500, minLength: 1, type: 'string' },
        maxItems: 8,
        type: 'array',
      },
      rationale: { maxLength: 2000, minLength: 1, type: 'string' },
      selection: {
        additionalProperties: false,
        properties: {
          primaryGenreTermId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          secondaryGenreTermIds: {
            items: { type: 'string' },
            maxItems: 8,
            type: 'array',
          },
          settingTermIds: { items: { type: 'string' }, maxItems: 12, type: 'array' },
          storyEraTermId: { type: 'string' },
          toneTermIds: { items: { type: 'string' }, maxItems: 8, type: 'array' },
          worldModeTermId: { type: 'string' },
        },
        required: [
          'primaryGenreTermId',
          'secondaryGenreTermIds',
          'settingTermIds',
          'storyEraTermId',
          'toneTermIds',
          'worldModeTermId',
        ],
        type: 'object',
      },
      summary: { maxLength: 500, minLength: 1, type: 'string' },
    },
    required: ['briefAnalysis', 'selection', 'summary', 'rationale', 'openQuestions'],
    type: 'object',
  },
} as const;

export function validateCreativeBriefCandidate(value: unknown): CreativeBriefCandidateContent {
  return generatedCreativeBriefCandidateSchema.parse(value);
}
