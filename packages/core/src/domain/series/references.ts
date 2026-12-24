import type { EntityPayload } from '@narrativeos/contracts/changes';
import { developmentReferences } from '../development/references.js';
export const seriesTypes = ['IPBible', 'Season', 'Episode', 'CharacterState', 'StoryThread'] as const;
export type SeriesReference = { ref: string; types?: readonly string[] | undefined; predicate?: string | undefined };
// Only explicit structured fields; prose is never interpreted as a reference.
export function seriesReferences(payload: EntityPayload): SeriesReference[] {
  const refs: SeriesReference[] = [];
  const add = (ref: string | null | undefined, types?: readonly string[], predicate?: string) => { if (ref) refs.push({ ref, types, predicate }); };
  const many = (values: readonly string[] | undefined, types?: readonly string[]) => { for (const ref of values ?? []) add(ref, types); };
  if (payload.entityType === 'IPBible') many(payload.data.canonRefs);
  if (payload.entityType === 'Season') {
    add(payload.data.ipBibleRef, ['IPBible'], 'belongs_to_ip'); many(payload.data.characterRefs, ['Character']); many(payload.data.plotlineRefs, ['Plotline']);
  }
  if (payload.entityType === 'Episode') { add(payload.data.seasonRef, ['Season'], 'belongs_to_season'); many(payload.data.contextRefs); }
  if (payload.entityType === 'CharacterState') {
    add(payload.data.characterRef, ['Character'], 'state_of'); add(payload.data.episodeRef, ['Episode'], 'state_in_episode');
    add(payload.data.previousStateRef, ['CharacterState'], 'continues_state');
    for (const relation of payload.data.relationships ?? []) add(relation.characterRef, ['Character']);
  }
  if (payload.entityType === 'StoryThread') {
    add(payload.data.ipBibleRef, ['IPBible'], 'belongs_to_ip'); many(payload.data.characterRefs, ['Character']);
    for (const milestone of payload.data.milestones ?? []) {
      add(milestone.episodeRef, ['Episode'], 'thread_in_episode'); add(milestone.sceneRef, ['Scene']); add(milestone.eventRef, ['Event']);
    }
  }
  if ('sourceRefs' in payload.data) many(payload.data.sourceRefs, ['Source', 'UserDecision']);
  return refs;
}
export function resolveSeriesReferences(payload: EntityPayload, resolve: (ref: string) => string): void {
  if (payload.entityType === 'IPBible' && payload.data.canonRefs) payload.data.canonRefs = payload.data.canonRefs.map(resolve);
  if (payload.entityType === 'Season') {
    if (payload.data.ipBibleRef) payload.data.ipBibleRef = resolve(payload.data.ipBibleRef);
    if (payload.data.characterRefs) payload.data.characterRefs = payload.data.characterRefs.map(resolve);
    if (payload.data.plotlineRefs) payload.data.plotlineRefs = payload.data.plotlineRefs.map(resolve);
  }
  if (payload.entityType === 'Episode') {
    if (payload.data.seasonRef) payload.data.seasonRef = resolve(payload.data.seasonRef);
    if (payload.data.contextRefs) payload.data.contextRefs = payload.data.contextRefs.map(resolve);
  }
  if (payload.entityType === 'CharacterState') {
    payload.data.characterRef = resolve(payload.data.characterRef);
    if (payload.data.episodeRef) payload.data.episodeRef = resolve(payload.data.episodeRef);
    if (payload.data.previousStateRef) payload.data.previousStateRef = resolve(payload.data.previousStateRef);
    for (const relationship of payload.data.relationships ?? []) relationship.characterRef = resolve(relationship.characterRef);
  }
  if (payload.entityType === 'StoryThread') {
    if (payload.data.ipBibleRef) payload.data.ipBibleRef = resolve(payload.data.ipBibleRef);
    if (payload.data.characterRefs) payload.data.characterRefs = payload.data.characterRefs.map(resolve);
    for (const milestone of payload.data.milestones ?? []) {
      milestone.episodeRef = resolve(milestone.episodeRef);
      if (milestone.sceneRef) milestone.sceneRef = resolve(milestone.sceneRef);
      if (milestone.eventRef) milestone.eventRef = resolve(milestone.eventRef);
    }
  }
  if ('sourceRefs' in payload.data && payload.data.sourceRefs) payload.data.sourceRefs = payload.data.sourceRefs.map(resolve);
}

export function contextReferences(payload: EntityPayload): string[] {
  const refs = [...seriesReferences(payload), ...developmentReferences(payload)].map(link => link.ref);
  if (payload.entityType === 'UserDecision') refs.push(payload.data.sourceRef, ...(payload.data.contextRefs ?? []));
  if (payload.entityType === 'OpenQuestion' && payload.data.decisionRef) refs.push(payload.data.decisionRef);
  if (payload.entityType === 'Scene') {
    refs.push(...(payload.data.characterRefs ?? []), ...(payload.data.eventRefs ?? []));
    if (payload.data.locationRef) refs.push(payload.data.locationRef);
    if (payload.data.episodeRef) refs.push(payload.data.episodeRef);
    for (const block of payload.data.blocks ?? []) {
      if (block.kind === 'dialogue' && block.speakerRef) refs.push(block.speakerRef);
      if (block.kind === 'action') refs.push(...(block.characterRefs ?? []));
    }
  }
  if (payload.entityType === 'Event' || payload.entityType === 'Plotline') refs.push(...(payload.data.characterRefs ?? []));
  if (payload.entityType === 'Event') {
    if (payload.data.locationRef) refs.push(payload.data.locationRef);
    if (payload.data.plotlineRef) refs.push(payload.data.plotlineRef);
  }
  return [...new Set(refs)];
}
