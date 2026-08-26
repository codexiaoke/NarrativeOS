import type { StoryPlotStageAgentMessage, WorldStateSnapshot } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  projectCompletedPlotStageConversation,
  projectPlotPlanContext,
  projectWorldContext,
} from './plot-stage-context-compiler';

describe('projectCompletedPlotStageConversation', () => {
  it('excludes orphan user messages left by failed model runs', () => {
    const completedRunId = id(1);
    const failedRunId = id(2);

    expect(
      projectCompletedPlotStageConversation([
        message(1, completedRunId, 'user', '规划下一场。'),
        message(2, completedRunId, 'assistant', '已形成候选。'),
        message(3, failedRunId, 'user', '一次生成完整作品。'),
      ]),
    ).toEqual([
      { content: '规划下一场。', role: 'user' },
      { content: '已形成候选。', role: 'assistant' },
    ]);
  });

  it('keeps scene planning context bounded to a recent scene window', () => {
    const sceneContracts = Array.from({ length: 5 }, (_, index) => ({
      discourseRange: { endOrdinal: index * 2 + 1, startOrdinal: index * 2 },
      hook: `hook-${index}`,
      sceneContractId: id(index + 1),
      title: `scene-${index}`,
      worldRange: { endOrdinal: index * 2 + 1, startOrdinal: index * 2 },
    }));
    const plan = {
      beatContracts: sceneContracts.map((scene, index) => ({
        beatContractId: id(index + 20),
        sceneContractId: scene.sceneContractId,
      })),
      sceneContracts,
    } as unknown as Parameters<typeof projectPlotPlanContext>[1];

    expect(projectPlotPlanContext('scene_planning', plan)).toMatchObject({
      priorSceneIndex: [{ title: 'scene-0' }, { title: 'scene-1' }],
      recentBeatContracts: [
        { sceneContractId: id(3) },
        { sceneContractId: id(4) },
        { sceneContractId: id(5) },
      ],
      recentSceneContracts: [{ title: 'scene-2' }, { title: 'scene-3' }, { title: 'scene-4' }],
    });
  });

  it('removes production appearance and provenance from scene-planning world context', () => {
    const world = {
      assertions: [],
      entities: [
        {
          aliases: [],
          createdAt: '2026-08-26T00:00:00.000Z',
          description: '主角',
          displayName: '顾鸣',
          entityTypeId: 'character',
          narrativeProfile: {
            appearance: { stablePhysicalTraits: ['短发'] },
            externalGoal: '查清真相',
            profileKind: 'character',
          },
          storyEntityId: id(1),
        },
      ],
      events: [],
    } as unknown as WorldStateSnapshot;

    const projected = JSON.stringify(projectWorldContext('scene_planning', world));
    expect(projected).toContain('查清真相');
    expect(projected).not.toContain('stablePhysicalTraits');
    expect(projected).not.toContain('createdAt');
  });
});

function message(
  value: number,
  runId: string,
  role: StoryPlotStageAgentMessage['role'],
  content: string,
): StoryPlotStageAgentMessage {
  return {
    candidateId: null,
    content,
    createdAt: '2026-08-26T00:00:00.000Z',
    messageId: id(value + 10),
    role,
    runId,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
