import type {
  StoryCandidateReviewReadiness,
  StoryCandidateStaleReason,
} from '@narrativeos/contracts';

export function storyCandidateReviewReadiness(
  status: 'adopted' | 'pending' | 'rejected' | null,
  staleReason: StoryCandidateStaleReason | null = null,
): StoryCandidateReviewReadiness {
  if (status === null) return { state: 'none' };
  if (status !== 'pending') return { state: 'closed' };
  if (staleReason !== null) return { reason: staleReason, state: 'stale' };
  return { state: 'actionable' };
}
