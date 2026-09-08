import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { CREATION_GROUNDING_REVIEW, reviewCreationCandidate } from './internal-creation-review';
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
    'review-0',
    'repair-patches',
    'repair',
    'candidate-1',
    'review-1',
  ]);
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
test.each([
  { candidateQuote: '不存在的引文' },
  { path: ['missing'] },
  { sourceQuote: '捏造的正式原文' },
  { relatedCandidateQuote: '捏造的第二处动作' },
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
test('an unresolved second review stops instead of starting another repair', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce({ replacements: [{ field: 'text_1', text: f.candidate.synopsis }] })
    .mockResolvedValue({ issues: [f.issue], uncertainties: [] });
  await expect(reviewCreationCandidate(f)).rejects.toThrow('已完成一次内部返修');
  expect(f.generate).toHaveBeenCalledTimes(3);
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
