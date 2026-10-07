import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ContentSnapshot, EntityRecord } from '@narrativeos/contracts/changes';
import { SeriesContextInputSchema, type SeriesContextInput, type SeriesContextOutput } from '@narrativeos/contracts/series/read';
import { contextReferences, seriesTypes } from '../../domain/series/references.js';
import { referenceSummaries } from '../../domain/ontology/references.js';
import { relatedClaims, reviewRefs } from '../../domain/ontology/validate-content.js';
import type { ExecutionContext } from '../execution-context.js';
export function createSeriesReaders(read: (scopeRef: string, revision: string | undefined, ctx: ExecutionContext) => ContentSnapshot) {
  return { seriesContextRead(input: SeriesContextInput, ctx: ExecutionContext): SeriesContextOutput {
    if (!Value.Check(SeriesContextInputSchema, input) || (input.after && !input.revision)) throw new BusinessError({ code: 'INVALID_INPUT', message: '系列上下文翻页需要沿用固定版本和筛选参数。', retryable: false });
    const state = read(input.scopeRef, input.revision, ctx);
    const entities = new Map(state.entities.map(row => [row.entityRef, row]));
    const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '系列上下文引用不属于这个作品版本。', retryable: false }); };
    const selected = new Set<string>(); const seasons = new Set<string>(); const episodes = new Set<string>();
    const focus = input.focusRef ? entities.get(input.focusRef) ?? missing() : undefined;
    if (focus && ![...seriesTypes, 'Character'].some(type => type === focus.payload.entityType)) throw new BusinessError({ code: 'INVALID_INPUT', message: '请围绕 IP、季度、分集、人物、阶段状态或伏笔读取系列上下文。', retryable: false });
    if (!focus) { for (const row of state.entities) if (seriesTypes.some(type => type === row.payload.entityType)) selected.add(row.entityRef); }
    if (focus) {
      selected.add(focus.entityRef);
      if (focus.payload.entityType === 'Season') seasons.add(focus.entityRef);
      if (focus.payload.entityType === 'Episode') episodes.add(focus.entityRef);
      if (focus.payload.entityType === 'IPBible') for (const row of state.entities) {
        if (row.payload.entityType === 'Season' && row.payload.data.ipBibleRef === focus.entityRef) { seasons.add(row.entityRef); selected.add(row.entityRef); }
        if (row.payload.entityType === 'StoryThread' && row.payload.data.ipBibleRef === focus.entityRef) selected.add(row.entityRef);
      }
      for (const row of state.entities) if (row.payload.entityType === 'Episode' && seasons.has(row.payload.data.seasonRef ?? '')) { episodes.add(row.entityRef); selected.add(row.entityRef); }
      for (const row of state.entities) {
        if (row.payload.entityType === 'CharacterState' && (episodes.has(row.payload.data.episodeRef ?? '') || (focus.payload.entityType === 'Character' && row.payload.data.characterRef === focus.entityRef))) selected.add(row.entityRef);
        if (row.payload.entityType === 'StoryThread' && ((row.payload.data.milestones ?? []).some(m => episodes.has(m.episodeRef)) || (focus.payload.entityType === 'Character' && row.payload.data.characterRefs?.includes(focus.entityRef)))) selected.add(row.entityRef);
      }
    }
    for (const ref of input.includeRefs ?? []) { if (!entities.has(ref)) missing(); selected.add(ref); }
    // Follow explicit dependencies only. Never expand back out through a shared parent.
    const queue = [...selected];
    for (let index = 0; index < queue.length; index++) for (const ref of contextReferences(entities.get(queue[index]!)!.payload)) {
      if (!selected.has(ref)) { selected.add(ref); queue.push(ref); }
    }
    const rows = [...selected].map(ref => entities.get(ref)!).sort((a, b) => a.entityRef.localeCompare(b.entityRef));
    const start = input.after ? rows.findIndex(row => row.entityRef === input.after) + 1 : 0;
    if (input.after && !start) missing();
    const page: EntityRecord[] = rows.slice(start, start + (input.limit ?? 20));
    const claims = relatedClaims(state.claims, new Set(page.map(row => row.entityRef)));
    return { scopeRef: state.scopeRef, revision: state.revision, ontology: state.ontology, entities: page, total: rows.length,
      nextCursor: start + page.length < rows.length ? page.at(-1)!.entityRef : null,
      references: referenceSummaries(state.entities, page, claims.slice(0, 200)), claims: claims.slice(0, 200), claimsTruncated: claims.length > 200, claimsTotal: claims.length, reviewRefs: reviewRefs(state) };
  } };
}
