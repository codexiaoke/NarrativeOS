import { describe, expect, it } from 'vitest';

import {
  autonomousProjectCreationRunSchema,
  createProjectStartAutonomousCreationRequest,
} from './autonomous-project-creation';
import { PROTOCOL_VERSION } from './protocol';

const timestamp = '2026-09-01T03:00:00.000Z';
let uuidSequence = 1;
const uuid = () => `00000000-0000-4000-8000-${String(uuidSequence++).padStart(12, '0')}`;

describe('autonomous project creation contracts', () => {
  it('creates a versioned request for the complete story-to-storyboard target', () => {
    const request = createProjectStartAutonomousCreationRequest(uuid(), {
      idempotencyKey: uuid(),
      instruction: '一条龙完成可拍故事、分集剧本和每一场正式分镜。',
      projectId: uuid(),
      provider: {
        baseUrl: 'http://127.0.0.1:11434/v1',
        modelId: 'qwen3',
        providerId: 'loopback_openai',
      },
      target: 'formal_storyboards',
    });

    expect(request).toMatchObject({
      operation: 'project.startAutonomousCreation',
      protocolVersion: PROTOCOL_VERSION,
      payload: { target: 'formal_storyboards' },
    });
  });

  it('accepts ordered cross-stage progress and a typed active scene child', () => {
    const run = autonomousProjectCreationRunSchema.parse({
      activeChild: {
        episodeContractId: uuid(),
        kind: 'scene',
        runId: uuid(),
        scriptSceneId: uuid(),
        structuredScriptVersionId: uuid(),
      },
      activeStageId: 'storyboards',
      authorization: 'user_scoped_auto_adopt',
      blocked: null,
      completedAt: null,
      completedStageIds: ['story', 'screenplays'],
      createdAt: timestamp,
      failure: null,
      policy: 'auto_adopt_with_gates',
      progress: {
        episodes: { completed: 3, total: 3 },
        scenes: { completed: 4, total: 9 },
        stages: { completed: 2, total: 3 },
      },
      projectId: uuid(),
      resumeCount: 0,
      runId: uuid(),
      status: 'running',
      target: 'formal_storyboards',
      updatedAt: timestamp,
      version: 8,
    });

    expect(run.activeChild?.kind).toBe('scene');
    expect(run.progress.scenes).toEqual({ completed: 4, total: 9 });
  });

  it('rejects skipped stages and false completion', () => {
    const base = {
      activeChild: null,
      activeStageId: null,
      authorization: 'user_scoped_auto_adopt' as const,
      blocked: null,
      completedAt: timestamp,
      completedStageIds: ['story', 'storyboards'],
      createdAt: timestamp,
      failure: null,
      policy: 'auto_adopt_with_gates' as const,
      progress: {
        episodes: { completed: 2, total: 2 },
        scenes: { completed: 0, total: 0 },
        stages: { completed: 2, total: 3 as const },
      },
      projectId: uuid(),
      resumeCount: 0,
      runId: uuid(),
      status: 'completed' as const,
      target: 'formal_storyboards' as const,
      updatedAt: timestamp,
      version: 3,
    };

    expect(() => autonomousProjectCreationRunSchema.parse(base)).toThrow();
  });
});
