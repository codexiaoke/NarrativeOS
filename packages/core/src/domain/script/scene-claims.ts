import type { ClaimRecord, ContentSnapshot } from '@narrativeos/contracts/changes';
import { sceneCharacters } from './scene.js';

// Compile only explicit references, never infer story facts from prose or call a model.
export function reconcileSceneClaims(snapshot: ContentSnapshot, changed: Set<string>, newRef: () => string, clientId: string): void {
  const entities = new Map(snapshot.entities.map(e => [e.entityRef, e]));
  for (const scene of snapshot.entities) {
    if (scene.payload.entityType !== 'Scene' || !changed.has(scene.entityRef)) continue;
    const previous = snapshot.claims.filter(c => c.origin?.kind === 'scene_structure' && c.origin.sceneRef === scene.entityRef);
    const next: ClaimRecord[] = [];
    const key = (c: ClaimRecord) => JSON.stringify([c.claim.subjectRef, c.claim.predicate, c.claim.object]);
    const prior = new Map(previous.map(c => [key(c), c]));
    function relation(subjectRef: string, predicate: string, objectRef: string, text: string) {
      const subject = entities.get(subjectRef)!; const object = entities.get(objectRef)!;
      const claim: ClaimRecord['claim'] = { subjectRef, predicate, object: { kind: 'reference', entityRef: objectRef }, text,
        perspective: { kind: 'world' }, narrativeScope: { sceneRef: scene.entityRef }, status: 'draft', evidenceRefs: [] };
      const previous = prior.get(JSON.stringify([subjectRef, predicate, claim.object]));
      const record: ClaimRecord = { claimRef: previous?.claimRef ?? newRef(), recordRevision: snapshot.revision, claim,
        origin: { kind: 'scene_structure', sceneRef: scene.entityRef }, clientId, decisionRefs: [],
        evidenceVersions: [{ entityRef: subjectRef, recordRevision: subject.recordRevision }, { entityRef: objectRef, recordRevision: object.recordRevision }] };
      next.push(record); changed.add(record.claimRef);
    }
    const data = scene.payload.data;
    for (const ref of data.characterRefs ?? []) relation(ref, 'appears_in', scene.entityRef, `场次「${data.title}」的出场人物引用。`);
    if (data.locationRef) relation(scene.entityRef, 'occurs_at', data.locationRef, `场次「${data.title}」的地点引用。`);
    if (data.episodeRef) relation(scene.entityRef, 'belongs_to_episode', data.episodeRef, `场次「${data.title}」明确所属的分集。`);
    const dependencies = new Set([...sceneCharacters(data), ...(data.eventRefs ?? []), ...(data.locationRef ? [data.locationRef] : []), ...(data.episodeRef ? [data.episodeRef] : [])]);
    for (const ref of dependencies) relation(scene.entityRef, 'depends_on', ref, `场次「${data.title}」明确引用的创作对象。`);
    const retained = new Set(next.map(c => c.claimRef));
    for (const record of previous) if (!retained.has(record.claimRef)) changed.add(record.claimRef);
    snapshot.claims = [...snapshot.claims.filter(c => c.origin?.kind !== 'scene_structure' || c.origin.sceneRef !== scene.entityRef), ...next];
  }
}
