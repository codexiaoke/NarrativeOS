import { expect, it } from 'vitest';
import { sceneCandidateIssue } from './scene-candidate-issue';

it('preserves actual explanations without exposing receipt IDs or remapping evidence arrays', () => {
  const explanations = [
    '门口内侧站定位置被归到门外雨棚。',
    '推门进来之前应在门外，入口状态却在门内。',
  ];
  const issue = sceneCandidateIssue({
    errorCode: 'SHOT_STAGING_SOURCE_CONFLICT',
    errorMessage: JSON.stringify({
      sourceReviewId: 'internal-receipt',
      findings: explanations.map((explanation) => ({
        explanation,
        movementIndices: [0, 1, 2, 7],
        participantIndices: [1],
        anchorIndices: [1],
      })),
    }),
  });
  expect(issue).toMatchObject({
    issue: explanations.join('\n'),
    resultScope: expect.stringContaining('尚未生成镜头候选'),
  });
  expect(JSON.stringify(issue)).not.toMatch(
    /internal-receipt|movementIndices|participantIndices|anchorIndices/,
  );
});

it.each(['legacy diagnosis', '{"findings":', '{"findings":[{}]}', '{"findings":[]}'])(
  'retains a nonstandard diagnostic instead of silently dropping it: %s',
  (errorMessage) => {
    expect(
      sceneCandidateIssue({ errorCode: 'SHOT_STAGING_SOURCE_CONFLICT', errorMessage }),
    ).toMatchObject({ issueCode: 'SHOT_STAGING_SOURCE_CONFLICT', issue: errorMessage });
  },
);

it('uses actual evidence indices once and keeps review scope explicit', () => {
  const issue = sceneCandidateIssue({
    errorCode: 'SHOT_SEMANTIC_REVIEW_FAILED',
    errorMessage: JSON.stringify([
      {
        dimension: 'action_states',
        verdict: 'blocking',
        explanation: 'Shot 0 提前完成 Shot 1 的动作。',
        evidence: [{ shotIndex: 1 }, { shotIndex: 0 }, { shotIndex: 1 }],
        reviewedShotIndices: [8, 9],
      },
      ...Array.from({ length: 3 }, (_, index) => ({
        dimension: 'props_looks',
        verdict: 'uncertain',
        explanation: `道具位置待核对${index}。`,
        evidence: [{ shotIndex: index + 3 }],
      })),
    ]),
  });
  expect(issue.issue).toContain('第1镜、第2镜（动作连续性）：第1镜 提前完成 第2镜 的动作。');
  expect(issue.issue).not.toMatch(/Shot|shotIndex|reviewedShotIndices|第9镜|第10镜/);
  expect(issue.issue).toContain('另有 1 项检查问题');
  expect(issue.candidateGenerationFailure?.message).toContain('未保存或采用');
});

it.each([
  '[{"explanation":"missing evidence"}]',
  '[]',
  '{',
  '[{"dimension":"action_states","verdict":"blocking","explanation":"错误","evidence":[{"shotIndex":-1}]}]',
])('keeps malformed historical review diagnostics accessible: %s', (errorMessage) => {
  expect(
    sceneCandidateIssue({ errorCode: 'SHOT_SEMANTIC_REVIEW_FAILED', errorMessage }).issue,
  ).toBe(errorMessage);
});

it('keeps technical diagnostics in the receipt but gives a readable terminal message', () => {
  const issue = sceneCandidateIssue({
    errorCode: 'AGENT_REQUEST_SCHEMA_INVALID',
    errorMessage: 'payload.userPrompt: Invalid input',
  });
  expect(issue.issue).toBe('payload.userPrompt: Invalid input');
  expect(issue.candidateGenerationFailure?.message).toContain('请求未通过参数校验');
  expect(issue.candidateGenerationFailure?.message).not.toContain('payload');
  expect(sceneCandidateIssue({ errorCode: null })).toEqual({});
});
