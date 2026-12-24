import type { ContentSnapshot, ClaimRecord } from '@narrativeos/contracts/changes';

// Explicit event and plotline fields become traceable structural relations.
// Prose, time labels and character motivations are never inferred as assertions.
export function reconcilePlotClaims(snapshot: ContentSnapshot, changed: Set<string>, newRef: () => string, clientId: string): void {
  const entities = new Map(snapshot.entities.map(row => [row.entityRef, row]));
  for (const row of snapshot.entities) {
    if (!changed.has(row.entityRef) || (row.payload.entityType !== 'Event' && row.payload.entityType !== 'Plotline')) continue;
    const previous = snapshot.claims.filter(claim => claim.origin?.kind === 'entity_structure' && claim.origin.entityRef === row.entityRef);
    const key = (predicate: string, objectRef: string) => JSON.stringify([predicate, objectRef]);
    const prior = new Map(previous.filter(record => record.claim.object.kind === 'reference').map(record => [key(record.claim.predicate, record.claim.object.kind === 'reference' ? record.claim.object.entityRef : ''), record]));
    const next: ClaimRecord[] = [];
    function relation(predicate: string, objectRef: string) {
      const object = entities.get(objectRef)!;
      const record: ClaimRecord = { claimRef: prior.get(key(predicate, objectRef))?.claimRef ?? newRef(), recordRevision: snapshot.revision,
        claim: { subjectRef: row.entityRef, predicate, object: { kind: 'reference', entityRef: objectRef },
          text: `「${row.payload.entityType === 'Event' || row.payload.entityType === 'Plotline' ? row.payload.data.title : ''}」明确填写的${predicate === 'occurs_at' ? '地点' : predicate === 'member_of' ? '故事线' : '依赖对象'}引用。`,
          perspective: { kind: 'world' }, narrativeScope: {}, status: 'draft', evidenceRefs: [] },
        origin: { kind: 'entity_structure', entityRef: row.entityRef }, decisionRefs: [], clientId,
        evidenceVersions: [{ entityRef: row.entityRef, recordRevision: row.recordRevision }, { entityRef: objectRef, recordRevision: object.recordRevision }] };
      next.push(record); changed.add(record.claimRef);
    }
    const dependencies = new Set(row.payload.data.characterRefs ?? []);
    if (row.payload.entityType === 'Event') {
      if (row.payload.data.locationRef) { relation('occurs_at', row.payload.data.locationRef); dependencies.add(row.payload.data.locationRef); }
      if (row.payload.data.plotlineRef) { relation('member_of', row.payload.data.plotlineRef); dependencies.add(row.payload.data.plotlineRef); }
    }
    for (const ref of dependencies) relation('depends_on', ref);
    const retained = new Set(next.map(record => record.claimRef));
    for (const record of previous) if (!retained.has(record.claimRef)) changed.add(record.claimRef);
    snapshot.claims = [...snapshot.claims.filter(record => record.origin?.kind !== 'entity_structure' || record.origin.entityRef !== row.entityRef), ...next];
  }
}
