import { describe, expect, it } from 'vitest';

import {
  autonomousSceneCreationRunSchema,
  createProductionCancelAutonomousSceneCreationRequest,
  createProductionGetAutonomousSceneCreationRequest,
  createProductionStartAutonomousSceneCreationRequest,
} from './autonomous-production-creation';
import { kernelRequestSchema } from './kernel-protocol';

let nextId = 1;
const randomUUID = (): string => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`;

describe('autonomous scene production contracts', () => {
  it('creates strict start, get and cancel requests', () => {
    const projectId = randomUUID();
    const scriptSceneId = randomUUID();
    const start = createProductionStartAutonomousSceneCreationRequest(randomUUID(), {
      idempotencyKey: randomUUID(),
      instruction: '保持故事事实，自动完成当前场的导演、镜头和完整分镜板。',
      projectId,
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'qwen3',
        providerId: 'loopback_openai',
      },
      restartFromStageId: 'shots',
      scriptSceneId,
      target: 'storyboard_formal',
    });
    const get = createProductionGetAutonomousSceneCreationRequest(randomUUID(), {
      projectId,
      runId: null,
      scriptSceneId,
    });
    const cancel = createProductionCancelAutonomousSceneCreationRequest(randomUUID(), {
      idempotencyKey: randomUUID(),
      projectId,
      runId: randomUUID(),
    });

    expect(start.operation).toBe('production.startAutonomousSceneCreation');
    expect(start.payload.restartFromStageId).toBe('shots');
    expect(get.payload).toEqual({ projectId, runId: null, scriptSceneId });
    expect(cancel.operation).toBe('production.cancelAutonomousSceneCreation');
    expect(
      [start, get, cancel].every((request) => kernelRequestSchema.safeParse(request).success),
    ).toBe(true);
  });

  it('keeps progress, terminal state and gate details internally consistent', () => {
    const base = {
      activeStageId: 'shots' as const,
      authorization: 'user_scoped_auto_adopt' as const,
      blocked: null,
      childRunId: randomUUID(),
      completedAt: null,
      completedStageIds: ['directing'] as const,
      createdAt: new Date().toISOString(),
      failure: null,
      policy: 'auto_adopt_with_gates' as const,
      progress: { completed: 1, total: 3 as const },
      projectId: randomUUID(),
      resumeCount: 0,
      runId: randomUUID(),
      scriptSceneId: randomUUID(),
      stageAttempt: 1,
      status: 'running' as const,
      target: 'storyboard_formal' as const,
      updatedAt: new Date().toISOString(),
      version: 3,
    };

    expect(autonomousSceneCreationRunSchema.parse(base)).toMatchObject({
      activeStageId: 'shots',
      progress: { completed: 1, total: 3 },
    });
    expect(() =>
      autonomousSceneCreationRunSchema.parse({
        ...base,
        progress: { completed: 2, total: 3 },
      }),
    ).toThrow(/progress must agree/iu);
    expect(() =>
      autonomousSceneCreationRunSchema.parse({
        ...base,
        activeStageId: null,
        childRunId: null,
        completedAt: new Date().toISOString(),
        completedStageIds: ['directing', 'shots'],
        progress: { completed: 2, total: 3 },
        status: 'completed',
      }),
    ).toThrow(/every production stage/iu);
    expect(() =>
      autonomousSceneCreationRunSchema.parse({
        ...base,
        activeStageId: 'storyboard_panels',
        childRunId: null,
        completedStageIds: ['shots', 'directing'],
        progress: { completed: 2, total: 3 },
      }),
    ).toThrow(/strict workflow prefix/iu);
    expect(() =>
      autonomousSceneCreationRunSchema.parse({
        ...base,
        childRunId: randomUUID(),
        status: 'blocked',
        blocked: { code: 'MODEL_UNAVAILABLE', message: '模型不可用。', stageId: 'shots' },
      }),
    ).toThrow(/only running production/iu);
  });
});
