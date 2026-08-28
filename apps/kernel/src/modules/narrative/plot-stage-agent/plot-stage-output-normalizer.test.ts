import { describe, expect, it } from 'vitest';

import { normalizePlotStageModelOutput } from './plot-stage-output-normalizer';

describe('normalizePlotStageModelOutput', () => {
  it('assigns stable Episode identities and prevents the transport from claiming scenes', () => {
    expect(
      normalizePlotStageModelOutput(
        {
          changeSet: {
            episodeContractUpserts: [
              {
                endingHook: '旧船鸣笛靠岸。',
                episodeContractId: 'temporary-episode',
                episodeNumber: 2,
                logline: '顾鸣追查被改写的港口档案。',
                openingHook: '港务日志多出一页。',
                providerNote: 'discard me',
                sceneContractIds: ['should-not-survive'],
                seasonNumber: 1,
                targetDurationSeconds: 90,
                title: '返航记录',
              },
            ],
            targetEpisodeCount: 8,
          },
          coverage: {
            fromEpisodeNumber: 2,
            nextEpisodeNumber: 3,
            status: 'in_progress',
            throughEpisodeNumber: 2,
          },
          openQuestions: [],
          proposalKind: 'episode_expansion',
          rationale: '先追加下一集。',
          stageId: 'plot_structure',
          summary: '新增第二集',
        },
        () => '50000000-0000-4000-8000-000000000001',
      ),
    ).toMatchObject({
      changeSet: {
        episodeContractUpserts: [
          {
            episodeContractId: '50000000-0000-4000-8000-000000000001',
            sceneContractIds: [],
          },
        ],
      },
    });
  });

  it('defaults unchanged arrays and strips provider-only fields before strict validation', () => {
    expect(
      normalizePlotStageModelOutput(
        {
          changeSet: {
            exitHook: '沈叔停在门口。',
            participants: [
              {
                characterId: '20000000-0000-4000-8000-000000000001',
                displayName: '顾鸣',
                exitChange: '确认档案被改。',
                hiddenGoal: '确认沈叔是否知情。',
                tactic: '用证据逼问。',
                visibleGoal: '核对档案。',
              },
            ],
            providerNote: 'discard me',
            sceneTreatmentUpserts: [
              {
                atmosphere: '雾气压低灯光。',
                dramaticAction: '两人围绕旧档案试探。',
                elements: [
                  {
                    kind: 'action',
                    preservation: 'flexible',
                    sceneTreatmentElementId: '30000000-0000-4000-8000-000000000001',
                    text: '顾鸣翻开档案。',
                  },
                ],
                heading: '内景·旧灯塔·夜',
                sceneContractId: '10000000-0000-4000-8000-000000000001',
                sceneTreatmentId: '40000000-0000-4000-8000-000000000001',
                turn: '沉默成为知情证据。',
              },
            ],
          },
          coverage: { nextScope: null, scope: '第一场', status: 'complete' },
          openQuestions: [],
          rationale: '只细化第一场。',
          stageId: 'scene_planning',
          summary: '第一场可读剧情。',
        },
        () => '50000000-0000-4000-8000-000000000001',
      ),
    ).toMatchObject({
      changeSet: {
        beatContractUpserts: [],
        removedBeatContractIds: [],
        removedSceneContractIds: [],
        removedSceneTreatmentIds: [],
        sceneContractUpserts: [],
        sceneTreatmentUpserts: [
          {
            elements: [
              {
                kind: 'action',
                referencedStoryEventIds: [],
                sceneTreatmentElementId: '30000000-0000-4000-8000-000000000001',
                text: '顾鸣翻开档案。',
              },
            ],
            participants: [{ characterId: '20000000-0000-4000-8000-000000000001' }],
          },
        ],
      },
    });
  });
});
