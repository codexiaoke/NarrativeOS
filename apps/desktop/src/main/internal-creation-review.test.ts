import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { CREATION_GROUNDING_REVIEW, reviewCreationCandidate } from './internal-creation-review';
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
    .fn<() => Promise<unknown>>()
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] })
    .mockResolvedValueOnce({ ...candidate, synopsis: '他拿起黄伞，走进雨里。' })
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
  await expect(reviewCreationCandidate(f)).rejects.toThrow('问题之外的字段');
  expect(f.generate).toHaveBeenCalledTimes(2);
});
test('an unresolved second review stops instead of starting another repair', async () => {
  const f = fixture();
  f.generate
    .mockReset()
    .mockResolvedValueOnce({ issues: [f.issue], uncertainties: [] })
    .mockResolvedValueOnce(f.candidate)
    .mockResolvedValue({ issues: [f.issue], uncertainties: [] });
  await expect(reviewCreationCandidate(f)).rejects.toThrow('已完成一次内部返修');
  expect(f.generate).toHaveBeenCalledTimes(3);
});
