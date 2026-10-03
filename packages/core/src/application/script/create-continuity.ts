import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ClaimRecord, ContentSnapshot } from '@narrativeos/contracts/changes';
import type { DecisionOutput, DecisionEvaluateInput } from '@narrativeos/contracts/decisions';
import { ContinuityReportInputSchema, ContinuityPairCheckInputSchema, type ContinuityReportInput, type ContinuityReportOutput,
  type ContinuityPair, type ContinuityPairCheckInput, type ContinuityPairCheckOutput } from '@narrativeos/contracts/continuity';
import type { ExecutionContext } from '../execution-context.js';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import { relatedPair, localContinuity, currentContinuity, continuityRequest, claimEndpoints } from '../../domain/decisions/continuity-pairs.js';
import { reviewRefs } from '../../domain/ontology/validate-content.js';
import { referenceSummaries } from '../../domain/ontology/references.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到当前版本中的断言或分集。', retryable: false }); };

export function createContinuity(ports: { persistence: Persistence; system: System;
  readSnapshot(scopeRef: string, revision: string | undefined, ctx: ExecutionContext, permission: 'read' | 'write'): ContentSnapshot;
  decisionEvaluate(input: DecisionEvaluateInput, ctx: ExecutionContext): Promise<DecisionOutput> }) {
  function scenesFor(state: ContentSnapshot, row: ClaimRecord) {
    const refs = new Set([row.claim.narrativeScope.sceneRef, row.claim.subjectRef, ...(row.claim.object.kind === 'reference' ? [row.claim.object.entityRef] : [])]);
    return state.entities.filter(entity => entity.payload.entityType === 'Scene' && (refs.has(entity.entityRef)
      || !!row.claim.narrativeScope.eventRef && !!entity.payload.data.eventRefs?.includes(row.claim.narrativeScope.eventRef)));
  }
  function episodesFor(state: ContentSnapshot, row: ClaimRecord) {
    return [...new Set(scenesFor(state, row).flatMap(entity => entity.payload.entityType === 'Scene' && entity.payload.data.episodeRef ? [entity.payload.data.episodeRef] : []))].sort();
  }
  function pair(state: ContentSnapshot, first: ClaimRecord, second: ClaimRecord): ContinuityPair {
    const result: ContinuityPair = { first: { claimRef: first.claimRef, recordRevision: first.recordRevision, claim: first.claim, episodeRefs: episodesFor(state, first) },
      second: { claimRef: second.claimRef, recordRevision: second.recordRevision, claim: second.claim, episodeRefs: episodesFor(state, second) }, verdict: 'unchecked', method: 'none', message: '这对相关断言尚无有效检查。' };
    const stale = new Set(reviewRefs(state));
    if (stale.has(first.claimRef) || stale.has(second.claimRef)) return { ...result, verdict: 'stale', message: '断言关联对象或来源已变更，请先复核原断言及依据。' };
    const local = localContinuity(first, second);
    if (local) return { ...result, verdict: 'locally_compatible', method: 'local', message: local };
    const record = ports.persistence.read.decisions.continuityPair(state.scopeRef, first.claimRef, second.claimRef).map(row => row.record).find(row => currentContinuity(state, row));
    if (!record) return result;
    if (record.status === 'unavailable') return { ...result, verdict: 'unavailable', method: 'jev', decisionRef: record.decisionRef, message: '判断服务未完成这次检查，不能视为通过。' };
    if (record.status !== 'decided' || record.provider.status !== 'answered') return { ...result, verdict: 'needs_review', method: 'jev', decisionRef: record.decisionRef, message: '结论不够明确，需要结合正文复核。' };
    const choice = record.provider.answer.choice;
    if (!['compatible', 'perspective_difference', 'temporal_difference', 'conflict'].includes(choice)) return result;
    return { ...result, verdict: choice as ContinuityPair['verdict'], method: 'jev', decisionRef: record.decisionRef,
      message: ({ compatible: '这对显式断言相容。', perspective_difference: '可能来自人物认知或叙述视角差异，请保留各自范围。', temporal_difference: '可能来自明确的发生时间差异，请核对正文表达。', conflict: '这对显式断言有冲突，需要修订或补充范围。' })[choice as 'compatible'] };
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
      // Bound enumeration independently of provider calls and response page size.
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
    async continuityPairCheck(input: ContinuityPairCheckInput, ctx: ExecutionContext): Promise<ContinuityPairCheckOutput> {
      if (!Value.Check(ContinuityPairCheckInputSchema, input)) invalid('断言对检查参数不符合契约。');
      const state = ports.readSnapshot(input.scopeRef, undefined, ctx, 'write');
      if (state.revision !== input.expectedRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: state.revision, message: '作品已变更，请读取最新报告。', retryable: false });
      const first = state.claims.find(row => row.claimRef === input.firstClaimRef) ?? missing();
      const second = state.claims.find(row => row.claimRef === input.secondClaimRef) ?? missing();
      if (first.origin || second.origin || first.claim.status === 'rejected' || second.claim.status === 'rejected' || !relatedPair(first, second)) invalid('请选择两条相关、未撤销的显式断言。');
      const before = pair(state, first, second);
      if (before.verdict !== 'stale' && before.method !== 'local') await ports.decisionEvaluate({ scopeRef: state.scopeRef, expectedRevision: state.revision, request: continuityRequest(state, first, second) }, ctx);
      return { scopeRef: state.scopeRef, revision: state.revision, pair: pair(state, first, second) };
    },
  };
}
