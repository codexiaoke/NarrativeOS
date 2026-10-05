import type { EntityPayload } from '@narrativeos/contracts/changes';
export const developmentTypes = ['AdaptationPlan', 'DevelopmentProposal'] as const;
export const scriptResultTypes = ['StoryPlan', 'Character', 'Location', 'Plotline', 'Event', 'Scene', 'Episode', 'IPBible', 'Season', 'CharacterState', 'StoryThread'] as const;
export type DevelopmentReference = { ref: string; types?: readonly string[]; predicate?: string; result?: boolean };
export function developmentReferences(payload: EntityPayload): DevelopmentReference[] {
  const refs: DevelopmentReference[] = [];
  if (payload.entityType === 'AdaptationPlan') {
    for (const ref of payload.data.sourceRefs ?? []) refs.push({ ref, types: ['Source'], predicate: 'adapted_from' });
    for (const mapping of payload.data.mappings ?? []) {
      refs.push({ ref: mapping.sourceRef, types: ['Source'], predicate: 'adapted_from' });
      for (const ref of mapping.targetRefs) refs.push({ ref, types: scriptResultTypes, predicate: 'adapted_into', result: true });
    }
  }
  if (payload.entityType === 'DevelopmentProposal') {
    for (const ref of payload.data.contextRefs ?? []) refs.push({ ref });
    for (const ref of payload.data.sourceRefs ?? []) refs.push({ ref, types: ['Source', 'UserDecision'] });
    for (const ref of payload.data.resultRefs ?? []) refs.push({ ref, types: scriptResultTypes, predicate: 'developed_into', result: true });
  }
  return refs;
}
export function resolveDevelopmentReferences(payload: EntityPayload, resolve: (ref: string) => string): void {
  if (payload.entityType === 'AdaptationPlan') {
    if (payload.data.sourceRefs) payload.data.sourceRefs = payload.data.sourceRefs.map(resolve);
    for (const mapping of payload.data.mappings ?? []) { mapping.sourceRef = resolve(mapping.sourceRef); mapping.targetRefs = mapping.targetRefs.map(resolve); }
  }
  if (payload.entityType === 'DevelopmentProposal') for (const field of ['contextRefs', 'sourceRefs', 'resultRefs'] as const) {
    if (payload.data[field]) payload.data[field] = payload.data[field].map(resolve);
  }
}
