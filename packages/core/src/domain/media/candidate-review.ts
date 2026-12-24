import type { MediaState } from '@narrativeos/contracts/media';

type Candidate = MediaState['candidates'][number];
export type CandidateReviewReason = 'character_changed' | 'look_changed' | 'requirement_changed' | 'prompt_changed';
export type CandidateAnchors = { characterRevision: string; lookVersion: number; requirementVersion: number; promptVersion?: number };

export function candidateReviewReasons(candidate: Candidate, current: CandidateAnchors,
  reviews: NonNullable<MediaState['reviews']>): CandidateReviewReason[] {
  const reasons: CandidateReviewReason[] = [];
  if (candidate.characterRevision !== current.characterRevision) reasons.push('character_changed');
  if (candidate.lookVersion !== current.lookVersion) reasons.push('look_changed');
  if (candidate.requirementVersion !== current.requirementVersion) reasons.push('requirement_changed');
  if (candidate.promptRef && candidate.promptVersion !== current.promptVersion) reasons.push('prompt_changed');
  if (!reasons.length) return reasons;
  const reviewed = reviews.filter(row => row.candidateRef === candidate.candidateRef).at(-1);
  if (reviewed?.characterRevision === current.characterRevision && reviewed.lookVersion === current.lookVersion &&
    reviewed.requirementVersion === current.requirementVersion && reviewed.promptVersion === current.promptVersion) return [];
  return reasons;
}
