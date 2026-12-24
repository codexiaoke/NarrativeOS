import type { ContentSnapshot, ClaimRecord } from '@narrativeos/contracts/changes';
import { developmentReferences, developmentTypes } from './references.js';
export function reconcileDevelopmentClaims(snapshot: ContentSnapshot, changed: Set<string>, newRef: () => string, clientId: string): void {
  const entities = new Map(snapshot.entities.map(row => [row.entityRef, row]));
  for (const row of snapshot.entities) {
    if (!changed.has(row.entityRef) || !developmentTypes.some(type => type === row.payload.entityType)) continue;
    const previous = snapshot.claims.filter(record => record.origin?.kind === 'entity_structure' && record.origin.entityRef === row.entityRef);
    const key = (subject: string, predicate: string, object: string) => JSON.stringify([subject, predicate, object]);
    const prior = new Map(previous.filter(record => record.claim.object.kind === 'reference').map(record => [key(record.claim.subjectRef, record.claim.predicate, record.claim.object.kind === 'reference' ? record.claim.object.entityRef : ''), record]));
    const next = new Map<string, ClaimRecord>();
    const add = (subjectRef: string, predicate: string, objectRef: string) => {
      const id = key(subjectRef, predicate, objectRef); if (next.has(id)) return;
      next.set(id, { claimRef: prior.get(id)?.claimRef ?? newRef(), recordRevision: snapshot.revision,
        claim: { subjectRef, predicate, object: { kind: 'reference', entityRef: objectRef }, text: `改编或研发记录中明确填写的 ${predicate} 引用。`,
          perspective: { kind: 'world' }, narrativeScope: {}, status: 'draft', evidenceRefs: [] },
        origin: { kind: 'entity_structure', entityRef: row.entityRef }, clientId, decisionRefs: [],
        evidenceVersions: [...new Set([row.entityRef, subjectRef, objectRef])].map(entityRef => ({ entityRef, recordRevision: entities.get(entityRef)!.recordRevision })) });
    };
    for (const link of developmentReferences(row.payload)) {
      if (link.predicate) add(row.entityRef, link.predicate, link.ref);
      // Source/context changes affect the plan; changes to a plan affect its
      // explicitly linked results. Do not create the opposite dependency.
      if (link.result) add(link.ref, 'depends_on', row.entityRef);
      else add(row.entityRef, 'depends_on', link.ref);
    }
    for (const record of [...previous, ...next.values()]) changed.add(record.claimRef);
    snapshot.claims = [...snapshot.claims.filter(record => record.origin?.kind !== 'entity_structure' || record.origin.entityRef !== row.entityRef), ...next.values()];
  }
}
