import { describe, expect, it } from 'vitest';

import { normalizePlotStageModelOutput } from './plot-stage-output-normalizer';

describe('normalizePlotStageModelOutput', () => {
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
