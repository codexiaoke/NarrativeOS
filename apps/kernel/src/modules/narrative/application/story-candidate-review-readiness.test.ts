import { describe, expect, it } from 'vitest';

import { storyCandidateReviewReadiness } from './story-candidate-review-readiness';

describe('storyCandidateReviewReadiness', () => {
  it('distinguishes actionable, stale, closed and absent candidates', () => {
    expect(storyCandidateReviewReadiness(null)).toEqual({ state: 'none' });
    expect(storyCandidateReviewReadiness('adopted')).toEqual({ state: 'closed' });
    expect(storyCandidateReviewReadiness('rejected')).toEqual({ state: 'closed' });
    expect(storyCandidateReviewReadiness('pending')).toEqual({ state: 'actionable' });
    expect(storyCandidateReviewReadiness('pending', 'base_story_changed')).toEqual({
      reason: 'base_story_changed',
      state: 'stale',
    });
  });
});
