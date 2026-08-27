import type { StoryPlotStageAgentMessage, WorldStateSnapshot } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  compilePlotStageContext,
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

  it.each(['plot_structure', 'scene_planning'] as const)(
    'removes production appearance and provenance from %s world context',
    (stageId) => {
      const world = {
        assertions: [],
        conflicts: [],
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

      const projected = JSON.stringify(projectWorldContext(stageId, world));
      expect(projected).toContain('查清真相');
      expect(projected).not.toContain('stablePhysicalTraits');
      expect(projected).not.toContain('createdAt');
    },
  );

  it('tells plot revisions to preserve existing scenes and beats', () => {
    const compilation = compilePlotStageContext({
      deliveryClassification: {
        contentFormTermId: 'nos.delivery.form.series',
        structure: {
          kind: 'series',
          targetEpisodeCount: 24,
          targetEpisodeDurationSeconds: 90,
        },
      },
      instruction: '只修正高潮引用。',
      ontology: { state: 'uninitialized' },
      overview: {
        currentStoryBaseline: { storyBaselineId: id(3) },
        currentStoryDesign: { logline: '一句话', title: '雾灯' },
        targetCanon: {},
      },
      plot: { currentVersion: null },
      stageId: 'plot_structure',
      workspace: {
        candidateHistory: [],
        latestCandidate: null,
        messages: [],
        reviewReadiness: { state: 'empty' },
      },
      world: { assertions: [], conflicts: [], entities: [], events: [] },
    } as unknown as Parameters<typeof compilePlotStageContext>[0]);

    expect(compilation.systemPrompt).toContain(
      '修订已有正式 PlotPlan 时，必须完整保留所有未被用户要求改变的 SceneContract 与 BeatContract',
    );
    expect(compilation.contextJson).toContain('targetEpisodeCount');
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
