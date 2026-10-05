import type { EntityRecord, ClaimRecord, ReferenceSummary } from '@narrativeos/contracts/changes';
import { seriesReferences } from '../series/references.js';
import { developmentReferences } from '../development/references.js';
import { sceneCharacters } from '../script/scene.js';

// Only summaries of explicitly referenced records in this response, from the same snapshot.
export function referenceSummaries(all: readonly EntityRecord[], rows: readonly EntityRecord[], claims: readonly ClaimRecord[]): ReferenceSummary[] {
  const refs = new Set<string>();
  for (const row of rows) {
    const payload = row.payload;
    for (const link of [...seriesReferences(payload), ...developmentReferences(payload)]) refs.add(link.ref);
    if (payload.entityType === 'Scene') {
      for (const ref of sceneCharacters(payload.data)) refs.add(ref);
      for (const ref of payload.data.eventRefs ?? []) refs.add(ref);
      if (payload.data.locationRef) refs.add(payload.data.locationRef);
      if (payload.data.episodeRef) refs.add(payload.data.episodeRef);
    } else if (payload.entityType === 'Event' || payload.entityType === 'Plotline') {
      for (const ref of payload.data.characterRefs ?? []) refs.add(ref);
      if (payload.entityType === 'Event') {
        if (payload.data.locationRef) refs.add(payload.data.locationRef);
        if (payload.data.plotlineRef) refs.add(payload.data.plotlineRef);
      }
    } else if (payload.entityType === 'UserDecision') {
      refs.add(payload.data.sourceRef);
      for (const ref of payload.data.contextRefs ?? []) refs.add(ref);
    } else if (payload.entityType === 'OpenQuestion' && payload.data.decisionRef) refs.add(payload.data.decisionRef);
  }
  for (const { claim } of claims) {
    refs.add(claim.subjectRef);
    if (claim.object.kind === 'reference') refs.add(claim.object.entityRef);
    for (const ref of [...claim.evidenceRefs, claim.perspective.characterRef, claim.narrativeScope.sceneRef, claim.narrativeScope.eventRef]) if (ref) refs.add(ref);
  }
  return all.filter(e => refs.has(e.entityRef)).map(e => {
    const data = e.payload.data;
    return { entityRef: e.entityRef, entityType: e.payload.entityType, title: 'name' in data ? data.name : 'title' in data ? data.title : data.question };
  });
}
