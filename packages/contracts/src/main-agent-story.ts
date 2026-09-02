import { z } from 'zod';

import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { creativeDecisionProposalSchema } from './creative-decision';
import { completeStoryDocumentSchema, storyCoreDocumentSchema } from './narrative';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';
import { storyCoreCandidateContentSchema } from './story-agent';

export const NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION =
  'narrative.commitMainAgentStoryCore' as const;

export const mainAgentStorySkillNameSchema = z.literal('story-design');
export const mainAgentStoryDesignContentSchema = storyCoreCandidateContentSchema
  .extend({
    completeStory: completeStoryDocumentSchema,
    decisionProposals: z.array(creativeDecisionProposalSchema).max(0),
    openQuestions: z.array(z.string().trim().min(1).max(500)).max(0),
    storyCore: storyCoreDocumentSchema,
  })
  .strict();
export const mainAgentStoryCommitResultSchema = z
  .object({
    committedAt: z.iso.datetime(),
    completionLevel: z.literal('full_story_design'),
    episodeCount: z.number().int().min(1).max(1_000),
    logline: z.string().trim().min(1).max(500),
    skillName: mainAgentStorySkillNameSchema,
    skillVersion: z.string().trim().min(1).max(80),
    themeDirection: z.string().trim().min(1).max(500),
    title: z.string().trim().min(1).max(120),
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeCommitMainAgentStoryCoreRequestSchema = z
  .object({
    operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION),
    payload: z
      .object({
        content: mainAgentStoryDesignContentSchema,
        idempotencyKey: idempotencyKeySchema,
        instruction: z.string().trim().min(1).max(4_000),
        modelId: textModelIdSchema,
        projectId: projectIdSchema,
        providerId: aiProviderProfileIdSchema,
        skillName: mainAgentStorySkillNameSchema,
        skillVersion: z.string().trim().min(1).max(80),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const narrativeCommitMainAgentStoryCoreResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: mainAgentStoryCommitResultSchema,
    })
    .strict(),
  z
    .object({
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict(),
]);

export type MainAgentStoryCommitResult = z.infer<typeof mainAgentStoryCommitResultSchema>;
export type MainAgentStoryDesignContent = z.infer<typeof mainAgentStoryDesignContentSchema>;
export type NarrativeCommitMainAgentStoryCoreRequest = z.infer<
  typeof narrativeCommitMainAgentStoryCoreRequestSchema
>;
export type NarrativeCommitMainAgentStoryCoreResponse = z.infer<
  typeof narrativeCommitMainAgentStoryCoreResponseSchema
>;

export function createNarrativeCommitMainAgentStoryCoreRequest(
  requestId: string,
  payload: NarrativeCommitMainAgentStoryCoreRequest['payload'],
): NarrativeCommitMainAgentStoryCoreRequest {
  return narrativeCommitMainAgentStoryCoreRequestSchema.parse({
    operation: NARRATIVE_COMMIT_MAIN_AGENT_STORY_CORE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
