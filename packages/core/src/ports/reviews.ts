import type { CreativeReviewState } from '@narrativeos/contracts/reviews';
export interface CreativeReviewRepository {
  read(scopeRef: string): CreativeReviewState | undefined;
  save(state: CreativeReviewState, expectedRevision: string): void;
}
