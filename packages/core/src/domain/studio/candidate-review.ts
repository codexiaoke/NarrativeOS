import type { StudioState } from '@narrativeos/contracts/studio';

type Candidate = StudioState['candidates'][number];
type Subject = StudioState['subjects'][number];
export type StudioReviewReason = 'source_changed' | 'design_changed' | 'prompt_changed';

export function studioCandidateReviewReasons(candidate: Candidate, subject: Subject, liveFingerprint: string | undefined,
  promptVersion: number | undefined, reviews: StudioState['reviews']): StudioReviewReason[] {
  const reasons: StudioReviewReason[] = [];
  if (!liveFingerprint || subject.anchorFingerprint !== liveFingerprint || candidate.anchorFingerprint !== subject.anchorFingerprint) reasons.push('source_changed');
  if (candidate.subjectVersion !== subject.version) reasons.push('design_changed');
  if (candidate.promptRef && candidate.promptVersion !== promptVersion) reasons.push('prompt_changed');
  if (!reasons.length) return reasons;
  const reviewed = reviews.filter(item => item.candidateRef === candidate.candidateRef).at(-1);
  if (liveFingerprint && reviewed?.subjectVersion === subject.version && reviewed.anchorFingerprint === liveFingerprint &&
    reviewed.promptVersion === (candidate.promptRef ? promptVersion : undefined)) return [];
  return reasons;
}
