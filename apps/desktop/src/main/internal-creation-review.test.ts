import { ToolSchema } from '@modelcontextprotocol/sdk/types.js';
import Ajv2020 from 'ajv/dist/2020.js';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  CREATION_GROUNDING_REVIEW,
  NARRATIVE_CONTINUITY_REVIEW,
  SCREENPLAY_CONTINUITY_REVIEW,
  STORY_GROUNDING_REVIEW,
  STORYLINE_CONTINUITY_REVIEW,
  reviewCreationCandidate,
} from './internal-creation-review';
import type { CharacterPromptModelRequest } from './character-prompt-preparation';
function fixture() {
  const candidate = { synopsis: '他拿着黄伞。随后从伞架拿起同一把黄伞。', title: '原题' };
  const issue = {
    path: ['synopsis'],
    kind: 'continuity',
    candidateQuote: '他拿着黄伞',
    relatedCandidateQuote: '从伞架拿起同一把黄伞',
    reason: '持有状态未交代变化',
  };
  const generate = vi
    .fn<(request: CharacterPromptModelRequest) => Promise<unknown>>()
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }] })
    .mockResolvedValue({ issues: [], uncertainties: [] });
  return {
    candidate,
    issue,
    generate,
    record: vi.fn<(stage: string, value: unknown) => Promise<void>>().mockResolvedValue(undefined),
    source: { userRequest: '补足动作衔接，原题不变', context: '他拿起黄伞，走进雨里。' },
    schema: z.object({ synopsis: z.string(), title: z.string() }).strict(),
    policy: CREATION_GROUNDING_REVIEW,
  };
}
test('one field repair keeps the remaining candidate unchanged and verifies the repaired text', async () => {
  const f = fixture();
  const result = await reviewCreationCandidate(f);
  expect(result).toMatchObject({
    candidate: { title: '原题', synopsis: '他拿起黄伞，走进雨里。' },
    quality: { accepted: true, repairAttempts: 1, scope: 'facts_and_continuity' },
  });
  expect(f.generate).toHaveBeenCalledTimes(3);
  expect(f.record.mock.calls.map((c) => c[0])).toEqual([
    'candidate-0',
    'review-references-0',
    'review-0',
    'validated-issues-0',
    'repair-patches-0',
    'repair-0',
    'candidate-1',
    'review-references-1',
    'review-1',
    'validated-issues-1',
  ]);
  const followup = JSON.parse(f.generate.mock.calls[2]![0].userPrompt);
  expect(followup.previousIssues).toEqual([f.issue]);
  expect(followup.candidate.synopsis).toBe('[c1]他拿起黄伞，走进雨里。');
});
test('uncertainties alone do not trigger a rewrite or imply full literary quality', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({ issues: [], uncertainties: ['还需试读判断节奏'] });
  expect(await reviewCreationCandidate(f)).toMatchObject({
    candidate: f.candidate,
    quality: { repairAttempts: 0, uncertainties: ['还需试读判断节奏'] },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('lets a domain policy downgrade permitted creative elaboration without spending a repair', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        path: ['synopsis'],
        kind: 'unsupported_fact',
        candidateQuote: '他拿着黄伞。',
        sourceQuote: '补足动作衔接',
        reason: '候选补全了可见细节。',
      },
    ],
    uncertainties: [],
  });

  await expect(
    reviewCreationCandidate({
      ...f,
      policy: {
        ...f.policy,
        isNonBlockingIssue: (issue) => issue.kind === 'unsupported_fact',
      },
    }),
  ).resolves.toMatchObject({
    candidate: f.candidate,
    quality: { accepted: true, repairAttempts: 0 },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('a negated direct-conflict phrase remains a non-blocking uncertainty', async () => {
  const f = fixture();
  const uncertainty = '属于候选新增内容，但未与用户约束直接冲突，是否保留仍需确认。';
  f.generate.mockReset().mockResolvedValue({ issues: [], uncertainties: [uncertainty] });
  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: { repairAttempts: 0, uncertainties: [uncertainty] },
  });
});

test('drops an uncertainty that quotes text absent from the current candidate and source', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: ['第二场 [c3] “让两人蹲着背对镜头半拍”仍含导演指令。'],
  });
  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: { accepted: true, uncertainties: [] },
  });
});

test('removes internal evidence labels from a grounded uncertainty', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: ['[c1] “他拿着黄伞”与后续动作之间仍有多种合理解释。'],
  });
  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: { uncertainties: ['“他拿着黄伞”与后续动作之间仍有多种合理解释。'] },
  });
});

test('does not reject a storyline because outcome omits or repeats action wording', async () => {
  const f = fixture();
  const candidate = {
    events: [
      {
        action: '林书白当场写下自证，交给探目。',
        outcome: '林书白的退路被封死，只能去茶楼赴约。',
      },
    ],
  };
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        path: ['events', 0, 'outcome'],
        kind: 'continuity',
        candidateQuote: candidate.events[0]!.outcome,
        relatedCandidateQuote: candidate.events[0]!.action,
        reason: 'outcome 省略了 action 已经写明的写作动作。',
      },
    ],
    uncertainties: [],
  });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z
      .object({
        events: z.array(z.object({ action: z.string(), outcome: z.string() }).strict()),
      })
      .strict(),
  });
  expect(result).toMatchObject({
    candidate,
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('非阻断性文字复核')],
    },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test.each([
  {
    kind: 'continuity',
    reason: '同一个店内暗下来的状态连续描述两次，属于文字复述而不是新动作推进。',
  },
  {
    kind: 'user_constraint',
    reason: '“她没去拿纸箱”与“纸箱一动没动”是同一动作决策的两次文字表述，不构成新的可见动作。',
  },
])('keeps pure prose repetition non-blocking: $reason', async ({ kind, reason }) => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        path: ['synopsis'],
        kind,
        candidateQuote: '他拿着黄伞。',
        relatedCandidateQuote: '随后从伞架拿起同一把黄伞。',
        reason,
      },
    ],
    uncertainties: [],
  });

  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('非阻断性文字复核')],
    },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('downgrades a contradiction whose reason admits the destinations are semantically identical', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        path: ['synopsis'],
        kind: 'contradiction',
        candidateQuote: '他拿着黄伞。',
        relatedCandidateQuote: '随后从伞架拿起同一把黄伞。',
        reason:
          '两处均落在妈妈住处，但后一处用妹妹家指代收容点虽语义成立，与前一处只在叙述重点上略有偏差。',
      },
    ],
    uncertainties: [],
  });

  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('非阻断性文字复核')],
    },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('does not retry an issue whose own review says the historical problem is fixed', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        path: ['synopsis'],
        kind: 'continuity',
        candidateQuote: '他拿着黄伞。',
        relatedCandidateQuote: '随后从伞架拿起同一把黄伞。',
        affectedTexts: [],
        reason: '上一轮问题已经修好，修复已生效，无残留。',
      },
    ],
    uncertainties: [],
  });

  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('修复已生效')],
    },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('does not repair an issue whose own reason says it is only a non-error reminder', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        path: ['synopsis'],
        kind: 'user_constraint',
        candidateQuote: '他拿着黄伞。',
        relatedCandidateQuote: '随后从伞架拿起同一把黄伞。',
        affectedTexts: [{ path: ['title'], quote: '原题' }],
        reason: '经核没有违反用户要求，无强制事实错误，仅作为表达边界提醒。',
      },
    ],
    uncertainties: [],
  });

  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('非阻断性文字复核')],
    },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('does not repair an issue that the same semantic review explicitly withdraws', async () => {
  const f = fixture();
  const reason = '重新审视：实际没有发现持有与转移上的硬矛盾。撤销此条。';
  f.generate.mockReset().mockResolvedValueOnce({
    issues: [
      {
        textId: 'c1',
        counterEvidenceTextIds: ['c2'],
        affectedTextIds: [],
        kind: 'continuity',
        stateCheck: {
          subject: '黄伞',
          dimension: 'possession',
          before: '手中',
          after: '仍在手中',
          reading: 'enacted',
        },
        reason,
      },
    ],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: '手中',
        after: '仍在手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: ['c1'],
        explanation: '持有关系连续。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('撤销此条')],
    },
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('screenplay review policy allows routine action compression but retains factual checks', () => {
  expect(SCREENPLAY_CONTINUITY_REVIEW.policy).toBe('screenplay-semantic-narrative-state-v9');
  expect(SCREENPLAY_CONTINUITY_REVIEW.crossFieldScope).toBe(false);
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('场景切换可以压缩');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('状态互斥');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('productionNotes 是专用制作备注字段');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain(
    'elements 必须实际包含对应声音原文、对白或动作',
  );
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain(
    '候选因只提交差异片段而删除 currentScene 的未授权内容',
  );
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain(
    '候选把同一 characterKey 的人物写成其他姓名时属于明确身份冲突',
  );
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain(
    '没有接话或没有抬头，都是对声音的正常反应',
  );
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain(
    '明确写出发声者的身体、可见位置、现场动作',
  );
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('跨场必须追踪同一门');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('从门底缝穿过');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('明确“再”调一次音量');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain('合上但未封纸箱后直接托底抱走');
  expect(SCREENPLAY_CONTINUITY_REVIEW.systemPrompt).toContain(
    '候选仍在任一场次字段写出被排除内容',
  );
});

test('story review does not invent possession or reject an established offscreen destination', () => {
  expect(STORY_GROUNDING_REVIEW.policy).toBe('story-facts-and-continuity-v6');
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain('当前持有人不自动等于最终归属人');
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain(
    '是相容的结果性省略，不要求每个字段重复施动者',
  );
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain(
    '以门作语法主语，不等于正文明确声明门自动关闭',
  );
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain('不能用目的地是甲家、甲与持有人同行');
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain(
    '不得在 stateChecks 中把未写出的交接描述成已经发生',
  );
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain('正式目标只给出目的地或最终归属人');
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain('不能从相邻摆放、衬垫、使用关系');
  expect(STORY_GROUNDING_REVIEW.systemPrompt).toContain('被原文明示属于同一人的私物');
});

test('storyline review treats a different name for a formal character as an identity conflict', () => {
  expect(STORYLINE_CONTINUITY_REVIEW.systemPrompt).toContain(
    '候选把同一 characterKey 的人物写成其他姓名时属于明确身份冲突',
  );
  expect(STORYLINE_CONTINUITY_REVIEW.systemPrompt).toContain('不能只放 uncertainties');
});

test('an explicitly asserted constraint violation cannot pass as an uncertainty', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [
      'Event [c1] directly shows the mother on camera despite [s1]. This appears to be a direct conflict and the most significant constraint violation.',
    ],
    stateChecks: [
      {
        subject: '人物是否出镜',
        dimension: 'presentation',
        before: '妈妈不出镜',
        after: '妈妈靠在门边说话',
        reading: 'enacted',
        status: 'consistent',
        evidence: [{ origin: 'candidate', path: ['synopsis'], quote: '他拿着黄伞。' }],
        explanation: '模型错误地把冲突写成了不确定项。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: STORYLINE_CONTINUITY_REVIEW }),
  ).rejects.toThrow('必须放入 issues');
});

test('a retained item from an explicit only-keep request cannot pass as an uncertainty', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [
      '按用户最新要求只保留收音机和纸箱，但剧本仍保留旧报纸，是否需要清零由宿主判断。',
    ],
    stateChecks: [],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: SCREENPLAY_CONTINUITY_REVIEW }),
  ).rejects.toThrow('必须放入 issues');
});

test('screenplay fact review does not apply a literary-body style rule to production notes', async () => {
  const f = fixture();
  const candidate = {
    elements: [{ kind: 'action', text: '阿苓打开收音机，沙沙声响了两拍。' }],
    productionNotes: '沙沙底噪在拨旋钮之前要响足两拍，让人体会到机器不需要预热。',
  };
  const source = { userRequest: '文学剧本正文不写景别、运镜等导演向表述。' };
  const reason =
    'productionNotes 里的“让人体会到”面向观众，属于导演向表达，与文学剧本正文要求擦边。';
  f.generate.mockReset().mockResolvedValue({
    issues: [
      {
        path: ['productionNotes'],
        kind: 'user_constraint',
        candidateQuote: candidate.productionNotes,
        sourceQuote: source.userRequest,
        stateCheckIndices: [0],
        reason,
      },
    ],
    uncertainties: [],
    stateChecks: [
      {
        subject: '制作备注表达',
        dimension: 'presentation',
        before: '文学剧本正文不写导演向表述',
        after: '制作备注包含节奏意图',
        reading: 'reported',
        status: 'contradicted',
        evidence: [
          { origin: 'candidate', path: ['productionNotes'], quote: candidate.productionNotes },
          { origin: 'source', path: ['userRequest'], quote: source.userRequest },
        ],
        explanation: reason,
      },
    ],
  });

  await expect(
    reviewCreationCandidate({
      ...f,
      candidate,
      source,
      schema: z.object({
        elements: z.array(z.object({ kind: z.string(), text: z.string() })),
        productionNotes: z.string(),
      }),
      policy: SCREENPLAY_CONTINUITY_REVIEW,
    }),
  ).resolves.toMatchObject({
    candidate,
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: [expect.stringContaining('非阻断性文字复核')],
    },
  });
});

test('screenplay fact review retains a user rule that explicitly targets production notes', async () => {
  const f = fixture();
  const candidate = { productionNotes: '必须用快速剪辑呈现。' };
  const source = { userRequest: 'productionNotes 制作备注里不要写剪辑要求。' };
  const issue = {
    path: ['productionNotes'],
    kind: 'user_constraint',
    candidateQuote: candidate.productionNotes,
    sourceQuote: source.userRequest,
    reason: '制作备注直接违反用户针对 productionNotes 的要求。',
  };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '保持动作节奏自然。' }] })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });

  await expect(
    reviewCreationCandidate({
      ...f,
      candidate,
      source,
      schema: z.object({ productionNotes: z.string() }),
      policy: { ...SCREENPLAY_CONTINUITY_REVIEW, semanticStates: false },
    }),
  ).resolves.toMatchObject({
    candidate: { productionNotes: '保持动作节奏自然。' },
    quality: { repairAttempts: 1 },
  });
});

test.each([
  '关灯动作被提前到正式时点之前，形成状态冲突。',
  '正式要求妹妹关灯，候选改变了执行人并造成偏离。',
])('keeps material continuity failures blocking: %s', async (reason) => {
  const f = fixture();
  f.generate.mockReset().mockImplementation(async (request) =>
    request.outputTool.name === 'submit_creation_repairs'
      ? {
          replacements: [{ field: 'text_1', text: '他拿着黄伞。随后从伞架拿起同一把黄伞。' }],
        }
      : {
          issues: [
            {
              path: ['synopsis'],
              kind: 'continuity',
              candidateQuote: '他拿着黄伞。',
              relatedCandidateQuote: '随后从伞架拿起同一把黄伞。',
              reason,
            },
          ],
          uncertainties: [],
        },
  );

  await expect(reviewCreationCandidate(f)).rejects.toThrow('已完成两次内部返修');
});

test('gives each storyline field semantic guidance during a cross-field repair', async () => {
  const f = fixture();
  const candidate = {
    events: [
      {
        action: '林书白接过纸笔。',
        outcome: '林书白只能去茶楼赴约。',
      },
    ],
  };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          path: ['events', 0, 'action'],
          kind: 'continuity',
          candidateQuote: candidate.events[0]!.action,
          relatedCandidateQuote: candidate.events[0]!.outcome,
          affectedTexts: [{ path: ['events', 0, 'outcome'], quote: candidate.events[0]!.outcome }],
          reason: '行动没有兑现正式故事要求，后果也需要同步衔接。',
        },
      ],
      uncertainties: [],
    })
    .mockResolvedValueOnce({
      replacements: [
        { field: 'text_1', text: '林书白接过纸笔，当场写下自证。' },
        { field: 'text_2', text: '林书白的退路被封死，只能去茶楼赴约。' },
      ],
    })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z
      .object({
        events: z.array(z.object({ action: z.string(), outcome: z.string() }).strict()),
      })
      .strict(),
  });
  const repairRequest = f.generate.mock.calls[1]![0];
  const fields = JSON.parse(repairRequest.userPrompt).fields;
  expect(fields).toEqual([
    expect.objectContaining({ field: 'text_1', guidance: expect.stringContaining('实际发生') }),
    expect.objectContaining({ field: 'text_2', guidance: expect.stringContaining('新局面') }),
  ]);
  expect(repairRequest.systemPrompt).toContain('不能为了补足 action 而把同一动作再复制进 outcome');
  expect(repairRequest.systemPrompt).toContain('不得在 replacement 的另一句里重述同一受争议断言');
  expect(repairRequest.systemPrompt).toContain('不得把它从一个字段搬到另一个字段');
});

test('repairs every evidenced occurrence of one fact while preserving a different use of the same word', async () => {
  const f = fixture();
  const candidate = {
    synopsis: '租客最后住在客厅。',
    ending: '租客在客厅住了一年。',
    episode: '次卧按合同出租，租客一直住在次卧。',
    other: '父亲坐在客厅里。',
  };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          path: ['synopsis'],
          kind: 'continuity',
          candidateQuote: candidate.synopsis,
          relatedCandidateQuote: candidate.episode,
          reason: '租客最终住房与租约和正文不一致。',
          affectedTexts: [
            { path: ['ending'], quote: candidate.ending },
            { path: ['synopsis'], quote: candidate.synopsis },
          ],
        },
      ],
      uncertainties: [],
    })
    .mockResolvedValueOnce({
      replacements: [
        { field: 'text_1', text: '租客最后住在次卧。' },
        { field: 'text_2', text: '租客在次卧住了一年。' },
      ],
    })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z
      .object({ synopsis: z.string(), ending: z.string(), episode: z.string(), other: z.string() })
      .strict(),
  });
  expect(result.candidate).toEqual({
    ...candidate,
    synopsis: '租客最后住在次卧。',
    ending: '租客在次卧住了一年。',
  });
  const fields = JSON.parse(f.generate.mock.calls[1]![0].userPrompt).fields;
  expect(fields.map((field: { path: string[] }) => field.path)).toEqual([['synopsis'], ['ending']]);
  expect(fields[0].issues).toHaveLength(1);
  expect(f.generate).toHaveBeenCalledTimes(3);
});
test.each([
  { candidateQuote: '不存在的引文' },
  { path: ['missing'], candidateQuote: '不存在的引文' },
  { sourceQuote: '捏造的正式原文' },
  { relatedCandidateQuote: '捏造的第二处动作' },
  { affectedTexts: [{ path: ['title'], quote: '捏造的原句' }] },
  { affectedTexts: [{ path: ['missing'], quote: '不存在的字段' }] },
])('rejects unsupported review evidence before paying for repair: %j', async (change) => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValue({ issues: [{ ...f.issue, ...change }], uncertainties: [] });
  await expect(reviewCreationCandidate(f)).rejects.toThrow('审读引用无法对应');
  expect(f.generate).toHaveBeenCalledTimes(1);
});
test('repair cannot rewrite an unflagged field', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({ synopsis: '他拿起黄伞。', title: '偷偷换标题' });
  await expect(reviewCreationCandidate(f)).rejects.toThrow();
  expect(f.generate).toHaveBeenCalledTimes(2);
});
test('a remaining cross-field issue after the first repair gets one more targeted repair', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: f.candidate.synopsis }] })
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({
      replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }],
    })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  await expect(reviewCreationCandidate(f)).resolves.toMatchObject({
    candidate: { synopsis: '他拿起黄伞，走进雨里。' },
    quality: { accepted: true, repairAttempts: 2 },
  });
  expect(f.generate).toHaveBeenCalledTimes(5);
});

test('an unresolved third review stops after two internal repairs', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: f.candidate.synopsis }] })
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: f.candidate.synopsis }] })
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] });
  await expect(reviewCreationCandidate(f)).rejects.toThrow('已完成两次内部返修');
  expect(f.generate).toHaveBeenCalledTimes(5);
});

test('nested array paths are canonicalized and multiple issues repair the same field once', async () => {
  const f = fixture();
  const candidate = {
    events: [
      { action: f.candidate.synopsis, state: '钥匙在口袋里' },
      { action: '另一个事件不变', state: '伞在手里' },
    ],
  };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        { ...f.issue, path: ['events', 0, 'action'] },
        { ...f.issue, path: ['events', '0', 'action'], reason: '同一字段的另一处问题' },
      ],
      uncertainties: [],
    })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }] })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z
      .object({ events: z.array(z.object({ action: z.string(), state: z.string() }).strict()) })
      .strict(),
  });
  expect(result.candidate).toEqual({
    events: [{ ...candidate.events[0], action: '他拿起黄伞，走进雨里。' }, candidate.events[1]],
  });
  expect(candidate.events[0]!.action).toBe(f.candidate.synopsis);
  const request = f.generate.mock.calls[1]![0];
  expect(JSON.parse(request.userPrompt).fields).toEqual([
    expect.objectContaining({
      field: 'text_1',
      path: ['events', 0, 'action'],
      issues: expect.any(Array),
    }),
  ]);
  expect(request.outputTool.name).toBe('submit_creation_repairs');
  expect(JSON.stringify(request.outputTool.parameters)).not.toContain('state');
});

test('locates a unique verbatim quote after an array index slip without changing the neighboring event', async () => {
  const f = fixture();
  const candidate = { events: [{ action: f.candidate.synopsis }, { action: '邻居的事件不变' }] };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [{ ...f.issue, path: ['events', 1, 'action'] }],
      uncertainties: [],
    })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }] })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z.object({ events: z.array(z.object({ action: z.string() }).strict()) }).strict(),
  });
  expect(result.candidate.events).toEqual([
    { action: '他拿起黄伞，走进雨里。' },
    candidate.events[1],
  ]);
  expect(f.record).toHaveBeenCalledWith('review-evidence-locations-0', [
    {
      original: ['events', 1, 'action'],
      resolved: ['events', 0, 'action'],
      quote: f.issue.candidateQuote,
    },
  ]);
});

test('an ambiguous array quote cannot choose a repair target', async () => {
  const f = fixture();
  const candidate = {
    events: [
      { action: f.candidate.synopsis },
      { action: f.candidate.synopsis },
      { action: '第三件事' },
    ],
  };
  f.generate.mockReset().mockResolvedValue({
    issues: [{ ...f.issue, path: ['events', 2, 'action'] }],
    uncertainties: [],
  });
  await expect(
    reviewCreationCandidate({
      ...f,
      candidate,
      schema: z.object({ events: z.array(z.object({ action: z.string() })) }),
    }),
  ).rejects.toMatchObject({ code: 'QUALITY_EVIDENCE_INVALID' });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('an extra object ancestor is corrected only by a unique verbatim affected-text quote', async () => {
  const f = fixture();
  const candidate = {
    storyCore: { mechanism: '同一张排班表贴在冰箱上。' },
    completeStory: { setup: '同一张排班表贴在次卧门上。' },
    other: '冰箱里放着晚饭。',
  };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          path: ['completeStory', 'setup'],
          kind: 'continuity',
          candidateQuote: candidate.completeStory.setup,
          relatedCandidateQuote: candidate.storyCore.mechanism,
          affectedTexts: [
            {
              path: ['completeStory', 'storyCore', 'mechanism'],
              quote: candidate.storyCore.mechanism,
            },
          ],
          reason: '同一张排班表的位置需要一致。',
        },
      ],
      uncertainties: [],
    })
    .mockResolvedValueOnce({
      replacements: [
        { field: 'text_1', text: candidate.completeStory.setup },
        { field: 'text_2', text: candidate.completeStory.setup },
      ],
    })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z.object({
      storyCore: z.object({ mechanism: z.string() }),
      completeStory: z.object({ setup: z.string() }),
      other: z.string(),
    }),
  });
  expect(result.candidate).toEqual({
    ...candidate,
    storyCore: { mechanism: candidate.completeStory.setup },
  });
  expect(f.record).toHaveBeenCalledWith('review-evidence-locations-0', [
    {
      original: ['completeStory', 'storyCore', 'mechanism'],
      resolved: ['storyCore', 'mechanism'],
      quote: candidate.storyCore.mechanism,
    },
  ]);
});

test('a wrong object path with repeated quoted text remains rejected', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValue({ issues: [{ ...f.issue, path: ['missing'] }], uncertainties: [] });
  await expect(
    reviewCreationCandidate({ ...f, candidate: { ...f.candidate, title: f.candidate.synopsis } }),
  ).rejects.toMatchObject({ code: 'QUALITY_EVIDENCE_INVALID' });
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test.each([
  { replacements: [{ field: 'text_2', text: '越界' }] },
  {
    replacements: [
      { field: 'text_1', text: '正确' },
      { field: 'text_1', text: '重复' },
    ],
  },
  { replacements: [{ field: 'text_1', text: '正确', path: ['title'] }] },
])('repair cannot choose unreviewed paths or add extra replacements: %j', async (output) => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce(output);
  await expect(reviewCreationCandidate(f)).rejects.toThrow();
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('merged repairs must still satisfy the full creative schema before the next review', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '' }] });
  await expect(
    reviewCreationCandidate({ ...f, schema: f.schema.extend({ synopsis: z.string().min(1) }) }),
  ).rejects.toThrow();
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('semantic review repairs one evidenced action and rechecks without changing another scene', async () => {
  const f = fixture();
  const candidate = {
    action: '她把棚屋画页推过去。他收起城市画页。',
    outcome: '她收好对方的棚屋画页。',
    otherScene: '客车驶过桥面。',
  };
  const state = {
    subject: '棚屋画页',
    dimension: 'possession',
    before: '她面前',
    after: null,
    reading: 'enacted',
    status: 'contradicted',
    evidence: [
      { origin: 'candidate', path: ['action'], quote: candidate.action },
      { origin: 'candidate', path: ['outcome'], quote: candidate.outcome },
    ],
    explanation: '推给对方与她收好之间缺乏交接。',
  };
  const repaired = '她把棚屋画页放进自己的包里。他收起城市画页。';
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          path: ['action'],
          kind: 'continuity',
          candidateQuote: candidate.action,
          relatedCandidateQuote: candidate.outcome,
          stateCheckIndices: [0],
          reason: state.explanation,
        },
      ],
      uncertainties: [],
      stateChecks: [state],
    })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: repaired }] })
    .mockResolvedValueOnce({
      issues: [],
      uncertainties: [],
      stateChecks: [
        {
          ...state,
          status: 'consistent',
          after: '她包内',
          evidence: [{ origin: 'candidate', path: ['action'], quote: repaired }],
        },
      ],
    });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    schema: z.object({ action: z.string(), outcome: z.string(), otherScene: z.string() }),
    policy: NARRATIVE_CONTINUITY_REVIEW,
  });
  expect(result.candidate).toEqual({ ...candidate, action: repaired });
  expect(candidate.action).not.toBe(repaired);
  expect(result.quality).toMatchObject({
    policy: 'semantic-narrative-state-v2',
    repairAttempts: 1,
  });
  expect(f.generate).toHaveBeenCalledTimes(3);
  expect(f.record.mock.calls.find(([stage]) => stage === 'review-0')?.[1]).toHaveProperty(
    'stateChecks',
  );
});

test('semantic evidence failure stops before repair or acceptance', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({ issues: [], uncertainties: [], stateChecks: [] });
  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).rejects.toThrow();
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.generate.mock.calls[0]?.[0].systemPrompt).toContain(
    'issues=[] 时必须包含非空 stateChecks 数组',
  );
});

test('semantic state evidence resolves omitted leaf indexes and shifted state indexes without rewriting prose', async () => {
  const f = fixture();
  const candidate = {
    events: [
      {
        learns: ['子女已经知道余额和缺口', '儿子已经撑不住了'],
        changes: [{ after: '缺口被摊在家人面前' }, { after: '三人开始共担' }],
      },
    ],
  };
  const source = { facts: ['原始账目是十二万元'] };
  const checks = [
    {
      subject: '父亲',
      dimension: 'knowledge',
      before: null,
      after: '知道子女已经知情',
      reading: 'enacted',
      status: 'consistent',
      explanation: '账目已被当面公开',
      evidence: [
        {
          origin: 'candidate',
          path: ['events', 0, 'learns'],
          quote: candidate.events[0]!.learns[0],
        },
        {
          origin: 'candidate',
          path: ['events', 0, 'changes', 1, 'after'],
          quote: candidate.events[0]!.changes[0]!.after,
        },
        { origin: 'source', path: ['facts'], quote: source.facts[0] },
      ],
    },
  ];
  f.generate.mockReset().mockResolvedValue({ issues: [], uncertainties: [], stateChecks: checks });
  const result = await reviewCreationCandidate({
    ...f,
    candidate,
    source,
    schema: z.object({
      events: z.array(
        z.object({
          learns: z.array(z.string()),
          changes: z.array(z.object({ after: z.string() })),
        }),
      ),
    }),
    policy: NARRATIVE_CONTINUITY_REVIEW,
  });
  expect(result.candidate).toEqual(candidate);
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.record).toHaveBeenCalledWith(
    'review-evidence-locations-0',
    expect.arrayContaining([
      expect.objectContaining({
        original: ['events', 0, 'learns'],
        resolved: ['events', 0, 'learns', 0],
        origin: 'candidate',
      }),
      expect.objectContaining({
        original: ['events', 0, 'changes', 1, 'after'],
        resolved: ['events', 0, 'changes', 0, 'after'],
        origin: 'candidate',
      }),
      expect.objectContaining({ original: ['facts'], resolved: ['facts', 0], origin: 'source' }),
    ]),
  );
  f.generate.mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        ...checks[0],
        evidence: [{ origin: 'candidate', path: ['events', 0, 'learns'], quote: '并不存在的原句' }],
      },
    ],
  });
  await expect(
    reviewCreationCandidate({
      ...f,
      candidate,
      source,
      schema: z.unknown(),
      policy: NARRATIVE_CONTINUITY_REVIEW,
    }),
  ).rejects.toMatchObject({ code: 'QUALITY_EVIDENCE_INVALID' });
});

test('recorded real-model screenplay review, local repair and recheck pass production guards', async () => {
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(
    readFileSync(
      new URL(
        '../../../../docs/evaluations/2026-09-12/semantic-continuity/screenplay.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const f = fixture();
  f.generate.mockReset();
  for (const output of data.outputs) f.generate.mockResolvedValueOnce(output);
  const result = await reviewCreationCandidate({
    ...f,
    candidate: data.candidate,
    source: data.source,
    schema: z
      .object({ scenes: z.array(z.object({ sceneKey: z.string(), text: z.string() }).strict()) })
      .strict(),
    policy: NARRATIVE_CONTINUITY_REVIEW,
  });
  expect(result).toEqual({
    ...data.result,
    quality: { ...data.result.quality, policy: NARRATIVE_CONTINUITY_REVIEW.policy },
  });
  expect(result.candidate.scenes.slice(0, 3)).toEqual(data.candidate.scenes.slice(0, 3));
  expect(f.generate).toHaveBeenCalledTimes(3);
});

test('reference protocol repairs by host-selected text and preserves two independent passages in one field', async () => {
  const f = fixture();
  const state = {
    subject: '黄伞',
    dimension: 'possession',
    before: '手中',
    after: '伞架',
    reading: 'enacted',
    status: 'contradicted',
    evidence: [{ textId: 'c1' }, { textId: 'c2' }],
    explanation: '同一把伞再次被拿起但未放下。',
  };
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          textId: 'c1',
          counterEvidenceTextIds: ['c2'],
          kind: 'continuity',
          stateCheck: {
            subject: state.subject,
            dimension: state.dimension,
            before: state.before,
            after: state.after,
            reading: state.reading,
          },
          reason: state.explanation,
        },
      ],
      uncertainties: [],
      stateChecks: [],
    })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }] })
    .mockResolvedValueOnce({
      issues: [],
      uncertainties: [],
      stateChecks: [{ ...state, status: 'consistent', evidence: [{ textId: 'c1' }] }],
    });
  const result = await reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW });
  expect(result.candidate.synopsis).toBe('他拿起黄伞，走进雨里。');
  const request = f.generate.mock.calls[0]![0];
  expect(JSON.stringify(request.outputTool.parameters)).toContain('textId');
  expect(JSON.stringify(request.outputTool.parameters)).not.toContain('candidateQuote');
  expect(f.record).toHaveBeenCalledWith('validated-issues-0', [
    expect.objectContaining({ path: ['synopsis'], candidateQuote: '他拿着黄伞。' }),
  ]);
});

test.each(['c999', 's1'])(
  'reference protocol refuses missing or source IDs as repair targets: %s',
  async (textId) => {
    const f = fixture();
    f.generate.mockReset().mockResolvedValue({
      issues: [{ textId, kind: 'continuity', reason: '冲突' }],
      uncertainties: [],
    });
    await expect(reviewCreationCandidate(f)).rejects.toThrow('原文编号');
    expect(f.generate).toHaveBeenCalledTimes(1);
  },
);

test('duplicate evidence IDs cannot manufacture independent counterevidence', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [
      {
        textId: 'c1',
        counterEvidenceTextIds: ['c1'],
        kind: 'continuity',
        reason: '冲突',
        stateCheck: {
          subject: '黄伞',
          dimension: 'possession',
          before: null,
          after: null,
          reading: 'uncertain',
        },
      },
    ],
    uncertainties: [],
    stateChecks: [],
  });
  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).rejects.toThrow('另一处不同');
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('reference protocol never exposes stable keys as affected targets', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [
      {
        textId: 'c1',
        counterEvidenceTextIds: ['c2'],
        affectedTextIds: ['c3'],
        kind: 'continuity',
        reason: '冲突',
        stateCheck: {
          subject: '黄伞',
          dimension: 'possession',
          before: null,
          after: null,
          reading: 'enacted',
        },
      },
    ],
    uncertainties: [],
    stateChecks: [],
  });
  await expect(
    reviewCreationCandidate({
      ...f,
      candidate: { synopsis: f.candidate.synopsis, sceneKey: 's01' },
      schema: z.object({ synopsis: z.string(), sceneKey: z.string() }),
      policy: NARRATIVE_CONTINUITY_REVIEW,
    }),
  ).rejects.toThrow('原文编号');
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('live semantic review schema stays compact and keeps one explicit object shape', async () => {
  const f = fixture();
  f.generate.mockReset().mockImplementation(async (request) => {
    expect(request.outputTool.parameters.type).toBe('object');
    expect(() =>
      ToolSchema.parse({
        name: request.outputTool.name,
        inputSchema: request.outputTool.parameters,
      }),
    ).not.toThrow();
    expect(request.outputTool.parameters).not.toHaveProperty('anyOf');
    expect(JSON.stringify(request.outputTool.parameters)).not.toContain('"enum":["c1"');
    const validate = new Ajv2020({ strict: false }).compile(request.outputTool.parameters);
    // The compact provider schema avoids a top-level union. The canonical host
    // parser still rejects this vacuous result after reference resolution.
    expect(validate({ issues: [], uncertainties: [], stateChecks: [] })).toBe(true);
    const review = {
      issues: [],
      uncertainties: [],
      stateChecks: [
        {
          subject: '黄伞',
          dimension: 'possession',
          before: null,
          after: '手中',
          reading: 'enacted',
          status: 'consistent',
          evidence: [{ textId: 'c1' }],
          explanation: '实际持有。',
        },
      ],
    };
    expect(validate(review)).toBe(true);
    // The compact provider schema checks the ID form. The host resolver remains
    // authoritative for membership and rejects unknown IDs before adoption.
    expect(
      validate({
        ...review,
        stateChecks: [{ ...review.stateChecks[0], evidence: [{ textId: 'c999' }] }],
      }),
    ).toBe(true);
    return review;
  });
  expect(
    await reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).toMatchObject({ quality: { accepted: true } });
});

test('decodes a MiniMax stringified state evidence object before resolving its text ID', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: [JSON.stringify({ textId: 'c1' })],
        explanation: '候选原文写明人物持有黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({ quality: { accepted: true } });
  expect(f.record).toHaveBeenCalledWith(
    'review-0',
    expect.objectContaining({
      stateChecks: [
        expect.objectContaining({
          evidence: [expect.objectContaining({ origin: 'candidate', quote: '他拿着黄伞。' })],
        }),
      ],
    }),
  );
});

test('decodes a MiniMax bare state evidence ID before resolving it', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: ['c1'],
        explanation: '候选原文写明人物持有黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({ quality: { accepted: true } });
  expect(f.record).toHaveBeenCalledWith(
    'review-0',
    expect.objectContaining({
      stateChecks: [
        expect.objectContaining({
          evidence: [expect.objectContaining({ origin: 'candidate', quote: '他拿着黄伞。' })],
        }),
      ],
    }),
  );
});

test('decodes a MiniMax tagged state evidence ID before resolving it', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: ['textId>c1'],
        explanation: '候选原文写明人物持有黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({ quality: { accepted: true } });
  expect(f.record).toHaveBeenCalledWith(
    'review-0',
    expect.objectContaining({
      stateChecks: [
        expect.objectContaining({
          evidence: [expect.objectContaining({ origin: 'candidate', quote: '他拿着黄伞。' })],
        }),
      ],
    }),
  );
});

test('normalizes the MiniMax decision state dimension to canonical causality', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        subject: '人物选择',
        dimension: 'decision',
        before: '尚未取伞',
        after: '决定带走黄伞',
        reading: 'enacted',
        status: 'consistent',
        evidence: [{ textId: 'c1' }],
        explanation: '候选写明人物已经拿起黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({ quality: { accepted: true } });
  expect(f.record).toHaveBeenCalledWith(
    'review-0',
    expect.objectContaining({
      stateChecks: [expect.objectContaining({ dimension: 'causality' })],
    }),
  );
});

test('accepts a compact MiniMax issue and creates the contradicted state binding in the host', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          textId: 'c1',
          counterEvidenceTextIds: ['c2'],
          kind: 'continuity',
          reason: '同一把伞没有放下却被再次拿起。',
        },
      ],
      uncertainties: [],
    })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }] })
    .mockResolvedValueOnce({
      issues: [],
      uncertainties: [],
      stateChecks: [
        {
          subject: '黄伞',
          dimension: 'possession',
          before: '伞架',
          after: '手中',
          reading: 'enacted',
          status: 'consistent',
          evidence: [{ textId: 'c1' }],
          explanation: '修复后只有一次拿伞动作。',
        },
      ],
    });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({
    candidate: { synopsis: '他拿起黄伞，走进雨里。' },
    quality: { accepted: true, repairAttempts: 1 },
  });
  expect(f.record).toHaveBeenCalledWith(
    'review-0',
    expect.objectContaining({
      stateChecks: [expect.objectContaining({ dimension: 'possession', reading: 'uncertain' })],
    }),
  );
});

test('drops one unsupported positive state check when other grounded checks remain', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: [{ textId: 'c1' }],
        explanation: '候选写明人物持有黄伞。',
      },
      {
        subject: '项目规格',
        dimension: 'presentation',
        before: null,
        after: '已满足',
        reading: 'reported',
        status: 'consistent',
        evidence: [{ textId: 'c999' }],
        explanation: '模型误选了不存在的候选编号。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({ quality: { accepted: true } });
  expect(f.record).toHaveBeenCalledWith(
    'review-0',
    expect.objectContaining({
      stateChecks: [expect.objectContaining({ subject: '黄伞' })],
    }),
  );
});

test('accepts surplus non-blocking uncertainties and keeps the receipt bounded', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: ['一', '二', '三', '四', '五', '六'],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: [{ textId: 'c1' }],
        explanation: '候选原文写明人物持有黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({
    quality: { accepted: true, uncertainties: ['一', '二', '三', '四'] },
  });
});

test('drops one issue with a hallucinated evidence id when another blocking issue is grounded', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({
      issues: [
        {
          textId: 'c1',
          counterEvidenceTextIds: ['c2'],
          kind: 'continuity',
          reason: '同一把伞已经在手中，却又从伞架拿起。',
        },
        {
          textId: 'c2',
          counterEvidenceTextIds: ['c999'],
          kind: 'continuity',
          reason: '模型附加了一条无法定位的重复问题。',
        },
      ],
      uncertainties: [],
      stateChecks: [],
    })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: '他拿起黄伞，走进雨里。' }] })
    .mockResolvedValueOnce({
      issues: [],
      uncertainties: [],
      stateChecks: [
        {
          subject: '黄伞',
          dimension: 'possession',
          before: '伞架',
          after: '手中',
          reading: 'enacted',
          status: 'consistent',
          evidence: [{ textId: 'c1' }],
          explanation: '修复后持有变化只有一次。',
        },
      ],
    });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({
    candidate: { synopsis: '他拿起黄伞，走进雨里。' },
    quality: { accepted: true, repairAttempts: 1 },
  });
  expect(f.record).toHaveBeenCalledWith('validated-issues-0', [
    expect.objectContaining({ candidateQuote: '他拿着黄伞。' }),
  ]);
});

test('keeps ungrounded issues non-blocking when the same review has valid state evidence', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [
      {
        textId: 'c1',
        counterEvidenceTextIds: ['s999'],
        kind: 'continuity',
        reason: '模型声称存在正式反证，但编号不存在。',
      },
    ],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: [{ textId: 'c1' }],
        explanation: '候选原文明确写出人物持有黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).resolves.toMatchObject({
    quality: {
      accepted: true,
      repairAttempts: 0,
      uncertainties: ['审读另有未能对应原文编号的问题，因缺少证据未作为阻断依据。'],
    },
  });
});

test('rejects a malformed stringified state evidence object before acceptance', async () => {
  const f = fixture();
  f.generate.mockReset().mockResolvedValue({
    issues: [],
    uncertainties: [],
    stateChecks: [
      {
        subject: '黄伞',
        dimension: 'possession',
        before: null,
        after: '手中',
        reading: 'enacted',
        status: 'consistent',
        evidence: ['{"wrong":"c1"}'],
        explanation: '候选原文写明人物持有黄伞。',
      },
    ],
  });

  await expect(
    reviewCreationCandidate({ ...f, policy: NARRATIVE_CONTINUITY_REVIEW }),
  ).rejects.toMatchObject({ code: 'QUALITY_EVIDENCE_INVALID' });
});
