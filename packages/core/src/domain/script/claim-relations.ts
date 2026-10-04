import type { ClaimRecord } from '@narrativeos/contracts/changes';
export const claimEndpoints = (row: ClaimRecord) => [row.claim.subjectRef, ...(row.claim.object.kind === 'reference' ? [row.claim.object.entityRef] : [])];
export function relatedPair(first: ClaimRecord, second: ClaimRecord) {
  return first.claimRef !== second.claimRef && claimEndpoints(first).some(ref => claimEndpoints(second).includes(ref));
}
