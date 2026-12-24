import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ClaimRecord, ContentSnapshot } from '@narrativeos/contracts/changes';
import { ContinuityReportInputSchema, type ContinuityReportInput, type ContinuityReportOutput,
  type ContinuityPair } from '@narrativeos/contracts/continuity';
import type { ExecutionContext } from '../execution-context.js';
import type { System } from '../../ports/system.js';
import { relatedPair, claimEndpoints } from '../../domain/script/claim-relations.js';
import { reviewRefs } from '../../domain/ontology/validate-content.js';
import { referenceSummaries } from '../../domain/ontology/references.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到当前版本中的断言或分集。', retryable: false }); };

export function createContinuity(ports: { system: System;
  readSnapshot(scopeRef: string, revision: string | undefined, ctx: ExecutionContext, permission: 'read' | 'write'): ContentSnapshot; }) {
  function scenesFor(state: ContentSnapshot, row: ClaimRecord) {
    const refs = new Set([row.claim.narrativeScope.sceneRef, row.claim.subjectRef, ...(row.claim.object.kind === 'reference' ? [row.claim.object.entityRef] : [])]);
    return state.entities.filter(entity => entity.payload.entityType === 'Scene' && (refs.has(entity.entityRef)
      || !!row.claim.narrativeScope.eventRef && !!entity.payload.data.eventRefs?.includes(row.claim.narrativeScope.eventRef)));
  }
  function episodesFor(state: ContentSnapshot, row: ClaimRecord) {
    return [...new Set(scenesFor(state, row).flatMap(entity => entity.payload.entityType === 'Scene' && entity.payload.data.episodeRef ? [entity.payload.data.episodeRef] : []))].sort();
  }
  function pair(state: ContentSnapshot, first: ClaimRecord, second: ClaimRecord): ContinuityPair {
    const stale = new Set(reviewRefs(state));
    return { first: { claimRef: first.claimRef, recordRevision: first.recordRevision, claim: first.claim, episodeRefs: episodesFor(state, first) },
      second: { claimRef: second.claimRef, recordRevision: second.recordRevision, claim: second.claim, episodeRefs: episodesFor(state, second) },
      reviewState: stale.has(first.claimRef) || stale.has(second.claimRef) ? 'context_changed' : 'unreviewed',
      message: '相关设定与来源供客户端 LLM 审读；软件不判断内容相容或冲突。' };
  }

  return {
    continuityReportRead(input: ContinuityReportInput, ctx: ExecutionContext): ContinuityReportOutput {
      if (!Value.Check(ContinuityReportInputSchema, input)) invalid('连续性报告参数不符合契约。');
      if (input.after && !input.revision) invalid('报告翻页请沿用首次读取的版本和筛选条件。');
      const state = ports.readSnapshot(input.scopeRef, input.revision, ctx, 'read');
      for (const ref of input.episodeRefs ?? []) if (!state.entities.some(row => row.entityRef === ref && row.payload.entityType === 'Episode')) missing();
      if (input.subjectRef && !state.entities.some(row => row.entityRef === input.subjectRef)) missing();
      const all = state.claims.filter(row => !row.origin && row.claim.status !== 'rejected').sort((a, b) => a.claimRef.localeCompare(b.claimRef));
      const selected = (row: ClaimRecord) => (!input.subjectRef || claimEndpoints(row).includes(input.subjectRef))
        && (!input.episodeRefs || episodesFor(state, row).some(ref => input.episodeRefs!.includes(ref)));
      const rows = all.filter(selected);
      const selectedRefs = new Set(rows.map(row => row.claimRef));
      const pairs: [ClaimRecord, ClaimRecord][] = []; let truncated = false;
      // Bound enumeration independently of content judgment and response page size.
      outer: for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!, b = all[j]!;
        if ((!selectedRefs.has(a.claimRef) && !selectedRefs.has(b.claimRef)) || !relatedPair(a, b)) continue;
        if (pairs.length === 10000) { truncated = true; break outer; } pairs.push([a, b]);
      }
      const fingerprint = ports.system.fingerprint({ scopeRef: state.scopeRef, revision: state.revision, episodeRefs: input.episodeRefs ? [...input.episodeRefs].sort() : null, subjectRef: input.subjectRef ?? null });
      let start = 0;
      if (input.after) { const parts = input.after.split(':'); start = Number(parts[0]); if (parts.length !== 2 || parts[1] !== fingerprint || !Number.isInteger(start) || start < 1 || start >= pairs.length) invalid('游标不属于这个版本与筛选范围，请重新读取报告。'); }
      const page = pairs.slice(start, start + (input.limit ?? 10));
      const scenes = state.entities.filter(row => row.payload.entityType === 'Scene' && (!input.episodeRefs || !!row.payload.data.episodeRef && input.episodeRefs.includes(row.payload.data.episodeRef)));
      const covered = new Set(rows.flatMap(row => scenesFor(state, row).map(entity => entity.entityRef)));
      const stale = new Set(reviewRefs(state));
      const pageClaims = [...new Map(page.flat().map(row => [row.claimRef, row])).values()];
      return { scopeRef: state.scopeRef, revision: state.revision,
        coverage: { scenes: scenes.length, scenesWithAssertions: scenes.filter(row => covered.has(row.entityRef)).length, scenesWithoutAssertions: scenes.filter(row => !covered.has(row.entityRef)).length,
          manualAssertions: rows.length, adoptedAssertions: rows.filter(row => row.claim.status === 'adopted').length, pendingAssertions: rows.filter(row => row.claim.status !== 'adopted').length,
          staleAssertions: rows.filter(row => stale.has(row.claimRef)).length, structuralRelations: state.claims.filter(row => !!row.origin).length },
        pairs: page.map(([first, second]) => pair(state, first, second)), pairCount: pairs.length, pairsTruncated: truncated,
        references: referenceSummaries(state.entities, pageClaims.flatMap(row => scenesFor(state, row)), pageClaims),
        nextCursor: start + page.length < pairs.length ? `${start + page.length}:${fingerprint}` : null };
    },
  };
}
