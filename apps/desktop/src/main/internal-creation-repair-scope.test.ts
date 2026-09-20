import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { expandCreationRepairScope } from './internal-creation-repair-scope';
import { reviewCreationCandidate, STORY_GROUNDING_REVIEW } from './internal-creation-review';

const candidate = {
  synopsis: '他把钥匙推回去。',
  episode: '他又推回钥匙。',
  ending: '他没有碰钥匙。',
  title: '渡船',
};
const issue = {
  path: ['synopsis'],
  kind: 'continuity',
  candidateQuote: '他把钥匙推回去。',
  relatedCandidateQuote: '他没有碰钥匙。',
  affectedTexts: [] as { path: (string | number)[]; quote: string }[],
  reason: '是否触碰钥匙矛盾',
};
const scope = {
  reviewedFieldIds: ['f1', 'f2', 'f3', 'f4'],
  matches: [{ field: 'f2', issueIndex: 0, quote: '他又推回钥匙。', reason: '同一动作的遗漏副本' }],
};

test('story repair covers omitted copies and preserves correct evidence and unrelated fields', async () => {
  const generate = vi
    .fn()
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] })
    .mockResolvedValueOnce(scope)
    .mockResolvedValueOnce({
      replacements: [
        { field: 'text_1', text: '他没有碰钥匙。' },
        { field: 'text_2', text: '他仍未碰钥匙。' },
      ],
    })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] });
  const record = vi.fn().mockResolvedValue(undefined);
  const result = await reviewCreationCandidate({
    candidate,
    source: { userRequest: '父亲始终不碰钥匙' },
    schema: z.object({
      synopsis: z.string(),
      episode: z.string(),
      ending: z.string(),
      title: z.string(),
    }),
    policy: { ...STORY_GROUNDING_REVIEW, semanticStates: false },
    generate,
    record,
  });
  expect(result.candidate).toEqual({
    ...candidate,
    synopsis: '他没有碰钥匙。',
    episode: '他仍未碰钥匙。',
  });
  expect(result.quality.repairAttempts).toBe(1);
  expect(generate.mock.calls[1]![0].outputTool.name).toBe('submit_creation_repair_scope');
  expect(record.mock.calls.map(([stage]) => stage)).toContain('repair-scope-0');
  expect(JSON.parse(generate.mock.calls[3]![0].userPrompt).previousIssues[0].affectedTexts).toEqual(
    [{ path: ['episode'], quote: '他又推回钥匙。' }],
  );
});

test.each([
  { reviewedFieldIds: ['f1', 'f2', 'f3'], matches: [] },
  { ...scope, matches: [...scope.matches, ...scope.matches] },
])('invalid or incomplete coverage cannot authorize a repair: %j', async (result) => {
  const generate = vi.fn().mockResolvedValue(result);
  await expect(
    expandCreationRepairScope({
      candidate,
      source: {},
      issues: [issue],
      generate,
      record: vi.fn(),
      attempt: 0,
    }),
  ).rejects.toThrow();
  expect(candidate.episode).toBe('他又推回钥匙。');
});

test('uses the host field id when a compatible model copies the wrong quote', async () => {
  const result = await expandCreationRepairScope({
    candidate,
    source: {},
    issues: [issue],
    generate: vi.fn().mockResolvedValue({
      reviewedFieldIds: scope.reviewedFieldIds,
      matches: [
        {
          field: 'f2',
          issueIndex: 0,
          quote: '他把钥匙推回去。',
          reason: '同一动作的遗漏副本',
        },
      ],
    }),
    record: vi.fn(),
    attempt: 0,
  });
  expect(result[0]?.affectedTexts).toContainEqual({
    path: ['episode'],
    quote: '他又推回钥匙。',
  });
});

test('normalizes an unambiguous one-based issue index from a compatible model', async () => {
  const result = await expandCreationRepairScope({
    candidate,
    source: {},
    issues: [issue],
    generate: vi.fn().mockResolvedValue({
      reviewedFieldIds: scope.reviewedFieldIds,
      matches: [{ field: 'f2', issueIndex: 1, reason: '同一动作的遗漏副本' }],
    }),
    record: vi.fn(),
    attempt: 0,
  });

  expect(result[0]?.affectedTexts).toContainEqual({
    path: ['episode'],
    quote: '他又推回钥匙。',
  });
});

test('scans every field in bounded batches for compatible tool-calling models', async () => {
  const manyFields = Object.fromEntries(
    Array.from({ length: 10 }, (_, index) => [
      `part${String(index + 1)}`,
      index === 9 ? '他又推回钥匙。' : `无关内容${String(index + 1)}`,
    ]),
  );
  const generate = vi.fn(async (request) => {
    const batch = JSON.parse(request.userPrompt).fields as { id: string }[];
    return {
      reviewedFieldIds: batch.map(({ id }) => id),
      matches: batch
        .filter(({ id }) => id === 'f10')
        .map(({ id }) => ({ field: id, issueIndex: 0, reason: '同一动作的遗漏副本' })),
    };
  });
  const record = vi.fn().mockResolvedValue(undefined);

  const result = await expandCreationRepairScope({
    candidate: manyFields,
    source: {},
    issues: [issue],
    generate,
    record,
    attempt: 0,
  });

  expect(generate).toHaveBeenCalledTimes(1);
  expect(
    generate.mock.calls.map(([request]) => JSON.parse(request.userPrompt).fields.length),
  ).toEqual([10]);
  expect(result[0]?.affectedTexts).toContainEqual({
    path: ['part10'],
    quote: '他又推回钥匙。',
  });
  expect(record).toHaveBeenCalledWith(
    'repair-scope-0',
    expect.objectContaining({ batches: 1, result: { fields: expect.any(Object) } }),
  );
});
