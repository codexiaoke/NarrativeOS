import { expect, it } from 'vitest';
import { createStagingFindingVerification } from './staging-finding-verification';
import type { StagingSourceReview } from './staging-source-review';

const review: StagingSourceReview = {
  verdict: 'blocked',
  findings: [0, 1, 2].map((index) => ({
    kind: 'source_action_mismatch',
    movementIndices: [index],
    participantIndices: [],
    anchorIndices: [],
    explanation: `issue ${index}`,
  })),
};
it('retains real and unresolved issues, removes only explicitly disproven allegations and preserves originals', () => {
  const verifier = createStagingFindingVerification({ scene: { exitText: '手已抬起' } }, review);
  expect(verifier.systemPrompt).toContain('正式原文本身省略的微动作');
  expect(verifier.systemPrompt).toContain('盖上盖”也不自动等于密封');
  const checks = [
    { findingIndex: 2, sourceRelation: 'uncertain', evidence: '无法排除动作位置矛盾。' },
    { findingIndex: 0, sourceRelation: 'compatible', evidence: '正式场末原文已明确抬手。' },
    { findingIndex: 1, sourceRelation: 'contradiction', evidence: '原文未离开，候选已出门。' },
  ];
  const result = verifier.parse({ checks });
  expect(result.review).toEqual({ verdict: 'blocked', findings: review.findings.slice(1) });
  expect(result.verification.originalReview).toEqual(review);
  expect(
    verifier.parse({ checks: checks.map((c) => ({ ...c, sourceRelation: 'compatible' })) }).review,
  ).toEqual({ verdict: 'consistent', findings: [] });
  for (const bad of [
    checks.slice(1),
    [checks[0], checks[0], checks[1]],
    checks.map((c) => ({ ...c, findingIndex: 99 })),
    checks.map((c) => ({ ...c, evidence: '' })),
  ])
    expect(() => verifier.parse({ checks: bad })).toThrow();
});

it('keeps director field receipts aligned when independent verification removes a source allegation', () => {
  const directorReview: StagingSourceReview = {
    verdict: 'blocked',
    findings: [
      {
        kind: 'director_principle_mismatch',
        movementIndices: [],
        participantIndices: [],
        anchorIndices: [],
        scriptElementIndices: [2],
        directingFieldPaths: ['soundPrinciples.0'],
        explanation: '声音原则与正式事件冲突。',
      },
    ],
    directorChecks: [
      {
        directingFieldPath: 'soundPrinciples.0',
        verdict: 'conflict',
        scriptElementIndices: [2],
        explanation: '声音原则与正式事件冲突。',
      },
    ],
  };
  const verifier = createStagingFindingVerification({}, directorReview);
  const result = verifier.parse({
    checks: [{ findingIndex: 0, sourceRelation: 'compatible', evidence: '两者并未相反。' }],
  });

  expect(result.review).toMatchObject({
    verdict: 'consistent',
    findings: [],
    directorChecks: [
      {
        directingFieldPath: 'soundPrinciples.0',
        verdict: 'consistent',
        scriptElementIndices: [],
      },
    ],
  });
});
