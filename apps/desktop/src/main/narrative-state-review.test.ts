import { expect, test } from 'vitest';
import { narrativeStateChecksSchema, validateNarrativeStateChecks } from './narrative-state-review';

const candidate = {
  scenes: [
    { text: '她递出钥匙。他没有接，又推回她面前。' },
    { text: '他从口袋掏出刚收到的同一把钥匙。' },
  ],
};
const evidence = (index: number) => ({
  origin: 'candidate',
  path: ['scenes', index, 'text'],
  quote: candidate.scenes[index]!.text,
});
function checks() {
  return narrativeStateChecksSchema.parse([
    {
      subject: '同一把钥匙',
      dimension: 'possession',
      before: '她持有',
      after: '她持有',
      reading: 'negated',
      status: 'contradicted',
      evidence: [evidence(0), evidence(1)],
      explanation: '拒收后却声称收到同一把钥匙。',
    },
  ]);
}
const issue = {
  path: ['scenes', '1', 'text'],
  candidateQuote: candidate.scenes[1]!.text,
  stateCheckIndices: [0],
};
test('exact nested evidence supports only the corresponding repair target', () => {
  expect(() => validateNarrativeStateChecks(candidate, {}, checks(), [issue])).not.toThrow();
  expect(() =>
    validateNarrativeStateChecks(candidate, {}, checks(), [{ ...issue, path: ['title'] }]),
  ).toThrow('返修字段');
});
test.each(['missing-path', 'invented-quote', 'one-evidence', 'unlinked', 'uncertain'])(
  'blocks unsupported semantic repair: %s',
  (mode) => {
    const state = checks();
    if (mode === 'missing-path') state[0]!.evidence[0]!.path = ['missing'];
    if (mode === 'invented-quote') state[0]!.evidence[0]!.quote = '他已经接过钥匙';
    if (mode === 'one-evidence') state[0]!.evidence.pop();
    if (mode === 'uncertain') state[0]!.status = 'uncertain';
    expect(() =>
      validateNarrativeStateChecks(candidate, {}, state, mode === 'unlinked' ? [] : [issue]),
    ).toThrow();
  },
);
test('formal evidence must resolve to its own source field', () => {
  const state = checks();
  state[0]!.evidence[0] = { origin: 'source', path: ['canon'], quote: '钥匙属于她' };
  expect(() =>
    validateNarrativeStateChecks(candidate, { canon: '钥匙属于她' }, state, [issue]),
  ).not.toThrow();
  expect(() =>
    validateNarrativeStateChecks(candidate, { elsewhere: '钥匙属于她' }, state, [issue]),
  ).toThrow();
});
test('an uncertain interpretation can be preserved without automatic rewriting', () => {
  const state = checks();
  state[0]!.status = 'uncertain';
  state[0]!.after = null;
  expect(() => validateNarrativeStateChecks(candidate, {}, state, [])).not.toThrow();
});
test('stable identity fields cannot be used as repair targets', () => {
  const state = checks();
  state[0]!.evidence[1] = { origin: 'candidate', path: ['sceneKey'], quote: 's1' };
  expect(() =>
    validateNarrativeStateChecks({ ...candidate, sceneKey: 's1' }, {}, state, [
      { path: ['sceneKey'], candidateQuote: 's1', stateCheckIndices: [0] },
    ]),
  ).toThrow('稳定引用');
});

test('recorded real-model storyline review links action/outcome contradictions to exact fields', async () => {
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(
    readFileSync(
      new URL(
        '../../../../docs/evaluations/2026-09-12/semantic-continuity/storyline.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  expect(() =>
    validateNarrativeStateChecks(
      data.candidate,
      data.source,
      narrativeStateChecksSchema.parse(data.review.stateChecks),
      data.review.issues,
    ),
  ).not.toThrow();
  expect(data.review.issues.map((issue: { path: unknown[] }) => issue.path)).toEqual([
    ['events', 0, 'outcome'],
    ['events', 0, 'stateChanges'],
  ]);
});
