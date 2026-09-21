import Ajv2020 from 'ajv/dist/2020';
import type { SceneShotAgentProposal } from '@narrativeos/contracts';
import { randomUUID } from 'node:crypto';
import {
  agentRuntimeExecuteRequestSchema,
  agentRuntimeExecuteResponseSchema,
} from '@narrativeos/contracts/internal';
import type { AgentRuntimeExecuteResponse } from '@narrativeos/contracts/internal';
import { describe, expect, it, vi } from 'vitest';
import {
  createShotReviewMaterial,
  createSceneShotQualityReviewer,
  createBatchShotReviewParameters,
  createShotReviewRepairIndexMap,
  executeReviewedShotProposal,
  findRepeatedPlaybackActionChecks,
  reviewSceneShotQuality,
  reviewCoversShotSequence,
  type SceneShotQualityReview,
} from './scene-shot-quality-review';
import type { SceneShotReferenceContext } from './scene-shot-model-output';

// Review consumes already compiled plans; compilation is tested in scene-shot-model-output.test.
const proposal = {
  shots: [
    {
      shotId: 'shot-a',
      performanceActions: ['海生回到桌边坐下'],
      continuityIntents: [{ dimension: 'spatial', exitState: '海生仍在门口' }],
    },
  ],
  sequence: [{ shotId: 'shot-a', targetDurationFrames: 240 }],
} as unknown as SceneShotAgentProposal;

const references = { currentShots: null, scriptElements: [], subjects: [], spatialAnchorIds: [] };

it('blocks a completed action repeated by the next playback shot', () => {
  const checks = findRepeatedPlaybackActionChecks([
    {
      shotIndex: 0,
      sourceActions: [{ scriptElementIndex: 0 }],
      plan: {
        performanceActions: ['姐姐走至卷帘门继续往下拉到底，弯腰抽出旧木板靠在墙边，走回柜台。'],
      },
    },
    {
      shotIndex: 1,
      sourceActions: [{ scriptElementIndex: 0 }],
      plan: { performanceActions: ['姐姐把卷帘门继续往下拉到底，弯腰抽出旧木板靠在墙边。'] },
    },
  ]);
  expect(checks).toEqual([
    expect.objectContaining({
      dimension: 'source_fidelity',
      verdict: 'blocking',
      reviewedShotIndices: [0, 1],
    }),
  ]);
  expect(checks[0]?.evidence[1]).toMatchObject({
    fieldPath: 'plan.performanceActions.0',
    purpose: 'repair_target',
    shotIndex: 1,
  });
});

it('allows adjacent shots that split one formal action into different phases', () => {
  expect(
    findRepeatedPlaybackActionChecks([
      {
        shotIndex: 0,
        sourceActions: [{ scriptElementIndex: 0 }],
        plan: { performanceActions: ['姐姐弯腰握住卷帘门底部的把手。'] },
      },
      {
        shotIndex: 1,
        sourceActions: [{ scriptElementIndex: 0 }],
        plan: { performanceActions: ['姐姐起身把卷帘门缓慢拉到一半。'] },
      },
    ]),
  ).toEqual([]);
});

function report(blocking = false): SceneShotQualityReview {
  return {
    checks: (
      ['source_fidelity', 'action_states', 'spatial_eyeline', 'props_looks', 'timing'] as const
    ).map((dimension) => ({
      dimension,
      verdict: blocking && dimension === 'action_states' ? 'blocking' : 'pass',
      ...(blocking && dimension === 'action_states' ? { resolutionStage: 'shots' as const } : {}),
      explanation:
        blocking && dimension === 'action_states'
          ? '已坐下但出口仍在门口。'
          : '未发现明确矛盾；时长为文字可行性判断。',
      evidence: [{ shotIndex: 0, quote: '海生回到桌边坐下' }],
      correction:
        blocking && dimension === 'action_states' ? '出口改为坐在桌边，同时保持摄影及剧情。' : '',
    })),
  };
}
function response(output: unknown): AgentRuntimeExecuteResponse {
  return agentRuntimeExecuteResponseSchema.parse({
    ok: true,
    operation: 'agent-runtime.execute',
    requestId: randomUUID(),
    result: { output, stopReason: 'completed' },
  });
}

function fieldResponse(
  prompt: string,
  review: SceneShotQualityReview,
): AgentRuntimeExecuteResponse {
  const material = JSON.parse(
    prompt.split('\n\n<narrativeos_output_validation_feedback>')[0]!,
  ).proposedSequence;
  return response({
    checks: review.checks.map((check) => ({
      ...check,
      evidence: check.evidence.map((evidence) => {
        const shot = material.find(
          (item: { shotIndex: number }) => item.shotIndex === evidence.shotIndex,
        );
        const findPath = (value: unknown, path = ''): string | undefined => {
          if (typeof value === 'string' && value.includes(evidence.quote)) return path;
          if (value === null || typeof value !== 'object') return undefined;
          for (const [key, child] of Object.entries(value)) {
            const found = findPath(child, path ? `${path}.${key}` : key);
            if (found !== undefined) return found;
          }
          return undefined;
        };
        return {
          shotIndex: evidence.shotIndex,
          fieldPath: findPath(shot) ?? 'unavailable.field',
          ...(check.verdict === 'pass' ? {} : { purpose: evidence.purpose ?? 'repair_target' }),
        };
      }),
    })),
  });
}

describe('Scene Shot semantic review', () => {
  it('exposes indexed repair targets in the output schema while allowing whole-list supporting evidence', () => {
    const validate = new Ajv2020({ strict: false }).compile(
      createBatchShotReviewParameters([
        {
          shotIndex: 0,
          evidenceFields: [
            'plan.sound.soundIntents',
            'plan.sound.soundIntents.0',
            'plan.eyelines',
            'plan.eyelines.0.targetSpatialAnchorId',
            'sourceActions',
          ],
        },
      ]),
    );
    const checks = report().checks.map(({ dimension }) => ({
      dimension,
      verdict: 'pass',
      explanation: '符合来源。',
    }));
    const candidate = (fieldPath: string, supportPath?: string) => ({
      checks: [
        {
          dimension: 'source_fidelity',
          verdict: 'blocking',
          resolutionStage: 'shots',
          explanation: '该声音发生时点不符。',
          correction: '仅修改错误的声音条目。',
          evidence: [
            { shotIndex: 0, fieldPath, purpose: 'repair_target' },
            ...(supportPath ? [{ shotIndex: 0, fieldPath: supportPath, purpose: 'support' }] : []),
          ],
        },
        ...checks.slice(1),
      ],
    });
    expect(validate(candidate('plan.sound.soundIntents'))).toBe(false);
    expect(validate(candidate('sourceActions'))).toBe(false);
    expect(validate(candidate('plan.sound.soundIntents.0', 'plan.sound.soundIntents'))).toBe(true);
    expect(validate(candidate('plan.eyelines'))).toBe(true);
    expect(validate(candidate('plan.eyelines.0.targetSpatialAnchorId'))).toBe(false);
    expect(
      validate(candidate('plan.eyelines', 'plan.eyelines.0.targetSpatialAnchorId')),
      JSON.stringify(validate.errors),
    ).toBe(true);
    const upstream = {
      checks: [
        {
          dimension: 'source_fidelity',
          verdict: 'blocking',
          resolutionStage: 'directing',
          explanation: '正式剧本与导演原则冲突。',
          correction: '修正上游导演原则。',
          evidence: [{ shotIndex: 0, fieldPath: 'sourceActions', purpose: 'support' }],
        },
        ...checks.slice(1),
      ],
    };
    expect(validate(upstream), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts verbose review reasoning and stores bounded canonical explanations', async () => {
    const verbose = report();
    verbose.checks = verbose.checks.map((check) => ({
      ...check,
      explanation: '逐项核对后未发现明确矛盾。'.repeat(100),
    }));
    const result = await reviewSceneShotQuality({
      sourcePrompt: '',
      proposal,
      references,
      execute: async (_system, prompt) => fieldResponse(prompt, verbose),
    });

    expect(result.kind).toBe('completed');
    if (result.kind !== 'completed') return;
    expect(result.value.checks).toHaveLength(5);
    expect(
      result.value.checks.every(
        (check) => check.explanation.length <= 800 && check.explanation.endsWith('…'),
      ),
    ).toBe(true);
  });

  it.each(['confirmed', 'unsupported', 'uncertain'] as const)(
    'independently verifies non-pass evidence (%s) and retains the original judgment',
    async (verdict) => {
      const original = report(true);
      original.checks[1]!.evidence = [
        { shotIndex: 0, quote: '海生仍在门口', purpose: 'repair_target' },
      ];
      const result = await reviewSceneShotQuality({
        sourcePrompt: '正式动作：海生回到桌边坐下。',
        proposal,
        references,
        verifyBlockingFindings: true,
        execute: async (_system, user) => {
          const input = JSON.parse(user);
          return input.allegations
            ? response({
                checks: [{ checkIndex: 1, verdict, evidence: '核对精确出口字段与动作原文。' }],
              })
            : fieldResponse(user, original);
        },
      });
      expect(result.kind).toBe('completed');
      if (result.kind !== 'completed') return;
      expect(result.value.checks[1]!.verdict).toBe(verdict === 'unsupported' ? 'pass' : 'blocking');
      expect(result.value.verificationReceipts?.[0]?.originalChecks[1]).toMatchObject({
        verdict: 'blocking',
        evidence: [expect.objectContaining({ quote: '海生仍在门口' })],
      });
    },
  );

  it('does not adopt or cache a pass when evidence verification is canceled', async () => {
    let active = true;
    const original = report(true);
    const review = createSceneShotQualityReviewer({
      sourcePrompt: '正式动作。',
      references,
      verifyBlockingFindings: true,
      isActive: async () => active,
      execute: async (_system, user) => {
        const input = JSON.parse(user);
        if (!input.allegations) return fieldResponse(user, original);
        active = false;
        return response({
          checks: [{ checkIndex: 1, verdict: 'unsupported', evidence: '候选符合来源。' }],
        });
      },
    });
    expect(await review(proposal)).toEqual({ kind: 'aborted' });
  });

  it.each(['entry', 'exit'] as const)(
    'asks for corrected evidence instead of accepting an identical adjacent %s state as a mismatch',
    async (side) => {
      const plans = {
        shots: [0, 1].map((index) => ({
          shotId: `boundary-${index}`,
          performanceActions: ['小林递出钳子'],
          continuityIntents: [
            { dimension: 'action', entryState: '小林递着钳子', exitState: '小林递着钳子' },
          ],
        })),
        sequence: [0, 1].map((index) => ({
          shotId: `boundary-${index}`,
          targetDurationFrames: 48,
        })),
      } as unknown as SceneShotAgentProposal;
      const bad = {
        checks: report().checks.map(({ dimension, explanation }) => ({
          dimension,
          explanation,
          verdict: dimension === 'action_states' ? 'blocking' : 'pass',
          ...(dimension === 'action_states'
            ? {
                correction: '入口应与前镜出口一致。',
                evidence: [
                  {
                    shotIndex: side === 'entry' ? 1 : 0,
                    fieldPath: `plan.continuityIntents.action.${side === 'entry' ? 'entryState' : 'exitState'}`,
                    purpose: 'repair_target',
                  },
                  {
                    shotIndex: side === 'entry' ? 0 : 1,
                    fieldPath: `plan.continuityIntents.action.${side === 'entry' ? 'exitState' : 'entryState'}`,
                    purpose: 'support',
                  },
                ],
              }
            : {}),
        })),
      };
      const execute = vi.fn(async (_system: string, prompt: string) => {
        if (execute.mock.calls.length === 1) return response(bad);
        expect(prompt).toContain('already exactly equal');
        return response({
          checks: report().checks.map(({ dimension, explanation }) => ({
            dimension,
            explanation,
            verdict: 'pass',
          })),
        });
      });
      const result = await reviewSceneShotQuality({
        proposal: plans,
        references,
        sourcePrompt: '',
        execute,
      });
      expect(execute).toHaveBeenCalledTimes(2);
      expect(result.kind).toBe('completed');
      if (result.kind === 'completed')
        expect(result.value.checks.every((check) => check.verdict === 'pass')).toBe(true);

      const unequal = structuredClone(plans);
      unequal.shots[1]!.continuityIntents[0]!.entryState = '小林还没有递钳子';
      const mismatch = await reviewSceneShotQuality({
        proposal: unequal,
        references,
        sourcePrompt: '',
        execute: async () => response(bad),
      });
      expect(mismatch.kind).toBe('completed');
      if (mismatch.kind === 'completed')
        expect(mismatch.value.checks.some((check) => check.verdict === 'blocking')).toBe(true);

      const withActionEvidence = structuredClone(bad);
      withActionEvidence.checks[1]!.evidence!.push({
        shotIndex: 1,
        fieldPath: 'plan.performanceActions.0',
        purpose: 'support',
      });
      const actionConflict = await reviewSceneShotQuality({
        proposal: plans,
        references,
        sourcePrompt: '',
        execute: async () => response(withActionEvidence),
      });
      expect(actionConflict.kind).toBe('completed');
      if (actionConflict.kind === 'completed')
        expect(actionConflict.value.checks.some((check) => check.verdict === 'blocking')).toBe(
          true,
        );
    },
  );

  it('requires precise repair targets and preserves supporting evidence without edit authority', async () => {
    const output = {
      checks: report().checks.map(({ dimension, explanation }) => ({
        dimension,
        explanation,
        verdict: 'pass' as string,
        ...(dimension === 'source_fidelity'
          ? {
              verdict: 'blocking',
              correction: '只修改错误动作，保留正确状态。',
              evidence: [
                { shotIndex: 0, fieldPath: 'plan.performanceActions.0', purpose: 'repair_target' },
                {
                  shotIndex: 0,
                  fieldPath: 'plan.continuityIntents.spatial.exitState',
                  purpose: 'support',
                },
              ],
            }
          : {}),
      })),
    };
    const validate = new Ajv2020({ strict: false }).compile(
      createBatchShotReviewParameters([
        {
          shotIndex: 0,
          evidenceFields: [
            'plan.performanceActions.0',
            'plan.performanceActions',
            'plan.continuityIntents.spatial.exitState',
            'sourceActions',
          ],
        },
      ]),
    );
    expect(validate(output), JSON.stringify(validate.errors)).toBe(true);
    const result = await reviewSceneShotQuality({
      proposal,
      references,
      sourcePrompt: '',
      execute: async () => response(output),
    });
    expect(result.kind).toBe('completed');
    if (result.kind === 'completed') {
      expect(result.value.checks[0]!.evidence.map((item) => item.purpose)).toEqual([
        'repair_target',
        'support',
      ]);
      expect(result.value.checks[0]!.evidence[1]!.quote).toBe('海生仍在门口');
    }
    for (const change of ['missing', 'all-support', 'whole-list', 'formal-source'] as const) {
      const invalid = structuredClone(output);
      const evidence = invalid.checks[0]!.evidence!;
      if (change === 'missing') Reflect.deleteProperty(evidence[0]!, 'purpose');
      if (change === 'all-support') evidence[0]!.purpose = 'support';
      if (change === 'whole-list') evidence[0]!.fieldPath = 'plan.performanceActions';
      if (change === 'formal-source') evidence[0]!.fieldPath = 'sourceActions';
      expect(validate(invalid), change).toBe(false);
      expect(
        (
          await reviewSceneShotQuality({
            proposal,
            references,
            sourcePrompt: '',
            execute: async () => response(invalid),
          })
        ).kind,
        change,
      ).toBe('failed');
    }
  });

  it('binds formal action text to each reviewed shot without importing neighbor actions', async () => {
    const referenced = structuredClone(proposal);
    Object.assign(referenced.shots[0]!, { anchors: { scriptActionBlockIds: ['action-a'] } });
    const sourcePrompt =
      '<scene_context>' +
      JSON.stringify({
        staging: {
          movements: [
            {
              scriptElementIndex: 0,
              sourceAction: { index: 0, kind: 'action', text: '海生回到桌边坐下。' },
              description: '右肩湿痕，右手持钥匙，回桌坐下。',
              subjectIndex: 0,
            },
            { scriptElementIndex: 1, description: '下一镜放下钥匙。', subjectIndex: 0 },
            {
              scriptElementIndex: null,
              description: '场景未绑定动作的其他调度。',
              subjectIndex: 0,
            },
          ],
        },
        scene: {
          scriptElements: [
            { index: 0, kind: 'action', text: '海生回到桌边坐下。' },
            { index: 1, kind: 'action', text: '下一镜才把钥匙放上桌。' },
          ],
        },
        currentShots: null,
      }) +
      '</scene_context>只核对本镜实际动作。';
    const refs = {
      ...references,
      scriptElements: [
        { elementId: 'action-a', kind: 'action' as const, scriptBeatId: 'beat-a' },
        { elementId: 'action-b', kind: 'action' as const, scriptBeatId: 'beat-b' },
      ],
    };
    const execute = vi.fn(async (_system: string, user: string) => {
      const shot = JSON.parse(user).proposedSequence[0];
      expect(shot.reviewRole).toBe('target');
      expect(shot.sourceStagingMovements).toEqual([
        { scriptElementIndex: 0, description: '右肩湿痕，右手持钥匙，回桌坐下。', subjectIndex: 0 },
      ]);
      expect(JSON.parse(user).sourceAndRequest.context.staging.movements).toEqual([
        {
          scriptElementIndex: null,
          description: '场景未绑定动作的其他调度。',
          subjectIndex: 0,
        },
      ]);
      expect(JSON.parse(user).sourceAndRequest.context.currentShots).toBeNull();
      expect(_system).toContain('版本引用只证明绑定关系');
      expect(_system).toContain('同一正式动作块可以按原顺序拆给连续多镜');
      expect(shot.sourceActions).toEqual([{ scriptElementIndex: 0, text: '海生回到桌边坐下。' }]);
      return response({
        checks: report().checks.map((check) => ({
          ...check,
          evidence: [{ shotIndex: 0, fieldPath: 'sourceActions' }],
        })),
      });
    });
    const result = await reviewSceneShotQuality({
      proposal: referenced,
      references: refs,
      sourcePrompt,
      execute,
    });
    expect(result.kind).toBe('completed');
    if (result.kind === 'completed')
      expect(result.value.checks[0]!.evidence[0]!.quote).toBe(
        '[{"scriptElementIndex":0,"text":"海生回到桌边坐下。"}]',
      );
    await expect(
      reviewSceneShotQuality({
        proposal: referenced,
        references: { ...refs, scriptElements: [] },
        sourcePrompt,
        execute,
      }),
    ).rejects.toThrow('source action cannot be resolved');
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('resolves complete scalar lists and individual items to exact evidence without truncation', async () => {
    const referenced = structuredClone(proposal);
    Object.assign(referenced.shots[0]!, {
      anchors: {
        scriptDialogueLineIds: ['line-a'],
        scriptActionBlockIds: ['action-a', 'action-b'],
      },
      performanceActions: ['海生回到桌边坐下', '他把钥匙放在桌上'],
      notes: Array.from({ length: 9 }, () => '甲'.repeat(1000)),
      largeObjectList: [{ note: '乙'.repeat(8001) }],
    });
    const selected = [
      'plan.anchors.scriptDialogueLineIds',
      'plan.anchors.scriptActionBlockIds',
      'plan.performanceActions',
      'plan.performanceActions.1',
    ];
    const result = await reviewSceneShotQuality({
      proposal: referenced,
      references,
      sourcePrompt: '海生坐下后把钥匙放在桌上。',
      execute: async (_system, _user, parameters) => {
        const schema = JSON.stringify(parameters);
        for (const path of selected) expect(schema).toContain(JSON.stringify(path));
        expect(schema).not.toContain('"plan.notes"');
        expect(schema).toContain('"plan.notes.0"');
        expect(schema).not.toContain('"plan.largeObjectList"');
        expect(schema).toContain('"plan.largeObjectList.0.note"');
        return response({
          checks: report().checks.map((check) => ({
            ...check,
            evidence: selected.map((fieldPath) => ({ shotIndex: 0, fieldPath })),
          })),
        });
      },
    });
    expect(result.kind).toBe('completed');
    if (result.kind === 'completed')
      expect(result.value.checks[0]!.evidence.map((evidence) => evidence.quote)).toEqual([
        '["line-a"]',
        '["action-a","action-b"]',
        '["海生回到桌边坐下","他把钥匙放在桌上"]',
        '他把钥匙放在桌上',
      ]);
  });

  it('allows references that encode shot scale and eyeline facts, including explicit null targets', async () => {
    const referenced = structuredClone(proposal);
    Object.assign(referenced.shots[0]!, {
      camera: { scaleConceptId: 'nos.cinema.camera.shot_scale.close_up' },
      eyelines: [{ targetStoryEntityId: 'haisheng', targetSpatialAnchorId: null }],
      sound: { dialogueLineIds: [] },
    });
    const selected = [
      'plan.camera.scaleConceptId',
      'plan.eyelines',
      'plan.eyelines.0.targetStoryEntityId',
      'plan.eyelines.0.targetSpatialAnchorId',
      'plan.sound.dialogueLineIds',
      'dialogueTimingEvidence.spokenCharacterCount',
    ];
    const result = await reviewSceneShotQuality({
      proposal: referenced,
      references,
      sourcePrompt: '清禾看向海生，特写。',
      execute: async (_system, user, parameters) => {
        const shot = JSON.parse(user).proposedSequence[0];
        for (const path of selected) {
          expect(shot.evidenceFields).toBeUndefined();
          expect(JSON.stringify(parameters)).toContain(path);
        }
        return response({
          checks: report().checks.map((check) => ({
            ...check,
            evidence: selected.map((fieldPath) => ({ shotIndex: 0, fieldPath })),
          })),
        });
      },
    });
    expect(result.kind).toBe('completed');
    if (result.kind === 'completed')
      expect(result.value.checks[0]!.evidence.map((evidence) => evidence.quote)).toEqual([
        'nos.cinema.camera.shot_scale.close_up',
        '[{"targetStoryEntityId":"haisheng","targetSpatialAnchorId":null}]',
        'haisheng',
        'null',
        '[]',
        '0',
      ]);
  });

  it('maps final review indices to original revision indices and local split children', () => {
    const currentShots = ['a', 'b', 'c'].map((id) => ({
      plan: { shotId: id },
    })) as unknown as NonNullable<SceneShotReferenceContext['currentShots']>;
    const draft = {
      shots: [{ shotId: 'c' }],
      sequence: [{ shotId: 'c' }, { shotId: 'a' }, { shotId: 'b' }],
    } as unknown as SceneShotAgentProposal;
    expect(createShotReviewRepairIndexMap(draft, { currentShots })).toEqual([
      { reviewShotIndex: 0, currentShotIndex: 2, fullOrSplitShotIndex: null },
      { reviewShotIndex: 1, currentShotIndex: 0, fullOrSplitShotIndex: null },
      { reviewShotIndex: 2, currentShotIndex: 1, fullOrSplitShotIndex: null },
    ]);
    draft.shots = [{ shotId: 'b-first' }, { shotId: 'b-second' }] as typeof draft.shots;
    draft.sequence = [
      { shotId: 'a' },
      { shotId: 'b-first' },
      { shotId: 'b-second' },
      { shotId: 'c' },
    ] as typeof draft.sequence;
    expect(createShotReviewRepairIndexMap(draft, { currentShots })).toEqual([
      { reviewShotIndex: 0, currentShotIndex: 0, fullOrSplitShotIndex: null },
      { reviewShotIndex: 1, currentShotIndex: null, fullOrSplitShotIndex: 0 },
      { reviewShotIndex: 2, currentShotIndex: null, fullOrSplitShotIndex: 1 },
      { reviewShotIndex: 3, currentShotIndex: 2, fullOrSplitShotIndex: null },
    ]);
    expect(createShotReviewRepairIndexMap(proposal, { currentShots: null })).toEqual([
      { reviewShotIndex: 0, currentShotIndex: null, fullOrSplitShotIndex: 0 },
    ]);
  });

  it.each(['blocking', 'uncertain'] as const)(
    'rejects %s findings supported only by a neighboring shot, retaining cross-cut evidence',
    async (verdict) => {
      const plans = Array.from({ length: 4 }, (_, index) => ({
        ...proposal.shots[0]!,
        shotId: `shot-${index}`,
        performanceActions: [`镜${index}` + '动作'.repeat(3500)],
      }));
      const options = {
        proposal: {
          ...proposal,
          shots: plans,
          sequence: plans.map((plan) => ({ ...proposal.sequence[0]!, shotId: plan.shotId })),
        },
        references,
        sourcePrompt: '正式正文'.repeat(6500),
      };
      const rejected = await reviewSceneShotQuality({
        ...options,
        execute: async (_system, user) => {
          const batch = JSON.parse(user.split('\n\n<narrativeos_output_validation_feedback>')[0]!);
          const neighbor = batch.proposedSequence.find(
            (shot: { shotIndex: number }) => !batch.reviewShotIndices.includes(shot.shotIndex),
          );
          expect(neighbor).toBeDefined();
          return fieldResponse(user, {
            checks: report().checks.map((check) => ({
              ...check,
              verdict,
              correction: '修正相邻镜头内部状态。',
              evidence: [
                { shotIndex: neighbor.shotIndex, quote: neighbor.plan.performanceActions[0] },
              ],
            })),
          });
        },
      });
      expect(rejected).toMatchObject({ kind: 'failed', errorCode: 'SHOT_REVIEW_EVIDENCE_INVALID' });
      const accepted = await reviewSceneShotQuality({
        ...options,
        execute: async (_system, user) => {
          const batch = JSON.parse(user);
          return fieldResponse(user, {
            checks: report().checks.map((check) => ({
              ...check,
              verdict,
              correction: '修正本镜出口与相邻镜入口的衔接矛盾。',
              evidence: batch.proposedSequence.map(
                (shot: { shotIndex: number; plan: { performanceActions: string[] } }) => ({
                  shotIndex: shot.shotIndex,
                  quote: shot.plan.performanceActions[0]!,
                }),
              ),
            })),
          });
        },
      });
      expect(accepted.kind).toBe('completed');
      if (accepted.kind === 'completed') {
        expect(reviewCoversShotSequence(accepted.value, 4)).toBe(true);
        expect(accepted.value.checks.every((check) => check.verdict === verdict)).toBe(true);
      }
    },
  );

  it('resolves numeric and text evidence from host-owned field paths without quoting JSON', async () => {
    const result = await reviewSceneShotQuality({
      proposal,
      references,
      sourcePrompt: '正式剧情',
      execute: async (_system, user, parameters) => {
        const shot = JSON.parse(user).proposedSequence[0];
        expect(JSON.stringify(parameters)).not.toContain('quote');
        expect(shot.targetDurationFrames).toBe(240);
        return response({
          checks: report().checks.map((check) => ({
            ...check,
            evidence: [{ shotIndex: 0, fieldPath: 'targetDurationFrames' }],
          })),
        });
      },
    });
    expect(result).toMatchObject({
      kind: 'completed',
      value: {
        checks: [
          { evidence: [{ shotIndex: 0, fieldPath: 'targetDurationFrames', quote: '240' }] },
          ...Array.from({ length: 4 }, () => expect.anything()),
        ],
      },
    });
  });

  it.each([20, 600])(
    'removes only reproducible continuity annotations, preserving custom notes and exact states (%i chars)',
    async (length) => {
      const entryState = '入'.repeat(length),
        exitState = '出'.repeat(length);
      const full = `AI 场景连续性 spatial：${entryState} → ${exitState}`;
      const generated = full.length <= 500 ? full : `${full.slice(0, 499)}…`;
      const state = {
        dimension: 'spatial' as const,
        entryState,
        exitState,
        transition: 'maintain' as const,
        note: generated,
      };
      const draft = { ...proposal, shots: [{ ...proposal.shots[0]!, continuityIntents: [state] }] };
      const original = structuredClone(draft);
      const source = {
        currentShotSourceStatus: 'stale',
        shotScales: [
          {
            conceptId: 'nos.cinema.camera.shot_scale.medium',
            definition: '双人中景可交代位置距离',
          },
          { conceptId: 'nos.cinema.camera.shot_scale.close_up', definition: '特写强调局部细节' },
        ],
        historicalShotDesigns: [{ shotNumber: 1, camera: '原摄影仅作参考' }],
        scene: { scriptElements: [] },
      };
      const instruction = '保留已要求的摄影关系，以当前剧本为准。';
      for (const note of [generated, `${generated} 自定义导演注释`, '同一镜保持动作过程']) {
        draft.shots[0]!.continuityIntents[0]!.note = note;
        await reviewSceneShotQuality({
          proposal: draft,
          references,
          sourcePrompt: `<scene_context>${JSON.stringify(source)}</scene_context>${instruction}`,
          execute: async (_system, user, parameters) => {
            const batch = JSON.parse(user);
            const projected = batch.proposedSequence[0].plan.continuityIntents.spatial;
            expect(projected.entryState).toBe(entryState);
            expect(projected.exitState).toBe(exitState);
            expect(projected.transition).toBe('maintain');
            expect(projected.note).toBe(note === generated ? undefined : note);
            expect(JSON.stringify(parameters).includes('plan.continuityIntents.spatial.note')).toBe(
              note !== generated,
            );
            expect(batch.sourceAndRequest).toEqual({ context: source, instruction });
            expect(batch.proposedSequence[0].plan.performanceActions).toEqual(
              original.shots[0]!.performanceActions,
            );
            return response({
              checks: report().checks.map(({ dimension, explanation }) => ({
                dimension,
                verdict: 'pass',
                explanation,
              })),
            });
          },
        });
        expect(draft.shots[0]!.continuityIntents[0]!.note).toBe(note);
      }
    },
  );

  it('addresses continuity evidence by dimension across differently ordered shot arrays', async () => {
    const spatial = {
      dimension: 'spatial',
      entryState: '门口',
      exitState: '桌边',
      note: '空间',
      transition: 'maintain',
    } as const;
    const look = {
      dimension: 'look',
      entryState: '连衣裙',
      exitState: '连衣裙/衬衫',
      note: '装造',
      transition: 'maintain',
    } as const;
    const plans = [
      { ...proposal.shots[0]!, continuityIntents: [spatial, look] },
      { ...proposal.shots[0]!, shotId: 'shot-b', continuityIntents: [look, spatial] },
    ];
    const original = {
      ...proposal,
      shots: plans,
      sequence: plans.map((plan) => ({ ...proposal.sequence[0]!, shotId: plan.shotId })),
    };
    const before = structuredClone(original);
    const path = 'plan.continuityIntents.look.exitState';
    const result = await reviewSceneShotQuality({
      proposal: original,
      references,
      sourcePrompt: '统一连衣裙，不改摄影。',
      execute: async (_system, user, parameters) => {
        const batch = JSON.parse(user);
        for (const shot of batch.proposedSequence) {
          expect(shot.plan.continuityIntents).toEqual({ spatial, look });
        }
        expect(JSON.stringify(parameters)).toContain(path);
        expect(JSON.stringify(parameters)).not.toContain('continuityIntents.0.');
        return response({
          checks: report().checks.map((check) => ({
            ...check,
            verdict: check.dimension === 'props_looks' ? 'blocking' : 'pass',
            correction: check.dimension === 'props_looks' ? '出口装造去掉二选一。' : '',
            evidence: [0, 1].map((shotIndex) => ({
              shotIndex,
              fieldPath: path,
              purpose: 'repair_target',
            })),
          })),
        });
      },
    });
    expect(result).toMatchObject({
      kind: 'completed',
      value: {
        checks: expect.arrayContaining([
          expect.objectContaining({
            dimension: 'props_looks',
            verdict: 'blocking',
            evidence: [
              { shotIndex: 0, fieldPath: path, quote: look.exitState, purpose: 'repair_target' },
              { shotIndex: 1, fieldPath: path, quote: look.exitState, purpose: 'repair_target' },
            ],
          }),
        ]),
      },
    });
    expect(original).toEqual(before);
  });

  it('omits repeated provenance while keeping complete candidate facts and the formal source', async () => {
    const large = structuredClone(proposal);
    Object.assign(large.shots[0]!, {
      upstream: { creativeSource: '版本图'.repeat(25000) },
      impactAssessment: { previous: '旧校验'.repeat(15000) },
    });
    const result = await reviewSceneShotQuality({
      proposal: large,
      references,
      sourcePrompt: '正式动作、对白及修改约束。',
      execute: async (_system, user) => {
        const material = JSON.parse(user);
        expect(user.length).toBeLessThan(55000);
        expect(material.proposedSequence[0].plan.upstream).toBeUndefined();
        expect(material.proposedSequence[0].plan.impactAssessment).toBeUndefined();
        expect(material.proposedSequence[0].plan.performanceActions).toEqual(
          proposal.shots[0]!.performanceActions,
        );
        expect(material.proposedSequence[0].plan.continuityIntents).toEqual({
          spatial: proposal.shots[0]!.continuityIntents[0],
        });
        expect(material.sourceAndRequest).toBe('正式动作、对白及修改约束。');
        return fieldResponse(user, report());
      },
    });
    expect(result.kind).toBe('completed');
    expect(large.shots[0]!.upstream).toBeDefined();
  });

  it('provides the full bound spoken line and deterministic reading evidence instead of reviewer-guessed word counts', async () => {
    const line = '五点四十了。现在走还来得及，石路六点涨潮，我们二十分钟能到渡口。';
    const spoken = structuredClone(proposal);
    spoken.shots[0]!.sound = {
      dialogueLineIds: ['formal-dialogue'],
    } as (typeof spoken.shots)[number]['sound'];
    let prompt = '';
    await reviewSceneShotQuality({
      proposal: spoken,
      references: {
        ...references,
        scriptElements: [{ elementId: 'formal-dialogue', kind: 'dialogue', scriptBeatId: 'beat' }],
      },
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          scene: { scriptElements: [{ index: 0, kind: 'dialogue', text: line }] },
        }) +
        '</scene_context>\n<creator_request>保持完整对白</creator_request>',
      execute: async (_system, user) => {
        prompt = user;
        return fieldResponse(user, report());
      },
    });
    expect(JSON.parse(prompt).proposedSequence[0]).toMatchObject({
      spokenDialogue: [{ scriptElementIndex: 0, text: line }],
      dialogueTimingEvidence: {
        spokenCharacterCount: 28,
        dialogueSecondsMin: 5,
        dialogueSecondsMax: 10,
        untimedActionCount: 0,
      },
    });
  });

  it('requires every shot to be covered by all five dimensions before persistence', () => {
    expect(reviewCoversShotSequence(report(), 1)).toBe(false);
    const complete = {
      checks: report().checks.map((check) => ({ ...check, reviewedShotIndices: [0, 1] })),
    };
    expect(reviewCoversShotSequence(complete, 2)).toBe(true);
    expect(reviewCoversShotSequence(complete, 3)).toBe(false);
    expect(reviewCoversShotSequence({ checks: complete.checks.slice(1) }, 2)).toBe(false);
  });

  it('fits large real-shaped review input through the runtime contract without dropping a shot or neighbor', async () => {
    const large = {
      ...proposal,
      shots: Array.from({ length: 8 }, (_, i) => ({
        ...proposal.shots[0]!,
        shotId: `shot-${i}`,
        performanceActions: Array.from({ length: 30 }, () => `镜${i}动作` + '行'.repeat(395)),
      })),
      sequence: Array.from({ length: 8 }, (_, i) => ({
        ...proposal.sequence[0]!,
        shotId: `shot-${i}`,
      })),
    };
    const batches: {
      reviewShotIndices: number[];
      proposedSequence: { shotIndex: number; plan: (typeof large.shots)[number] }[];
    }[] = [];
    const result = await reviewSceneShotQuality({
      proposal: large,
      references,
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          scene: { text: '正式剧情'.repeat(1000) },
          currentBoundaries: ['旧状态'.repeat(10000)],
          subjects: [{ name: '海生' }],
        }) +
        '</scene_context>\n<creator_request>保留人物行动，修正矛盾。</creator_request>',
      execute: async (systemPrompt, userPrompt, parameters) => {
        agentRuntimeExecuteRequestSchema.parse({
          operation: 'agent-runtime.execute',
          requestId: randomUUID(),
          payload: {
            runId: randomUUID(),
            model: {
              baseUrl: 'http://127.0.0.1:11434/v1',
              id: 'test',
              providerId: 'loopback_openai',
              authentication: { kind: 'none' },
            },
            systemPrompt,
            userPrompt,
            outputTool: {
              name: 'submit_scene_shot_quality_review',
              label: '审读',
              description: '审读完整分段',
              parameters,
            },
          },
        });
        expect(userPrompt.length).toBeLessThanOrEqual(55000);
        const batch = JSON.parse(userPrompt);
        expect(batch.reviewShotIndices.length).toBeLessThanOrEqual(2);
        batches.push(batch);
        const start = batch.reviewShotIndices[0];
        const quoted = batch.proposedSequence.find(
          (shot: { shotIndex: number }) => shot.shotIndex === start,
        ).plan.performanceActions[0];
        return fieldResponse(userPrompt, {
          checks: report().checks.map((check) => ({
            ...check,
            evidence: [{ shotIndex: start, quote: quoted }],
          })),
        });
      },
    });
    expect(result.kind).toBe('completed');
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flatMap((batch) => batch.reviewShotIndices)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const batch of batches) {
      const first = batch.reviewShotIndices[0]!;
      const last = batch.reviewShotIndices.at(-1)!;
      if (first > 0)
        expect(batch.proposedSequence.some((shot) => shot.shotIndex === first - 1)).toBe(true);
      if (last < 7)
        expect(batch.proposedSequence.some((shot) => shot.shotIndex === last + 1)).toBe(true);
    }
    if (result.kind === 'completed')
      expect(result.value.checks.flatMap((check) => check.reviewedShotIndices ?? [])).toContain(7);
  });

  it.each([false, true])(
    'projects exact formal sources for visible shots and retains unknown provenance (%s)',
    async (unknown) => {
      const plan = {
        ...proposal.shots[0]!,
        anchors: {
          coverageUnitIds: [],
          scriptBeatIds: [],
          scriptActionBlockIds: unknown ? [] : ['action-0'],
          scriptDialogueLineIds: [],
        },
      };
      const elements = Array.from({ length: 20 }, (_, index) => ({
        index,
        kind: 'action',
        text: `原文${index}` + '完整动作'.repeat(unknown ? 5 : 900),
      }));
      const movements = elements.map((element) => ({
        scriptElementIndex: element.index,
        action: `走位${element.index}`,
      }));
      const globalMovement = { scriptElementIndex: null, action: '全场轴线约束' };
      let calls = 0;
      const result = await reviewSceneShotQuality({
        proposal: { ...proposal, shots: [plan] },
        references: {
          ...references,
          currentShots: [{ plan }] as unknown as SceneShotReferenceContext['currentShots'],
          scriptElements: [{ elementId: 'action-0', kind: 'action', scriptBeatId: 'beat' }],
        },
        sourcePrompt:
          '<scene_context>' +
          JSON.stringify({
            scene: {
              scriptElements: elements,
              beats: [{ index: 0, summary: elements[0]!.text }],
              entryText: '全场起点',
              exitText: '全场终点',
            },
            staging: { movements: [...movements, globalMovement], participants: ['全部角色'] },
            currentShots: [{ index: 0, purpose: '保留原镜头' }],
          }) +
          '</scene_context>只改构图',
        execute: async (_system, user) => {
          calls++;
          const batch = JSON.parse(user);
          expect(user.length).toBeLessThanOrEqual(55000);
          expect(batch.sourceAndRequest.context.scene.scriptElements).toEqual(
            unknown ? elements : [elements[0]],
          );
          expect(batch.sourceAndRequest.context.staging.movements).toEqual(
            unknown ? [...movements, globalMovement] : [globalMovement],
          );
          if (!unknown)
            expect(batch.proposedSequence[0].sourceStagingMovements).toEqual([movements[0]]);
          expect(batch.sourceAndRequest.context.scene.exitText).toBe('全场终点');
          expect(batch.sourceAndRequest.context.scene.beats).toEqual(
            unknown ? [{ index: 0, summary: elements[0]!.text }] : undefined,
          );
          expect(batch.sourceAndRequest.context.staging.participants).toEqual(['全部角色']);
          return fieldResponse(user, report());
        },
      });
      expect(result.kind).toBe('completed');
      expect(calls).toBeGreaterThan(0);
    },
  );

  it('loads only matching baseline shots per batch, resolving original identities across reorder', async () => {
    const plans = Array.from({ length: 8 }, (_, index) => ({
      ...proposal.shots[0]!,
      shotId: `shot-${index}`,
      performanceActions: [`镜${index}` + '动作'.repeat(900)],
    }));
    const reordered = {
      ...proposal,
      shots: plans,
      sequence: [...plans]
        .reverse()
        .map((plan) => ({ ...proposal.sequence[0]!, shotId: plan.shotId })),
    };
    const result = await reviewSceneShotQuality({
      proposal: reordered,
      references: {
        ...references,
        currentShots: plans.map((plan) => ({
          plan,
        })) as unknown as SceneShotReferenceContext['currentShots'],
      },
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          scene: { text: '正式正文' },
          currentShots: plans.map((plan, index) => ({
            index,
            purpose: `原镜${index}` + '原文'.repeat(2700),
          })),
        }) +
        '</scene_context>保留原有摄影',
      execute: async (_system, user) => {
        const batch = JSON.parse(user);
        expect(user.length).toBeLessThanOrEqual(55000);
        expect(batch.sourceAndRequest.context.scene.text).toBe('正式正文');
        expect(
          batch.sourceAndRequest.context.currentShots
            .map((shot: { index: number }) => shot.index)
            .sort(),
        ).toEqual(
          batch.proposedSequence.map((shot: { shotIndex: number }) => 7 - shot.shotIndex).sort(),
        );
        const shot = batch.proposedSequence.find(
          (shot: { shotIndex: number }) => shot.shotIndex === batch.reviewShotIndices[0],
        );
        return fieldResponse(user, {
          checks: report().checks.map((check) => ({
            ...check,
            evidence: [{ shotIndex: shot.shotIndex, quote: shot.plan.performanceActions[0] }],
          })),
        });
      },
    });
    expect(result.kind).toBe('completed');
    if (result.kind === 'completed') expect(reviewCoversShotSequence(result.value, 8)).toBe(true);
  });

  it.each([false, true])(
    'selects regenerated baseline shots by formal source and retains uncertain provenance (%s)',
    async (unknownSource) => {
      const plans = Array.from({ length: 4 }, (_, index) => ({
        ...proposal.shots[0]!,
        shotId: `new-shot-${index}`,
        anchors: { scriptActionBlockIds: [`action-${index}`], scriptDialogueLineIds: [] },
      })) as unknown as SceneShotAgentProposal['shots'];
      const rebuilt = {
        ...proposal,
        shots: plans,
        sequence: plans.map((plan) => ({ ...proposal.sequence[0]!, shotId: plan.shotId })),
      };
      const baseline = plans.map((_, index) => ({
        index,
        scriptElementIndices: [index],
        purpose: `原镜${index}`,
        camera: { lensIntent: '保留原有摄影依据' },
      }));
      if (unknownSource)
        baseline.push({
          index: 99,
          scriptElementIndices: [-1],
          purpose: '旧来源无法确定',
          camera: { lensIntent: '不能静默删去' },
        });
      const context = {
        currentShots: baseline,
        scene: {
          scriptElements: plans.map((_, index) => ({
            index,
            kind: 'action',
            text: `正式动作${index}`,
          })),
        },
      };
      const before = structuredClone(context);
      const seen: number[][] = [];
      const result = await reviewSceneShotQuality({
        proposal: rebuilt,
        references: {
          ...references,
          scriptElements: plans.map((_, index) => ({
            elementId: `action-${index}`,
            kind: 'action' as const,
            scriptBeatId: `beat-${index}`,
          })),
        },
        sourcePrompt:
          '<scene_context>' +
          JSON.stringify(context) +
          '</scene_context>完整重建，但保留导演与剧情。',
        execute: async (_system, user) => {
          const batch = JSON.parse(user);
          const visible = batch.proposedSequence.map(
            (shot: { shotIndex: number }) => shot.shotIndex,
          );
          expect(batch.sourceAndRequest.context.currentShots).toEqual(
            baseline.filter((shot) => visible.includes(shot.index) || shot.index === 99),
          );
          expect(batch.sourceAndRequest.context.scene).toEqual({
            ...context.scene,
            scriptElements: context.scene.scriptElements.filter((element) =>
              visible.includes(element.index),
            ),
          });
          expect(batch.sourceAndRequest.instruction).toContain('保留导演与剧情');
          seen.push(batch.reviewShotIndices);
          return response({ checks: report().checks.map((check) => ({ ...check, evidence: [] })) });
        },
      });
      expect(result.kind).toBe('completed');
      expect(seen).toEqual([
        [0, 1],
        [2, 3],
      ]);
      expect(context).toEqual(before);
    },
  );

  it('refuses an indivisible oversized review without truncation or starting any model call', async () => {
    const execute = vi.fn(async () => response(report()));
    expect(
      await reviewSceneShotQuality({
        proposal,
        references,
        sourcePrompt: '正式正文'.repeat(16000),
        execute,
      }),
    ).toMatchObject({ kind: 'failed', errorCode: 'SHOT_REVIEW_CONTEXT_TOO_LARGE' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('supplies exact canonical ID to source-index mappings and blocks material uncertainty', async () => {
    let prompt = '';
    const result = await reviewSceneShotQuality({
      execute: async (_system, user) => {
        prompt = user;
        return fieldResponse(user, report());
      },
      proposal,
      references: {
        ...references,
        scriptElements: [{ elementId: 'line-id', kind: 'dialogue', scriptBeatId: 'beat-id' }],
        spatialAnchorIds: ['door-id'],
        subjects: [
          {
            storyEntityId: 'person-id',
            visualLookVersionId: 'look-id',
            lookBindingVersionId: null,
          },
        ],
      },
      sourcePrompt: '对白0：回来坐下。锚点0：门口。人物0：海生。',
    });
    expect(result.kind).toBe('completed');
    expect(JSON.parse(prompt).referenceIndex).toMatchObject({
      scriptElements: [{ index: 0, elementId: 'line-id' }],
      spatialAnchors: [{ index: 0, spatialAnchorId: 'door-id' }],
      subjects: [{ index: 0, storyEntityId: 'person-id' }],
    });
    const uncertain = report();
    uncertain.checks[1]!.verdict = 'uncertain';
    expect(
      await executeReviewedShotProposal({
        propose: async () => ({ kind: 'completed', value: proposal }),
        review: async () => ({ kind: 'completed', value: uncertain }),
        record: async () => undefined,
      }),
    ).toMatchObject({ kind: 'failed', errorCode: 'SHOT_SEMANTIC_REVIEW_FAILED' });
  });

  it('reviews the actual resolved sequence, including retained shots and reorder', () => {
    const current = [
      { plan: proposal.shots[0] },
      { plan: { shotId: 'shot-b', purpose: '旧镜头B' } },
    ] as unknown as NonNullable<SceneShotReferenceContext['currentShots']>;
    const partial = {
      ...proposal,
      shots: [],
      sequence: [{ ...proposal.sequence[0]!, shotId: 'shot-b' }, proposal.sequence[0]!],
    };
    expect(
      createShotReviewMaterial(partial, { currentShots: current }).map((shot) => shot.shotId),
    ).toEqual(['shot-b', 'shot-a']);
    expect(() => createShotReviewMaterial(partial, { currentShots: null })).toThrow(
      'cannot resolve',
    );
  });

  it('rejects fabricated quotes and missing/duplicated review dimensions', async () => {
    const forged = report(true);
    forged.checks[1]!.evidence[0]!.quote = '虚构证据';
    const execute = vi.fn(async (_system: string, user: string) => fieldResponse(user, forged));
    const result = await reviewSceneShotQuality({
      execute,
      proposal,
      references,
      sourcePrompt: '正式剧情及用户要求',
    });
    expect(result).toMatchObject({ kind: 'failed', errorCode: 'SHOT_REVIEW_EVIDENCE_INVALID' });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0]).toBeDefined();
    const duplicate = report();
    duplicate.checks[0]!.dimension = 'timing';
    expect(
      await reviewSceneShotQuality({
        execute: async (_system, user) => fieldResponse(user, duplicate),
        proposal,
        references,
        sourcePrompt: '正式剧情',
      }),
    ).toMatchObject({ kind: 'failed' });
  });

  it('repairs once with exact evidence, re-reviews, then returns only the reviewed final proposal', async () => {
    const fixed = structuredClone(proposal);
    fixed.shots[0]!.continuityIntents[0]!.exitState = '海生坐在桌边';
    const propose = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'completed', value: proposal })
      .mockResolvedValueOnce({ kind: 'completed', value: fixed });
    const review = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'completed', value: report(true) })
      .mockResolvedValueOnce({ kind: 'completed', value: report() });
    const record = vi.fn(async () => undefined);
    const result = await executeReviewedShotProposal({ propose, review, record });
    expect(result).toEqual({ kind: 'completed', value: fixed });
    expect(propose.mock.calls[1]?.[0]).toContain('出口改为坐在桌边');
    expect(review.mock.calls[1]?.[0]).toBe(fixed);
    expect(record).toHaveBeenCalledTimes(2);
  });

  it('returns an upstream source conflict instead of asking the shot model to repair directing', async () => {
    const upstream = report();
    upstream.checks[0] = {
      dimension: 'source_fidelity',
      verdict: 'blocking',
      resolutionStage: 'directing',
      explanation: '正式剧本要求本场打开收音机，已采用导演原则却要求保持关闭。',
      evidence: [{ shotIndex: 0, quote: '海生回到桌边坐下', purpose: 'support' as const }],
      correction: '导演声音原则应保留本场正式剧本里的开机与调台事件。',
    };
    const propose = vi.fn(async () => ({ kind: 'completed' as const, value: proposal }));
    const review = vi.fn(async () => ({ kind: 'completed' as const, value: upstream }));
    const record = vi.fn(async () => undefined);

    expect(await executeReviewedShotProposal({ propose, review, record })).toEqual({
      kind: 'failed',
      errorCode: 'SHOT_STAGING_SOURCE_CONFLICT',
      detail: JSON.stringify(upstream.checks.filter((check) => check.verdict !== 'pass')),
    });
    expect(propose).toHaveBeenCalledOnce();
    expect(review).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledOnce();
  });

  it('stops an unchanged repair without paying to re-review or replacing the original findings', async () => {
    const noOp = structuredClone(proposal);
    noOp.shots[0]!.shotId = 'regenerated-id';
    noOp.sequence[0]!.shotId = 'regenerated-id';
    Object.assign(noOp.shots[0]!, {
      createdAt: 'new time',
      reason: '声称已经修正',
      contentHash: 'new hash',
    });
    Object.assign(noOp, { summary: '全部问题已修好' });
    const propose = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'completed', value: proposal })
      .mockResolvedValueOnce({ kind: 'completed', value: noOp });
    const blocked = report(true);
    const review = vi.fn(async () => ({ kind: 'completed' as const, value: blocked }));
    const record = vi.fn(async () => undefined);
    const result = await executeReviewedShotProposal({ propose, review, record });
    expect(result).toEqual({
      kind: 'failed',
      errorCode: 'SHOT_SEMANTIC_REVIEW_FAILED',
      detail: JSON.stringify(blocked.checks.filter((check) => check.verdict !== 'pass')),
    });
    expect(propose).toHaveBeenCalledTimes(2);
    expect(review).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it.each(['timing', 'eyelines', 'actions', 'order'] as const)(
    'still re-reviews an actual %s change, including retained baseline shots',
    async (change) => {
      const second = {
        ...structuredClone(proposal.shots[0]!),
        shotId: 'shot-b',
        purpose: '后一个动作',
      };
      const original = {
        ...proposal,
        shots: [proposal.shots[0]!, second],
        sequence: [proposal.sequence[0]!, { ...proposal.sequence[0]!, shotId: 'shot-b' }],
      };
      const fixed = structuredClone(original);
      if (change === 'timing') fixed.sequence[0]!.targetDurationFrames += 24;
      if (change === 'eyelines') Object.assign(fixed.shots[0]!, { eyelines: [] });
      if (change === 'actions') fixed.shots[0]!.performanceActions[0] = '海生回到桌边站定';
      if (change === 'order') fixed.sequence.reverse();
      // An unchanged retained shot has to be resolved from the captured baseline.
      fixed.shots = fixed.shots.filter((shot) => shot.shotId !== 'shot-b');
      const currentShots = [{ plan: second }] as unknown as NonNullable<
        SceneShotReferenceContext['currentShots']
      >;
      const propose = vi
        .fn()
        .mockResolvedValueOnce({ kind: 'completed', value: original })
        .mockResolvedValueOnce({ kind: 'completed', value: fixed });
      const review = vi
        .fn()
        .mockResolvedValueOnce({ kind: 'completed', value: report(true) })
        .mockResolvedValueOnce({ kind: 'completed', value: report() });
      expect(
        await executeReviewedShotProposal({
          propose,
          review,
          references: { currentShots },
          record: async () => undefined,
        }),
      ).toEqual({ kind: 'completed', value: fixed });
      expect(review).toHaveBeenCalledTimes(2);
    },
  );

  it('never returns a candidate when the final review still blocks, fails, or is cancelled', async () => {
    const propose = vi.fn(async () => ({ kind: 'completed' as const, value: proposal }));
    const record = vi.fn(async () => undefined);
    expect(
      await executeReviewedShotProposal({
        propose,
        record,
        review: async () => ({ kind: 'completed', value: report(true) }),
      }),
    ).toMatchObject({ kind: 'failed', errorCode: 'SHOT_SEMANTIC_REVIEW_FAILED' });
    expect(propose).toHaveBeenCalledTimes(2);
    for (const stopped of [
      { kind: 'aborted' as const },
      { kind: 'failed' as const, errorCode: 'RUNTIME_UNAVAILABLE' },
    ]) {
      record.mockClear();
      expect(
        await executeReviewedShotProposal({ propose, record, review: async () => stopped }),
      ).toEqual(stopped);
      expect(record).not.toHaveBeenCalled();
    }
  });

  it('does not call the reviewer if grounding fails or retry after the durable run is cancelled', async () => {
    const review = vi.fn(async () => ({ kind: 'completed' as const, value: report() }));
    expect(
      await executeReviewedShotProposal({
        propose: async () => ({ kind: 'failed', errorCode: 'GROUNDING' }),
        review,
        record: async () => undefined,
      }),
    ).toMatchObject({ kind: 'failed', errorCode: 'GROUNDING' });
    expect(review).not.toHaveBeenCalled();
    const propose = vi.fn(async () => ({ kind: 'completed' as const, value: proposal }));
    await expect(
      executeReviewedShotProposal({
        propose,
        review: async () => ({ kind: 'completed', value: report(true) }),
        record: async () => {
          throw new Error('run cancelled');
        },
      }),
    ).rejects.toThrow('run cancelled');
    expect(propose).toHaveBeenCalledTimes(1);
  });
});

it('preserves separate per-shot checks without merging away blockers or requesting layout repairs', async () => {
  const second = { ...structuredClone(proposal.shots[0]!), shotId: 'shot-b' };
  const pair = {
    ...proposal,
    shots: [...proposal.shots, second],
    sequence: [...proposal.sequence, { ...proposal.sequence[0]!, shotId: second.shotId }],
  };
  const firstReport = report();
  const secondReport = report(true);
  for (const check of secondReport.checks)
    for (const evidence of check.evidence) evidence.shotIndex = 1;
  const checks = [...firstReport.checks, ...secondReport.checks];
  const execute = vi.fn(
    async (_system: string, prompt: string, parameters: Record<string, unknown>) => {
      const reply = fieldResponse(prompt, { checks });
      const validate = new Ajv2020({ strict: false }).compile(parameters);
      expect(reply.ok).toBe(true);
      if (reply.ok)
        expect(validate(reply.result.output), JSON.stringify(validate.errors)).toBe(true);
      return reply;
    },
  );
  const result = await reviewSceneShotQuality({
    execute,
    proposal: pair,
    references,
    sourcePrompt: '正式动作：海生回到桌边坐下。',
  });
  expect(execute).toHaveBeenCalledOnce();
  expect(result.kind).toBe('completed');
  if (result.kind !== 'completed') throw new Error('Expected a complete review.');
  expect(result.value.checks).toHaveLength(10);
  expect(result.value.checks.filter((check) => check.verdict !== 'pass')).toMatchObject([
    { dimension: 'action_states', verdict: 'blocking', evidence: [{ shotIndex: 1 }] },
  ]);
  expect(reviewCoversShotSequence(result.value, 2)).toBe(true);
  expect(
    await executeReviewedShotProposal({
      propose: async () => ({ kind: 'completed', value: pair }),
      review: async () => result,
      record: async () => undefined,
    }),
  ).toMatchObject({ kind: 'failed', errorCode: 'SHOT_SEMANTIC_REVIEW_FAILED' });
});

it('bounds each review dimension and still rejects missing dimensions or excess duplicate checks', async () => {
  const fields = ['plan.performanceActions.0'];
  const parameters = createBatchShotReviewParameters([
    { shotIndex: 0, evidenceFields: fields },
    { shotIndex: 1, evidenceFields: fields },
  ]);
  const validate = new Ajv2020({ strict: false }).compile(parameters);
  const minimal = report().checks.map(({ dimension, verdict, explanation }) => ({
    dimension,
    verdict,
    explanation,
  }));
  expect(validate({ checks: [...minimal, ...minimal] })).toBe(true);
  expect(validate({ checks: [...minimal, minimal[0], minimal[0]] })).toBe(false);
  expect(
    validate({ checks: [...minimal, ...minimal].filter((c) => c.dimension !== 'timing') }),
  ).toBe(false);
  const single = new Ajv2020({ strict: false }).compile(
    createBatchShotReviewParameters([{ shotIndex: 0, evidenceFields: fields }]),
  );
  expect(single({ checks: [...minimal, ...minimal] })).toBe(false);
});

it('accepts concise explicit pass checks while keeping non-pass evidence and corrections mandatory', async () => {
  const minimal = {
    checks: report().checks.map((check) => ({
      dimension: check.dimension,
      verdict: 'pass',
      explanation: '未发现明确矛盾。',
    })),
  };
  const parameters = createBatchShotReviewParameters([
    { shotIndex: 0, evidenceFields: ['plan.performanceActions.0'] },
  ]);
  const validate = new Ajv2020({ strict: false }).compile(parameters);
  expect(validate(minimal), JSON.stringify(validate.errors)).toBe(true);
  for (const verdict of ['blocking', 'uncertain']) {
    const invalid = structuredClone(minimal);
    invalid.checks[0]!.verdict = verdict;
    expect(validate(invalid)).toBe(false);
    const result = await reviewSceneShotQuality({
      proposal,
      references,
      sourcePrompt: '正式动作：海生回桌坐下。',
      execute: async () => response(invalid),
    });
    expect(result.kind).toBe('failed');
  }
  expect(validate({ checks: minimal.checks.slice(1) })).toBe(false);
  const result = await reviewSceneShotQuality({
    proposal,
    references,
    sourcePrompt: '正式动作：海生回桌坐下。',
    execute: async (system) => {
      expect(system).toContain('并不表示全镜持续注视');
      return response(minimal);
    },
  });
  expect(result.kind).toBe('completed');
  if (result.kind === 'completed')
    for (const check of result.value.checks) {
      expect(check.evidence).toEqual([]);
      expect(check.correction).toBe('');
    }
});

it('shares a compact evidence vocabulary and leaves shot/path pairing to host validation', () => {
  const common = Array.from({ length: 150 }, (_, i) => `plan.continuity.detail${i}.exitState`);
  const shots = [0, 1, 2].map((shotIndex) => ({
    shotIndex,
    evidenceFields: [...common, `plan.onlyShot${shotIndex}`],
  }));
  const parameters = createBatchShotReviewParameters(shots);
  const validate = new Ajv2020({ strict: false }).compile(parameters);
  for (const shotIndex of [0, 1, 2, 3])
    for (const fieldPath of [
      common[0]!,
      'plan.onlyShot0',
      'plan.onlyShot1',
      'plan.onlyShot2',
      'unknown',
    ]) {
      const candidate = {
        checks: report().checks.map((check) => ({
          ...check,
          evidence: [{ shotIndex, fieldPath }],
        })),
      };
      expect(validate(candidate), `${shotIndex}: ${fieldPath}`).toBe(
        shots.some((s) => s.shotIndex === shotIndex) &&
          shots.some((s) => s.evidenceFields.includes(fieldPath)),
      );
    }
  expect(JSON.stringify(parameters).split(JSON.stringify(common[0])).length - 1).toBe(1);
  expect(() => createBatchShotReviewParameters([shots[0]!, shots[0]!])).toThrow('unambiguous');
});

it('grounds visible object-list item evidence to the entire exact object', async () => {
  const referenced = structuredClone(proposal);
  const eyeline = {
    fromStoryEntityId: 'actor',
    targetStoryEntityId: 'other',
    targetSpatialAnchorId: null,
  };
  Object.assign(referenced.shots[0]!, { eyelines: [eyeline] });
  const result = await reviewSceneShotQuality({
    proposal: referenced,
    references,
    sourcePrompt: '海生看了对方一眼，再低头。',
    execute: async (_system, _user, parameters) => {
      const output = {
        checks: report().checks.map((check) => ({
          ...check,
          evidence: [{ shotIndex: 0, fieldPath: 'plan.eyelines.0' }],
        })),
      };
      const validate = new Ajv2020({ strict: false }).compile(parameters);
      expect(validate(output), JSON.stringify(validate.errors)).toBe(true);
      return response(output);
    },
  });
  expect(result.kind).toBe('completed');
  if (result.kind === 'completed')
    expect(result.value.checks[0]!.evidence[0]!.quote).toBe(JSON.stringify(eyeline));
});

describe('Run-scoped exact batch review reuse', () => {
  function nineShots() {
    const shots = Array.from({ length: 9 }, (_, index) => ({
      ...structuredClone(proposal.shots[0]!),
      shotId: `original-${index}`,
      purpose: `镜头${index}的目的`,
    }));
    return {
      ...proposal,
      shots,
      sequence: shots.map((shot) => ({
        ...proposal.sequence[0]!,
        shotId: shot.shotId,
      })),
    };
  }
  const pass = () =>
    response({
      checks: report().checks.map(({ dimension, explanation }) => ({
        dimension,
        verdict: 'pass',
        explanation,
      })),
    });

  it('reuses identical full requests after fresh candidate IDs, but rechecks changed shots and their neighbors', async () => {
    const execute = vi.fn(async (_system: string, prompt: string) => {
      const batch = JSON.parse(prompt);
      expect(
        batch.proposedSequence.every((shot: { plan: object }) => !('shotId' in shot.plan)),
      ).toBe(true);
      return pass();
    });
    const review = createSceneShotQualityReviewer({
      execute,
      references,
      sourcePrompt: '人物回到桌边。',
      isActive: async () => true,
    });
    const original = nineShots();
    const first = await review(original);
    expect(first.kind).toBe('completed');
    expect(execute).toHaveBeenCalledTimes(5);
    const rebuilt = structuredClone(original);
    rebuilt.shots.forEach((shot, index) => {
      shot.shotId = `recompiled-${index}`;
      rebuilt.sequence[index]!.shotId = shot.shotId;
    });
    const same = await review(rebuilt);
    expect(execute).toHaveBeenCalledTimes(5);
    if (same.kind !== 'completed' || first.kind !== 'completed') throw new Error('Review failed');
    expect(same.value.batchReceipts).toEqual(
      first.value.batchReceipts!.map((receipt) => ({ ...receipt, reusedPass: true })),
    );
    // Mutating an exposed report cannot poison the private pass cache.
    same.value.checks[0]!.explanation = '篡改';
    rebuilt.shots[4]!.performanceActions = ['海生仍站在门口，尚未回桌。'];
    const repaired = await review(rebuilt);
    expect(execute).toHaveBeenCalledTimes(7);
    if (repaired.kind !== 'completed') throw new Error('Review failed');
    expect(repaired.value.batchReceipts!.map((receipt) => receipt.reusedPass)).toEqual([
      true,
      false,
      false,
      true,
      true,
    ]);
    expect(repaired.value.checks[0]!.explanation).not.toBe('篡改');
    expect(reviewCoversShotSequence(repaired.value, 9)).toBe(true);
    expect(JSON.parse(execute.mock.calls[5]![1]).reviewShotIndices).toEqual([2, 3]);
    expect(JSON.parse(execute.mock.calls[6]![1]).reviewShotIndices).toEqual([4, 5]);
    expect(original.shots[4]!.performanceActions).toEqual(['海生回到桌边坐下']);
  });

  it('invalidates on formal source, request, reference binding, timing and sequence changes', async () => {
    const execute = vi.fn(async () => pass());
    const options = {
      execute,
      references: { ...structuredClone(references), spatialAnchorIds: [] as string[] },
      sourcePrompt: '原始正式剧情。',
      isActive: async () => true,
    };
    const review = createSceneShotQualityReviewer(options);
    const draft = nineShots();
    await review(draft);
    options.sourcePrompt = '修订后的正式剧情。';
    await review(draft);
    expect(execute).toHaveBeenCalledTimes(10);
    options.sourcePrompt += '只保留当前摄影。';
    await review(draft);
    expect(execute).toHaveBeenCalledTimes(15);
    options.references.spatialAnchorIds = ['new-anchor'];
    await review(draft);
    expect(execute).toHaveBeenCalledTimes(20);
    draft.sequence[4]!.targetDurationFrames += 24;
    await review(draft);
    expect(execute).toHaveBeenCalledTimes(22);
    [draft.sequence[3], draft.sequence[4]] = [draft.sequence[4]!, draft.sequence[3]!];
    await review(draft);
    expect(execute).toHaveBeenCalledTimes(24);
    // A different run/model executor starts with no prior pass authority.
    const separate = createSceneShotQualityReviewer(options);
    await separate(draft);
    expect(execute).toHaveBeenCalledTimes(29);
  });

  it.each(['blocking', 'uncertain'] as const)('never caches %s results', async (verdict) => {
    let blocked = true;
    const execute = vi.fn(async () =>
      blocked
        ? response({
            checks: report(true).checks.map((check) => ({
              ...check,
              verdict: check.verdict === 'blocking' ? verdict : check.verdict,
              evidence: [
                { shotIndex: 0, fieldPath: 'plan.performanceActions.0', purpose: 'repair_target' },
              ],
            })),
          })
        : pass(),
    );
    const review = createSceneShotQualityReviewer({
      execute,
      references,
      sourcePrompt: '人物回到桌边。',
      isActive: async () => true,
    });
    await review(proposal);
    await review(proposal);
    expect(execute).toHaveBeenCalledTimes(2);
    blocked = false;
    await review(proposal);
    await review(proposal);
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it('does not cache invalid evidence, failures, or results received after cancellation', async () => {
    let active = true;
    const execute = vi.fn(async () =>
      response({
        checks: report().checks.map((check) => ({
          ...check,
          evidence: [{ shotIndex: 0, fieldPath: 'plan.missing' }],
        })),
      }),
    );
    const review = createSceneShotQualityReviewer({
      execute,
      references,
      sourcePrompt: '人物回到桌边。',
      isActive: async () => active,
    });
    expect((await review(proposal)).kind).toBe('failed');
    expect((await review(proposal)).kind).toBe('failed');
    expect(execute).toHaveBeenCalledTimes(4);
    execute.mockImplementation(async () => {
      active = false;
      return pass();
    });
    expect((await review(proposal)).kind).toBe('aborted');
    active = true;
    execute.mockImplementation(async () => pass());
    expect((await review(proposal)).kind).toBe('completed');
    expect(execute).toHaveBeenCalledTimes(6);
    active = false;
    expect((await review(proposal)).kind).toBe('aborted');
    expect(execute).toHaveBeenCalledTimes(6);
  });
});
