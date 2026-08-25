import {
  creativeBriefCandidateContentSchema,
  type CreativeBriefCandidateContent,
} from '@narrativeos/contracts';

export const CREATIVE_BRIEF_OUTPUT_TOOL = {
  description:
    'Submit one reviewable Target Narrative Classification proposal. This creates a candidate only and never changes Story Bible facts or completes the workflow.',
  label: '提交创作设定候选',
  name: 'submit_creative_brief_candidate',
  parameters: {
    additionalProperties: false,
    properties: {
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
    required: ['selection', 'summary', 'rationale', 'openQuestions'],
    type: 'object',
  },
} as const;

export function validateCreativeBriefCandidate(value: unknown): CreativeBriefCandidateContent {
  return creativeBriefCandidateContentSchema.parse(value);
}
