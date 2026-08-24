import {
  storyCoreCandidateContentSchema,
  type StoryCoreCandidateContent,
} from '@narrativeos/contracts';

export const STORY_CORE_OUTPUT_TOOL = {
  description:
    'Submit exactly one reviewable story-core proposal. This does not modify the project until the user adopts it.',
  label: '提交故事核心候选',
  name: 'submit_story_core_candidate',
  parameters: {
    additionalProperties: false,
    properties: {
      logline: { maxLength: 500, minLength: 1, type: 'string' },
      rationale: { maxLength: 2000, minLength: 1, type: 'string' },
      themeDirection: { maxLength: 500, minLength: 1, type: 'string' },
      title: { maxLength: 120, minLength: 1, type: 'string' },
    },
    required: ['title', 'logline', 'themeDirection', 'rationale'],
    type: 'object',
  },
} as const;

export function validateStoryCoreCandidate(value: unknown): StoryCoreCandidateContent {
  return storyCoreCandidateContentSchema.parse(value);
}
