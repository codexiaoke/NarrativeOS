import Ajv2020 from 'ajv/dist/2020';
import { stagingReviewDirectorIndexMap } from './staging-source-review';
import { describe, expect, it } from 'vitest';

import { createStagingSourceReview, stagingSourceReviewSchema } from './staging-source-review';

const material = {
  scene: { heading: '内 修伞铺 夜', scriptElements: [{ index: 1, text: '小林推门进来。' }] },
  subjects: [{ index: 4, name: '小林', description: '来还钥匙', looks: ['无关装造'] }],
  spatialAnchors: [{ index: 7, label: '门外', subjectIndex: 4 }],
  staging: {
    movements: [{ index: 2, order: 0, sourceAction: { index: 1, text: '小林推门进来。' } }],
    participants: [{ subjectIndex: 4, entryAnchorIndex: 7 }],
    spatialAxis: '门到柜台',
    entryStateMeaning: '首个动作之前',
  },
  currentShots: ['旧候选'],
  instruction: '写分镜',
};
const options = {
  contextJson: JSON.stringify(material),
  sourceVersions: { script: 'v1', staging: 'v2', scene: 'scene-1' },
  modelPolicy: { id: 'model', reasoningEffort: 'low' },
};
const blocked = {
  verdict: 'blocked',
  findings: [
    {
      kind: 'anchor_meaning_mismatch',
      movementIndices: [2],
      participantIndices: [0],
      anchorIndices: [7],
      explanation: '入口语义矛盾。',
    },
  ],
};

describe('formal staging source review', () => {
  it('includes scene boundaries and validates evidence for conflicting coverage events', () => {
    const review = createStagingSourceReview({
      ...options,
      contextJson: JSON.stringify({
        ...material,
        scene: {
          ...material.scene,
          entryText: '小林在门外。',
          exitText: '小林推门进入，灯仍亮着。',
          coverageUnits: [{ index: 3, purpose: '小林关灯离开。', scriptElementIndices: [1] }],
        },
      }),
    });
    expect(review.material.scene.exitText).toBe('小林推门进入，灯仍亮着。');
    expect(review.material.scene.coverageUnits?.[0]?.purpose).toBe('小林关灯离开。');
    const finding = {
      kind: 'coverage_action_mismatch',
      movementIndices: [],
      participantIndices: [],
      anchorIndices: [],
      coverageIndices: [3],
      explanation: '覆盖设计新增了与本场终态不符的关灯离开。',
    };
    expect(review.parse({ verdict: 'blocked', findings: [finding] }).findings).toEqual([finding]);
    for (const coverageIndices of [[], [0], [3, 3]])
      expect(() =>
        review.parse({ verdict: 'blocked', findings: [{ ...finding, coverageIndices }] }),
      ).toThrow();
    expect(() =>
      createStagingSourceReview(options).parse({ verdict: 'blocked', findings: [finding] }),
    ).toThrow();
  });

  it('includes authored source evidence but excludes unrelated creation history and looks', () => {
    const review = createStagingSourceReview(options);
    expect(review.material.staging.movements[0]).toEqual(material.staging.movements[0]);
    expect(review.userPrompt).toContain('小林推门进来。');
    expect(review.userPrompt).not.toMatch(/旧候选|写分镜|无关装造/);
    expect(review.systemPrompt).toContain('隔案板接触物件');
    expect(review.systemPrompt).toContain('不能把执行者的身体锚点改成对方座位');
    expect(review.systemPrompt).toContain('多条 movement 共同覆盖');
    expect(review.systemPrompt).toContain('不审判正式剧本本身是否省略了微动作');
    expect(review.systemPrompt).toContain('盖上盖”不等于密封');
    expect(review.parse(blocked)).toEqual(blocked);
    expect(review.parse({ verdict: 'consistent', findings: [] })).toEqual({
      verdict: 'consistent',
      findings: [],
    });
  });

  it('audits scene directing while excluding an unrepairable whole-film profile conflict', () => {
    const review = createStagingSourceReview({
      ...options,
      contextJson: JSON.stringify({
        ...material,
        directing: {
          projectProfileGuidance: {
            soundPrinciples: ['收音机保持关闭，留给下一场。'],
            rhythm: '克制。',
          },
          scenePlan: {
            editorialRisks: ['本场收音机保持关闭。'],
            objective: '让老歌继续播放。',
          },
        },
        scene: {
          ...material.scene,
          scriptElements: [{ index: 6, text: '她打开收音机，慢慢调过三路电台。' }],
        },
      }),
    });
    const directorChecks = [
      {
        directingFieldPath: 'editorialRisks.0',
        verdict: 'conflict' as const,
        scriptElementIndices: [6],
        explanation: '正式剧本要求打开并调台，当前场剪辑风险却要求本场保持关闭。',
      },
      {
        directingFieldPath: 'objective',
        verdict: 'consistent' as const,
        scriptElementIndices: [],
        explanation: '继续播放老歌没有改变正式事件。',
      },
    ];
    const finding = {
      kind: 'director_principle_mismatch' as const,
      movementIndices: [],
      participantIndices: [],
      anchorIndices: [],
      scriptElementIndices: [6],
      directingFieldPaths: ['editorialRisks.0'],
      explanation: directorChecks[0]!.explanation,
    };

    expect(review.parse({ verdict: 'blocked', findings: [], directorChecks })).toEqual({
      verdict: 'blocked',
      findings: [finding],
      directorChecks,
    });
    expect(
      review.parse({
        verdict: 'consistent',
        findings: [],
        directorChecks: [
          {
            ...directorChecks[0]!,
            verdict: 'consistent',
            scriptElementIndices: [],
            explanation:
              'editorialRisks.0 keeps the radio off, while scriptElements 6 turns it on. This is a clear factual conflict and directly negates the scripted event.',
          },
          directorChecks[1],
        ],
      }),
    ).toMatchObject({
      verdict: 'blocked',
      findings: [
        {
          kind: 'director_principle_mismatch',
          scriptElementIndices: [6],
          directingFieldPaths: ['editorialRisks.0'],
        },
      ],
      directorChecks: [
        { directingFieldPath: 'editorialRisks.0', verdict: 'conflict' },
        { directingFieldPath: 'objective', verdict: 'consistent' },
      ],
    });
    expect(
      review.parse({
        verdict: 'blocked',
        findings: [],
        directorChecks: [
          {
            ...directorChecks[0]!,
            scriptElementIndices: [],
            explanation: '只说感觉可疑，没有引用任何正式剧本段落。',
          },
          directorChecks[1],
        ],
      }),
    ).toMatchObject({
      verdict: 'consistent',
      findings: [],
      directorChecks: [
        { directingFieldPath: 'editorialRisks.0', verdict: 'consistent' },
        { directingFieldPath: 'objective', verdict: 'consistent' },
      ],
    });
    expect(review.material.directing).toEqual({
      editorialRisks: ['本场收音机保持关闭。'],
      objective: '让老歌继续播放。',
    });
    expect(review.userPrompt).toContain('本场收音机保持关闭');
    expect(review.userPrompt).not.toContain('留给下一场');
    expect(JSON.stringify(review.parameters)).not.toContain('soundPrinciples');
    expect(review.systemPrompt).toContain('director_principle_mismatch');
    expect(() =>
      review.parse({
        verdict: 'blocked',
        findings: [],
        directorChecks: [
          { ...directorChecks[0]!, directingFieldPath: 'editorialRisks.9' },
          directorChecks[1],
        ],
      }),
    ).toThrow();
  });

  it('accepts a verbose model explanation and stores a bounded canonical finding', () => {
    const review = createStagingSourceReview(options);
    const explanation = '入口与动作终点存在直接冲突。'.repeat(100);
    const validate = new Ajv2020({ strict: false }).compile(review.parameters);
    const output = {
      ...blocked,
      findings: [{ ...blocked.findings[0], explanation }],
      directorChecks: [],
    };

    expect(validate(output), JSON.stringify(validate.errors)).toBe(true);
    const parsed = review.parse(output);
    expect(parsed.findings[0]!.explanation.length).toBeLessThanOrEqual(900);
    expect(parsed.findings[0]!.explanation.endsWith('…')).toBe(true);
    expect(stagingSourceReviewSchema.parse(parsed)).toEqual(parsed);
  });

  it('requires exact source indices, actual evidence and consistent verdicts', () => {
    const review = createStagingSourceReview(options);
    for (const findings of [
      [{ ...blocked.findings[0], movementIndices: [0] }],
      [{ ...blocked.findings[0], participantIndices: [4] }],
      [{ ...blocked.findings[0], anchorIndices: [4] }],
      [{ ...blocked.findings[0], anchorIndices: [7, 7] }],
      [{ ...blocked.findings[0], movementIndices: [], participantIndices: [], anchorIndices: [] }],
    ])
      expect(() => review.parse({ verdict: 'blocked', findings })).toThrow();
    expect(review.parse({ verdict: 'blocked', findings: [] })).toEqual({
      verdict: 'consistent',
      findings: [],
    });
    expect(review.parse({ ...blocked, verdict: 'consistent' }).verdict).toBe('blocked');
    const empty = createStagingSourceReview({
      ...options,
      contextJson: JSON.stringify({
        ...material,
        spatialAnchors: [],
        staging: { ...material.staging, movements: [], participants: [] },
      }),
    });
    expect(empty.parse({ verdict: 'consistent', findings: [] }).verdict).toBe('consistent');
    expect(() => empty.parse(blocked)).toThrow();
  });

  it('reuses only the same formal sources and model policy, regardless of instructions and old shots', () => {
    const key = createStagingSourceReview(options).cacheKey;
    expect(
      createStagingSourceReview({
        ...options,
        contextJson: JSON.stringify({
          ...material,
          instruction: '改用远景',
          currentShots: ['另一候选'],
        }),
      }).cacheKey,
    ).toBe(key);
    for (const changed of [
      { ...options, sourceVersions: { ...options.sourceVersions, staging: 'v3' } },
      { ...options, sourceVersions: { ...options.sourceVersions, scene: 'scene-2' } },
      { ...options, modelPolicy: { ...options.modelPolicy, reasoningEffort: 'medium' } },
      {
        ...options,
        contextJson: JSON.stringify({
          ...material,
          scene: { ...material.scene, heading: '外 修伞铺 夜' },
        }),
      },
      {
        ...options,
        contextJson: JSON.stringify({
          ...material,
          directing: { scenePlan: { conflict: '收音机是本场的情感对手。' } },
        }),
      },
    ])
      expect(createStagingSourceReview(changed).cacheKey).not.toBe(key);

    expect(
      createStagingSourceReview({
        ...options,
        contextJson: JSON.stringify({
          ...material,
          directing: {
            projectProfileGuidance: { soundPrinciples: ['收音机在本场打开。'] },
          },
        }),
      }).cacheKey,
    ).toBe(key);
  });

  it('rejects ambiguous indices and over-budget sources without silent truncation', () => {
    expect(() =>
      createStagingSourceReview({
        ...options,
        contextJson: JSON.stringify({
          ...material,
          spatialAnchors: [material.spatialAnchors[0], material.spatialAnchors[0]],
        }),
      }),
    ).toThrow('ambiguous record indices');
    expect(() =>
      createStagingSourceReview({
        ...options,
        contextJson: JSON.stringify({
          ...material,
          scene: { heading: '夜', scriptElements: [{ index: 1, text: '原'.repeat(45_001) }] },
        }),
      }),
    ).toThrow('not truncated');
  });
});

it('maps interleaved review element references to the separate director action and dialogue lists', () => {
  expect(
    stagingReviewDirectorIndexMap([
      { kind: 'action' },
      { kind: 'dialogue' },
      { kind: 'action' },
      { kind: 'dialogue' },
      { kind: 'action' },
    ]),
  ).toEqual([
    { reviewElementIndex: 0, directorActionBlockIndex: 0 },
    { reviewElementIndex: 1, directorDialogueLineIndex: 0 },
    { reviewElementIndex: 2, directorActionBlockIndex: 1 },
    { reviewElementIndex: 3, directorDialogueLineIndex: 1 },
    { reviewElementIndex: 4, directorActionBlockIndex: 2 },
  ]);
});
