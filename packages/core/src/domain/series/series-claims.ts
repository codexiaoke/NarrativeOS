import type { ContentSnapshot, ClaimRecord } from '@narrativeos/contracts/changes';
import { seriesReferences, seriesTypes } from './references.js';
export function reconcileSeriesClaims(snapshot: ContentSnapshot, changed: Set<string>, newRef: () => string, clientId: string): void {
  if (!snapshot.ontology.entities.includes('Season')) return;
  const entities = new Map(snapshot.entities.map(row => [row.entityRef, row]));
  for (const row of snapshot.entities) {
    if (!changed.has(row.entityRef) || !seriesTypes.some(type => type === row.payload.entityType)) continue;
    const previous = snapshot.claims.filter(record => record.origin?.kind === 'entity_structure' && record.origin.entityRef === row.entityRef);
    const key = (predicate: string, ref: string) => JSON.stringify([predicate, ref]);
    const prior = new Map(previous.filter(record => record.claim.object.kind === 'reference').map(record => [key(record.claim.predicate, record.claim.object.kind === 'reference' ? record.claim.object.entityRef : ''), record]));
    const next = new Map<string, ClaimRecord>();
    for (const link of seriesReferences(row.payload)) for (const predicate of [link.predicate, 'depends_on']) {
      if (!predicate) continue;
      const id = key(predicate, link.ref); if (next.has(id)) continue;
      const object = entities.get(link.ref)!;
      const record: ClaimRecord = { claimRef: prior.get(id)?.claimRef ?? newRef(), recordRevision: snapshot.revision,
        claim: { subjectRef: row.entityRef, predicate, object: { kind: 'reference', entityRef: link.ref }, text: `系列记录中明确填写的 ${predicate} 引用。`,
          perspective: { kind: 'world' }, narrativeScope: {}, status: 'draft', evidenceRefs: [] },
        origin: { kind: 'entity_structure', entityRef: row.entityRef }, clientId, decisionRefs: [],
        evidenceVersions: [{ entityRef: row.entityRef, recordRevision: row.recordRevision }, { entityRef: link.ref, recordRevision: object.recordRevision }] };
      next.set(id, record); changed.add(record.claimRef);
    }
    const retained = new Set([...next.values()].map(record => record.claimRef));
    for (const record of previous) if (!retained.has(record.claimRef)) changed.add(record.claimRef);
    snapshot.claims = [...snapshot.claims.filter(record => record.origin?.kind !== 'entity_structure' || record.origin.entityRef !== row.entityRef), ...next.values()];
  }
}
