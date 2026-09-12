import { expect, test, vi } from 'vitest';
import { runInternalScreenplayWorkflow } from './internal-screenplay-workflow';

function fixture() {
  const failed = {
    reviewedVersionId: 'v1',
    reviewedVersion: 1,
    episodeAccepted: false,
    repairRequired: true,
    sourceReviewRequired: false,
    episodeFindings: [{ sceneKey: 'scene-a', severity: 'P1', message: '人物行动缺少反作用' }],
  };
  const accepted = {
    reviewedVersionId: 'v2',
    reviewedVersion: 2,
    episodeAccepted: true,
    repairRequired: false,
  };
  const create = vi.fn(async () => ({ versionId: 'v1', version: 1 }));
  const repair = vi.fn(async () => ({ versionId: 'v2', version: 2 }));
  const review = vi
    .fn<() => Promise<Record<string, unknown>>>()
    .mockResolvedValueOnce(failed)
    .mockResolvedValue(accepted);
  return { create, repair, review, failed, accepted };
}

test('repairs a saved version once with exact review evidence and checks the repaired version', async () => {
  const f = fixture();
  expect(await runInternalScreenplayWorkflow({ ...f, sceneKey: 'scene-a' })).toMatchObject({
    version: 2,
    episodeAccepted: true,
    repairAttempts: 1,
  });
  expect(f.create).toHaveBeenCalledTimes(1);
  expect(f.repair).toHaveBeenCalledExactlyOnceWith({
    reviewedVersionId: 'v1',
    findings: f.failed.episodeFindings,
    editorial: undefined,
  });
  expect(f.review).toHaveBeenCalledTimes(2);
});

test.each([
  { sourceReviewRequired: true },
  { blockedByScope: true },
  { timingReviewPending: true },
])('does not rewrite for prerequisite or timing blockers: %j', async (flags) => {
  const f = fixture();
  f.review.mockReset().mockResolvedValue({ ...f.failed, ...flags });
  expect(await runInternalScreenplayWorkflow(f)).toMatchObject({
    version: 1,
    repairAttempts: 0,
    episodeAccepted: false,
  });
  expect(f.repair).not.toHaveBeenCalled();
});

test.each([
  { episodeFindings: [{ sceneKey: 'scene-b', severity: 'P1' }] },
  { editorial: { accepted: false, criticalProblems: ['无法可靠定位到当前场'] } },
])('does not guess a scene from unscoped or out-of-scope findings: %j', async (flags) => {
  const f = fixture();
  f.review.mockReset().mockResolvedValue({ ...f.failed, ...flags });
  expect(await runInternalScreenplayWorkflow({ ...f, sceneKey: 'scene-a' })).toMatchObject({
    version: 1,
    automaticRepairStopped: true,
    repairStopReason: 'scope_review',
  });
  expect(f.repair).not.toHaveBeenCalled();
});

test('keeps the latest saved version and stops after the repair budget is exhausted', async () => {
  const f = fixture();
  f.review
    .mockReset()
    .mockResolvedValueOnce(f.failed)
    .mockResolvedValue({ ...f.failed, reviewedVersionId: 'v2', reviewedVersion: 2 });
  expect(await runInternalScreenplayWorkflow(f)).toMatchObject({
    version: 2,
    episodeAccepted: false,
    repairAttempts: 1,
    automaticRepairStopped: true,
    repairStopReason: 'repair_exhausted',
  });
  expect(f.repair).toHaveBeenCalledTimes(1);
  expect(f.review).toHaveBeenCalledTimes(2);
});

test('preserves a successful repair receipt when the second review is unavailable', async () => {
  const f = fixture();
  f.review
    .mockReset()
    .mockResolvedValueOnce(f.failed)
    .mockRejectedValue(new Error('review transport lost'));
  expect(await runInternalScreenplayWorkflow(f)).toMatchObject({
    version: 2,
    episodeAccepted: false,
    qualityPending: true,
    automaticReviewStopped: true,
    nextRequiredAction: expect.stringContaining('同一任务不再重跑'),
  });
  expect(f.repair).toHaveBeenCalledTimes(1);
});

test('keeps the earlier saved receipt if repair fails and never starts another generation', async () => {
  const f = fixture();
  f.repair.mockRejectedValue(new Error('transport lost'));
  expect(await runInternalScreenplayWorkflow(f)).toMatchObject({
    version: 1,
    episodeAccepted: false,
    automaticRepairStopped: true,
    repairStopReason: 'repair_failed',
  });
  expect(f.review).toHaveBeenCalledTimes(1);
});

test('does not attribute a review of another version to this save', async () => {
  const f = fixture();
  f.review.mockReset().mockResolvedValue({ ...f.accepted, reviewedVersion: 3 });
  expect(await runInternalScreenplayWorkflow(f)).toMatchObject({
    version: 1,
    episodeAccepted: false,
    qualityPending: true,
  });
  expect(f.repair).not.toHaveBeenCalled();
});
