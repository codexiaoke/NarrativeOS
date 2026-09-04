import { screenplayAgentProposalSchema, type PlotPlanVersion } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import {
  normalizeScreenplayProposalStructure,
  validatePreservedSceneTreatmentDialogue,
} from './screenplay-grounding-validator';
import {
  compileScreenplayModelOutput,
  normalizeScreenplayModelOutput,
  screenplayModelOutputSchema,
} from './screenplay-model-output';

describe('normalizeScreenplayProposalStructure', () => {
  it('deterministically normalizes model-authored structural order without changing story refs', () => {
    const sceneId = '10000000-0000-4000-8000-000000000001';
    const sceneContractId = '10000000-0000-4000-8000-000000000002';
    const beatId = '10000000-0000-4000-8000-000000000003';
    const actionId = '10000000-0000-4000-8000-000000000004';
    const lineId = '10000000-0000-4000-8000-000000000005';
    const characterId = '10000000-0000-4000-8000-000000000006';
    const proposal = screenplayAgentProposalSchema.parse({
      coverage: { nextScope: null, sceneContractIds: [sceneContractId], status: 'complete' },
      rationale: '把模型序号整理成领域序号。',
      script: {
        actionBlocks: [
          {
            order: 9,
            referencedStoryEventIds: [],
            scriptActionBlockId: actionId,
            scriptBeatId: beatId,
            text: '他推开门。',
          },
        ],
        dialogueInteractions: [],
        dialogueLines: [
          {
            communicatedPropositionIds: [],
            continuationOfDialogueLineId: null,
            deliveryIntent: '压低声音',
            dialogueLineId: lineId,
            emotionalIntent: '警觉',
            isVoiceOver: false,
            language: 'zh-CN',
            order: 4,
            referencedStoryEventIds: [],
            scriptBeatId: beatId,
            speakerCharacterId: characterId,
            speechPresentationIntent: 'unspecified',
            targetDurationMilliseconds: null,
            text: '有人来过。',
          },
        ],
        language: 'zh-CN',
        performanceBeats: [],
        scenes: [
          {
            entryText: '',
            exitText: '',
            heading: '内景 门厅 夜',
            order: 7,
            productionNotes: '',
            sceneContractId,
            scriptSceneId: sceneId,
            summary: '人物进入门厅。',
          },
        ],
        scriptBeats: [
          {
            beatContractId: '10000000-0000-4000-8000-000000000007',
            order: 3,
            realizationSummary: '发现异常。',
            scriptBeatId: beatId,
            scriptSceneId: sceneId,
          },
        ],
        title: '测试剧本',
      },
      summary: '第一场候选',
    });

    const normalized = normalizeScreenplayProposalStructure(proposal);

    expect(normalized.script.scenes[0]?.order).toBe(0);
    expect(normalized.script.scriptBeats[0]?.order).toBe(0);
    expect(normalized.script.dialogueLines[0]).toMatchObject({
      order: 0,
      speakerCharacterId: characterId,
    });
    expect(normalized.script.actionBlocks[0]?.order).toBe(1);
    const plot: Pick<PlotPlanVersion, 'sceneTreatments'> = {
      sceneTreatments: [
        {
          atmosphere: '门厅一片漆黑。',
          createdAt: '2026-08-27T00:00:00.000Z',
          createdBy: 'user',
          dramaticAction: '人物进入门厅并确认有人来过。',
          elements: [
            {
              addresseeCharacterIds: [],
              kind: 'dialogue',
              preservation: 'preserve_exact',
              purpose: 'reveal',
              referencedStoryEventIds: [],
              sceneTreatmentElementId: '10000000-0000-4000-8000-000000000008',
              speakerCharacterId: characterId,
              subtext: '',
              text: '别开灯。',
            },
          ],
          exitHook: '门外传来脚步。',
          heading: '内景 门厅 夜',
          participants: [
            {
              characterId,
              exitChange: '确认危险就在附近。',
              hiddenGoal: '掩饰恐惧。',
              tactic: '压低声音提醒同伴。',
              visibleGoal: '阻止同伴开灯。',
            },
          ],
          sceneContractId,
          sceneTreatmentId: '10000000-0000-4000-8000-000000000009',
          turn: '发现入侵痕迹。',
          version: 1,
        },
      ],
    };
    expect(() => validatePreservedSceneTreatmentDialogue(normalized, plot)).toThrow(
      'Screenplay must preserve the exact locked Scene Treatment dialogue.',
    );
  });

  it('compiles a model-friendly nested scene into a strict Structured Script candidate', () => {
    const sceneContractId = '20000000-0000-4000-8000-000000000001';
    const beatContractId = '20000000-0000-4000-8000-000000000002';
    const characterId = '20000000-0000-4000-8000-000000000003';
    const result = compileScreenplayModelOutput(
      screenplayModelOutputSchema.parse({
        interactions: [],
        language: 'zh-CN',
        nextScope: '继续实现下一场。',
        rationale: '只使用锁定人物与剧情契约。',
        scenes: [
          {
            beats: [
              {
                beatContractId,
                elements: [
                  { kind: 'action', referencedStoryEventIds: [], text: '他停在门口。' },
                  {
                    communicatedPropositionIds: [],
                    continuationOfLineKey: null,
                    deliveryIntent: '低声',
                    emotionalIntent: '警觉',
                    kind: 'dialogue',
                    language: 'zh-CN',
                    lineKey: 'line_1',
                    referencedStoryEventIds: [],
                    speakerCharacterId: characterId,
                    speechPresentationIntent: 'on_screen',
                    targetDurationMilliseconds: null,
                    text: '别开灯。',
                  },
                ],
                realizationSummary: '人物察觉异常。',
              },
            ],
            entryText: '',
            exitText: '',
            heading: '内景 门厅 夜',
            productionNotes: '',
            sceneContractId,
            summary: '人物谨慎进入。',
          },
        ],
        status: 'in_progress',
        summary: '第一场剧本候选',
        title: '测试剧本',
      }),
    );

    expect(result.coverage.sceneContractIds).toEqual([sceneContractId]);
    expect(result.script.scenes[0]).toMatchObject({ order: 0, sceneContractId });
    expect(result.script.scriptBeats[0]).toMatchObject({ beatContractId, order: 0 });
    expect(result.script.actionBlocks[0]?.order).toBe(0);
    expect(result.script.dialogueLines[0]).toMatchObject({
      isVoiceOver: false,
      order: 1,
      speakerCharacterId: characterId,
    });
  });

  it('canonicalizes a model interruption submitted as same-start into overlap timing', () => {
    const sceneContractId = '20000000-0000-4000-8000-000000000001';
    const beatContractId = '20000000-0000-4000-8000-000000000002';
    const characterId = '20000000-0000-4000-8000-000000000003';
    const dialogue = (lineKey: string, text: string) => ({
      communicatedPropositionIds: [],
      continuationOfLineKey: null,
      deliveryIntent: '争辩',
      emotionalIntent: '激动',
      kind: 'dialogue' as const,
      language: 'zh-CN',
      lineKey,
      referencedStoryEventIds: [],
      speakerCharacterId: characterId,
      speechPresentationIntent: 'on_screen' as const,
      targetDurationMilliseconds: 2_000,
      text,
    });
    const result = compileScreenplayModelOutput(
      screenplayModelOutputSchema.parse({
        interactions: [
          {
            anchorLineKey: 'dialogue_1',
            entrantLineKey: 'dialogue_2',
            interactionIntent: 'interruption',
            overlapIntent: { kind: 'qualitative', value: 'brief' },
            reason: '第二句打断第一句。',
            timingRelation: 'same_start',
          },
        ],
        language: 'zh-CN',
        nextScope: null,
        rationale: '保留模型的语义意图，由 Kernel 规范化结构字段。',
        scenes: [
          {
            beats: [
              {
                beatContractId,
                elements: [
                  dialogue('dialogue_1', '你听我说。'),
                  dialogue('dialogue_2', '我不听！'),
                ],
                realizationSummary: '争执升级。',
              },
            ],
            entryText: '',
            exitText: '',
            heading: '内景 客厅 日',
            productionNotes: '',
            sceneContractId,
            summary: '人物发生争执。',
          },
        ],
        status: 'complete',
        summary: '打断关系测试',
        title: '测试剧本',
      }),
    );

    expect(result.script.dialogueInteractions[0]?.timingRelation).toBe('overlap');
  });

  it('canonicalizes redundant scene and performance fields from a real model turn', () => {
    const result = compileScreenplayModelOutput(
      screenplayModelOutputSchema.parse({
        interactions: [],
        language: 'zh-CN',
        nextScope: 'null',
        rationale: '模型提供完整剧本，同时附带可安全归一化的冗余展示字段。',
        scenes: [
          {
            beats: [
              {
                beatContractId: '20000000-0000-4000-8000-000000000002',
                elements: [
                  {
                    audibility: 'audible',
                    characterIds: ['20000000-0000-4000-8000-000000000003'],
                    durationIntent: { kind: 'qualitative', value: 'medium' },
                    kind: 'performance',
                    note: '父亲沉默不语。',
                    performanceKind: 'pause',
                    targetDurationMilliseconds: 2_000,
                  },
                ],
                realizationSummary: '沉默拉长父子之间的距离。',
              },
            ],
            entryText: '儿子推门进屋。',
            exitText: '父亲仍然低着头。',
            heading: '内景 客厅 日',
            productionNotes: '竖屏近景。',
            sceneContractId: '20000000-0000-4000-8000-000000000001',
            summary: '父子开始对峙。',
            title: '多余的场景展示标题',
          },
        ],
        status: 'complete',
        summary: '真实模型冗余字段回归',
        title: '测试剧本',
      }),
    );

    expect(result.coverage.nextScope).toBeNull();
    expect(result.script.performanceBeats[0]?.durationIntent).toEqual({
      kind: 'milliseconds',
      maximum: 2_000,
      minimum: 2_000,
      preferred: 2_000,
    });
  });

  it('restores a complete screenplay tail emitted as a second scene', () => {
    const normalized = normalizeScreenplayModelOutput({
      interactions: [],
      language: 'zh-CN',
      nextScope: '',
      rationale: '真实模型把顶层收尾字段放进了 scenes 数组。',
      scenes: [
        {
          beats: [
            {
              beatContractId: '20000000-0000-4000-8000-000000000002',
              elements: [
                {
                  kind: 'action',
                  referencedStoryEventIds: [],
                  text: '儿子推门进屋。',
                },
              ],
              realizationSummary: '儿子发现异常。',
            },
          ],
          entryText: '门被推开。',
          exitText: '父子对视。',
          heading: '内景 客厅 日',
          productionNotes: '竖屏。',
          sceneContractId: '20000000-0000-4000-8000-000000000001',
          summary: '冲突开始。',
        },
        {
          status: 'complete',
          summary: '完整的一集剧本。',
          title: '房间出租',
        },
      ],
    });
    const parsed = screenplayModelOutputSchema.parse(normalized);

    expect(parsed).toMatchObject({
      nextScope: null,
      status: 'complete',
      summary: '完整的一集剧本。',
      title: '房间出租',
    });
    expect(parsed.scenes).toHaveLength(1);
  });
});
