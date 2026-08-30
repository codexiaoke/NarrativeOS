import { describe, expect, it } from 'vitest';

import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
  NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
  NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION,
  PROTOCOL_VERSION,
  STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  createNarrativeActivateStoryWorkflowStageRequest,
  createNarrativeCompleteStoryWorkflowStageRequest,
  createNarrativeGetStoryWorkflowRequest,
  createNarrativeStartCurrentStoryStageAgentRunRequest,
  createStoryWorkflowSuccessResponse,
  kernelRequestSchema,
  kernelResponseSchema,
  storyDevelopmentWorkflowSchema,
} from './index';

const projectId = '123e4567-e89b-42d3-a456-426614174000';
const requestId = '123e4567-e89b-42d3-a456-426614174001';
const idempotencyKey = '123e4567-e89b-42d3-a456-426614174002';

function createWorkflow() {
  const stageIds = [
    'creative_brief',
    'story_core',
    'world_building',
    'storyline',
    'plot_structure',
    'scene_planning',
    'validation',
    'script_handoff',
  ] as const;

  return storyDevelopmentWorkflowSchema.parse({
    activeStageId: 'creative_brief',
    definitionReleaseId: STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
    progress: { completed: 0, stale: 0, total: 8 },
    projectId,
    stages: stageIds.map((stageId, index) => ({
      completion: null,
      description: `Stage ${index + 1}`,
      isActive: index === 0,
      label: `Stage ${index + 1}`,
      readiness: index === 0 ? 'ready' : 'blocked',
      requirements: [],
      stageId,
      staleReason: null,
    })),
    status: 'active',
    updatedAt: null,
    version: 0,
    workflowRunId: null,
  });
}

describe('story workflow contracts', () => {
  it('creates and registers all workflow requests in the Kernel protocol', () => {
    const requests = [
      createNarrativeGetStoryWorkflowRequest(requestId, projectId),
      createNarrativeActivateStoryWorkflowStageRequest(requestId, {
        expectedWorkflowVersion: 0,
        idempotencyKey,
        projectId,
        stageId: 'story_core',
      }),
      createNarrativeCompleteStoryWorkflowStageRequest(requestId, {
        expectedWorkflowVersion: 0,
        idempotencyKey,
        projectId,
        reason: '创作方向已经确认。',
        stageId: 'creative_brief',
      }),
      createNarrativeStartCurrentStoryStageAgentRunRequest(requestId, {
        episodeNumber: 2,
        idempotencyKey,
        instruction: '把雨夜车站发展为悬疑短剧。',
        projectId,
        provider: {
          baseUrl: DEEPSEEK_API_BASE_URL,
          credentialRef: DEEPSEEK_CREDENTIAL_REF,
          dataOutboundApproved: true,
          modelId: 'deepseek-v4-pro',
          providerId: 'deepseek',
        },
      }),
    ];

    expect(requests.map((request) => request.operation)).toEqual([
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      NARRATIVE_ACTIVATE_STORY_WORKFLOW_STAGE_OPERATION,
      NARRATIVE_COMPLETE_STORY_WORKFLOW_STAGE_OPERATION,
      NARRATIVE_START_CURRENT_STORY_STAGE_AGENT_RUN_OPERATION,
    ]);
    expect(requests.every((request) => request.protocolVersion === PROTOCOL_VERSION)).toBe(true);
    expect(requests.every((request) => kernelRequestSchema.safeParse(request).success)).toBe(true);
  });

  it('accepts a synthetic workflow and its success response', () => {
    const workflow = createWorkflow();
    const response = createStoryWorkflowSuccessResponse(
      NARRATIVE_GET_STORY_WORKFLOW_OPERATION,
      requestId,
      workflow,
    );

    expect(workflow.workflowRunId).toBeNull();
    expect(workflow.stages).toHaveLength(8);
    expect(kernelResponseSchema.parse(response)).toEqual(response);
  });

  it('rejects malformed stage sets and arbitrary output reference kinds', () => {
    const workflow = createWorkflow();
    expect(
      storyDevelopmentWorkflowSchema.safeParse({ ...workflow, stages: workflow.stages.slice(0, 7) })
        .success,
    ).toBe(false);
    expect(
      storyDevelopmentWorkflowSchema.safeParse({
        ...workflow,
        stages: workflow.stages.map((stage, index) =>
          index === 0
            ? {
                ...stage,
                completion: {
                  completedAt: '2026-08-25T00:00:00.000Z',
                  completedBy: 'user',
                  completionId: idempotencyKey,
                  output: {
                    fingerprint: 'a'.repeat(64),
                    metrics: {},
                    refs: [{ kind: 'file_path', refId: '/tmp/story.txt' }],
                  },
                  reason: '确认',
                  stageId: stage.stageId,
                  workflowVersion: 1,
                },
              }
            : stage,
        ),
      }).success,
    ).toBe(false);
  });
});
