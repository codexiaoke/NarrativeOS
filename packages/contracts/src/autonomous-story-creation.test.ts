import { describe, expect, it } from 'vitest';

import {
  autonomousStoryCreationRunSchema,
  createNarrativeStartAutonomousStoryCreationRequest,
} from './autonomous-story-creation';
import { PROTOCOL_VERSION } from './protocol';

describe('autonomous story creation contracts', () => {
  it('creates a scoped auto-adopt request without weakening provider validation', () => {
    const request = createNarrativeStartAutonomousStoryCreationRequest(
      '11111111-1111-4111-8111-111111111111',
      {
        idempotencyKey: '22222222-2222-4222-8222-222222222222',
        instruction: '完成故事并自动推进到剧本交接。',
        projectId: '33333333-3333-4333-8333-333333333333',
        provider: {
          baseUrl: 'http://127.0.0.1:43124/v1',
          modelId: 'local-story-model',
          providerId: 'loopback_openai',
        },
        target: 'story_handoff',
      },
    );
    expect(request.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(request.payload.target).toBe('story_handoff');
  });

  it('requires blocked and failed diagnostics to agree with terminal state', () => {
    const base = {
      activeStageId: 'creative_brief',
      authorization: 'user_scoped_auto_adopt',
      blocked: null,
      childRunId: null,
      completedAt: null,
      completedStageIds: [],
      createdAt: '2026-08-31T15:00:00.000Z',
      failure: null,
      policy: 'auto_adopt_with_gates',
      progress: { completed: 0, total: 8 },
      projectId: '44444444-4444-4444-8444-444444444444',
      resumeCount: 0,
      runId: '55555555-5555-4555-8555-555555555555',
      stageAttempt: 0,
      status: 'running',
      target: 'story_handoff',
      updatedAt: '2026-08-31T15:00:00.000Z',
      version: 1,
    };
    expect(autonomousStoryCreationRunSchema.parse(base).status).toBe('running');
    expect(autonomousStoryCreationRunSchema.safeParse({ ...base, status: 'failed' }).success).toBe(
      false,
    );
    expect(
      autonomousStoryCreationRunSchema.safeParse({
        ...base,
        blocked: {
          code: 'STORY_GRAPH_CONFLICT',
          message: '时间事实冲突。',
          remediationStageId: 'world_building',
        },
        status: 'blocked',
      }).success,
    ).toBe(true);
  });

  it('accepts a completed story-core run with exactly the two requested stages', () => {
    expect(
      autonomousStoryCreationRunSchema.parse({
        activeStageId: null,
        authorization: 'user_scoped_auto_adopt',
        blocked: null,
        childRunId: null,
        completedAt: '2026-08-31T15:02:00.000Z',
        completedStageIds: ['creative_brief', 'story_core'],
        createdAt: '2026-08-31T15:00:00.000Z',
        failure: null,
        policy: 'auto_adopt_with_gates',
        progress: { completed: 2, total: 2 },
        projectId: '44444444-4444-4444-8444-444444444444',
        resumeCount: 0,
        runId: '55555555-5555-4555-8555-555555555555',
        stageAttempt: 0,
        status: 'completed',
        target: 'story_core',
        updatedAt: '2026-08-31T15:02:00.000Z',
        version: 3,
      }).target,
    ).toBe('story_core');
  });
});
