import {
  creativeDecisionProposalSchema,
  storyCoreCandidateContentSchema,
  storyCoreDocumentSchema,
  type StoryCoreCandidateContent,
} from '@narrativeos/contracts';

const generatedStoryCoreCandidateSchema = storyCoreCandidateContentSchema.extend({
  decisionProposals: creativeDecisionProposalSchema.array().max(2),
  storyCore: storyCoreDocumentSchema,
});

const boundedString = (maxLength: number, minLength = 1) => ({
  maxLength,
  minLength,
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
            context: boundedString(300),
            options: {
              items: {
                additionalProperties: false,
                properties: {
                  description: boundedString(300),
                  impact: boundedString(300),
                  label: boundedString(120),
                  optionId: {
                    ...boundedString(64),
                    pattern: '^[a-z][a-z0-9_-]{0,63}$',
                  },
                },
                required: ['optionId', 'label', 'description', 'impact'],
                type: 'object',
              },
              maxItems: 3,
              minItems: 2,
              type: 'array',
            },
            question: boundedString(300),
            recommendationReason: boundedString(300),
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
        maxItems: 2,
        type: 'array',
      },
      logline: { maxLength: 500, minLength: 24, type: 'string' },
      openQuestions: {
        items: boundedString(300),
        maxItems: 4,
        type: 'array',
      },
      rationale: { maxLength: 600, minLength: 20, type: 'string' },
      storyCore: {
        additionalProperties: false,
        properties: {
          centralConflict: {
            additionalProperties: false,
            properties: {
              dilemma: boundedString(1_200, 24),
              opposition: boundedString(1_200, 24),
            },
            required: ['opposition', 'dilemma'],
            type: 'object',
          },
          dramaticQuestion: boundedString(800, 16),
          emotionalPromise: {
            additionalProperties: false,
            properties: {
              audienceExperience: boundedString(1_000, 24),
              endingDirection: boundedString(1_000, 24),
            },
            required: ['audienceExperience', 'endingDirection'],
            type: 'object',
          },
          premise: boundedString(2_000, 60),
          protagonistDrive: {
            additionalProperties: false,
            properties: {
              externalGoal: boundedString(1_000, 20),
              innerNeed: boundedString(1_000, 20),
              role: boundedString(500, 8),
            },
            required: ['role', 'externalGoal', 'innerNeed'],
            type: 'object',
          },
          stakes: {
            additionalProperties: false,
            properties: {
              personal: boundedString(800, 16),
              relational: boundedString(800, 16),
              wider: boundedString(800, 12),
            },
            required: ['personal', 'relational', 'wider'],
            type: 'object',
          },
          storyEngine: {
            additionalProperties: false,
            properties: {
              escalationPattern: boundedString(1_200, 24),
              recurringMechanism: boundedString(1_200, 24),
            },
            required: ['recurringMechanism', 'escalationPattern'],
            type: 'object',
          },
          thematicArgument: {
            additionalProperties: false,
            properties: {
              counterPosition: boundedString(800, 16),
              position: boundedString(800, 16),
              transformation: boundedString(1_000, 20),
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
      title: { maxLength: 120, minLength: 2, type: 'string' },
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

export type StoryCoreInstructionQualityErrorCode =
  | 'STORY_CORE_CAUSALITY_CONSTRAINT_FAILED'
  | 'STORY_CORE_FINANCIAL_CONSTRAINT_FAILED'
  | 'STORY_CORE_SPATIAL_CONSTRAINT_FAILED';

export function storyCoreInstructionQualityErrorCode(
  content: StoryCoreCandidateContent,
  instruction: string,
): StoryCoreInstructionQualityErrorCode | null {
  const normalizedInstruction = instruction.replaceAll(/\s+/gu, '');
  const candidateText = JSON.stringify(content.storyCore ?? {}) + content.logline;

  if (
    /(?:只用|仅用)(?:家中|家里|室内)/u.test(normalizedInstruction) &&
    /(?:赶去|赶到|前往|楼梯间|找到房东|询问房东|房东家|房东处|抵达.{0,12}地址|去往.{0,12}地址)/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_SPATIAL_CONSTRAINT_FAILED';
  }
  if (
    /(?:不要|删除|不能|不得).{0,16}(?:巧合|偶然)/u.test(normalizedInstruction) &&
    /(?:恰好|刚好|碰巧|不知去向|(?:已?在)?[^，。；]{0,12}(?:前|之前)(?:已经|已)?(?:搬走|离开|消失|去世|病逝|死亡))/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_CAUSALITY_CONSTRAINT_FAILED';
  }
  if (
    /(?:不要|删除|不能|不得).{0,24}(?:隐藏遗产|托付现金|老人积蓄|金钱救场)/u.test(
      normalizedInstruction,
    ) &&
    /(?:隐藏遗产|秘密遗产|托付.{0,8}(?:现金|钱款)|老人.{0,8}积蓄|秘密积蓄|意外之财)/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_FINANCIAL_CONSTRAINT_FAILED';
  }
  return null;
}
