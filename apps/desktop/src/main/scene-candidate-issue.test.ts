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
    ).toEqual({ issueCode: 'SHOT_STAGING_SOURCE_CONFLICT', issue: errorMessage });
  },
);
