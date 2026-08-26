import {
  creativeDecisionProposalSchema,
  storyCoreCandidateContentSchema,
  storyCoreDocumentSchema,
  type StoryCoreCandidateContent,
} from '@narrativeos/contracts';

const generatedStoryCoreCandidateSchema = storyCoreCandidateContentSchema.extend({
  decisionProposals: creativeDecisionProposalSchema.array().max(6),
  storyCore: storyCoreDocumentSchema,
});

const boundedString = (maxLength: number) => ({
  maxLength,
  minLength: 1,
  type: 'string' as const,
});

export const STORY_CORE_OUTPUT_TOOL = {
  description:
    'Replace the current story-core draft with one complete, reviewable snapshot. Include meaningful decisions when more than one high-impact direction is viable. This never changes formal story facts until the user adopts it.',
  label: '更新故事核心稿',
  name: 'submit_story_core_candidate',
  parameters: {
    additionalProperties: false,
    properties: {
      decisionProposals: {
        items: {
          additionalProperties: false,
          properties: {
            allowCustom: { type: 'boolean' },
            context: boundedString(800),
            options: {
              items: {
                additionalProperties: false,
                properties: {
                  description: boundedString(500),
                  impact: boundedString(800),
                  label: boundedString(120),
                  optionId: {
                    ...boundedString(64),
                    pattern: '^[a-z][a-z0-9_-]{0,63}$',
                  },
                },
                required: ['optionId', 'label', 'description', 'impact'],
                type: 'object',
              },
              maxItems: 4,
              minItems: 2,
              type: 'array',
            },
            question: boundedString(500),
            recommendationReason: boundedString(800),
            recommendedOptionId: {
              ...boundedString(64),
              pattern: '^[a-z][a-z0-9_-]{0,63}$',
            },
          },
          required: [
            'question',
            'context',
            'options',
            'recommendedOptionId',
            'recommendationReason',
            'allowCustom',
          ],
          type: 'object',
        },
        maxItems: 6,
        type: 'array',
      },
      logline: { maxLength: 500, minLength: 1, type: 'string' },
      openQuestions: {
        items: boundedString(500),
        maxItems: 8,
        type: 'array',
      },
      rationale: { maxLength: 2000, minLength: 1, type: 'string' },
      storyCore: {
        additionalProperties: false,
        properties: {
          centralConflict: {
            additionalProperties: false,
            properties: {
              dilemma: boundedString(1_200),
              opposition: boundedString(1_200),
            },
            required: ['opposition', 'dilemma'],
            type: 'object',
          },
          dramaticQuestion: boundedString(800),
          emotionalPromise: {
            additionalProperties: false,
            properties: {
              audienceExperience: boundedString(1_000),
              endingDirection: boundedString(1_000),
            },
            required: ['audienceExperience', 'endingDirection'],
            type: 'object',
          },
          premise: boundedString(2_000),
          protagonistDrive: {
            additionalProperties: false,
            properties: {
              externalGoal: boundedString(1_000),
              innerNeed: boundedString(1_000),
              role: boundedString(500),
            },
            required: ['role', 'externalGoal', 'innerNeed'],
            type: 'object',
          },
          stakes: {
            additionalProperties: false,
            properties: {
              personal: boundedString(800),
              relational: boundedString(800),
              wider: boundedString(800),
            },
            required: ['personal', 'relational', 'wider'],
            type: 'object',
          },
          storyEngine: {
            additionalProperties: false,
            properties: {
              escalationPattern: boundedString(1_200),
              recurringMechanism: boundedString(1_200),
            },
            required: ['recurringMechanism', 'escalationPattern'],
            type: 'object',
          },
          thematicArgument: {
            additionalProperties: false,
            properties: {
              counterPosition: boundedString(800),
              position: boundedString(800),
              transformation: boundedString(1_000),
            },
            required: ['position', 'counterPosition', 'transformation'],
            type: 'object',
          },
        },
        required: [
          'premise',
          'dramaticQuestion',
          'protagonistDrive',
          'centralConflict',
          'stakes',
          'thematicArgument',
          'storyEngine',
          'emotionalPromise',
        ],
        type: 'object',
      },
      themeDirection: { maxLength: 500, minLength: 1, type: 'string' },
      title: { maxLength: 120, minLength: 1, type: 'string' },
    },
    required: [
      'title',
      'logline',
      'themeDirection',
      'storyCore',
      'decisionProposals',
      'openQuestions',
      'rationale',
    ],
    type: 'object',
  },
} as const;

export function validateStoryCoreCandidate(value: unknown): StoryCoreCandidateContent {
  return generatedStoryCoreCandidateSchema.parse(value);
}
