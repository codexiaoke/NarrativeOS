import type { ContentReadInput, ContentReadOutput, EntityRecord } from '@narrativeos/contracts/changes';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';

type Shot = ProductionReadOutput['shots'][number];
export function productionPlanHasShot(plan: ProductionReadOutput['plans'][number], shotRef: string | undefined): boolean {
  return plan.shotRef === shotRef || (plan.nativeTimeline ?? plan.shotPrompts ?? []).some(row => row.shotRef === shotRef);
}

export type ProductionEpisode = {
  key: string; label: string; title: string; kind: 'episode' | 'unassigned' | 'unresolved'; shots: Shot[];
};

export async function readProductionStructure(scopeRef: string, revision: string, readPage: (input: ContentReadInput) => Promise<ContentReadOutput>): Promise<EntityRecord[]> {
  const entities: EntityRecord[] = [], seen = new Set<string>();
  let after: string | undefined;
  do {
    const page = await readPage({ scopeRef, revision, entityTypes: ['Season', 'Episode', 'Scene'], claimsLimit: 0, ...(after ? { after } : {}) });
    if (page.scopeRef !== scopeRef || page.revision !== revision) throw new Error('分集目录的版本不一致，请重新读取。');
    entities.push(...page.entities);
    after = page.nextCursor ?? undefined;
    if (after && seen.has(after)) throw new Error('分集目录未能完整读取，请重试。');
    if (after) seen.add(after);
  } while (after);
  return entities;
}

export function productionEpisodes(shots: readonly Shot[], entities: readonly EntityRecord[]): ProductionEpisode[] {
  const seasons = new Map(entities.flatMap(row => row.payload.entityType === 'Season' ? [[row.entityRef, row.payload.data] as const] : []));
  const episodes = entities.filter(row => row.payload.entityType === 'Episode').sort((a, b) => {
    if (a.payload.entityType !== 'Episode' || b.payload.entityType !== 'Episode') return 0;
    return (seasons.get(a.payload.data.seasonRef ?? '')?.number ?? Infinity) - (seasons.get(b.payload.data.seasonRef ?? '')?.number ?? Infinity)
      || a.payload.data.number - b.payload.data.number;
  });
  const groups: ProductionEpisode[] = episodes.map(row => {
    if (row.payload.entityType !== 'Episode') throw new Error('分集类型不正确。');
    const season = seasons.get(row.payload.data.seasonRef ?? '');
    return { key: `episode:${row.entityRef}`, label: `${season ? `第 ${season.number} 季 · ` : ''}第 ${row.payload.data.number} 集`, title: row.payload.data.title, kind: 'episode', shots: [] };
  });
  const byEpisode = new Map(groups.map(group => [group.key, group]));
  const scenes = new Map(entities.flatMap(row => row.payload.entityType === 'Scene' ? [[row.entityRef, row.payload.data] as const] : []));
  const unassigned: ProductionEpisode = { key: 'unassigned', label: '未分集', title: '尚未关联分集的镜头', kind: 'unassigned', shots: [] };
  const unresolved: ProductionEpisode = { key: 'unresolved', label: '归属待确认', title: '场次或分集记录不可用', kind: 'unresolved', shots: [] };
  for (const shot of shots) {
    const scene = scenes.get(shot.sceneRef);
    const group = !scene ? unresolved : !scene.episodeRef ? unassigned : byEpisode.get(`episode:${scene.episodeRef}`) ?? unresolved;
    group.shots.push(shot);
  }
  for (const group of groups) group.shots.sort((a, b) => {
    const first = scenes.get(a.sceneRef), second = scenes.get(b.sceneRef);
    if (a.sceneRef !== b.sceneRef) return (first?.orderInEpisode ?? Infinity) - (second?.orderInEpisode ?? Infinity) || 0;
    const blockIndex = (shot: Shot) => {
      const index = first?.blocks?.findIndex(block => shot.blockRefs.includes(block.blockRef)) ?? -1;
      return index < 0 ? Infinity : index;
    };
    return blockIndex(a) - blockIndex(b) || 0;
  });
  if (unassigned.shots.length || !groups.length && !unresolved.shots.length) groups.push(unassigned);
  if (unresolved.shots.length) groups.push(unresolved);
  return groups;
}

export function selectedProductionEpisode(groups: readonly ProductionEpisode[], explicitKey: string, shotRef: string): ProductionEpisode | undefined {
  return groups.find(group => group.key === explicitKey) ?? groups.find(group => group.shots.some(shot => shot.shotRef === shotRef))
    ?? groups.find(group => group.shots.length > 0) ?? groups[0];
}
