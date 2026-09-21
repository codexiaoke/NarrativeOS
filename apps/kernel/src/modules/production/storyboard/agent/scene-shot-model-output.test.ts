import { randomUUID } from 'node:crypto';
import Ajv2020 from 'ajv/dist/2020';

import { describe, expect, it } from 'vitest';
import { sceneShotAgentCandidateSchema } from '@narrativeos/contracts';

import {
  describeCurrentShotEyelines,
  compileShotBaselineContext,
  compactShotContinuityStates,
} from './scene-shot-context-compiler';
import { buildShotPlanVersion } from '../domain/shot-contracts';
import { ShotScreenplayCoverageError } from '../domain/shot-screenplay-coverage';
import { createShotStateDeclarationRepair } from './shot-state-declaration-repair';
import { createShotReviewLocalRepair } from './shot-review-local-repair';
import { createShotStateReviewRepair } from './shot-state-review-repair';
import { createShotContinuityRepair } from './shot-continuity-repair';
import { createShotCoverageBindingRepair } from './shot-coverage-binding-repair';
import {
  MissingShotContinuityError,
  compileSceneShotModelOutput,
  createSceneShotOutputParameters,
  canReviseCurrentShotSources,
  sceneShotModelOutputSchema,
  parseSceneShotToolOutput,
  type SceneShotModelOutput,
  type SceneShotReferenceContext,
} from './scene-shot-model-output';

describe('scene Shot model output', () => {
  it('fills deterministic camera and editorial defaults omitted by the provider', () => {
    const candidate = perShotFullOutput(createOutput());
    Reflect.deleteProperty(candidate.shots[0]!.camera, 'angleTechniqueIndex');
    Reflect.deleteProperty(candidate.shots[0]!.editorial, 'cutOutMotivation');
    const validate = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(1, false),
    );

    expect(validate(candidate), JSON.stringify(validate.errors)).toBe(true);
    const parsed = parseSceneShotToolOutput(candidate, false);
    expect(parsed.shots[0]!.camera.angleTechniqueIndex).toBeNull();
    expect(parsed.shots[0]!.editorial.cutOutMotivation).toBe('本镜动作与反应完成后切出。');
  });

  it('accepts an omitted eyeline list without inventing a gaze target', () => {
    const candidate = perShotFullOutput(createOutput());
    const { eyelines: _omitted, ...shot } = candidate.shots[0]!;
    expect(_omitted).toBeDefined();
    const input = { ...candidate, shots: [shot] };
    const references = createReferences();
    const validate = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(1, false),
    );

    expect(validate(input), JSON.stringify(validate.errors)).toBe(true);
    const compiled = compileSceneShotModelOutput(
      parseSceneShotToolOutput(input, false),
      references,
    );
    expect(compiled.shots[0]!.eyelines).toEqual([]);
  });

  it('fills a missing screen-direction state from the explicit camera direction', () => {
    const input = perShotFullOutput(createTwoShotOutput());
    input.shots[1]!.continuityStates.push({
      dimension: 'screen_direction',
      entryState: '画面方向由左向右。',
      exitState: '画面方向由左向右。',
    });

    const parsed = parseSceneShotToolOutput(input, false);

    expect(parsed.sceneStartStates).toContainEqual({
      dimension: 'screen_direction',
      state: '画面方向由左向右。',
    });
    expect(parsed.boundaries[0]!.dimensions).toContainEqual({
      dimension: 'screen_direction',
      state: '画面方向由左向右。',
      transition: 'maintain',
    });
  });

  it('infers omitted shot control capabilities from concrete shot content', () => {
    const candidate = perShotFullOutput(createOutput());
    const { controlCapabilities: _omitted, ...shot } = candidate.shots[0]!;
    expect(_omitted).toBeDefined();
    const input = { ...candidate, shots: [shot] };
    const validate = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(1, false),
    );

    expect(validate(input), JSON.stringify(validate.errors)).toBe(true);
    const compiled = compileSceneShotModelOutput(
      parseSceneShotToolOutput(input, false),
      createReferences(),
    );
    expect(compiled.shots[0]!.capabilityRequirement.controlCapabilities).toEqual([
      'character_reference',
      'depth',
      'layout',
      'location_reference',
      'pose',
    ]);
  });

  it.each([false, true])(
    'rejects silent shots with spoken dialogue in the loaded tool (revision %s)',
    (revision) => {
      const candidate = revision ? createTwoShotOutput() : perShotFullOutput(createTwoShotOutput());
      const validate = new Ajv2020({ strict: false }).compile(
        createSceneShotOutputParameters(1, revision),
      );
      candidate.shots[0]!.sound.silenceRequired = true;
      candidate.shots[0]!.sound.dialogueElementIndices = [];
      expect(validate(candidate), JSON.stringify(validate.errors)).toBe(true);
      candidate.shots[0]!.sound.dialogueElementIndices = [1];
      expect(validate(candidate)).toBe(false);
      expect(validate.errors).toContainEqual(
        expect.objectContaining({ instancePath: '/shots/0/sound/silenceRequired' }),
      );
      candidate.shots[0]!.sound.silenceRequired = false;
      expect(validate(candidate), JSON.stringify(validate.errors)).toBe(true);
      candidate.shots[0]!.sound.dialogueElementIndices = [];
      expect(validate(candidate), JSON.stringify(validate.errors)).toBe(true);
    },
  );

  it('repairs a reviewed shot duration while preserving the exact scene total', () => {
    const candidate = perShotFullOutput(createTwoShotOutput());
    const repair = createShotReviewLocalRepair({
      candidate,
      allowExistingRevision: false,
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          subjects: [],
          spatialAnchors: [],
          scene: {
            scriptElements: [
              { index: 0, kind: 'action', text: '动作' },
              { index: 1, kind: 'dialogue', text: '对白' },
            ],
          },
        }) +
        '</scene_context>',
      review: {
        checks: [
          {
            dimension: 'timing' as const,
            verdict: 'blocking' as const,
            explanation: '第一个镜头的视觉信息没有足够停留时间。',
            correction: '增加十二帧，并从相邻镜头匀回。',
            evidence: [
              {
                shotIndex: 0,
                fieldPath: 'targetDurationFrames',
                quote: String(candidate.shots[0]!.targetDurationFrames),
                purpose: 'repair_target' as const,
              },
            ],
          },
        ],
      },
    })!;
    expect(repair).not.toBeNull();
    expect(repair.parameters.properties).toHaveProperty('durationChanges');
    const first = candidate.shots[0]!;
    const second = candidate.shots[1]!;
    const changes = {
      durationChanges: [
        {
          shotIndex: 0,
          minimumDurationFrames: first.minimumDurationFrames,
          targetDurationFrames: first.targetDurationFrames + 12,
          maximumDurationFrames: first.maximumDurationFrames,
        },
        {
          shotIndex: 1,
          minimumDurationFrames: second.minimumDurationFrames,
          targetDurationFrames: second.targetDurationFrames - 12,
          maximumDurationFrames: second.maximumDurationFrames,
        },
      ],
    };
    const patched = repair.apply(changes) as typeof candidate;
    expect(patched.shots.map((shot) => shot.targetDurationFrames)).toEqual([
      first.targetDurationFrames + 12,
      second.targetDurationFrames - 12,
    ]);
    expect(() => repair.apply({ durationChanges: changes.durationChanges.slice(0, 1) })).toThrow(
      /全场仍须保持/u,
    );
  });

  it('repairs an incorrect action while retaining the correct state cited as support', () => {
    const candidate = perShotFullOutput(createTwoShotOutput());
    candidate.shots[0]!.performanceActions[0] = '左肩湿痕，推门进入。';
    const before = parseSceneShotToolOutput(candidate, false);
    const options = {
      candidate,
      allowExistingRevision: false,
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          subjects: [],
          spatialAnchors: [],
          scene: {
            scriptElements: [
              { index: 0, kind: 'action', text: '右肩湿痕，推门进入。' },
              { index: 1, kind: 'dialogue', text: '来了。' },
            ],
          },
        }) +
        '</scene_context>',
      review: {
        checks: [
          {
            dimension: 'source_fidelity' as const,
            verdict: 'blocking' as const,
            explanation: '动作左右写反，状态正确。',
            correction: '只改动作的肩头方向。',
            evidence: [
              {
                shotIndex: 0,
                fieldPath: 'plan.performanceActions.0',
                quote: '左肩湿痕',
                purpose: 'repair_target' as const,
              },
              {
                shotIndex: 0,
                fieldPath: 'plan.continuityIntents.look.entryState',
                quote: '右肩湿痕',
                purpose: 'support' as const,
              },
            ],
          },
        ],
      },
    };
    const repair = createShotReviewLocalRepair(options)!;
    expect(repair.name).toBe('submit_shot_review_local_repairs');
    expect(repair.parameters.properties).not.toHaveProperty('states');
    const expected = structuredClone(before);
    expected.shots[0]!.performanceActions[0] = '右肩湿痕，推门进入。';
    expect(
      parseSceneShotToolOutput(
        repair.apply({
          performanceChanges: [{ targetIndex: 0, text: expected.shots[0]!.performanceActions[0] }],
        }),
        false,
      ),
    ).toEqual(expected);
    expect(createShotStateReviewRepair(options)).toBeNull();
    expect(() => repair.apply({ performanceChanges: [], states: { entries: [] } })).toThrow();
    expect(
      createShotReviewLocalRepair({
        ...options,
        review: {
          checks: [
            {
              ...options.review.checks[0]!,
              evidence: options.review.checks[0]!.evidence.map((item) => ({
                ...item,
                purpose: 'support' as const,
              })),
            },
          ],
        },
      }),
    ).toBeNull();

    const stateOnly = createShotReviewLocalRepair({
      ...options,
      review: {
        checks: [
          {
            ...options.review.checks[0]!,
            evidence: [
              {
                shotIndex: 0,
                fieldPath: 'plan.performanceActions.0',
                quote: '正确动作',
                purpose: 'support' as const,
              },
              {
                shotIndex: 0,
                fieldPath: 'plan.continuityIntents.spatial.exitState',
                quote: '错误位置',
                purpose: 'repair_target' as const,
              },
            ],
          },
        ],
      },
    })!;
    expect(stateOnly.name).toBe('submit_shot_review_state_repairs');
    const stateFixed = parseSceneShotToolOutput(
      stateOnly.apply({ entries: [{ targetIndex: 0, state: '已进入屋内。' }] }),
      false,
    );
    expect(stateFixed.shots.map((shot) => shot.performanceActions)).toEqual(
      before.shots.map((shot) => shot.performanceActions),
    );
  });

  it('removes an unsupported sound event without deleting other sounds or changing its action', () => {
    const candidate = perShotFullOutput(createTwoShotOutput());
    candidate.shots[1]!.sound.soundIntents = ['持续雨声', '没有发生的关门声', '拿钥匙的轻响'];
    const before = parseSceneShotToolOutput(candidate, false);
    const options = {
      candidate,
      allowExistingRevision: false,
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          subjects: [],
          spatialAnchors: [],
          scene: {
            scriptElements: [
              { index: 0, kind: 'action', text: '拿钥匙，转身朝门口走去；没有开关门。' },
              { index: 1, kind: 'dialogue', text: '来了。' },
            ],
          },
        }) +
        '</scene_context>',
      review: {
        checks: [
          {
            dimension: 'source_fidelity' as const,
            verdict: 'blocking' as const,
            explanation: '这一镜没有开关门，关门声来自上一镜。',
            correction: '删除虚构声音，保留动作与其他声音。',
            evidence: [
              { shotIndex: 1, fieldPath: 'plan.sound.soundIntents.1', quote: '没有发生的关门声' },
            ],
          },
        ],
      },
    };
    const repair = createShotReviewLocalRepair({
      ...options,
      review: {
        checks: [
          {
            ...options.review.checks[0]!,
            evidence: [
              ...options.review.checks[0]!.evidence,
              { shotIndex: 1, fieldPath: 'plan.performanceActions.0', quote: '只拿钥匙，没有开门' },
            ],
          },
        ],
      },
    })!;
    expect(repair).not.toBeNull();
    expect(repair.parameters.properties).not.toHaveProperty('performanceChanges');
    const validate = new Ajv2020({ strict: false }).compile(repair.parameters);
    const output = { soundIntentChanges: [{ targetIndex: 0, text: null }] };
    expect(validate(output)).toBe(true);
    const expected = structuredClone(before);
    expected.shots[1]!.sound.soundIntents = ['持续雨声', '拿钥匙的轻响'];
    expect(parseSceneShotToolOutput(repair.apply(output), false)).toEqual(expected);
    expect(parseSceneShotToolOutput(candidate, false)).toEqual(before);
    const ambienceCandidate = structuredClone(candidate);
    ambienceCandidate.shots[1]!.sound.ambienceIntent = '持续雨声，没有发生的关门声。';
    const combined = createShotReviewLocalRepair({
      ...options,
      candidate: ambienceCandidate,
      review: {
        checks: [
          {
            ...options.review.checks[0]!,
            evidence: [
              ...options.review.checks[0]!.evidence,
              { shotIndex: 1, fieldPath: 'plan.sound.ambienceIntent', quote: '没有发生的关门声' },
            ],
          },
        ],
      },
    })!;
    const corrected = { ...output, ambienceChanges: [{ targetIndex: 0, text: '持续雨声。' }] };
    const combinedExpected = structuredClone(expected);
    combinedExpected.shots[1]!.sound.ambienceIntent = '持续雨声。';
    expect(parseSceneShotToolOutput(combined.apply(corrected), false)).toEqual(combinedExpected);
    for (const ambienceChanges of [
      [{ targetIndex: 1, text: '越界' }],
      [{ targetIndex: 0, text: '' }],
      [{ targetIndex: 0, text: null }],
      [
        { targetIndex: 0, text: '重复' },
        { targetIndex: 0, text: '重复' },
      ],
    ])
      expect(() => combined.apply({ ...output, ambienceChanges })).toThrow();
    expect(() =>
      combined.apply({
        ...corrected,
        performanceChanges: [{ targetIndex: 0, text: '补开门动作' }],
      }),
    ).toThrow();
    const ambienceOnly = createShotReviewLocalRepair({
      ...options,
      candidate: ambienceCandidate,
      review: {
        checks: [
          {
            ...options.review.checks[0]!,
            evidence: [{ shotIndex: 1, fieldPath: 'plan.sound.ambienceIntent', quote: '关门声' }],
          },
        ],
      },
    })!;
    const onlyExpected = parseSceneShotToolOutput(ambienceCandidate, false);
    onlyExpected.shots[1]!.sound.ambienceIntent = '持续雨声。';
    expect(
      parseSceneShotToolOutput(
        ambienceOnly.apply({ ambienceChanges: corrected.ambienceChanges }),
        false,
      ),
    ).toEqual(onlyExpected);
    for (const invalid of [
      { soundIntentChanges: [{ targetIndex: 1, text: null }] },
      { soundIntentChanges: [{ targetIndex: 0, text: '' }] },
      {
        soundIntentChanges: [
          { targetIndex: 0, text: null },
          { targetIndex: 0, text: '重复' },
        ],
      },
      { ...output, performanceChanges: [{ targetIndex: 0, text: '补开门动作' }] },
    ])
      expect(() => repair.apply(invalid)).toThrow();
    expect(
      createShotReviewLocalRepair({
        ...options,
        review: {
          checks: [
            {
              ...options.review.checks[0]!,
              evidence: [
                { shotIndex: 1, fieldPath: 'plan.sound.soundIntents.99', quote: '不存在' },
              ],
            },
          ],
        },
      }),
    ).toBeNull();
  });

  it('does not require an empty formal proposition selection and rejects fabricated choices', () => {
    const candidate = perShotFullOutput(createTwoShotOutput());
    const without = {
      ...candidate,
      shots: candidate.shots.map((shot) =>
        Object.fromEntries(Object.entries(shot).filter(([name]) => name !== 'propositionIndices')),
      ),
    };
    const empty = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(0, false, undefined, undefined, 0),
    );
    expect(empty(without), JSON.stringify(empty.errors)).toBe(true);
    expect(
      parseSceneShotToolOutput(without, false).shots.map((shot) => shot.propositionIndices),
    ).toEqual([[], []]);
    expect(empty(candidate)).toBe(false); // The fixture's index 0 does not exist in this context.
    const nonempty = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(0, false, undefined, undefined, 2),
    );
    expect(nonempty(without)).toBe(false);
    expect(nonempty(candidate), JSON.stringify(nonempty.errors)).toBe(true);
    for (const invalid of [[2], ['0'], [-1]]) {
      expect(
        nonempty({
          ...candidate,
          shots: candidate.shots.map((shot) => ({ ...shot, propositionIndices: invalid })),
        }),
      ).toBe(false);
    }
    const noSelection = {
      ...candidate,
      shots: candidate.shots.map((shot) => ({ ...shot, propositionIndices: [] })),
    };
    expect(empty(noSelection)).toBe(true);
    expect(nonempty(noSelection)).toBe(true);
  });

  it('repairs only selected gaze bindings and resolves multiple removals against original indices', () => {
    const candidate = perShotFullOutput(createTwoShotOutput());
    candidate.shots[0]!.eyelines = [0, 1, 2].map((index) => ({
      fromSubjectIndex: 0,
      target: { kind: 'spatial_anchor' as const, index },
    }));
    const before = parseSceneShotToolOutput(candidate, false);
    const options = {
      candidate,
      allowExistingRevision: false,
      sourcePrompt:
        '<scene_context>' +
        JSON.stringify({
          subjects: [{ index: 0, canOriginateEyeline: true }],
          spatialAnchors: [0, 1, 2].map((index) => ({ index })),
          scene: {
            scriptElements: [
              { index: 0, kind: 'action', text: '只看柜台。' },
              { index: 1, kind: 'dialogue', text: '来了。' },
            ],
          },
        }) +
        '</scene_context>',
      review: {
        checks: [
          {
            dimension: 'spatial_eyeline' as const,
            verdict: 'blocking' as const,
            explanation: '首尾两条视线没有依据，中间一条正确。',
            correction: '只删错误条目。',
            evidence: [0, 2].map((index) => ({
              shotIndex: 0,
              fieldPath: `plan.eyelines.${index}`,
              quote: '错误绑定',
            })),
          },
        ],
      },
    };
    const repair = createShotReviewLocalRepair(options)!;
    const output = {
      eyelineChanges: [
        { targetIndex: 0, eyeline: null },
        { targetIndex: 1, eyeline: null },
      ],
    };
    const validate = new Ajv2020({ strict: false }).compile(repair.parameters);
    expect(validate(output)).toBe(true);
    const after = parseSceneShotToolOutput(repair.apply(output), false);
    const expected = structuredClone(before);
    expected.shots[0]!.eyelines = [before.shots[0]!.eyelines[1]!];
    expect(after).toEqual(expected);
    expect(parseSceneShotToolOutput(candidate, false)).toEqual(before);
    for (const invalid of [
      { eyelineChanges: [{ targetIndex: 2, eyeline: null }] },
      { eyelineChanges: [{ targetIndex: 0, eyelines: [] }] },
    ]) {
      expect(validate(invalid)).toBe(false);
      expect(() => repair.apply(invalid)).toThrow();
    }
    const wholeList = createShotReviewLocalRepair({
      ...options,
      review: {
        checks: [
          {
            ...options.review.checks[0]!,
            evidence: [{ shotIndex: 0, fieldPath: 'plan.eyelines', quote: '整份列表错误' }],
          },
        ],
      },
    })!;
    expect(
      parseSceneShotToolOutput(
        wholeList.apply({ eyelineChanges: [{ targetIndex: 0, eyelines: [] }] }),
        false,
      ).shots[0]!.eyelines,
    ).toEqual([]);
  });

  it.each([false, true])(
    'limits action-text repairs to evidence-backed entries (with eyelines %s)',
    (withEyes) => {
      const candidate = perShotFullOutput(createTwoShotOutput());
      const before = parseSceneShotToolOutput(candidate, false);
      const sourcePrompt =
        '<scene_context>' +
        JSON.stringify({
          subjects: withEyes ? [{ index: 0, canOriginateEyeline: true }] : [],
          spatialAnchors: [],
          scene: {
            scriptElements: [
              { index: 0, kind: 'action', text: '从柜台拿起工具。' },
              { index: 1, kind: 'dialogue', text: '放那儿吧。' },
            ],
          },
        }) +
        '</scene_context>';
      const evidence = [{ shotIndex: 0, fieldPath: 'plan.performanceActions.0', quote: '原动作' }];
      if (withEyes) evidence.push({ shotIndex: 0, fieldPath: 'plan.eyelines.0', quote: '原视线' });
      const options = {
        candidate,
        sourcePrompt,
        allowExistingRevision: false,
        review: {
          checks: [
            {
              dimension: 'source_fidelity' as const,
              verdict: 'blocking' as const,
              explanation: '拿取位置错了',
              correction: '核对原文',
              evidence,
            },
            {
              dimension: 'props_looks' as const,
              verdict: 'blocking' as const,
              explanation: '同一处错误',
              correction: '核对原文',
              evidence: [evidence[0]!],
            },
          ],
        },
      };
      const repair = createShotReviewLocalRepair(options)!;
      expect(repair?.name).toBe('submit_shot_review_local_repairs');
      const extra = withEyes ? { eyelineChanges: [] } : {};
      const after = parseSceneShotToolOutput(
        repair.apply({
          ...extra,
          performanceChanges: [{ targetIndex: 0, text: '从柜台拿起工具。' }],
        }),
        false,
      );
      const expected = structuredClone(before);
      expected.shots[0]!.performanceActions[0] = '从柜台拿起工具。';
      expect(after).toEqual(expected);
      expect(parseSceneShotToolOutput(candidate, false)).toEqual(before);
      for (const changes of [
        [{ targetIndex: 1, text: '越界' }],
        [
          { targetIndex: 0, text: '重复' },
          { targetIndex: 0, text: '重复' },
        ],
        [{ targetIndex: 0, text: '' }],
        [{ targetIndex: 0, text: '修改', actionIndex: 1 }],
      ])
        expect(() => repair.apply({ ...extra, performanceChanges: changes })).toThrow();
      expect(() => repair.apply({ ...extra, performanceChanges: [], shots: [] })).toThrow();
      expect(
        parseSceneShotToolOutput(repair.apply({ ...extra, performanceChanges: [] }), false),
      ).toEqual(before);
      expect(
        createShotReviewLocalRepair({
          ...options,
          review: {
            checks: [
              {
                ...options.review.checks[0]!,
                evidence: [
                  { shotIndex: 0, fieldPath: 'plan.performanceActions.999', quote: '不存在' },
                ],
              },
            ],
          },
        }),
      ).toBeNull();
    },
  );

  it.each([false, true])(
    'locally repairs eyelines with optional state corrections (%s)',
    (withStates) => {
      const candidate = perShotFullOutput(createTwoShotOutput());
      const before = parseSceneShotToolOutput(candidate, false);
      const evidence = [
        { shotIndex: 0, fieldPath: 'plan.eyelines.0.targetStoryEntityId', quote: '旧目标' },
      ];
      if (withStates)
        evidence.push({
          shotIndex: 0,
          fieldPath: 'plan.continuityIntents.spatial.exitState',
          quote: '旧状态',
        });
      const sourcePrompt =
        '<scene_context>' +
        JSON.stringify({
          subjects: [
            { index: 0, canOriginateEyeline: true },
            { index: 1, canOriginateEyeline: false },
          ],
          spatialAnchors: [{ index: 0 }],
          scene: {
            scriptElements: [
              { index: 0, kind: 'action', text: '他没有看钥匙。' },
              { index: 1, kind: 'dialogue', text: '放在那里。' },
            ],
          },
        }) +
        '</scene_context>';
      const options = {
        candidate,
        sourcePrompt,
        allowExistingRevision: false,
        review: {
          checks: [
            {
              dimension: 'spatial_eyeline' as const,
              verdict: 'blocking' as const,
              explanation: '绑定到不该看的钥匙。',
              correction: '重新核对实际视线',
              evidence,
            },
          ],
        },
      };
      if (withStates)
        options.review.checks[0]!.evidence.push({
          shotIndex: 0,
          fieldPath: 'plan.performanceActions.0',
          quote: '正确动作作为状态判断依据',
        });
      const repair = createShotReviewLocalRepair(options)!;
      expect(repair?.name).toBe('submit_shot_review_local_repairs');
      expect(repair.parameters.properties).not.toHaveProperty('performanceChanges');
      expect(repair.userPrompt).toContain('他没有看钥匙。');
      const output = {
        eyelineChanges: [{ targetIndex: 0, eyeline: null }],
        ...(withStates
          ? {
              states: {
                entries: [{ targetIndex: 0, state: '本镜完成' }],
              },
            }
          : {}),
      };
      const after = parseSceneShotToolOutput(repair.apply(output), false);
      const expected = structuredClone(before);
      expected.shots[0]!.eyelines = [];
      if (withStates)
        expected.boundaries[0]!.dimensions[0] = {
          dimension: 'spatial',
          transition: 'must_change',
          beforeState: '本镜完成',
          afterState: '人物位于过道中部。',
        };
      expect(after).toEqual(expected);
      expect(parseSceneShotToolOutput(candidate, false)).toEqual(before);
      expect(
        parseSceneShotToolOutput(
          repair.apply({ eyelineChanges: [], ...(withStates ? { states: { entries: [] } } : {}) }),
          false,
        ),
      ).toEqual(before);
      for (const invalid of [
        { ...output, eyelineChanges: [{ targetIndex: 1, eyeline: null }] },
        { ...output, eyelineChanges: [...output.eyelineChanges, ...output.eyelineChanges] },
        {
          ...output,
          eyelineChanges: [
            {
              targetIndex: 0,
              eyeline: { fromSubjectIndex: 1, target: { kind: 'subject', index: 0 } },
            },
          ],
        },
        {
          ...output,
          eyelineChanges: [
            {
              targetIndex: 0,
              eyeline: { fromSubjectIndex: 0, target: { kind: 'subject', index: 999 } },
            },
          ],
        },
        {
          ...output,
          eyelineChanges: [
            {
              targetIndex: 0,
              eyeline: { fromSubjectIndex: 0, target: { kind: 'spatial_anchor', index: 999 } },
            },
          ],
        },
        {
          ...output,
          eyelineChanges: [{ shotIndex: 0, eyelines: [], performanceActions: ['擅改动作'] }],
        },
        { ...output, shots: [] },
      ])
        expect(() => repair.apply(invalid)).toThrow();
      expect(createShotReviewLocalRepair({ ...options, allowExistingRevision: true })).toBeNull();
      expect(createShotReviewLocalRepair({ ...options, sourcePrompt: '缺正式资料' })).toBeNull();
      expect(
        createShotReviewLocalRepair({
          ...options,
          review: { checks: [{ ...options.review.checks[0]!, dimension: 'timing' }] },
        }),
      ).toBeNull();
      expect(
        createShotReviewLocalRepair({
          ...options,
          review: {
            checks: [
              {
                ...options.review.checks[0]!,
                evidence: [{ shotIndex: 0, fieldPath: 'plan.performanceActions', quote: '动作' }],
              },
            ],
          },
        }),
      ).toBeNull();
    },
  );

  it('separates stale execution facts from current formal context while retaining design references', () => {
    const references = createReferences();
    expect(compileShotBaselineContext(references)).toMatchObject({
      currentShotSourceStatus: 'absent',
      currentShots: null,
      historicalShotDesigns: null,
    });
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const current = compileShotBaselineContext(references);
    expect(current.currentShotSourceStatus).toBe('current');
    expect(current.currentShots).toHaveLength(2);
    expect(current.currentShots![0]!.continuityStates).toEqual(
      compactShotContinuityStates(references.currentShots![0]!.plan.continuityIntents),
    );
    const original = structuredClone(references.currentShots);
    references.sceneRef = { ...references.sceneRef, version: references.sceneRef.version + 1 };
    // Removed source IDs must not block full rebuilding by trying to resolve stale anchors.
    references.scriptElements = references.scriptElements.map((element) => ({
      ...element,
      elementId: randomUUID(),
    }));
    const stale = compileShotBaselineContext(references);
    expect(stale.currentShotSourceStatus).toBe('stale');
    expect(stale.currentShots).toBeNull();
    expect(stale.historicalShotDesigns).toEqual(
      original!.map(({ plan, sequenceItem }, index) => ({
        shotNumber: index + 1,
        purpose: plan.purpose,
        camera: plan.camera,
        durationFrames: sequenceItem.targetDurationFrames,
      })),
    );
    expect(JSON.stringify(stale)).not.toMatch(
      /continuityStates|performanceActions|scriptElementIndices|dialogueElementIndices|eyelines/,
    );
    expect(references.currentShots).toEqual(original);
  });

  it('rejects incomplete spoken coverage at the output tool before spending state repairs', () => {
    const candidate = perShotFullOutput(createTwoShotOutput());
    const validate = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(0, false, undefined, undefined, undefined, [7, 8]),
    );
    candidate.shots[0]!.sound = {
      ...candidate.shots[0]!.sound,
      silenceRequired: false,
      dialogueElementIndices: [7],
    };
    candidate.shots[1]!.sound = {
      ...candidate.shots[1]!.sound,
      silenceRequired: false,
      dialogueElementIndices: [8],
    };
    expect(validate(candidate)).toBe(true);
    candidate.shots[1]!.sound.dialogueElementIndices = [];
    expect(validate(candidate)).toBe(false);
    expect(validate.errors?.some((error) => error.keyword === 'contains')).toBe(true);
  });

  it('repairs conflicting per-shot declarations without replacing other shot decisions', () => {
    const base = perShotFullOutput(createTwoShotOutput());
    const candidate = {
      ...structuredClone(base),
      sceneConstantStates: [
        { dimension: 'spatial' as const, state: '背景空间布局固定，但人物位置有变化。' },
        { dimension: 'lighting' as const, state: '灯光不变。' },
      ],
    };
    candidate.shots[0]!.continuityStates = [];
    const before = structuredClone(candidate);
    const repair = createShotStateDeclarationRepair({
      candidate,
      allowExistingRevision: false,
      sourcePrompt:
        '<scene_context>{"currentShots":["旧镜头"],"scene":{"scriptElements":["完整动作原文"]}}</scene_context>',
    })!;
    expect(repair).not.toBeNull();
    expect(repair.userPrompt).not.toContain('旧镜头');
    expect(repair.userPrompt).toContain('完整动作原文');
    expect(repair.userPrompt).toContain('背景空间布局固定');
    const repairs = [
      {
        dimension: 'spatial',
        states: [{ shotIndex: 0, state: base.shots[0]!.continuityStates[0] }],
      },
    ];
    const patched = repair.apply({ repairs }) as typeof candidate;
    expect(candidate).toEqual(before);
    expect(patched.sceneConstantStates).toEqual([{ dimension: 'lighting', state: '灯光不变。' }]);
    expect(patched.shots).toEqual(base.shots);
    expect(parseSceneShotToolOutput(patched, false).shots).toEqual(createTwoShotOutput().shots);
    for (const invalid of [
      { repairs: [] },
      { repairs: [...repairs, ...repairs] },
      { repairs: [{ ...repairs[0], dimension: 'lighting' }] },
      { repairs: [{ ...repairs[0], states: [] }] },
      {
        repairs: [
          {
            ...repairs[0],
            states: repairs[0]!.states.map((item) => ({
              ...item,
              state: { ...item.state, dimension: 'lighting' },
            })),
          },
        ],
      },
      {
        repairs: [
          {
            ...repairs[0],
            states: [
              {
                shotIndex: 0,
                state: {
                  dimension: 'spatial',
                  entryFromPreviousExit: true,
                  exitState: '未知',
                },
              },
            ],
          },
        ],
      },
      { repairs, shots: [] },
    ])
      expect(() => repair.apply(invalid)).toThrow();
    expect(
      createShotStateDeclarationRepair({
        candidate: base,
        allowExistingRevision: false,
        sourcePrompt: '原文',
      }),
    ).toBeNull();
    expect(
      createShotStateDeclarationRepair({
        candidate,
        allowExistingRevision: true,
        sourcePrompt: '原文',
      }),
    ).toBeNull();
  });

  it('applies cut-state review repairs to per-shot outputs and expanded constants', () => {
    const base = createTwoShotOutput();
    const perShot = perShotFullOutput(base);
    for (const candidate of [
      perShot,
      {
        ...perShot,
        sceneConstantStates: [{ dimension: 'spatial', state: '误写为不变' }],
        shots: perShot.shots.map((shot) => ({ ...shot, continuityStates: [] })),
      },
    ]) {
      const before = structuredClone(candidate);
      const repair = createShotStateReviewRepair({
        candidate,
        allowExistingRevision: false,
        sourcePrompt:
          '<scene_context>{"scene":{"scriptElements":[{"index":0,"kind":"action","text":"动作"},{"index":1,"kind":"dialogue","text":"对白"}]}}</scene_context>',
        review: {
          checks: [
            {
              dimension: 'action_states',
              verdict: 'blocking',
              explanation: '状态提前',
              correction: '修正出口',
              evidence: [
                {
                  shotIndex: 0,
                  fieldPath: 'plan.continuityIntents.spatial.exitState',
                  quote: '错误出口',
                },
              ],
            },
          ],
        },
      })!;
      expect(repair).not.toBeNull();
      const normalizedBefore = parseSceneShotToolOutput(candidate, false);
      expect(parseSceneShotToolOutput(repair.apply({ entries: [] }), false)).toEqual(
        normalizedBefore,
      );
      const patched = parseSceneShotToolOutput(
        repair.apply({
          entries: [{ targetIndex: 0, state: '本镜完成' }],
        }),
        false,
      );
      expect(patched.shots).toEqual(normalizedBefore.shots);
      expect(patched.sceneStartStates).toEqual(normalizedBefore.sceneStartStates);
      expect(patched.sceneEndStates).toEqual(normalizedBefore.sceneEndStates);
      expect(patched.boundaries[0]!.dimensions).toEqual([
        {
          dimension: 'spatial',
          transition: 'must_change',
          beforeState: '本镜完成',
          afterState:
            normalizedBefore.boundaries[0]!.dimensions[0]!.transition === 'maintain'
              ? normalizedBefore.boundaries[0]!.dimensions[0]!.state
              : normalizedBefore.boundaries[0]!.dimensions[0]!.afterState,
        },
      ]);
      expect(candidate).toEqual(before);
    }
  });

  it('removes a conflicting constant without asking the model for already complete shot states', () => {
    const base = perShotFullOutput(createTwoShotOutput());
    const candidate = {
      ...structuredClone(base),
      sceneConstantStates: [{ dimension: 'spatial' as const, state: '误写为全场不变。' }],
    };
    const repair = createShotStateDeclarationRepair({
      candidate,
      allowExistingRevision: false,
      sourcePrompt: '<scene_context>{}</scene_context>',
    });

    expect(repair).not.toBeNull();
    expect(repair!.parameters).toMatchObject({
      properties: { repairs: { maxItems: 0, minItems: 0 } },
    });
    const patched = repair!.apply({ repairs: [] }) as typeof candidate;
    expect(patched.sceneConstantStates).toEqual([]);
    expect(patched.shots).toEqual(base.shots);
    expect(parseSceneShotToolOutput(patched, false)).toEqual(createTwoShotOutput());
  });

  it.each(['maintain', 'must_change'] as const)(
    'preserves an unreviewed cut side even when its original relation is %s',
    (transition) => {
      for (const side of ['entryState', 'exitState'] as const) {
        const candidate = compactFullOutput(createTwoShotOutput());
        const boundary = candidate.boundaries[0]!.dimensions[0]!;
        if (transition === 'must_change') boundary.nextState = '右镜原本正确的入口。';
        const before = structuredClone(candidate);
        const repair = createShotStateReviewRepair({
          candidate,
          allowExistingRevision: false,
          sourcePrompt:
            '<scene_context>{"scene":{"scriptElements":[{"index":0,"kind":"action","text":"推门后进入。"},{"index":1,"kind":"dialogue","text":"来了。"}]}}</scene_context>',
          review: {
            checks: [
              {
                dimension: 'action_states',
                verdict: 'blocking',
                explanation: '只修这一侧的时点。',
                correction: '核对动作前后，不改邻镜。',
                evidence: [
                  {
                    shotIndex: side === 'entryState' ? 1 : 0,
                    fieldPath: `plan.continuityIntents.spatial.${side}`,
                    quote: '原状态',
                  },
                ],
              },
            ],
          },
        })!;
        const changedField = side === 'entryState' ? 'nextState' : 'state';
        const retainedField = side === 'entryState' ? 'state' : 'nextState';
        const valid = { entries: [{ targetIndex: 0, [changedField]: '修正后的实际状态。' }] };
        const validate = new Ajv2020({ strict: false }).compile(repair.parameters);
        expect(validate(valid)).toBe(true);
        const invalid = { entries: [{ ...valid.entries[0], [retainedField]: '擅改邻镜。' }] };
        expect(validate(invalid)).toBe(false);
        expect(() => repair.apply(invalid)).toThrow();
        const expected = structuredClone(before);
        if (side === 'exitState')
          expected.boundaries[0]!.dimensions[0]!.nextState = boundary.nextState ?? boundary.state;
        Object.assign(expected.boundaries[0]!.dimensions[0]!, {
          [changedField]: '修正后的实际状态。',
        });
        expect(repair.apply(valid)).toEqual(expected);
        expect(candidate).toEqual(before);
      }
    },
  );

  it('repairs both cut sides only when both have explicit review evidence', () => {
    const candidate = compactFullOutput(createTwoShotOutput());
    const check = {
      dimension: 'action_states' as const,
      verdict: 'blocking' as const,
      explanation: '出口错写下一镜动作',
      correction: '按本镜动作修正实际出口与后镜入口',
      evidence: [
        { shotIndex: 0, fieldPath: 'plan.continuityIntents.spatial.exitState', quote: '旧出口' },
        { shotIndex: 1, fieldPath: 'plan.continuityIntents.spatial.entryState', quote: '同一切点' },
        { shotIndex: 0, fieldPath: 'plan.continuityIntents.spatial.entryState', quote: '场首' },
        { shotIndex: 1, fieldPath: 'plan.continuityIntents.spatial.exitState', quote: '场尾' },
      ],
    };
    const options = {
      candidate,
      review: { checks: [check] },
      allowExistingRevision: false,
      sourcePrompt:
        '<scene_context>{"currentShots":["旧方案"],"scene":{"summary":"正式剧情","scriptElements":[{"index":0,"kind":"action","text":"正式动作原句。"},{"index":1,"kind":"dialogue","text":"正式台词。"}]}}</scene_context>不要改动作。',
    };
    const repair = createShotStateReviewRepair(options)!;
    expect(repair).not.toBeNull();
    expect(repair.userPrompt).not.toContain('旧方案');
    expect(repair.userPrompt).toContain('正式剧情');
    expect(repair.userPrompt).toContain('sourceActions');
    expect(repair.userPrompt).not.toContain('按本镜动作修正实际出口与后镜入口');
    expect(
      createShotStateReviewRepair({ ...options, sourcePrompt: '没有正式动作资料' }),
    ).toBeNull();
    expect(
      createShotStateReviewRepair({
        ...options,
        sourcePrompt: options.sourcePrompt.replace('"index":0', '"index":999'),
      }),
    ).toBeNull();
    // Entry and exit evidence referencing the same cut creates just one target.
    const patched = repair.apply({
      entries: [
        { targetIndex: 0, state: '左镜动作完成。', nextState: '右镜动作尚未开始。' },
        { targetIndex: 1, state: '开场之前。' },
        { targetIndex: 2, state: '末镜完成。' },
      ],
    });
    const expected = structuredClone(candidate);
    expected.boundaries[0]!.dimensions[0] = {
      dimension: 'spatial',
      state: '左镜动作完成。',
      nextState: '右镜动作尚未开始。',
    };
    expected.sceneStartStates[0]!.state = '开场之前。';
    expected.sceneEndStates[0]!.state = '末镜完成。';
    expect(patched).toEqual(expected);
    expect(repair.apply({ entries: [] })).toEqual(candidate);
    const continuous = repair.apply({
      entries: [{ targetIndex: 0, state: '同一状态。', nextState: '同一状态。' }],
    }) as typeof candidate;
    expect(continuous.boundaries[0]!.dimensions[0]).toEqual({
      dimension: 'spatial',
      state: '同一状态。',
    });
    for (const entries of [
      [{ targetIndex: 0, state: '缺右侧' }],
      [{ targetIndex: 1, state: '场首', nextState: '多余右侧' }],
      [{ targetIndex: 3, state: '未知目标' }],
      [
        { targetIndex: 1, state: '重复' },
        { targetIndex: 1, state: '重复' },
      ],
      [{ targetIndex: 1, state: '状态', performanceActions: ['擅改动作'] }],
    ])
      expect(() => repair.apply({ entries })).toThrow();
    expect(createShotStateReviewRepair({ ...options, allowExistingRevision: true })).toBeNull();
    expect(
      createShotStateReviewRepair({
        ...options,
        review: { checks: [{ ...check, dimension: 'timing' }] },
      }),
    ).toBeNull();
    expect(
      createShotStateReviewRepair({
        ...options,
        review: {
          checks: [
            {
              ...check,
              evidence: [{ shotIndex: 0, fieldPath: 'plan.performanceActions', quote: '动作' }],
            },
          ],
        },
      }),
    ).toBeNull();
    expect(
      createShotStateReviewRepair({
        ...options,
        review: {
          checks: [
            {
              ...check,
              evidence: [
                {
                  shotIndex: 0,
                  fieldPath: 'plan.continuityIntents.unavailable.exitState',
                  quote: '无此维度',
                },
              ],
            },
          ],
        },
      }),
    ).toBeNull();
  });

  it('repairs only missing continuity cells without changing shots or existing states', () => {
    const original = compactFullOutput(createTwoShotOutput());
    const missing = structuredClone(original);
    missing.boundaries = [];
    const first = missing.sceneStartStates.shift()!;
    let issue: unknown;
    try {
      compileSceneShotModelOutput(parseSceneShotToolOutput(missing, false), createReferences());
    } catch (error) {
      issue = error;
    }
    expect(issue).toBeInstanceOf(MissingShotContinuityError);
    const repair = createShotContinuityRepair({
      candidate: missing,
      error: issue,
      allowExistingRevision: false,
      sourcePrompt: '正式剧本与人物装造、场面调度',
    });
    expect(repair).not.toBeNull();
    const targets = (issue as MissingShotContinuityError).targets;
    const entries = targets.map((target, targetIndex) => {
      const state =
        target.kind === 'scene_start'
          ? first
          : original.boundaries[target.afterShotIndex!]!.dimensions.find(
              (s) => s.dimension === target.dimension,
            )!;
      return {
        targetIndex,
        state: state.state,
        ...('nextState' in state ? { nextState: state.nextState } : {}),
      };
    });
    const before = structuredClone(missing);
    const patched = repair!.apply({ entries }) as typeof original;
    expect(missing).toEqual(before);
    expect(patched.shots).toEqual(original.shots);
    expect(patched.sceneEndStates).toEqual(original.sceneEndStates);
    expect(patched.sceneStartStates).toEqual([...missing.sceneStartStates, first]);
    expect(patched.boundaries[0]!.dimensions).toEqual(
      expect.arrayContaining(original.boundaries[0]!.dimensions),
    );
    expect(() =>
      compileSceneShotModelOutput(parseSceneShotToolOutput(patched, false), createReferences()),
    ).not.toThrow();
    for (const bad of [
      { entries: entries.slice(1) },
      { entries: [...entries.slice(1), entries[1]] },
      {
        entries: entries.map((entry, i) =>
          i === 0 ? { ...entry, targetIndex: targets.length } : entry,
        ),
      },
      {
        entries: entries.map((entry, i) =>
          i === 0 ? { ...entry, targetIndex: String(entry.targetIndex) } : entry,
        ),
      },
      { entries, shots: [] },
      {
        entries: entries.map((entry, i) =>
          targets[i]!.kind === 'scene_start' ? { ...entry, nextState: '不允许' } : entry,
        ),
      },
    ])
      expect(() => repair!.apply(bad)).toThrow();
    expect(
      createShotContinuityRepair({
        candidate: original,
        error: new Error('other'),
        allowExistingRevision: false,
        sourcePrompt: '正文',
      }),
    ).toBeNull();
    expect(
      createShotContinuityRepair({
        candidate: original,
        error: issue,
        allowExistingRevision: true,
        sourcePrompt: '正文',
      }),
    ).toBeNull();
  });

  it('collects independent coverage failures with missing states and repairs both in one bounded output', () => {
    const references = createReferences();
    references.coverageUnits.push({
      ...references.coverageUnits[0]!,
      coverageUnitId: randomUUID(),
      required: false,
    });
    const complete = createTwoShotOutput();
    complete.shots[0]!.scriptElementIndices = [0];
    complete.shots[0]!.sound.dialogueElementIndices = [];
    complete.shots[1]!.scriptElementIndices = [1];
    complete.shots[1]!.sound.dialogueElementIndices = [1];
    complete.shots[1]!.coverageUnitIndices = [1];
    const candidate = compactFullOutput(complete);
    const originalBoundaries = structuredClone(candidate.boundaries);
    candidate.boundaries = [];
    let failure: unknown;
    try {
      compileSceneShotModelOutput(parseSceneShotToolOutput(candidate, false), references);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(MissingShotContinuityError);
    const issue = failure as MissingShotContinuityError;
    expect(issue.coverage?.error.canRepairBindings).toBe(true);
    const repair = createShotContinuityRepair({
      candidate,
      error: issue,
      allowExistingRevision: false,
      sourcePrompt: '正式原文',
    });
    const entries = issue.targets.map((target, targetIndex) => {
      const value = originalBoundaries[target.afterShotIndex!]!.dimensions.find(
        (s) => s.dimension === target.dimension,
      )!;
      return {
        targetIndex,
        state: value.state,
        ...(value.nextState === undefined ? {} : { nextState: value.nextState }),
      };
    });
    const output = {
      entries,
      coverage: { patches: [{ shotIndex: 1, coverageUnitIndices: [0] }] },
    };
    const patched = repair!.apply(output) as typeof candidate;
    const expected = structuredClone(candidate.shots);
    expected[1]!.coverageUnitIndices = [0, 1];
    expect(patched.shots).toEqual(expected);
    expect(patched.sceneStartStates).toEqual(candidate.sceneStartStates);
    expect(candidate.shots[1]!.coverageUnitIndices).toEqual([1]);
    expect(() =>
      compileSceneShotModelOutput(parseSceneShotToolOutput(patched, false), references),
    ).not.toThrow();
    expect(() => repair!.apply({ entries })).toThrow();
    expect(() =>
      compileSceneShotModelOutput(
        parseSceneShotToolOutput(repair!.apply({ entries, coverage: { patches: [] } }), false),
        references,
      ),
    ).toThrow(ShotScreenplayCoverageError);
    const material = JSON.parse(
      repair!.userPrompt.split('本次局部修复材料（位置与相邻镜头逐组对应）：\n')[1]!,
    );
    expect(material.missingGroups[0]).toMatchObject({
      location: expect.stringContaining('第1镜全部动作完成 → 第2镜开始'),
      leftShot: { shotNumber: 1, performanceActions: candidate.shots[0]!.performanceActions },
      rightShot: { shotNumber: 2 },
    });
    expect(material.coverageIssue).toContain('unprotected');
    expect(
      createShotContinuityRepair({
        candidate,
        error: new MissingShotContinuityError('正文缺失', issue.targets, {
          error: new ShotScreenplayCoverageError('正文并未被任何镜头呈现', false),
          unitCount: 2,
        }),
        allowExistingRevision: false,
        sourcePrompt: '正文',
      }),
    ).toBeNull();
  });

  it('exposes only actual dialogue indices for sound in full and revision tools', () => {
    const references = createReferences();
    for (const allowRevision of [false, true]) {
      const schema = createSceneShotOutputParameters(
        2,
        allowRevision,
        references.cameraTechniqueIndices,
        references.scriptElements,
      ) as {
        properties: Record<
          string,
          { items: { properties: { sound: { properties: { dialogueElementIndices: unknown } } } } }
        >;
      };
      for (const name of allowRevision ? ['shots', 'shotChanges'] : ['shots']) {
        expect(
          name === 'shots'
            ? schema.properties[name]!.items.properties.sound.properties.dialogueElementIndices
            : (schema.properties[name]!.items.properties as { dialogueElementIndices?: unknown })
                .dialogueElementIndices,
        ).toMatchObject({
          type: 'array',
          items: { type: 'integer', enum: [1] },
          uniqueItems: true,
          maxItems: 1,
        });
      }
    }
    const silent = createSceneShotOutputParameters(2, false, undefined, []) as {
      properties: {
        shots: {
          items: { properties: { sound: { properties: { dialogueElementIndices: unknown } } } };
        };
      };
    };
    expect(
      silent.properties.shots.items.properties.sound.properties.dialogueElementIndices,
    ).toMatchObject({ maxItems: 0 });
  });

  it('constrains camera choices in full and revision tools and rejects cross-category submissions', () => {
    const references = createReferences();
    for (const allowRevision of [false, true]) {
      const schema = createSceneShotOutputParameters(
        2,
        allowRevision,
        references.cameraTechniqueIndices,
      ) as {
        properties: Record<
          string,
          { items: { properties: { camera: { properties: Record<string, unknown> } } } }
        >;
      };
      for (const name of allowRevision ? ['shots', 'shotChanges'] : ['shots']) {
        expect(schema.properties[name]!.items.properties.camera.properties).toMatchObject({
          angleTechniqueIndex: { type: 'null' },
          compositionTechniqueIndices: { items: { type: 'integer', enum: [1] }, maxItems: 1 },
          movementTechniqueIndices: { maxItems: 0 },
        });
      }
    }
    const baseline = createTwoShotOutput();
    makeCurrent(references, compileSceneShotModelOutput(baseline, references).shots);
    for (const camera of [
      { angleTechniqueIndex: 0 },
      { compositionTechniqueIndices: [0] },
      { movementTechniqueIndices: [1] },
    ]) {
      const full = structuredClone(baseline);
      Object.assign(full.shots[0]!.camera, camera);
      expect(() => compileSceneShotModelOutput(full, references)).toThrow('不属于该字段');
      const revision = sceneShotModelOutputSchema.parse({
        proposalKind: 'revision',
        summary: '修改摄影',
        openQuestions: [],
        shots: [],
        boundaries: [],
        sceneStartStates: [],
        sceneEndStates: [],
        shotChanges: [{ shotIndex: 0, camera }],
      });
      expect(() => compileSceneShotModelOutput(revision, references)).toThrow('不属于该字段');
    }
    // Available angle/movement IDs must still compile to their exact vocabulary references.
    references.cinematicConceptIds.push(
      'nos.cinema.camera.angle.low',
      'nos.cinema.camera.movement.dolly',
    );
    references.cameraTechniqueIndices = { angle: [2], composition: [1], movement: [3] };
    const valid = structuredClone(baseline);
    valid.shots[0]!.camera.angleTechniqueIndex = 2;
    valid.shots[0]!.camera.movementTechniqueIndices = [3];
    expect(compileSceneShotModelOutput(valid, references).shots[0]!.camera).toMatchObject({
      angleConceptId: 'nos.cinema.camera.angle.low',
      movementConceptIds: ['nos.cinema.camera.movement.dolly'],
    });
  });

  it('requires every missing coverage binding while preserving creative choice and unchanged bindings', () => {
    const candidate = compactFullOutput(createTwoShotOutput());
    candidate.shots[0]!.coverageUnitIndices = [0];
    candidate.shots[1]!.coverageUnitIndices = [0];
    const repair = createShotCoverageBindingRepair({
      candidate,
      allowExistingRevision: false,
      sourcePrompt: '正式原文',
      coverageUnitCount: 2,
      error: new ShotScreenplayCoverageError('missing', true, false, {
        shots: [
          { shotIndex: 0, eligibleUnitIndices: [0, 1] },
          { shotIndex: 1, eligibleUnitIndices: [0, 1] },
        ],
        requirements: [
          { unitIndex: 0, kind: 'action', elementIndex: 0, eligibleShotIndices: [0] },
          { unitIndex: 1, kind: 'action', elementIndex: 1, eligibleShotIndices: [0, 1] },
        ],
      }),
    })!;
    const validate = new Ajv2020({ strict: false }).compile(repair.parameters);
    expect(validate({ patches: [] })).toBe(false);
    expect(validate({ patches: [{ shotIndex: 1, coverageUnitIndices: [1] }] })).toBe(true);
    expect(validate({ patches: [{ shotIndex: 0, coverageUnitIndices: [0, 1] }] })).toBe(true);
    expect(validate({ patches: [{ shotIndex: 0, coverageUnitIndices: [1] }] })).toBe(false);
  });

  it('only removes unsupported coverage and adds uniquely forced evidence without changing creative fields', () => {
    const candidate = compactFullOutput(createTwoShotOutput());
    candidate.shots[0]!.coverageUnitIndices = [1, 0, 2];
    candidate.shots[1]!.coverageUnitIndices = [0];
    const evidence = {
      shots: [
        { shotIndex: 0, eligibleUnitIndices: [0, 1] },
        { shotIndex: 1, eligibleUnitIndices: [0, 2] },
      ],
      requirements: [
        { unitIndex: 2, kind: 'action' as const, elementIndex: 0, eligibleShotIndices: [1] },
      ],
    };
    const create = (context = evidence, additionOnly = false) =>
      createShotCoverageBindingRepair({
        candidate,
        error: new ShotScreenplayCoverageError(
          'unsupported extra coverage',
          true,
          additionOnly,
          context,
        ),
        allowExistingRevision: false,
        coverageUnitCount: 3,
        sourcePrompt: '正式资料',
      })!;
    const repair = create();
    const expected = structuredClone(candidate);
    expected.shots[0]!.coverageUnitIndices = [1, 0];
    expected.shots[1]!.coverageUnitIndices = [0, 2];
    expect(repair.forcedCorrections()).toEqual({
      patches: [
        { shotIndex: 0, coverageUnitIndices: [1, 0] },
        { shotIndex: 1, coverageUnitIndices: [0, 2] },
      ],
    });
    expect(repair.apply(repair.forcedCorrections())).toEqual(expected);
    expect(candidate.shots[0]!.coverageUnitIndices).toEqual([1, 0, 2]);
    expect(create(evidence, true).forcedCorrections()).toBeNull();
    const ambiguous = structuredClone(evidence);
    ambiguous.shots[0]!.eligibleUnitIndices = [0, 1, 2];
    ambiguous.requirements[0]!.eligibleShotIndices = [0, 1];
    // Both assignments remain supported, so there is no change to make.
    expect(create(ambiguous).forcedCorrections()).toBeNull();
    const empty = structuredClone(evidence);
    empty.shots[1]!.eligibleUnitIndices = [1];
    empty.requirements = [];
    expect(create(empty).forcedCorrections()).toBeNull();
    // Native tool rendering supports oneOf; the branches are disjoint by shotIndex.
    const parameters = JSON.stringify(repair.parameters);
    expect(parameters).toContain('"oneOf"');
    expect(
      JSON.stringify((repair.parameters.properties!.patches as { items: unknown }).items),
    ).not.toContain('"anyOf"');
    expect(parameters).toContain('"enum":[0,1]');
  });

  it('repairs coverage associations without rewriting an otherwise valid full-scene candidate', () => {
    const references = createReferences();
    references.coverageUnits.push({
      ...references.coverageUnits[0]!,
      coverageUnitId: randomUUID(),
      required: false,
    });
    const original = createTwoShotOutput();
    original.shots[0]!.scriptElementIndices = [0];
    original.shots[0]!.sound.dialogueElementIndices = [];
    original.shots[1]!.scriptElementIndices = [1];
    original.shots[1]!.sound.dialogueElementIndices = [1];
    original.shots[1]!.coverageUnitIndices = [1];
    const candidate = compactFullOutput(original);
    let issue: unknown;
    try {
      compileSceneShotModelOutput(original, references);
    } catch (error) {
      issue = error;
    }
    expect(issue).toBeInstanceOf(ShotScreenplayCoverageError);
    const repair = createShotCoverageBindingRepair({
      candidate,
      error: issue,
      allowExistingRevision: false,
      coverageUnitCount: 2,
      sourcePrompt: '完整正式剧本和导演覆盖目的',
    });
    expect(repair).not.toBeNull();
    expect(repair!.userPrompt).toContain('完整正式剧本和导演覆盖目的');
    expect(repair!.evidence?.shots).toHaveLength(2);
    expect(repair!.forcedCorrections()).toEqual({
      patches: [{ shotIndex: 1, coverageUnitIndices: [0] }],
    });
    const ambiguous = createShotCoverageBindingRepair({
      candidate,
      error: new ShotScreenplayCoverageError('存在多个可选镜头', true, true, {
        shots: [
          { shotIndex: 0, eligibleUnitIndices: [0, 1, 2] },
          { shotIndex: 1, eligibleUnitIndices: [0, 1, 2] },
        ],
        requirements: [
          { unitIndex: 2, kind: 'action', elementIndex: 0, eligibleShotIndices: [0, 1] },
        ],
      }),
      allowExistingRevision: false,
      coverageUnitCount: 3,
      sourcePrompt: '正式资料',
    });
    expect(ambiguous!.forcedCorrections()).toBeNull();

    const restricted = createShotCoverageBindingRepair({
      candidate,
      error: new ShotScreenplayCoverageError('只允许有依据的关联', true, false, {
        shots: [
          { shotIndex: 0, eligibleUnitIndices: [0] },
          { shotIndex: 1, eligibleUnitIndices: [1] },
        ],
        requirements: [],
      }),
      allowExistingRevision: false,
      coverageUnitCount: 2,
      sourcePrompt: '正式资料',
    });
    expect(() =>
      restricted!.apply({ patches: [{ shotIndex: 0, coverageUnitIndices: [1] }] }),
    ).toThrow();
    expect(() =>
      restricted!.apply({ patches: [{ shotIndex: 1, coverageUnitIndices: [0] }] }),
    ).toThrow();
    expect(restricted!.apply({ patches: [{ shotIndex: 0, coverageUnitIndices: [0] }] })).toEqual(
      candidate,
    );

    expect(repair!.userPrompt).not.toContain('sceneStartStates');
    expect(restricted!.forcedCorrections()).toBeNull();
    const unchanged = structuredClone(candidate);
    const patched = repair!.apply({ patches: [{ shotIndex: 1, coverageUnitIndices: [0, 1] }] });
    const expected = structuredClone(candidate);
    expected.shots[1]!.coverageUnitIndices = [0, 1];
    expect(patched).toEqual(expected);
    expect(candidate).toEqual(unchanged);
    // A required unit with no selected shot must use the same typed coverage gate.
    const unassigned = structuredClone(candidate);
    unassigned.shots[0]!.coverageUnitIndices = [1];
    expect(() =>
      compileSceneShotModelOutput(parseSceneShotToolOutput(unassigned, false), references),
    ).toThrowError(
      expect.objectContaining({ name: 'ShotScreenplayCoverageError', canRepairBindings: true }),
    );
    expect(() =>
      compileSceneShotModelOutput(parseSceneShotToolOutput(patched, false), references),
    ).not.toThrow();
    expect(() =>
      compileSceneShotModelOutput(
        parseSceneShotToolOutput(repair!.apply({ patches: [] }), false),
        references,
      ),
    ).toThrow(ShotScreenplayCoverageError);
    for (const patches of [
      [{ shotIndex: 2, coverageUnitIndices: [0] }],
      [{ shotIndex: 1, coverageUnitIndices: [2] }],
      [{ shotIndex: '1', coverageUnitIndices: [0] }],
      [{ shotIndex: 1, coverageUnitIndices: [0, 0] }],
      [{ shotIndex: 1, coverageUnitIndices: [0], purpose: '擅自重写' }],
      [
        { shotIndex: 1, coverageUnitIndices: [0] },
        { shotIndex: 1, coverageUnitIndices: [1] },
      ],
    ])
      expect(() => repair!.apply({ patches })).toThrow();
    expect(
      createShotCoverageBindingRepair({
        candidate,
        error: new ShotScreenplayCoverageError('真正缺少剧本内容', false),
        allowExistingRevision: false,
        coverageUnitCount: 2,
        sourcePrompt: '',
      }),
    ).toBeNull();
  });
  it('compiles ordered full-scene cuts into the same complete formal continuity contract', () => {
    const original = createTwoShotOutput();
    original.sceneStartStates.push({ dimension: 'camera', state: '全景建立' });
    original.sceneEndStates.push({ dimension: 'camera', state: '近景反应' });
    original.boundaries[0]!.dimensions.push({
      dimension: 'camera',
      transition: 'must_change',
      beforeState: '全景建立',
      afterState: '近景反应',
    });
    const compact = compactFullOutput(original);
    const normalized = parseSceneShotToolOutput(compact, false);
    expect(normalized).toEqual(original);
    const references = createReferences();
    const expected = compileSceneShotModelOutput(original, references);
    const actual = compileSceneShotModelOutput(normalized, references);
    expect(actual.shots.map((shot) => shot.continuityIntents)).toEqual(
      expected.shots.map((shot) => shot.continuityIntents),
    );
    expect(actual.shots.map((shot) => shot.anchors)).toEqual(
      expected.shots.map((shot) => shot.anchors),
    );
    expect(actual.shots.map((shot) => shot.timing)).toEqual(
      expected.shots.map((shot) => shot.timing),
    );
  });

  it('normalizes per-shot start and end states into the same formal sequence', () => {
    const original = createTwoShotOutput();
    const input = perShotFullOutput(original);
    const before = structuredClone(input);
    const normalized = parseSceneShotToolOutput(input, false);
    expect(normalized).toEqual(original);
    expect(input).toEqual(before);
    const actual = compileSceneShotModelOutput(normalized, createReferences());
    expect(actual.shots[0]!.continuityIntents[0]!.exitState).toBe(
      actual.shots[1]!.continuityIntents[0]!.entryState,
    );
    expect(input.shots[1]!.continuityStates[0]).toHaveProperty('entryFromPreviousExit', true);
  });

  it('preserves explicit cut jumps and scene constants without allowing conflicting declarations', () => {
    const original = createTwoShotOutput();
    original.boundaries[0]!.dimensions[0] = {
      dimension: 'spatial',
      beforeState: '仍在门内。',
      afterState: '剪辑省略后已在柜前。',
      transition: 'must_change',
    };
    const input = {
      ...perShotFullOutput(original),
      sceneConstantStates: [{ dimension: 'lighting' as const, state: '暖黄柜台光始终不变。' }],
    };
    const normalized = parseSceneShotToolOutput(input, false);
    expect(normalized.boundaries[0]!.dimensions).toContainEqual(
      original.boundaries[0]!.dimensions[0],
    );
    const actual = compileSceneShotModelOutput(normalized, createReferences());
    expect(
      actual.shots.map((shot) =>
        shot.continuityIntents.find((state) => state.dimension === 'lighting'),
      ),
    ).toEqual([
      expect.objectContaining({
        entryState: input.sceneConstantStates[0]!.state,
        exitState: input.sceneConstantStates[0]!.state,
        transition: 'maintain',
      }),
      expect.objectContaining({
        entryState: input.sceneConstantStates[0]!.state,
        exitState: input.sceneConstantStates[0]!.state,
        transition: 'maintain',
      }),
    ]);
    expect(() =>
      parseSceneShotToolOutput(
        { ...input, sceneConstantStates: [{ dimension: 'spatial', state: '假称全场不变' }] },
        false,
      ),
    ).toThrow('must not also appear');
  });

  it('removes exact redundant per-shot declarations of a scene constant', () => {
    const original = createTwoShotOutput();
    const constantState = '人物位于过道中部。';
    original.sceneStartStates = [{ dimension: 'spatial', state: constantState }];
    original.sceneEndStates = [{ dimension: 'spatial', state: constantState }];
    original.boundaries[0]!.dimensions = [
      { dimension: 'spatial', state: constantState, transition: 'maintain' },
    ];
    const input = {
      ...perShotFullOutput(original),
      sceneConstantStates: [{ dimension: 'spatial' as const, state: constantState }],
    };
    const before = structuredClone(input);

    expect(parseSceneShotToolOutput(input, false)).toEqual(original);
    expect(input).toEqual(before);
  });

  it('anchors spoken dialogue to the same full-scene shot', () => {
    const input = perShotFullOutput(createTwoShotOutput());
    input.shots[0]!.scriptElementIndices = [0];
    const before = structuredClone(input);

    const normalized = parseSceneShotToolOutput(input, false);
    expect(normalized.shots[0]!.scriptElementIndices).toEqual([0, 1]);
    expect(compileSceneShotModelOutput(normalized, createReferences()).shots).toHaveLength(2);
    expect(input).toEqual(before);
  });

  it('requires explicit first entry, every dynamic dimension, and one unambiguous entry form', () => {
    const input = perShotFullOutput(createTwoShotOutput());
    const first = input.shots[0]!.continuityStates[0]!;
    const inherited = {
      dimension: first.dimension,
      entryFromPreviousExit: true as const,
      exitState: first.exitState,
    };
    expect(() =>
      parseSceneShotToolOutput(
        { ...input, shots: [{ ...input.shots[0], continuityStates: [inherited] }, input.shots[1]] },
        false,
      ),
    ).toThrow('first shot requires entryState');
    expect(() =>
      parseSceneShotToolOutput(
        { ...input, shots: [input.shots[0], { ...input.shots[1], continuityStates: [] }] },
        false,
      ),
    ).toThrow('missing dynamic continuity spatial');
    expect(() =>
      parseSceneShotToolOutput(
        {
          ...input,
          shots: [
            { ...input.shots[0], continuityStates: [{ ...inherited, entryState: '歧义入口' }] },
            input.shots[1],
          ],
        },
        false,
      ),
    ).toThrow();
    expect(() =>
      parseSceneShotToolOutput(
        {
          ...input,
          shots: [{ ...input.shots[0], continuityStates: [first, first] }, input.shots[1]],
        },
        false,
      ),
    ).toThrow('must be unique');
    expect(() => parseSceneShotToolOutput({ ...input, boundaries: [] }, false)).toThrow();
    expect(() => parseSceneShotToolOutput(input, true)).toThrow();
  });

  it('keeps validation strict after removing host-owned full-scene structure', () => {
    const compact = compactFullOutput(createTwoShotOutput());
    expect(() => parseSceneShotToolOutput({ ...compact, shotChanges: [] }, false)).toThrow();
    expect(() =>
      parseSceneShotToolOutput(
        { ...compact, boundaries: [{ ...compact.boundaries[0], afterShotIndex: 9 }] },
        false,
      ),
    ).toThrow();
    expect(() =>
      parseSceneShotToolOutput(
        { ...compact, shots: [{ ...compact.shots[0], subjectIndices: ['0'] }] },
        false,
      ),
    ).toThrow();
    const missing = parseSceneShotToolOutput({ ...compact, boundaries: [] }, false);
    expect(() => compileSceneShotModelOutput(missing, createReferences())).toThrow(
      'missing canonical boundary',
    );
    const duplicated = structuredClone(compact);
    duplicated.boundaries[0]!.dimensions.push(duplicated.boundaries[0]!.dimensions[0]!);
    expect(() => parseSceneShotToolOutput(duplicated, false)).toThrow('unique');
    const falseChange = structuredClone(compact);
    const state = falseChange.boundaries[0]!.dimensions[0]!;
    state.nextState = state.state;
    expect(() =>
      compileSceneShotModelOutput(parseSceneShotToolOutput(falseChange, false), createReferences()),
    ).toThrow();
  });

  it('expands explicit scene constants without changing dynamic states or formal shot content', () => {
    const original = createTwoShotOutput();
    const constants = [
      { dimension: 'lighting' as const, state: '柜台暖光与门外冷光全场保持不变。' },
      { dimension: 'look' as const, state: '两人的衣着和湿痕全场保持不变。' },
    ];
    const compact = {
      ...structuredClone(compactFullOutput(original)),
      sceneConstantStates: constants,
    };
    const before = structuredClone(compact);
    original.sceneStartStates.push(...constants);
    original.sceneEndStates.push(...constants);
    for (const boundary of original.boundaries)
      boundary.dimensions.push(
        ...constants.map((item) => ({ ...item, transition: 'maintain' as const })),
      );
    const normalized = parseSceneShotToolOutput(compact, false);
    expect(normalized).toEqual(original);
    expect(compact).toEqual(before);
    const references = {
      ...createReferences(),
      requiredContinuityDimensions: ['spatial', 'lighting', 'look'] as const,
    };
    const expected = compileSceneShotModelOutput(original, references);
    const actual = compileSceneShotModelOutput(normalized, references);
    expect(actual.shots.map((shot) => ({ ...shot, shotId: 'generated' }))).toEqual(
      expected.shots.map((shot) => ({ ...shot, shotId: 'generated' })),
    );
    expect(JSON.stringify(compact).length).toBeLessThan(
      JSON.stringify(compactFullOutput(original)).length,
    );
  });

  it.each(['sceneStartStates', 'sceneEndStates', 'boundaries'] as const)(
    'rejects a constant repeated in %s instead of silently overriding authored states',
    (field) => {
      const compact = compactFullOutput(createTwoShotOutput());
      if (field === 'boundaries')
        compact.boundaries[0]!.dimensions.push({ dimension: 'lighting', state: '灯光变暗。' });
      else compact[field].push({ dimension: 'lighting', state: '灯光变暗。' });
      expect(() =>
        parseSceneShotToolOutput(
          { ...compact, sceneConstantStates: [{ dimension: 'lighting', state: '灯光全程不变。' }] },
          false,
        ),
      ).toThrow('must not also appear');
    },
  );

  it('requires every dynamic state and every cut even when constants are present', () => {
    const compact = {
      ...compactFullOutput(createTwoShotOutput()),
      sceneConstantStates: [{ dimension: 'lighting', state: '灯光全程不变。' }],
    };
    compact.sceneEndStates = [];
    expect(() =>
      compileSceneShotModelOutput(parseSceneShotToolOutput(compact, false), createReferences()),
    ).toThrow('both sceneStartStates and sceneEndStates');
    expect(() =>
      compileSceneShotModelOutput(
        parseSceneShotToolOutput({ ...compact, boundaries: [] }, false),
        createReferences(),
      ),
    ).toThrow('missing canonical boundary');
    expect(() =>
      parseSceneShotToolOutput(
        {
          ...compact,
          sceneConstantStates: [...compact.sceneConstantStates, ...compact.sceneConstantStates],
        },
        false,
      ),
    ).toThrow('must be unique');
    expect(() => parseSceneShotToolOutput(compact, true)).toThrow();
  });

  it('allows empty cut dimensions only when explicit constants supply the complete states', () => {
    const compact = compactFullOutput(createTwoShotOutput());
    const normalized = parseSceneShotToolOutput(
      {
        ...compact,
        sceneStartStates: [],
        sceneEndStates: [],
        boundaries: [{ dimensions: [] }],
        sceneConstantStates: [{ dimension: 'lighting', state: '全场灯光不变。' }],
      },
      false,
    );
    expect(normalized.boundaries[0]!.dimensions).toEqual([
      { dimension: 'lighting', state: '全场灯光不变。', transition: 'maintain' },
    ]);
    expect(() =>
      parseSceneShotToolOutput({ ...compact, boundaries: [{ dimensions: [] }] }, false),
    ).toThrow();
  });

  it('loads only the full-build fields when existing references cannot be revised', () => {
    const schema = createSceneShotOutputParameters(9, false) as {
      properties: Record<string, unknown>;
      allOf?: unknown;
    };
    expect(Object.keys(schema.properties).sort()).toEqual([
      'openQuestions',
      'proposalKind',
      'sceneConstantStates',
      'shots',
      'summary',
    ]);
    expect(schema.allOf).toBeUndefined();
    expect(JSON.stringify(schema)).not.toContain('afterShotIndex');
    expect(JSON.stringify(schema)).not.toContain('cameraEntryState');
    expect(JSON.stringify(schema).length).toBeLessThan(
      JSON.stringify(createSceneShotOutputParameters(9, true)).length,
    );
    expect(parseSceneShotToolOutput(createTwoShotOutput(), true)).toEqual(createTwoShotOutput());
  });

  it('locks a reviewed retained sequence to revised directing without rebinding changed creative sources', () => {
    const references = createReferences();
    makeCurrent(references, compileSceneShotModelOutput(createTwoShotOutput(), references).shots);
    const before = structuredClone(references.currentShots!);
    references.upstream.stagingPlanVersionId = randomUUID();
    references.upstream.coveragePlanVersionId = randomUUID();
    expect(canReviseCurrentShotSources(references)).toBe(true);
    const output = sceneShotModelOutputSchema.parse({
      proposalKind: 'revision',
      summary: '依当前导演方案核对保留镜头，仅调整首镜节奏。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [
        { shotIndex: 0, targetDurationFrames: before[0]!.sequenceItem.targetDurationFrames + 12 },
      ],
    });
    const proposal = compileSceneShotModelOutput(output, references);
    expect(proposal.shots).toHaveLength(2);
    for (const [index, shot] of proposal.shots.entries()) {
      expect(shot.shotId).toBe(before[index]!.plan.shotId);
      expect(shot.upstream).toEqual(references.upstream);
      expect(shot.expectedCurrentVersionId).toBe(before[index]!.plan.shotPlanVersionId);
      expect(shot.camera).toEqual(before[index]!.plan.camera);
      expect(shot.continuityIntents).toEqual(before[index]!.plan.continuityIntents);
      expect(shot.anchors).toEqual(before[index]!.plan.anchors);
      expect(shot.performanceActions).toEqual(before[index]!.plan.performanceActions);
    }
    expect(proposal.shots[1]!.timing).toEqual(before[1]!.plan.timing);
    expect(() =>
      sceneShotAgentCandidateSchema.parse({
        baseShotSequenceVersionId: references.baseShotSequenceVersionId,
        candidateId: randomUUID(),
        runId: randomUUID(),
        createdAt: '2026-09-07T00:00:00.000Z',
        content: proposal,
        sceneRef: references.sceneRef,
        status: 'pending',
        upstream: references.upstream,
      }),
    ).not.toThrow();
    expect(references.currentShots).toEqual(before);
    references.upstream.visualBibleReleaseId = randomUUID();
    expect(canReviseCurrentShotSources(references)).toBe(false);
    expect(() => compileSceneShotModelOutput(output, references)).toThrow('cannot silently rebind');
  });

  it.each([0, 1])(
    'applies a camera patch to shot %s without regenerating any neighboring state',
    (shotIndex) => {
      const references = createReferences();
      const full = createTwoShotOutput();
      full.sceneStartStates.push({ dimension: 'camera', state: '平视特写' });
      full.sceneEndStates.push({ dimension: 'camera', state: '平视特写' });
      full.boundaries[0]!.dimensions.push({
        dimension: 'camera',
        state: '平视特写',
        transition: 'maintain',
      });
      makeCurrent(references, compileSceneShotModelOutput(full, references).shots);
      const before = structuredClone(references.currentShots!);
      const input = {
        proposalKind: 'camera_patch',
        shots: [],
        boundaries: [],
        sceneStartStates: [],
        sceneEndStates: [],
        openQuestions: [],
        summary: '只改变指定镜头机位高度。',
        shotChanges: [
          {
            shotIndex,
            camera: { cameraHeight: 'low' },
            cameraEntryState: '低机位特写',
            cameraExitState: '低机位特写',
          },
        ],
      };
      const proposal = compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse(input),
        references,
      );
      const changed = proposal.shots.find(
        (shot) => shot.shotId === before[shotIndex]!.plan.shotId,
      )!;
      expect(changed.camera).toEqual({ ...before[shotIndex]!.plan.camera, cameraHeight: 'low' });
      expect(changed.continuityIntents.filter((state) => state.dimension !== 'camera')).toEqual(
        before[shotIndex]!.plan.continuityIntents.filter((state) => state.dimension !== 'camera'),
      );
      expect(proposal.sequence.map((item) => item.targetDurationFrames)).toEqual(
        before.map((shot) => shot.sequenceItem.targetDurationFrames),
      );
      expect(proposal.sequence.map((item) => item.shotId)).toEqual(
        before.map((shot) => shot.plan.shotId),
      );
      if (shotIndex === 0) expect(proposal.shots).toHaveLength(1);
      else {
        const neighbor = proposal.shots.find((shot) => shot.shotId === before[0]!.plan.shotId)!;
        expect(neighbor.camera).toEqual(before[0]!.plan.camera);
        expect(neighbor.continuityIntents).toEqual(
          before[0]!.plan.continuityIntents.map((state) =>
            state.dimension === 'camera' ? { ...state, transition: 'must_change' } : state,
          ),
        );
      }
      expect(() =>
        sceneShotModelOutputSchema.parse({
          ...input,
          shotChanges: [{ ...input.shotChanges[0], targetDurationFrames: 999 }],
        }),
      ).toThrow('camera_patch requires only');
      expect(() =>
        sceneShotModelOutputSchema.parse({ ...input, boundaries: full.boundaries }),
      ).toThrow('camera_patch requires only');
      expect(references.currentShots).toEqual(before);
    },
  );

  it('keeps neighboring camera continuity and unrelated state records intact for a camera-only revision', () => {
    const references = createReferences();
    const initial = createTwoShotOutput();
    initial.sceneStartStates.push({ dimension: 'camera', state: '特写，平视' });
    initial.sceneEndStates.push({ dimension: 'camera', state: '特写，平视' });
    initial.boundaries[0]!.dimensions.push({
      dimension: 'camera',
      state: '特写，平视',
      transition: 'maintain',
    });
    makeCurrent(references, compileSceneShotModelOutput(initial, references).shots);
    const before = structuredClone(references.currentShots!);
    const revision = sceneShotModelOutputSchema.parse({
      proposalKind: 'revision',
      shots: [],
      shotChanges: [{ shotIndex: 0, camera: { cameraHeight: 'low' } }],
      boundaries: [
        {
          afterShotIndex: 0,
          dimensions: [
            {
              dimension: 'camera',
              transition: 'must_change',
              beforeState: '特写，低机位',
              afterState: '中景，平视',
            },
          ],
        },
      ],
      sceneStartStates: [
        { dimension: 'camera', state: '特写，低机位' },
        {
          dimension: 'spatial',
          state: before[0]!.plan.continuityIntents.find((state) => state.dimension === 'spatial')!
            .entryState,
        },
      ],
      sceneEndStates: [],
      openQuestions: [],
      summary: '只调整首镜高度。',
    });
    expect(() => compileSceneShotModelOutput(revision, references)).toThrow(
      'Camera-only revision must preserve Shot index 1',
    );
    const cameraBoundary = revision.boundaries[0]!.dimensions[0]!;
    if (cameraBoundary.transition !== 'must_change') throw new Error('Expected camera cut.');
    cameraBoundary.afterState = '特写，平视';
    const valid = compileSceneShotModelOutput(revision, references);
    expect(valid.shots).toHaveLength(1);
    expect(valid.shots[0]!.camera).toEqual({ ...before[0]!.plan.camera, cameraHeight: 'low' });
    expect(
      valid.shots[0]!.continuityIntents.filter((state) => state.dimension !== 'camera'),
    ).toEqual(before[0]!.plan.continuityIntents.filter((state) => state.dimension !== 'camera'));
    expect(valid.sequence.map((item) => item.targetDurationFrames)).toEqual(
      before.map((item) => item.sequenceItem.targetDurationFrames),
    );
    revision.sceneStartStates[1]!.state = '人物擅自移动到街上。';
    expect(() => compileSceneShotModelOutput(revision, references)).toThrow(
      'Camera-only revision must preserve Shot index 0',
    );
  });

  it('splits one current shot into two new children without losing source content or changing its duration', () => {
    const references = createReferences();
    const original = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, original.shots);
    const source = references.currentShots![0]!;
    const untouched = references.currentShots![1]!;
    const output = createTwoShotOutput();
    output.proposalKind = 'split';
    output.splitSourceShotIndex = 0;
    output.sceneStartStates = source.plan.continuityIntents.map((item) => ({
      dimension: item.dimension,
      state: item.entryState ?? '',
    }));
    output.sceneEndStates = source.plan.continuityIntents.map((item) => ({
      dimension: item.dimension,
      state: item.exitState ?? '',
    }));
    for (const child of output.shots) {
      child.targetDurationFrames = source.sequenceItem.targetDurationFrames / 2;
      child.minimumDurationFrames = 1;
    }
    output.shots[0]!.scriptElementIndices = [0];
    output.shots[0]!.sound.dialogueElementIndices = [];
    output.shots[1]!.scriptElementIndices = [1];
    output.shots[1]!.sound.dialogueElementIndices = [1];
    const split = compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(output), references);
    expect(split.shots).toHaveLength(2);
    expect(split.split).toEqual({
      sourceShotId: source.plan.shotId,
      sourceShotPlanVersionId: source.plan.shotPlanVersionId,
      sourceSequenceItemId: source.sequenceItem.sequenceItemId,
      childShotIds: split.shots.map((shot) => shot.shotId),
    });
    expect(
      split.shots.every(
        (shot) => shot.expectedCurrentVersionId === null && shot.shotId !== source.plan.shotId,
      ),
    ).toBe(true);
    expect(split.sequence.map((item) => item.shotId)).toEqual([
      ...split.shots.map((shot) => shot.shotId),
      untouched.plan.shotId,
    ]);
    expect(split.shots.flatMap((shot) => shot.sound.dialogueLineIds)).toEqual(
      source.plan.sound.dialogueLineIds,
    );
    const stretched = structuredClone(output);
    stretched.shots[0]!.targetDurationFrames += 1;
    expect(() => compileSceneShotModelOutput(stretched, references)).toThrow('source total frames');
    const omitted = structuredClone(output);
    omitted.shots[0]!.scriptElementIndices = [1];
    expect(() => compileSceneShotModelOutput(omitted, references)).toThrow('scriptActionBlockIds');
    const changedBoundary = structuredClone(output);
    changedBoundary.sceneEndStates[0]!.state = '未经授权移到另一地点。';
    expect(() => compileSceneShotModelOutput(changedBoundary, references)).toThrow(
      'preserve source spatial',
    );
  });

  it('selects precise screenplay elements and keeps reaction coverage separate from spoken dialogue', () => {
    const references = createReferences();
    const output = createTwoShotOutput();
    output.shots[0]!.scriptElementIndices = [0];
    output.shots[0]!.sound.dialogueElementIndices = [];
    output.shots[1]!.scriptElementIndices = [1];
    output.shots[1]!.sound.dialogueElementIndices = [1];
    const proposal = compileSceneShotModelOutput(output, references);
    expect(proposal.shots[0]!.anchors.scriptDialogueLineIds).toEqual([]);
    expect(proposal.shots[1]!.anchors.scriptActionBlockIds).toEqual([]);
    expect(proposal.shots[0]!.sound.dialogueLineIds).toEqual([]);
    expect(proposal.shots[1]!.sound.dialogueLineIds).toEqual([
      references.scriptElements[1]!.elementId,
    ]);
  });

  it('reports missing action coverage and an unrelated coverage claim before candidate adoption', () => {
    const references = createReferences();
    const missingAction = createOutput();
    missingAction.shots[0]!.scriptElementIndices = [1];
    expect(() => compileSceneShotModelOutput(missingAction, references)).toThrow(
      'coverageUnit index 0 leaves screenplay element indices [0] unprotected',
    );

    const actionId = randomUUID();
    const beatId = randomUUID();
    references.scriptElements.push({ elementId: actionId, kind: 'action', scriptBeatId: beatId });
    references.coverageUnits.push({
      coverageUnitId: randomUUID(),
      required: true,
      scriptBeatIds: [beatId],
      actionBlockIds: [actionId],
      dialogueLineIds: [],
    });
    const unrelatedClaim = createTwoShotOutput();
    unrelatedClaim.shots[1]!.coverageUnitIndices = [1];
    expect(() => compileSceneShotModelOutput(unrelatedClaim, references)).toThrow(
      'Shot index 1 claims coverageUnit index 1 without any of its screenplay evidence',
    );
    unrelatedClaim.shots[1]!.scriptElementIndices = [2];
    expect(compileSceneShotModelOutput(unrelatedClaim, references).shots).toHaveLength(2);
  });

  it('reports the exact revised shot and dialogue index before the draft schema hides the anchor error', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    expect(() =>
      compileSceneShotModelOutput(
        {
          ...createOutput(),
          proposalKind: 'revision',
          shots: [],
          sceneStartStates: [],
          sceneEndStates: [],
          shotChanges: [{ shotIndex: 0, scriptElementIndices: [0] }],
        },
        references,
      ),
    ).toThrow('Shot index 0 speaks dialogue element indices [1] without anchoring them');
  });

  it('anchors a newly assigned revision dialogue without requiring duplicate index input', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const current = references.currentShots![0]!;
    references.currentShots = [
      {
        ...current,
        plan: {
          ...current.plan,
          anchors: { ...current.plan.anchors, scriptDialogueLineIds: [] },
          sound: { ...current.plan.sound, dialogueLineIds: [] },
        },
      },
      ...references.currentShots!.slice(1),
    ];

    const revised = compileSceneShotModelOutput(
      {
        ...createOutput(),
        proposalKind: 'revision',
        shots: [],
        sceneStartStates: [],
        sceneEndStates: [],
        shotChanges: [{ shotIndex: 0, dialogueElementIndices: [1] }],
      },
      references,
    );
    expect(revised.shots[0]!.anchors.scriptDialogueLineIds).toEqual([
      references.scriptElements[1]!.elementId,
    ]);
  });

  it('rejects a duplicated line and permits an explicitly timed adjacent audio continuation', () => {
    const output = createTwoShotOutput();
    output.shots[1]!.sound.dialogueElementIndices = [1];
    expect(() => compileSceneShotModelOutput(output, createReferences())).toThrow(
      'repeats dialogue element',
    );
    output.shots[1]!.sound.preLapFrames = 12;
    expect(compileSceneShotModelOutput(output, createReferences()).shots).toHaveLength(2);
    output.shots[1]!.sound.dialogueElementIndices = [0];
    expect(() => compileSceneShotModelOutput(output, createReferences())).toThrow(
      'is not dialogue',
    );
  });

  it('repairs only the requested historical dialogue assignment while keeping shot identities and camera design', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    references.currentShots![1]!.plan.sound.dialogueLineIds = [
      ...references.currentShots![0]!.plan.sound.dialogueLineIds,
    ];
    const camera = structuredClone(references.currentShots![1]!.plan.camera);
    const proposal = compileSceneShotModelOutput(
      {
        ...createOutput(),
        proposalKind: 'revision',
        shots: [],
        sceneStartStates: [],
        sceneEndStates: [],
        shotChanges: [
          { shotIndex: 1, dialogueElementIndices: [], purpose: '无声反应承接前镜对白。' },
        ],
      },
      references,
    );
    expect(proposal.shots).toHaveLength(1);
    expect(proposal.shots[0]!.shotId).toBe(references.currentShots![1]!.plan.shotId);
    expect(proposal.shots[0]!.camera).toEqual(camera);
    expect(proposal.shots[0]!.sound.dialogueLineIds).toEqual([]);
    expect(proposal.sequence.map((item) => item.shotId)).toEqual(
      references.currentShots!.map((item) => item.plan.shotId),
    );
  });

  it('grounds an ordinary creator request into safe complete Shot drafts', () => {
    const creatorRequest = '第一集第一场别切太碎，先用一个长镜头跟着他进档案室。';
    expect(creatorRequest).not.toMatch(/workflow|必须调用|JSON|UUID|工具/iu);
    const references = createReferences();
    const output = sceneShotModelOutputSchema.parse(createOutput());

    const proposal = compileSceneShotModelOutput(output, references);

    expect(proposal.summary).toContain('长镜头');
    expect(proposal.sequence).toHaveLength(1);
    expect(proposal.shots[0]).toMatchObject({
      anchors: {
        coverageUnitIds: [references.coverageUnits[0]?.coverageUnitId],
        scriptActionBlockIds: references.coverageUnits[0]?.actionBlockIds,
        scriptBeatIds: references.coverageUnits[0]?.scriptBeatIds,
        scriptDialogueLineIds: references.coverageUnits[0]?.dialogueLineIds,
      },
      baseSequenceVersionId: null,
      capabilityRequirement: {
        heightPixels: 1080,
        privacy: 'local_only',
        widthPixels: 1920,
      },
      expectedCurrentVersionId: null,
      lockSet: { lockedDimensions: ['story', 'look', 'continuity'] },
      reviewState: 'approved',
      upstream: references.upstream,
    });
  });

  it('rejects a candidate that omits required directing coverage', () => {
    const references = createReferences();
    references.coverageUnits.push({
      actionBlockIds: [randomUUID()],
      coverageUnitId: randomUUID(),
      dialogueLineIds: [],
      required: true,
      scriptBeatIds: [randomUUID()],
    });
    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(createOutput()), references),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('rejects a candidate that omits a creator-requested continuity dimension', () => {
    const references = createReferences();
    references.requiredContinuityDimensions = ['spatial', 'prop'];
    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(createOutput()), references),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('prop'),
      }),
    );
  });

  it('rejects a full boundary that declares must_change with equal states', () => {
    const references = createReferences();
    const output = createTwoShotOutput();
    output.boundaries = [
      {
        afterShotIndex: 0,
        dimensions: [
          {
            afterState: '人物位于过道中部。',
            beforeState: '人物位于过道中部。',
            dimension: 'spatial',
            transition: 'must_change',
          },
        ],
      },
    ];

    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(output), references),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('must_change'),
      }),
    );
  });

  it('expands a full boundary chain into per-Shot entry, exit and outgoing contracts', () => {
    const references = createReferences();
    const output = createOutput();
    const template = output.shots[0]!;
    output.shots = [
      { ...template },
      { ...template, sound: { ...template.sound, dialogueElementIndices: [] } },
      { ...template, sound: { ...template.sound, dialogueElementIndices: [] } },
    ];
    output.boundaries = [
      {
        afterShotIndex: 0,
        dimensions: [
          {
            dimension: 'spatial',
            state: '人物位于过道中部。',
            transition: 'maintain',
          },
        ],
      },
      {
        afterShotIndex: 1,
        dimensions: [
          {
            afterState: '人物进入档案柜后的暗室。',
            beforeState: '人物停在档案柜前。',
            dimension: 'spatial',
            transition: 'must_change',
          },
        ],
      },
    ];
    output.sceneEndStates = [{ dimension: 'spatial', state: '人物停在暗室中央。' }];

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      references,
    );

    expect(proposal.shots[0]?.continuityIntents[0]).toMatchObject({
      entryState: '顾鸣站在档案室门外。',
      exitState: '人物位于过道中部。',
      transition: 'maintain',
    });
    expect(proposal.shots[1]?.continuityIntents[0]).toMatchObject({
      entryState: '人物位于过道中部。',
      exitState: '人物停在档案柜前。',
      transition: 'must_change',
    });
    expect(proposal.shots[2]?.continuityIntents[0]).toMatchObject({
      entryState: '人物进入档案柜后的暗室。',
      exitState: '人物停在暗室中央。',
    });
  });

  it.each(['coverage', 'scale', 'one-based-boundaries', 'missing-state'] as const)(
    'rejects %s instead of inventing creative references or continuity',
    (failure) => {
      const references = createReferences();
      const output = createTwoShotOutput();
      if (failure === 'coverage') output.shots[0]!.coverageUnitIndices = [99];
      if (failure === 'scale') output.shots[0]!.camera.scaleIndex = 99;
      if (failure === 'one-based-boundaries') output.boundaries[0]!.afterShotIndex = 1;
      if (failure === 'missing-state') {
        output.sceneStartStates.push({ dimension: 'prop', state: '人物手持信封' });
        output.sceneEndStates.push({ dimension: 'prop', state: '信封留在柜上' });
      }
      const original = structuredClone(output);
      expect(() =>
        compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(output), references),
      ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
      expect(output).toEqual(original);
    },
  );

  it('reports invalid cuts, missing endpoint states and all incomplete dimensions in one repair', () => {
    const references = createReferences();
    const output = createTwoShotOutput();
    output.boundaries.push({ ...output.boundaries[0]!, afterShotIndex: 8 });
    output.sceneStartStates.push({ dimension: 'action', state: '准备交钥匙' });
    output.sceneStartStates.push({ dimension: 'prop', state: '钥匙在手' });
    output.sceneEndStates.push({ dimension: 'prop', state: '钥匙在柜台' });
    const original = structuredClone(output);
    let detail = '';
    try {
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(output), references);
    } catch (error) {
      detail = (error as Error).message;
    }
    expect(detail).toContain('unknown boundary 8→9');
    expect(detail).toContain('must declare action in both sceneStartStates and sceneEndStates');
    expect(detail).toContain('Missing continuity dimension action at afterShotIndex: 0');
    expect(detail).toContain('Missing continuity dimension prop at afterShotIndex: 0');
    expect(output).toEqual(original);
  });

  it('keeps an action inside its own shot while preserving matching cut states', () => {
    const output = createTwoShotOutput();
    output.sceneStartStates = [{ dimension: 'prop', state: '人物手持信封' }];
    output.sceneEndStates = [{ dimension: 'prop', state: '信封留在柜上' }];
    output.boundaries = [
      {
        afterShotIndex: 0,
        dimensions: [{ dimension: 'prop', state: '信封留在柜上', transition: 'maintain' }],
      },
    ];
    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      createReferences(),
    );
    expect(proposal.shots[0]!.continuityIntents).toEqual([
      expect.objectContaining({
        entryState: '人物手持信封',
        exitState: '信封留在柜上',
        transition: 'maintain',
      }),
    ]);
    expect(proposal.shots[1]!.continuityIntents).toEqual([
      expect.objectContaining({
        entryState: '信封留在柜上',
        exitState: '信封留在柜上',
        transition: 'maintain',
      }),
    ]);
  });

  it('rejects an explicit total mismatch without stretching shots or widening their bounds', () => {
    const references = createReferences();
    references.requestedTotalDurationFrames = 600;
    const output = createTwoShotOutput();
    output.shots.forEach((shot) => {
      shot.maximumDurationFrames = 250;
    });

    const before = structuredClone(output);
    expect(() =>
      compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(output), references),
    ).toThrow('requested exactly 600 frames');
    expect(output).toEqual(before);
    references.requestedTotalDurationFrames = null;
    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      references,
    );
    expect(proposal.shots.map((shot) => shot.timing.targetDurationFrames)).toEqual(
      output.shots.map((shot) => shot.targetDurationFrames),
    );
    expect(proposal.shots.every((shot) => shot.timing.maximumDurationFrames === 250)).toBe(true);
  });

  it('fits a replacement sequence upward within the model-declared timing bounds', () => {
    const references = createReferences();
    references.requestedTotalDurationFrames = 600;
    const output = createTwoShotOutput();
    output.shots.forEach((shot) => {
      shot.maximumDurationFrames = 400;
    });

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      references,
    );

    expect(proposal.sequence.map((item) => item.targetDurationFrames)).toEqual([300, 300]);
    expect(proposal.shots.map((shot) => shot.timing.maximumDurationFrames)).toEqual([400, 400]);
  });

  it('compresses a replacement sequence to an explicit shorter scene duration', () => {
    const references = createReferences();
    references.requestedTotalDurationFrames = 300;
    const output = createTwoShotOutput();

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      references,
    );

    expect(proposal.sequence.map((item) => item.targetDurationFrames)).toEqual([150, 150]);
    expect(proposal.shots.map((shot) => shot.timing.targetDurationFrames)).toEqual([150, 150]);
    expect(proposal.shots.map((shot) => shot.timing.minimumDurationFrames)).toEqual([150, 150]);
  });

  it('expands one boundary revision deterministically into both adjacent Shots', () => {
    const references = createReferences();
    const output = createTwoShotOutput();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      references,
    );
    makeCurrent(references, initial.shots);
    references.requiredContinuityDimensions = ['spatial', 'lighting'];

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        boundaries: [
          {
            afterShotIndex: 0,
            dimensions: [
              { dimension: 'spatial', state: '人物位于过道中央。', transition: 'maintain' },
              {
                afterState: '室内暖灯成为主光。',
                beforeState: '门外冷光仍是主光。',
                dimension: 'lighting',
                transition: 'must_change',
              },
            ],
          },
        ],
        openQuestions: [],
        proposalKind: 'revision',
        sceneEndStates: [],
        sceneStartStates: [],
        shotChanges: [],
        shots: [],
        summary: '只提交一次切点状态，由内核展开到相邻镜头。',
      }),
      references,
    );

    expect(proposal.shots).toHaveLength(2);
    const byShotId = new Map(proposal.shots.map((shot) => [shot.shotId, shot] as const));
    const left = byShotId.get(references.currentShots?.[0]?.plan.shotId ?? '');
    const right = byShotId.get(references.currentShots?.[1]?.plan.shotId ?? '');
    expect(left?.continuityIntents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dimension: 'spatial',
          exitState: '人物位于过道中央。',
          transition: 'maintain',
        }),
        expect.objectContaining({
          dimension: 'lighting',
          exitState: '门外冷光仍是主光。',
          transition: 'must_change',
        }),
      ]),
    );
    expect(right?.continuityIntents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          dimension: 'spatial',
          entryState: '人物位于过道中央。',
        }),
        expect.objectContaining({
          dimension: 'lighting',
          entryState: '室内暖灯成为主光。',
        }),
      ]),
    );
  });

  it('reorders existing plans without recreating identities and keeps changes tied to original indices', () => {
    const references = createReferences();
    const initialOutput = createTwoShotOutput();
    initialOutput.sceneStartStates = initialOutput.sceneEndStates = [
      { dimension: 'spatial', state: '人物位于过道中部。' },
    ];
    const initial = compileSceneShotModelOutput(initialOutput, references);
    makeCurrent(references, initial.shots);
    const before = structuredClone(references.currentShots!);
    const revision = {
      proposalKind: 'revision',
      shotOrder: [1, 0],
      shotChanges: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      openQuestions: [],
      summary: '先反应再对白，保留两镜内容。',
    };
    const reordered = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(revision),
      references,
    );
    expect(reordered.shots).toEqual([]);
    expect(reordered.sequence.map((item) => item.shotId)).toEqual([
      before[1]!.plan.shotId,
      before[0]!.plan.shotId,
    ]);
    const changed = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        ...revision,
        shotChanges: [{ shotIndex: 0, camera: { cameraHeight: 'low' } }],
      }),
      references,
    );
    expect(changed.shots).toHaveLength(1);
    expect(changed.shots[0]).toMatchObject({
      shotId: before[0]!.plan.shotId,
      expectedCurrentVersionId: before[0]!.plan.shotPlanVersionId,
      camera: { ...before[0]!.plan.camera, cameraHeight: 'low' },
      sound: before[0]!.plan.sound,
    });
    const recut = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        ...revision,
        boundaries: [
          {
            afterShotIndex: 0,
            dimensions: [{ dimension: 'spatial', state: '人物站到门边。', transition: 'maintain' }],
          },
        ],
      }),
      references,
    );
    expect(
      recut.shots.find((shot) => shot.shotId === before[1]!.plan.shotId)?.continuityIntents,
    ).toContainEqual(
      expect.objectContaining({ dimension: 'spatial', exitState: '人物站到门边。' }),
    );
    expect(
      recut.shots.find((shot) => shot.shotId === before[0]!.plan.shotId)?.continuityIntents,
    ).toContainEqual(
      expect.objectContaining({ dimension: 'spatial', entryState: '人物站到门边。' }),
    );
    expect(references.currentShots).toEqual(before);
    for (const shotOrder of [[0], [0, 2]])
      expect(() =>
        compileSceneShotModelOutput(
          sceneShotModelOutputSchema.parse({ ...revision, shotOrder }),
          references,
        ),
      ).toThrow('every current Shot index exactly once');
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({ ...revision, shotOrder: [0, 1] }),
        references,
      ),
    ).toThrow('does not contain any actual');
  });

  it('rejects a reorder that leaves the new adjacent continuity inconsistent', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          proposalKind: 'revision',
          shotOrder: [1, 0],
          shotChanges: [],
          shots: [],
          boundaries: [],
          sceneStartStates: [],
          sceneEndStates: [],
          openQuestions: [],
          summary: '交换但未修连续性。',
        }),
        references,
      ),
    ).toThrow();
  });

  it('allows a timing-only revision without resubmitting valid boundaries', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createTwoShotOutput()),
      references,
    );
    makeCurrent(references, initial.shots);
    references.requiredContinuityDimensions = ['spatial'];

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        boundaries: [],
        openQuestions: [],
        proposalKind: 'revision',
        sceneEndStates: [],
        sceneStartStates: [],
        shotChanges: [{ shotIndex: 0, targetDurationFrames: 300 }],
        shots: [],
        summary: '只调整第一镜时长。',
      }),
      references,
    );

    expect(proposal.shots).toHaveLength(1);
    expect(proposal.shots[0]).toMatchObject({
      shotId: references.currentShots?.[0]?.plan.shotId,
      timing: { targetDurationFrames: 300 },
    });
  });

  it('changes only requested camera fields and preserves shot identity, sound and adjacent plans', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createTwoShotOutput()),
      references,
    );
    makeCurrent(references, initial.shots);
    const before = structuredClone(references.currentShots!);
    const revision = {
      boundaries: [],
      openQuestions: [],
      proposalKind: 'revision',
      sceneEndStates: [],
      sceneStartStates: [],
      shotChanges: [
        {
          shotIndex: 0,
          camera: {
            cameraHeight: 'low',
            angleTechniqueIndex: null,
            movementTechniqueIndices: [],
            lensIntent: '保持空间纵深的低位固定观察。',
          },
        },
      ],
      shots: [],
      summary: '只调整第一镜为低机位固定镜头。',
    };
    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(revision),
      references,
    );
    expect(proposal.shots).toHaveLength(1);
    expect(proposal.shots[0]).toMatchObject({
      shotId: before[0]!.plan.shotId,
      sound: before[0]!.plan.sound,
      anchors: before[0]!.plan.anchors,
      camera: {
        ...before[0]!.plan.camera,
        cameraHeight: 'low',
        angleConceptId: null,
        movementConceptIds: [],
        lensIntent: '保持空间纵深的低位固定观察。',
      },
    });
    expect(references.currentShots).toEqual(before);
    expect(proposal.sequence.map((item) => item.shotId)).toEqual(
      before.map((item) => item.plan.shotId),
    );
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          ...revision,
          shotChanges: [{ shotIndex: 0, camera: { scaleIndex: 9999 } }],
        }),
        references,
      ),
    ).toThrow('景别');
    expect(() =>
      sceneShotModelOutputSchema.parse({
        ...revision,
        shotChanges: [{ shotIndex: 0, camera: {} }],
      }),
    ).toThrow('explicit fields');
  });

  it('round-trips saved gaze indices and revises actual bindings without changing other shot facts', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createTwoShotOutput()),
      references,
    );
    makeCurrent(references, initial.shots);
    const prop = {
      storyEntityId: randomUUID(),
      visualLookVersionId: randomUUID(),
      lookBindingVersionId: null,
    };
    references.subjects.push(prop);
    const before = structuredClone(references.currentShots!);
    const saved = describeCurrentShotEyelines(before[0]!.plan.eyelines, references);
    expect(saved).toEqual([{ fromSubjectIndex: 0, target: { kind: 'spatial_anchor', index: 1 } }]);
    const revision = {
      proposalKind: 'revision',
      summary: '只修正首镜视线目标。',
      openQuestions: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shots: [],
      shotChanges: [
        {
          shotIndex: 0,
          eyelines: [{ fromSubjectIndex: 0, target: { kind: 'subject', index: 1 } }],
        },
      ],
    };
    const compile = (shotChanges: unknown = revision.shotChanges) =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({ ...revision, shotChanges }),
        references,
      );
    const changed = compile();
    expect(changed.shots).toHaveLength(1);
    expect(changed.shots[0]).toMatchObject({
      shotId: before[0]!.plan.shotId,
      eyelines: [
        {
          fromStoryEntityId: references.subjects[0]!.storyEntityId,
          targetStoryEntityId: prop.storyEntityId,
          targetSpatialAnchorId: null,
        },
      ],
      camera: before[0]!.plan.camera,
      anchors: before[0]!.plan.anchors,
      sound: before[0]!.plan.sound,
      subjectBindings: before[0]!.plan.subjectBindings,
      continuityIntents: before[0]!.plan.continuityIntents,
      timing: before[0]!.plan.timing,
      performanceActions: before[0]!.plan.performanceActions,
    });
    expect(changed.sequence.map((item) => item.shotId)).toEqual(
      before.map((item) => item.plan.shotId),
    );
    expect(references.currentShots).toEqual(before);
    expect(describeCurrentShotEyelines(changed.shots[0]!.eyelines, references)).toEqual(
      revision.shotChanges[0]!.eyelines,
    );
    expect(compile([{ shotIndex: 0, eyelines: [] }]).shots[0]!.eyelines).toEqual([]);
    expect(
      compile([{ shotIndex: 0, purpose: '维持视线，只强调反应。' }]).shots[0]!.eyelines,
    ).toEqual(before[0]!.plan.eyelines);
    expect(compile([{ shotIndex: 0, eyelines: saved }]).shots[0]!.eyelines).toEqual(
      before[0]!.plan.eyelines,
    );
    for (const target of [
      { kind: 'subject', index: 9999 },
      { kind: 'spatial_anchor', index: 9999 },
    ]) {
      expect(() =>
        compile([{ shotIndex: 0, eyelines: [{ fromSubjectIndex: 0, target }] }]),
      ).toThrow('视线');
    }
    expect(() =>
      compile([
        {
          shotIndex: 0,
          eyelines: [{ fromSubjectIndex: 1, target: { kind: 'subject', index: 0 } }],
        },
      ]),
    ).toThrow('must reference a staged participant');
    expect(
      describeCurrentShotEyelines(before[0]!.plan.eyelines, {
        ...references,
        spatialAnchorIds: [],
      }),
    ).toEqual([
      {
        requiresExplicitChoice: true,
        observed: before[0]!.plan.eyelines[0],
        unresolvedFields: ['targetSpatialAnchorId'],
      },
    ]);
    expect(
      describeCurrentShotEyelines(changed.shots[0]!.eyelines, {
        subjects: [],
        spatialAnchorIds: [],
      }),
    ).toEqual([
      {
        requiresExplicitChoice: true,
        observed: changed.shots[0]!.eyelines[0],
        unresolvedFields: ['fromStoryEntityId', 'targetStoryEntityId'],
      },
    ]);
    expect(references.currentShots).toEqual(before);
    const parameters = createSceneShotOutputParameters() as {
      properties: { shotChanges: { items: { properties: Record<string, unknown> } } };
    };
    expect(parameters.properties.shotChanges.items.properties.eyelines).toBeDefined();
  });

  it('grounds gaze sources before saving a candidate while allowing staged props as targets', () => {
    const references = createReferences();
    const prop = {
      storyEntityId: randomUUID(),
      visualLookVersionId: randomUUID(),
      lookBindingVersionId: null,
    };
    references.subjects.push(prop);
    const output = sceneShotModelOutputSchema.parse(createTwoShotOutput());
    output.shots[0]!.subjectIndices = [0, 1];
    output.shots[0]!.eyelines = [{ fromSubjectIndex: 0, target: { kind: 'subject', index: 1 } }];
    const accepted = compileSceneShotModelOutput(output, references);
    expect(accepted.shots[0]!.eyelines[0]!.targetStoryEntityId).toBe(prop.storyEntityId);
    expect(accepted.shots[0]!.subjectBindings[1]!.storyEntityId).toBe(prop.storyEntityId);
    output.shots[0]!.eyelines[0]!.fromSubjectIndex = 1;
    expect(() => compileSceneShotModelOutput(output, references)).toThrow(
      'Eyeline fromSubjectIndex 1 must reference a staged participant. Allowed subjects indices: [0]',
    );
  });

  it('binds cut changes to the incoming shot and retains them when resolving an earlier alias', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, [...initial.shots, { ...initial.shots[1]!, shotId: randomUUID() }]);
    const before = structuredClone(references.currentShots!);
    const states = [
      { dimension: 'spatial', entryState: '门外', exitState: '过道中部', note: '进门走到过道。' },
      {
        dimension: 'spatial',
        entryFromPreviousExit: true,
        exitState: '窗边',
        note: '由过道走到窗边。',
      },
      {
        dimension: 'spatial',
        entryState: '另一房间门口',
        entryCut: 'must_change',
        exitState: '另一房间桌旁',
        note: '明确省略中间转场。',
      },
    ];
    const compile = (shotChanges: unknown) =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          proposalKind: 'revision',
          summary: '连续走位后明确转场。',
          openQuestions: [],
          shots: [],
          boundaries: [],
          sceneStartStates: [],
          sceneEndStates: [],
          shotChanges,
        }),
        references,
      );
    const result = compile(
      [2, 1, 0].map((shotIndex) => ({ shotIndex, continuityStates: [states[shotIndex]] })),
    );
    expect(result.shots[0]!.continuityIntents).toContainEqual({
      dimension: 'spatial',
      entryState: '门外',
      exitState: '过道中部',
      note: '进门走到过道。',
      transition: 'maintain',
    });
    expect(result.shots[1]!.continuityIntents).toContainEqual({
      dimension: 'spatial',
      entryState: '过道中部',
      exitState: '窗边',
      note: '由过道走到窗边。',
      transition: 'must_change',
    });
    expect(result.shots[2]!.continuityIntents).toContainEqual(
      expect.objectContaining({
        dimension: 'spatial',
        entryState: '另一房间门口',
        exitState: '另一房间桌旁',
      }),
    );
    expect(result.shots.map((shot) => shot.camera)).toEqual(before.map((shot) => shot.plan.camera));
    expect(references.currentShots).toEqual(before);
    expect(() =>
      compile([{ shotIndex: 0, continuityStates: [{ ...states[0], entryCut: 'maintain' }] }]),
    ).toThrow('first Shot has no incoming cut');
    expect(() =>
      compile([{ shotIndex: 1, continuityStates: [{ ...states[1], entryCut: 'must_change' }] }]),
    ).toThrow();
  });

  it('uses the exact previous exit when a current revision preserves a maintain cut', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const previousExit = initial.shots[0]!.continuityIntents.find(
      (state) => state.dimension === 'spatial',
    )!.exitState;
    const currentExit = initial.shots[1]!.continuityIntents.find(
      (state) => state.dimension === 'spatial',
    )!.exitState;
    const result = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        proposalKind: 'revision',
        summary: '保留连续切接，只修改本镜文字状态。',
        openQuestions: [],
        shots: [],
        boundaries: [],
        sceneStartStates: [],
        sceneEndStates: [],
        shotChanges: [
          {
            shotIndex: 1,
            continuityStates: [
              {
                dimension: 'spatial',
                entryState: '人物仍在过道中部，但模型换了一种说法。',
                exitState: currentExit,
                note: '沿用前镜位置。',
              },
            ],
          },
        ],
      }),
      references,
    );
    expect(result.shots[0]!.continuityIntents).toContainEqual(
      expect.objectContaining({
        dimension: 'spatial',
        entryState: previousExit,
        transition: 'maintain',
      }),
    );
  });

  it('normalizes a redundant inherited entry while rejecting inheritance on the first shot', () => {
    const candidate = {
      proposalKind: 'revision' as const,
      summary: '修复连续入口。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [
        {
          shotIndex: 1,
          continuityStates: [
            {
              dimension: 'screen_direction' as const,
              entryState: '模型重复改写的入口。',
              entryFromPreviousExit: true as const,
              exitState: '人物保持从画左向画右行动。',
              note: '沿用前镜实际出口。',
            },
          ],
        },
      ],
    };
    const validate = new Ajv2020({ strict: false }).compile(
      createSceneShotOutputParameters(2, true),
    );

    expect(validate(candidate), JSON.stringify(validate.errors)).toBe(true);
    const parsed = parseSceneShotToolOutput(candidate, true);
    expect(parsed.shotChanges[0]!.continuityStates![0]).toEqual({
      dimension: 'screen_direction',
      entryFromPreviousExit: true,
      exitState: '人物保持从画左向画右行动。',
      note: '沿用前镜实际出口。',
    });
    candidate.shotChanges[0]!.shotIndex = 0;
    expect(validate(candidate)).toBe(false);
  });

  it('resolves an explicit entry alias against the final prior exit without rewriting unrelated facts', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createTwoShotOutput()),
      references,
    );
    makeCurrent(references, initial.shots);
    const before = structuredClone(references.currentShots!);
    const first = before[0]!.plan.continuityIntents.find((state) => state.dimension === 'spatial')!;
    const second = before[1]!.plan.continuityIntents.find(
      (state) => state.dimension === 'spatial',
    )!;
    const explicit = { ...first, exitState: '海生已经站到窗边。', transition: 'maintain' as const };
    const inherited = {
      dimension: 'spatial',
      entryFromPreviousExit: true,
      exitState: '海生站到门口。',
      note: '由窗边走到门口。',
      transition: 'maintain',
    };
    const compile = (shotChanges: unknown, rest = {}) =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          proposalKind: 'revision',
          summary: '沿用连续入口，修改镜内走位。',
          openQuestions: [],
          shots: [],
          boundaries: [],
          sceneStartStates: [],
          sceneEndStates: [],
          shotChanges,
          ...rest,
        }),
        references,
      );
    const changed = compile([
      { shotIndex: 1, continuityStates: [inherited] },
      { shotIndex: 0, continuityStates: [explicit] },
    ]);
    expect(changed.shots[0]!.continuityIntents).toContainEqual(explicit);
    expect(changed.shots[1]!.continuityIntents).toContainEqual({
      dimension: 'spatial',
      entryState: explicit.exitState,
      exitState: inherited.exitState,
      note: inherited.note,
      transition: 'maintain',
    });
    for (let i = 0; i < 2; i++) {
      expect(changed.shots[i]).toMatchObject({
        shotId: before[i]!.plan.shotId,
        camera: before[i]!.plan.camera,
        anchors: before[i]!.plan.anchors,
        sound: before[i]!.plan.sound,
      });
      expect(
        changed.shots[i]!.continuityIntents.filter((state) => state.dimension !== 'spatial'),
      ).toEqual(before[i]!.plan.continuityIntents.filter((state) => state.dimension !== 'spatial'));
    }
    expect(references.currentShots).toEqual(before);
    const unchangedPrevious = compile([{ shotIndex: 1, continuityStates: [inherited] }]);
    expect(
      unchangedPrevious.shots.find((shot) => shot.shotId === before[1]!.plan.shotId)!
        .continuityIntents,
    ).toContainEqual(
      expect.objectContaining({ dimension: 'spatial', entryState: first.exitState }),
    );
    expect(() => compile([{ shotIndex: 0, continuityStates: [inherited] }])).toThrow('first Shot');
    expect(() =>
      compile([
        { shotIndex: 1, continuityStates: [inherited] },
        { shotIndex: 0, continuityStates: [{ ...explicit, transition: 'must_change' }] },
      ]),
    ).toThrow('explicitly declares must_change');
    expect(() =>
      compile([{ shotIndex: 1, continuityStates: [{ ...inherited, dimension: 'sound' }] }]),
    ).toThrow('missing sound exit');
    expect(() =>
      compile([
        { shotIndex: 0, continuityStates: [inherited] },
        { shotIndex: 1, continuityStates: [{ ...inherited, dimension: 'sound' }] },
      ]),
    ).toThrow(
      /2 issues.*currentShots index 0 spatial: The first Shot.*currentShots index 1 sound: cannot inherit missing sound exit/,
    );
    expect(() =>
      compile(
        [
          { shotIndex: 1, continuityStates: [inherited] },
          { shotIndex: 0, continuityStates: [{ ...inherited, dimension: 'sound' }] },
        ],
        { shotOrder: [1, 0] },
      ),
    ).toThrow(
      /currentShots index 1 spatial: The first Shot.*currentShots index 0 sound: cannot inherit missing sound exit/,
    );
    expect(references.currentShots).toEqual(before);
    expect(() =>
      compile([
        { shotIndex: 1, continuityStates: [{ ...inherited, entryState: second.entryState }] },
      ]),
    ).toThrow();
    const reordered = compile(
      [
        { shotIndex: 1, continuityStates: [{ ...explicit, entryState: second.entryState }] },
        { shotIndex: 0, continuityStates: [inherited] },
      ],
      { shotOrder: [1, 0] },
    );
    expect(reordered.sequence.map((item) => item.shotId)).toEqual([
      before[1]!.plan.shotId,
      before[0]!.plan.shotId,
    ]);
    expect(
      reordered.shots.find((shot) => shot.shotId === before[0]!.plan.shotId)!.continuityIntents,
    ).toContainEqual(
      expect.objectContaining({ dimension: 'spatial', entryState: explicit.exitState }),
    );
  });

  it('synchronizes only the inherited neighbour entry after a local exit correction', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const original = structuredClone(references.currentShots!);
    const first = original[0]!.plan.continuityIntents.find(
      (state) => state.dimension === 'spatial',
    )!;
    const second = original[1]!.plan.continuityIntents.find(
      (state) => state.dimension === 'spatial',
    )!;
    const compile = (extraChanges: unknown[] = []) =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          proposalKind: 'revision',
          summary: '修正人物在门口的位置，保留下一镜动作。',
          openQuestions: [],
          shots: [],
          boundaries: [],
          sceneStartStates: [],
          sceneEndStates: [],
          shotChanges: [
            {
              shotIndex: 0,
              continuityStates: [
                {
                  dimension: 'spatial',
                  entryState: first.entryState,
                  exitState: '人物仍在门口，尚未回到桌边。',
                  note: '修正出口位置。',
                },
              ],
            },
            ...extraChanges,
          ],
        }),
        references,
      );
    const result = compile();
    expect(result.shots).toHaveLength(2);
    const neighbour = result.shots.find((shot) => shot.shotId === original[1]!.plan.shotId)!;
    expect(
      neighbour.continuityIntents.find((state) => state.dimension === 'spatial'),
    ).toMatchObject({
      entryState: '人物仍在门口，尚未回到桌边。',
      exitState: second.exitState,
      transition: second.transition,
    });
    expect(neighbour).toMatchObject({
      camera: original[1]!.plan.camera,
      performanceActions: original[1]!.plan.performanceActions,
      sound: original[1]!.plan.sound,
      timing: original[1]!.plan.timing,
    });
    expect(neighbour.continuityIntents.filter((state) => state.dimension !== 'spatial')).toEqual(
      original[1]!.plan.continuityIntents.filter((state) => state.dimension !== 'spatial'),
    );
    // An explicit incompatible neighbour state must be resolved, never overwritten.
    expect(() =>
      compile([
        {
          shotIndex: 1,
          continuityStates: [
            {
              dimension: 'spatial',
              entryState: '另一个明确位置',
              entryCut: 'maintain',
              exitState: second.exitState,
              note: '用户明确的入口。',
            },
          ],
        },
      ]),
    ).toThrow('exactly matching boundary state');
    expect(references.currentShots).toEqual(original);
  });

  it('does not synchronize a local exit across an existing jump', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    const first = initial.shots[0]!;
    makeCurrent(references, [
      {
        ...first,
        continuityIntents: first.continuityIntents.map((state) =>
          state.dimension === 'spatial' ? { ...state, transition: 'must_change' as const } : state,
        ),
      },
      initial.shots[1]!,
    ]);
    const original = structuredClone(references.currentShots!);
    const state = first.continuityIntents.find((item) => item.dimension === 'spatial')!;
    const result = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        proposalKind: 'revision',
        summary: '保留明确跳切。',
        openQuestions: [],
        shots: [],
        boundaries: [],
        sceneStartStates: [],
        sceneEndStates: [],
        shotChanges: [
          {
            shotIndex: 0,
            continuityStates: [
              {
                dimension: 'spatial',
                entryState: state.entryState,
                exitState: '仍在门外。',
                note: '保留跳切。',
              },
            ],
          },
        ],
      }),
      references,
    );
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0]!.shotId).toBe(first.shotId);
    expect(references.currentShots).toEqual(original);
  });

  it('updates actual spatial bindings in a local revision without rebuilding the shot', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const newAnchor = randomUUID();
    const context = {
      ...references,
      spatialAnchorIds: [...references.spatialAnchorIds, newAnchor],
    };
    const index = context.spatialAnchorIds.length - 1;
    const candidate = sceneShotModelOutputSchema.parse({
      proposalKind: 'revision',
      summary: '补齐本镜门口位置绑定。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [{ shotIndex: 0, spatialAnchorIndices: [0, index] }],
    });
    const result = compileSceneShotModelOutput(candidate, context);
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0]!.spatialAnchorIds).toEqual([context.spatialAnchorIds[0], newAnchor]);
    expect(result.shots[0]!.camera).toEqual(initial.shots[0]!.camera);
    expect(result.shots[0]!.performanceActions).toEqual(initial.shots[0]!.performanceActions);
    expect(result.shots[0]!.continuityIntents).toEqual(initial.shots[0]!.continuityIntents);
    candidate.shotChanges[0]!.spatialAnchorIndices = [index + 1];
    expect(() => compileSceneShotModelOutput(candidate, context)).toThrow('空间锚点');
  });

  it('edits camera fields when a valid sequence has no separate camera state dimension', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const candidate = sceneShotModelOutputSchema.parse({
      proposalKind: 'camera_patch',
      summary: '只拉开第一镜构图。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [
        {
          shotIndex: 0,
          camera: { lensIntent: '稍宽的双人中景' },
          cameraEntryState: '双人中景',
          cameraExitState: '双人中景',
        },
      ],
    });
    const result = compileSceneShotModelOutput(candidate, references);
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0]!.camera.lensIntent).toBe('稍宽的双人中景');
    expect(result.shots[0]!.continuityIntents).toEqual(initial.shots[0]!.continuityIntents);
    expect(result.shots[0]!.performanceActions).toEqual(initial.shots[0]!.performanceActions);
    expect(() =>
      compileSceneShotModelOutput(candidate, {
        ...references,
        requiredContinuityDimensions: ['camera'],
      }),
    ).toThrow('Required camera continuity');
  });

  it('rebinds verified spatial identities on retained plans before review and adoption', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const original = structuredClone(references.currentShots!);
    const oldId = references.spatialAnchorIds[0]!;
    const newId = randomUUID();
    const reboundReferences = {
      ...references,
      spatialAnchorIds: references.spatialAnchorIds.map((id) => (id === oldId ? newId : id)),
      spatialAnchorAliases: { [oldId]: newId },
    };
    const candidate = sceneShotModelOutputSchema.parse({
      proposalKind: 'revision',
      summary: '只调整第一镜时长。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [{ shotIndex: 0, targetDurationFrames: 300 }],
    });
    const result = compileSceneShotModelOutput(candidate, reboundReferences);
    expect(result.shots).toHaveLength(2);
    result.shots.forEach((shot, index) => {
      expect(shot.spatialAnchorIds).toEqual(
        initial.shots[index]!.spatialAnchorIds.map((id) => (id === oldId ? newId : id)),
      );
      expect(JSON.stringify([shot.eyelines, shot.attentionTargets, shot.camera])).not.toContain(
        oldId,
      );
      expect(shot.performanceActions).toEqual(initial.shots[index]!.performanceActions);
      expect(shot.continuityIntents).toEqual(initial.shots[index]!.continuityIntents);
      expect(shot.expectedCurrentVersionId).toBe(original[index]!.plan.shotPlanVersionId);
    });
    expect(JSON.stringify(compileShotBaselineContext(reboundReferences))).not.toContain(oldId);
    expect(references.currentShots).toEqual(original);
  });

  it('repairs stale coverage after a camera-only patch without regenerating other shot fields', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const updated = {
      ...references,
      coverageUnits: references.coverageUnits.map((unit) => ({
        ...unit,
        coverageUnitId: randomUUID(),
      })),
    };
    const candidate = sceneShotModelOutputSchema.parse({
      proposalKind: 'camera_patch',
      summary: '只改第一镜构图',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [
        {
          shotIndex: 0,
          camera: { lensIntent: '双人中景' },
          cameraEntryState: '双人中景',
          cameraExitState: '双人中景',
        },
      ],
    });
    let failure: unknown;
    try {
      compileSceneShotModelOutput(candidate, updated);
    } catch (error) {
      failure = error;
    }
    const repair = createShotCoverageBindingRepair({
      candidate,
      error: failure,
      allowExistingRevision: true,
      coverageUnitCount: updated.coverageUnits.length,
      sourcePrompt: '只修覆盖引用',
      references: updated,
    });
    expect(repair).not.toBeNull();
    const repaired = repair!.apply({
      patches: initial.shots.map((shot, shotIndex) => ({
        shotIndex,
        coverageUnitIndices: shot.anchors.coverageUnitIds.map((id) =>
          references.coverageUnits.findIndex((unit) => unit.coverageUnitId === id),
        ),
      })),
    });
    const result = compileSceneShotModelOutput(sceneShotModelOutputSchema.parse(repaired), updated);
    result.shots.forEach((shot, index) => {
      expect(shot.camera).toEqual({
        ...initial.shots[index]!.camera,
        ...(index === 0 ? { lensIntent: '双人中景' } : {}),
      });
      expect(shot.performanceActions).toEqual(initial.shots[index]!.performanceActions);
      expect(shot.continuityIntents).toEqual(initial.shots[index]!.continuityIntents);
      expect(shot.sound).toEqual(initial.shots[index]!.sound);
    });
    expect(result.sequence.map((item) => item.targetDurationFrames)).toEqual(
      initial.sequence.map((item) => item.targetDurationFrames),
    );
  });

  it('repairs revision coverage references without rewriting retained shot content', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(createTwoShotOutput(), references);
    makeCurrent(references, initial.shots);
    const revisedReferences = {
      ...references,
      coverageUnits: references.coverageUnits.map((unit) => ({
        ...unit,
        coverageUnitId: randomUUID(),
      })),
    };
    const candidate = sceneShotModelOutputSchema.parse({
      proposalKind: 'revision',
      summary: '只调整第一镜时长。',
      openQuestions: [],
      shots: [],
      boundaries: [],
      sceneStartStates: [],
      sceneEndStates: [],
      shotChanges: [{ shotIndex: 0, targetDurationFrames: 300 }],
    });
    let failure: unknown;
    try {
      compileSceneShotModelOutput(candidate, revisedReferences);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(ShotScreenplayCoverageError);
    const repair = createShotCoverageBindingRepair({
      candidate,
      error: failure,
      allowExistingRevision: true,
      coverageUnitCount: revisedReferences.coverageUnits.length,
      sourcePrompt: '正式覆盖单元更新；只修关联。',
      references: revisedReferences,
    });
    expect(repair).not.toBeNull();
    const validateBindings = new Ajv2020({ strict: false }).compile(repair!.parameters);
    expect(validateBindings({ patches: [{ shotIndex: 0, coverageUnitIndices: [0] }] })).toBe(false);
    expect(
      createShotCoverageBindingRepair({
        candidate: { ...candidate, shotOrder: [1, 0] },
        error: failure,
        allowExistingRevision: true,
        coverageUnitCount: revisedReferences.coverageUnits.length,
        sourcePrompt: '正式覆盖单元更新。',
        references: revisedReferences,
      }),
    ).toBeNull();
    const output = repair!.apply({
      patches: initial.shots.map((shot, shotIndex) => ({
        shotIndex,
        coverageUnitIndices: shot.anchors.coverageUnitIds.map((id) =>
          references.coverageUnits.findIndex((unit) => unit.coverageUnitId === id),
        ),
      })),
    });
    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      revisedReferences,
    );
    expect(proposal.shots).toHaveLength(2);
    proposal.shots.forEach((shot, index) => {
      expect(shot).toMatchObject({
        camera: initial.shots[index]!.camera,
        performanceActions: initial.shots[index]!.performanceActions,
        sound: initial.shots[index]!.sound,
        continuityIntents: initial.shots[index]!.continuityIntents,
      });
      expect(shot.anchors.coverageUnitIds).toEqual(
        initial.shots[index]!.anchors.coverageUnitIds.map(
          (id) =>
            revisedReferences.coverageUnits[
              references.coverageUnits.findIndex((unit) => unit.coverageUnitId === id)
            ]!.coverageUnitId,
        ),
      );
    });
    expect(proposal.sequence[0]!.targetDurationFrames).toBe(300);
    expect(proposal.sequence[1]!.targetDurationFrames).toBe(
      initial.sequence[1]!.targetDurationFrames,
    );
  });

  it('revises a shot internal state without silently changing its neighbour', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createTwoShotOutput()),
      references,
    );
    makeCurrent(references, initial.shots);
    const first = references.currentShots?.[0]?.plan;
    const second = references.currentShots?.[1]?.plan;
    const state = first?.continuityIntents.find((item) => item.dimension === 'spatial');
    if (state === undefined) throw new Error('Missing fixture continuity.');
    const revision = {
      boundaries: [],
      openQuestions: [],
      proposalKind: 'revision',
      sceneEndStates: [],
      sceneStartStates: [],
      shots: [],
      shotChanges: [
        {
          shotIndex: 0,
          continuityStates: [
            {
              ...state,
              entryState: '顾鸣立在门槛旁。',
              note: '人物先在门槛确认房内情况，再进入过道。',
            },
          ],
        },
      ],
      summary: '调整首镜的入场位置。',
    };
    const result = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(revision),
      references,
    );
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0]).toMatchObject({ shotId: first?.shotId, camera: first?.camera });
    expect(result.shots[0]?.continuityIntents).toContainEqual({
      ...state,
      entryState: '顾鸣立在门槛旁。',
      note: '人物先在门槛确认房内情况，再进入过道。',
    });
    expect(references.currentShots?.[1]?.plan).toEqual(second);
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          ...revision,
          sceneStartStates: [{ dimension: 'spatial', state: '顾鸣已在柜前。' }],
        }),
        references,
      ),
    ).toThrow(
      /conflicts with the submitted boundary state.*Explicit shot state: "顾鸣立在门槛旁。"; boundary state: "顾鸣已在柜前。"/,
    );
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          ...revision,
          shotChanges: [
            { shotIndex: 0, continuityStates: [{ ...state, exitState: '顾鸣已离开档案室。' }] },
          ],
        }),
        references,
      ),
    ).toThrow();
  });

  it('rejects a no-op boundary and endpoint revision', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createTwoShotOutput()),
      references,
    );
    makeCurrent(references, initial.shots);

    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          boundaries: [
            {
              afterShotIndex: 0,
              dimensions: [
                {
                  dimension: 'spatial',
                  state: '人物位于过道中部。',
                  transition: 'maintain',
                },
              ],
            },
          ],
          openQuestions: [],
          proposalKind: 'revision',
          sceneEndStates: [{ dimension: 'spatial', state: '顾鸣停在目标档案柜前。' }],
          sceneStartStates: [{ dimension: 'spatial', state: '顾鸣站在档案室门外。' }],
          shotChanges: [],
          shots: [],
          summary: '重复提交现有状态。',
        }),
        references,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('does not contain any actual'),
      }),
    );
  });

  it('rejects a boundary revision that omits a requested dimension', () => {
    const references = createReferences();
    const output = createTwoShotOutput();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(output),
      references,
    );
    makeCurrent(references, initial.shots);
    references.requiredContinuityDimensions = ['spatial', 'lighting'];

    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          boundaries: [
            {
              afterShotIndex: 0,
              dimensions: [
                { dimension: 'spatial', state: '人物停在档案柜前。', transition: 'maintain' },
              ],
            },
          ],
          openQuestions: [],
          proposalKind: 'revision',
          sceneEndStates: [],
          sceneStartStates: [],
          shotChanges: [],
          shots: [],
          summary: '漏掉灯光维度。',
        }),
        references,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('lighting'),
      }),
    );
  });

  it('merges a compact timing revision without repeating unchanged Shot fields', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createOutput()),
      references,
    );
    const draft = initial.shots[0];
    if (draft === undefined) throw new Error('Expected an initial Shot draft.');
    const current = buildShotPlanVersion({
      createdAt: '2026-09-01T00:00:00.000Z',
      current: null,
      draft,
      ids: {
        changeSetId: randomUUID(),
        impactAssessmentId: randomUUID(),
        versionId: randomUUID(),
      },
      lineage: { kind: 'original', sourceShotIds: [] },
      projectId: randomUUID(),
      reason: '建立镜头。',
    });
    references.baseShotSequenceVersionId = randomUUID();
    references.requiredContinuityDimensions = ['spatial'];
    references.currentShots = [
      {
        plan: current,
        sequenceItem: {
          ordinal: 0,
          productionCode: 'SH001',
          sequenceItemId: randomUUID(),
          shotPlanVersionId: current.shotPlanVersionId,
          targetDurationFrames: 240,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
      },
    ];

    const proposal = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse({
        boundaries: [],
        openQuestions: [],
        proposalKind: 'revision',
        sceneEndStates: [],
        sceneStartStates: [],
        shotChanges: [
          {
            shotIndex: 0,
            targetDurationFrames: 300,
          },
        ],
        shots: [],
        summary: '只调整时长与灯光连续性。',
      }),
      references,
    );

    expect(proposal.sequence).toEqual([
      expect.objectContaining({ shotId: current.shotId, targetDurationFrames: 300 }),
    ]);
    expect(proposal.shots).toHaveLength(1);
    expect(proposal.shots[0]).toMatchObject({
      camera: current.camera,
      expectedCurrentVersionId: current.shotPlanVersionId,
      purpose: current.purpose,
      shotId: current.shotId,
      timing: { targetDurationFrames: 300 },
    });
    expect(proposal.shots[0]?.continuityIntents).toEqual(
      expect.arrayContaining([expect.objectContaining({ dimension: 'spatial' })]),
    );
  });

  it('rejects model arithmetic that misses the creator requested total frame count', () => {
    const references = createReferences();
    const initial = compileSceneShotModelOutput(
      sceneShotModelOutputSchema.parse(createOutput()),
      references,
    );
    const draft = initial.shots[0];
    if (draft === undefined) throw new Error('Expected an initial Shot draft.');
    const current = buildShotPlanVersion({
      createdAt: '2026-09-01T00:00:00.000Z',
      current: null,
      draft,
      ids: {
        changeSetId: randomUUID(),
        impactAssessmentId: randomUUID(),
        versionId: randomUUID(),
      },
      lineage: { kind: 'original', sourceShotIds: [] },
      projectId: randomUUID(),
      reason: '建立镜头。',
    });
    references.baseShotSequenceVersionId = randomUUID();
    references.currentShots = [
      {
        plan: current,
        sequenceItem: {
          ordinal: 0,
          productionCode: 'SH001',
          sequenceItemId: randomUUID(),
          shotPlanVersionId: current.shotPlanVersionId,
          targetDurationFrames: 240,
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
      },
    ];
    references.requestedTotalDurationFrames = 300;

    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          boundaries: [],
          openQuestions: [],
          proposalKind: 'revision',
          sceneEndStates: [],
          sceneStartStates: [],
          shotChanges: [{ shotIndex: 0, targetDurationFrames: 280 }],
          shots: [],
          summary: '调整总时长。',
        }),
        references,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('requested exactly 300 frames'),
      }),
    );
  });

  it('rejects a revision that references an unknown current Shot index', () => {
    const references = createReferences();
    references.baseShotSequenceVersionId = randomUUID();
    references.currentShots = [];
    expect(() =>
      compileSceneShotModelOutput(
        sceneShotModelOutputSchema.parse({
          boundaries: [],
          openQuestions: [],
          proposalKind: 'revision',
          sceneEndStates: [],
          sceneStartStates: [],
          shotChanges: [{ shotIndex: 3, targetDurationFrames: 120 }],
          shots: [],
          summary: '修改不存在的镜头。',
        }),
        references,
      ),
    ).toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});

function makeCurrent(
  references: Mutable<SceneShotReferenceContext>,
  drafts: ReturnType<typeof compileSceneShotModelOutput>['shots'],
): void {
  const projectId = randomUUID();
  references.baseShotSequenceVersionId = randomUUID();
  references.currentShots = drafts.map((draft, ordinal) => {
    const plan = buildShotPlanVersion({
      createdAt: '2026-09-01T00:00:00.000Z',
      current: null,
      draft,
      ids: {
        changeSetId: randomUUID(),
        impactAssessmentId: randomUUID(),
        versionId: randomUUID(),
      },
      lineage: { kind: 'original', sourceShotIds: [] },
      projectId,
      reason: '建立镜头。',
    });
    return {
      plan,
      sequenceItem: {
        ordinal,
        productionCode: `SH${String(ordinal + 1).padStart(3, '0')}`,
        sequenceItemId: randomUUID(),
        shotPlanVersionId: plan.shotPlanVersionId,
        targetDurationFrames: draft.timing.targetDurationFrames,
        transitionIn: draft.editorial.transitionIn,
        transitionOut: draft.editorial.transitionOut,
      },
    };
  });
}

function createReferences(): Mutable<SceneShotReferenceContext> {
  const actionId = randomUUID();
  const dialogueId = randomUUID();
  const beatId = randomUUID();
  return {
    scriptElements: [
      { elementId: actionId, kind: 'action', scriptBeatId: beatId },
      { elementId: dialogueId, kind: 'dialogue', scriptBeatId: beatId },
    ],
    baseShotSequenceVersionId: null,
    cinematicConceptIds: ['nos.cinema.staging.axis', 'nos.cinema.composition.attention_target'],
    cameraTechniqueIndices: { angle: [], composition: [1], movement: [] },
    coverageUnits: [
      {
        actionBlockIds: [actionId],
        coverageUnitId: randomUUID(),
        dialogueLineIds: [dialogueId],
        required: true,
        scriptBeatIds: [beatId],
      },
    ],
    currentShots: null,
    frameRate: { denominator: 1, numerator: 24 },
    heightPixels: 1080,
    privacy: 'local_only',
    propositionIds: [randomUUID()],
    requiredContinuityDimensions: [],
    requestedTotalDurationFrames: null,
    scaleConceptIds: ['nos.cinema.camera.shot_scale.wide'],
    sceneRef: { scriptSceneId: randomUUID(), version: 1 },
    spatialAnchorIds: [randomUUID(), randomUUID()],
    eyelineSourceSubjectIndices: [0],
    subjects: [
      {
        lookBindingVersionId: null,
        storyEntityId: randomUUID(),
        visualLookVersionId: randomUUID(),
      },
    ],
    upstream: {
      cinematicVocabularyReleaseId: 'nos.cinematic:v1',
      coveragePlanVersionId: randomUUID(),
      deliveryBriefReleaseId: randomUUID(),
      directingKnowledgeBindingVersionId: randomUUID(),
      directingProfileVersionId: randomUUID(),
      directingRulePackReleaseId: 'nos.directing-rules:v1',
      sceneDramaticAnalysisVersionId: randomUUID(),
      scriptReleaseId: randomUUID(),
      stagingPlanVersionId: randomUUID(),
      visualBibleReleaseId: randomUUID(),
    },
    widthPixels: 1920,
  };
}

function createTwoShotOutput(): SceneShotModelOutput {
  const output = createOutput();
  const template = output.shots[0];
  if (template === undefined) throw new Error('Expected a full Shot template.');
  return {
    ...output,
    boundaries: [
      {
        afterShotIndex: 0,
        dimensions: [{ dimension: 'spatial', state: '人物位于过道中部。', transition: 'maintain' }],
      },
    ],
    shots: [
      { ...template },
      { ...template, sound: { ...template.sound, dialogueElementIndices: [] } },
    ],
  };
}

function createOutput(): SceneShotModelOutput {
  return {
    boundaries: [],
    openQuestions: ['推门后是否让门外的海风声立刻消失？'],
    proposalKind: 'full',
    sceneEndStates: [{ dimension: 'spatial', state: '顾鸣停在目标档案柜前。' }],
    sceneStartStates: [{ dimension: 'spatial', state: '顾鸣站在档案室门外。' }],
    shotChanges: [],
    shots: [
      {
        alternativeCoverageBoundary: '如果空间无法连续调度，只在顾鸣发现档案柜时切一次。',
        attentionTargets: [{ index: 0, kind: 'subject' }],
        camera: {
          angleTechniqueIndex: null,
          axisStrategy: 'preserve',
          cameraHeight: 'eye_level',
          compositionTechniqueIndices: [1],
          depthOfFieldIntent: '人物清晰，远处档案柜逐步进入可辨认范围。',
          focusTarget: { index: 0, kind: 'subject' },
          lensIntent: '中等焦段贴近人物移动，同时保留档案室纵深。',
          movementTechniqueIndices: [],
          scaleIndex: 0,
          screenDirection: 'left_to_right',
        },
        controlCapabilities: ['camera_path', 'character_reference', 'location_reference'],
        coverageUnitIndices: [0],
        scriptElementIndices: [0, 1],
        directorRationale: '连续移动让空间探索与人物犹疑保持在同一股压力里。',
        editorial: {
          cutInMotivation: '顾鸣推开档案室门。',
          cutOutMotivation: '他在目标柜前停住。',
          rhythmRole: 'establish',
          transitionIn: 'cut',
          transitionOut: 'cut',
        },
        emotionalTarget: '观众跟着顾鸣进入未知空间，逐步感到不安。',
        eyelines: [{ fromSubjectIndex: 0, target: { index: 1, kind: 'spatial_anchor' } }],
        explorationDirections: ['可以调整跟拍距离，但保持完整的空间运动。'],
        handleInFrames: 12,
        handleOutFrames: 12,
        maximumDurationFrames: 288,
        minimumDurationFrames: 192,
        performanceActions: ['推门后放慢脚步，目光沿档案柜编号移动。'],
        propositionIndices: [0],
        purpose: '用一个连续镜头完成入场、空间建立和目标锁定。',
        sound: {
          ambienceIntent: '门外海风逐渐被室内低频嗡鸣取代。',
          audiblePerspective: 'subjective',
          dialogueElementIndices: [1],
          postLapFrames: 0,
          preLapFrames: 0,
          silenceRequired: false,
          soundIntents: ['脚步声随人物深入变得更清晰。'],
        },
        spatialAnchorIndices: [0, 1],
        subjectIndices: [0],
        targetDurationFrames: 240,
        targetMedia: 'storyboard_image',
      },
    ],
    summary: '用一个约十秒的长镜头完成入场、空间建立和目标锁定。',
  };
}

type Mutable<T> = {
  -readonly [K in keyof T]: T[K] extends readonly (infer Item)[] ? Item[] : T[K];
};

function compactFullOutput(output: SceneShotModelOutput) {
  return {
    proposalKind: 'full' as const,
    summary: output.summary,
    openQuestions: output.openQuestions,
    shots: output.shots,
    sceneStartStates: output.sceneStartStates,
    sceneEndStates: output.sceneEndStates,
    boundaries: output.boundaries.map((boundary) => ({
      dimensions: boundary.dimensions.map(
        (change): { dimension: typeof change.dimension; state: string; nextState?: string } =>
          change.transition === 'maintain'
            ? { dimension: change.dimension, state: change.state }
            : {
                dimension: change.dimension,
                state: change.beforeState,
                nextState: change.afterState,
              },
      ),
    })),
  };
}

function perShotFullOutput(output: SceneShotModelOutput) {
  return {
    proposalKind: 'full' as const,
    summary: output.summary,
    openQuestions: output.openQuestions,
    shots: output.shots.map((shot, shotIndex) => ({
      ...shot,
      continuityStates: output.sceneStartStates.map((start) => {
        const previous = output.boundaries[shotIndex - 1]?.dimensions.find(
          (state) => state.dimension === start.dimension,
        );
        const next = output.boundaries[shotIndex]?.dimensions.find(
          (state) => state.dimension === start.dimension,
        );
        const exitState = next
          ? next.transition === 'maintain'
            ? next.state
            : next.beforeState
          : output.sceneEndStates.find((state) => state.dimension === start.dimension)!.state;
        return previous?.transition === 'maintain'
          ? { dimension: start.dimension, entryFromPreviousExit: true as const, exitState }
          : {
              dimension: start.dimension,
              entryState:
                previous?.transition === 'must_change' ? previous.afterState : start.state,
              exitState,
            };
      }),
    })),
  };
}
