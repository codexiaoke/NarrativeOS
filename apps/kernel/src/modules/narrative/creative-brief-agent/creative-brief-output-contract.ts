import {
  creativeBriefAnalysisSchema,
  creativeBriefCandidateContentSchema,
  creativeBriefDecisionProposalSchema,
  creativeSettingDocumentSchema,
  type CreativeBriefCandidateContent,
} from '@narrativeos/contracts';

const generatedCreativeBriefCandidateSchema = creativeBriefCandidateContentSchema.extend({
  briefAnalysis: creativeBriefAnalysisSchema,
  creativeSetting: creativeSettingDocumentSchema,
  decisionProposals: creativeBriefDecisionProposalSchema.array().max(6),
});

const boundedString = (maxLength: number) => ({
  maxLength,
  minLength: 1,
  type: 'string' as const,
});

const boundedStringArray = (maxItems: number, maxLength: number) => ({
  items: boundedString(maxLength),
  maxItems,
  type: 'array' as const,
});

export const CREATIVE_BRIEF_OUTPUT_TOOL = {
  description:
    'Replace the current creative-setting draft with one complete, reviewable snapshot. Use this proposal tool for first creation and every natural-language add, change, or removal. It never changes Story Bible facts or completes the workflow.',
  label: '更新作品设定稿',
  name: 'submit_creative_setting_candidate',
  parameters: {
    additionalProperties: false,
    properties: {
      briefAnalysis: {
        additionalProperties: false,
        properties: {
          audienceDescription: {
            anyOf: [boundedString(500), { type: 'null' }],
          },
          avoid: boundedStringArray(12, 300),
          creativePriorities: boundedStringArray(8, 300),
          desiredExperience: boundedString(1_200),
          mustKeep: boundedStringArray(12, 300),
          productionConstraints: boundedStringArray(12, 300),
          researchQuestions: {
            items: {
              additionalProperties: false,
              properties: {
                purpose: boundedString(500),
                question: boundedString(500),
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
      creativeSetting: {
        additionalProperties: false,
        properties: {
          backgroundAndWorld: {
            additionalProperties: false,
            properties: {
              governingRules: boundedStringArray(8, 500),
              timeAndPlace: boundedString(1_000),
              worldPremise: boundedString(1_500),
            },
            required: ['timeAndPlace', 'worldPremise', 'governingRules'],
            type: 'object',
          },
          creativeExpression: {
            additionalProperties: false,
            properties: {
              pacing: boundedString(600),
              pointOfView: boundedString(600),
              toneAndStyle: boundedString(1_000),
            },
            required: ['toneAndStyle', 'pacing', 'pointOfView'],
            type: 'object',
          },
          logline: boundedString(500),
          storyEngine: {
            additionalProperties: false,
            properties: {
              centralConflict: boundedString(1_200),
              direction: boundedString(1_500),
              protagonistFocus: boundedString(1_000),
              stakes: boundedString(1_000),
            },
            required: ['protagonistFocus', 'centralConflict', 'stakes', 'direction'],
            type: 'object',
          },
          storyOverview: boundedString(2_000),
          thematicDesign: {
            additionalProperties: false,
            properties: {
              centralTheme: boundedString(800),
              dramaticQuestion: boundedString(800),
              emotionalExperience: boundedString(1_200),
            },
            required: ['centralTheme', 'dramaticQuestion', 'emotionalExperience'],
            type: 'object',
          },
          workingTitle: boundedString(120),
        },
        required: [
          'workingTitle',
          'logline',
          'storyOverview',
          'backgroundAndWorld',
          'storyEngine',
          'thematicDesign',
          'creativeExpression',
        ],
        type: 'object',
      },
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
      openQuestions: boundedStringArray(8, 500),
      rationale: boundedString(2_000),
      selection: {
        additionalProperties: false,
        properties: {
          primaryGenreTermId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          secondaryGenreTermIds: boundedStringArray(8, 300),
          settingTermIds: boundedStringArray(12, 300),
          storyEraTermId: { type: 'string' },
          toneTermIds: boundedStringArray(8, 300),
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
      summary: boundedString(500),
    },
    required: [
      'creativeSetting',
      'briefAnalysis',
      'decisionProposals',
      'selection',
      'summary',
      'rationale',
      'openQuestions',
    ],
    type: 'object',
  },
} as const;

export function validateCreativeBriefCandidate(value: unknown): CreativeBriefCandidateContent {
  return generatedCreativeBriefCandidateSchema.parse(value);
}
