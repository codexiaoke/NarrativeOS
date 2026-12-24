import type { EntityRecord } from '@narrativeos/contracts/changes';
export type SeriesEntity<T extends EntityRecord['payload']['entityType']> = EntityRecord & { payload: Extract<EntityRecord['payload'], { entityType: T }> };
export function seriesOverview(rows: EntityRecord[], seasonRef: string) {
  const ofType = <T extends EntityRecord['payload']['entityType']>(type: T) => rows.filter(row => row.payload.entityType === type) as SeriesEntity<T>[];
  const seasons = ofType('Season').sort((a, b) => a.payload.data.number - b.payload.data.number || a.entityRef.localeCompare(b.entityRef));
  const rank = new Map(seasons.map((row, index) => [row.entityRef, index]));
  const allEpisodes = ofType('Episode').sort((a, b) => (rank.get(a.payload.data.seasonRef ?? '') ?? seasons.length) - (rank.get(b.payload.data.seasonRef ?? '') ?? seasons.length) || a.payload.data.number - b.payload.data.number || a.entityRef.localeCompare(b.entityRef));
  const episodes = allEpisodes.filter(row => seasonRef === 'all' || (row.payload.data.seasonRef ?? 'unassigned') === seasonRef);
  return { seasons, allEpisodes, episodes, states: ofType('CharacterState'), threads: ofType('StoryThread') };
}
// Stable display of explicitly saved predecessor links, including branches and
// unlinked states. Episode number is never used to infer a person's latest state.
export function stateConnections(states: SeriesEntity<'CharacterState'>[], characterRef: string) {
  const selected = states.filter(row => row.payload.data.characterRef === characterRef), known = new Set(selected.map(row => row.entityRef));
  const roots = selected.filter(row => !known.has(row.payload.data.previousStateRef ?? ''));
  const result: { row: SeriesEntity<'CharacterState'>; depth: number }[] = [], visited = new Set<string>();
  const visit = (row: SeriesEntity<'CharacterState'>, depth: number) => {
    if (visited.has(row.entityRef)) return; visited.add(row.entityRef); result.push({ row, depth });
    for (const child of selected.filter(candidate => candidate.payload.data.previousStateRef === row.entityRef)) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  for (const row of selected) visit(row, 0);
  return result;
}
