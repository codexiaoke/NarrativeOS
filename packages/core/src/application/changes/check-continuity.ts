import { BusinessError } from '@narrativeos/contracts/common';
import type { ClaimRecord, ContentSnapshot } from '@narrativeos/contracts/changes';
import type { DecisionRequest, DecisionOutput } from '@narrativeos/contracts/decisions';
import { referenceSummaries } from '../../domain/ontology/references.js';

// Bounded to explicit assertions with shared relation endpoints; never extracts facts from prose.
export async function checkContinuity(snapshot: ContentSnapshot, changed: readonly ClaimRecord[], evaluate: (request: DecisionRequest) => Promise<DecisionOutput>): Promise<void> {
  const adopted = snapshot.claims.filter(r => r.claim.status === 'adopted' && !r.origin);
  const changedRefs = new Set(changed.filter(r => r.claim.status === 'adopted').map(r => r.claimRef));
  const endpoints = (record: ClaimRecord) => [record.claim.subjectRef, ...(record.claim.object.kind === 'reference' ? [record.claim.object.entityRef] : [])];
  const pairs: [ClaimRecord, ClaimRecord][] = [];
  const seen = new Set<string>();
  for (const first of adopted) {
    if (!changedRefs.has(first.claimRef)) continue;
    const refs = new Set(endpoints(first));
    for (const second of adopted) {
      if (first === second || !endpoints(second).some(ref => refs.has(ref))) continue;
      // Identical assertions in the same scope cannot contradict each other.
      // Provenance is checked separately for each adopted claim.
      const a = first.claim, b = second.claim;
      const sameObject = a.object.kind === b.object.kind && (a.object.kind === 'reference'
        ? b.object.kind === 'reference' && a.object.entityRef === b.object.entityRef
        : b.object.kind === 'text' && a.object.value === b.object.value);
      if (a.subjectRef === b.subjectRef && a.predicate === b.predicate && a.text === b.text && sameObject
        && a.perspective.kind === b.perspective.kind && a.perspective.characterRef === b.perspective.characterRef
        && a.narrativeScope.sceneRef === b.narrativeScope.sceneRef && a.narrativeScope.eventRef === b.narrativeScope.eventRef
        && a.narrativeScope.timeLabel === b.narrativeScope.timeLabel) continue;
      // validateContent already rejects cycles in each adopted world-event order.
      // The two order predicates are independent; another edge in either order
      // cannot create a textual conflict once the graph is acyclic.
      const order = (predicate: string) => predicate === 'precedes' || predicate === 'revealed_before';
      if (order(a.predicate) && order(b.predicate) && a.perspective.kind === 'world' && b.perspective.kind === 'world'
        && a.narrativeScope.sceneRef === b.narrativeScope.sceneRef && a.narrativeScope.eventRef === b.narrativeScope.eventRef
        && a.narrativeScope.timeLabel === b.narrativeScope.timeLabel) continue;
      const key = JSON.stringify([first.claimRef, second.claimRef].sort());
      if (seen.has(key)) continue;
      seen.add(key); pairs.push([first, second]);
    }
  }
  // Never silently truncate a requested adoption or create an unbounded provider fan-out.
  if (pairs.length > 128) throw new BusinessError({ code: 'INVALID_INPUT', message: '这次采用涉及超过 128 对相关设定，需要先缩小采用范围或整理重复断言；草稿仍可保存。', retryable: false });
  for (const [first, second] of pairs) {
    const names = new Set([first.claim.predicate, second.claim.predicate]);
    const request: DecisionRequest = { scenario: 'continuity',
      first: { claimRef: first.claimRef, recordRevision: first.recordRevision, claim: first.claim },
      second: { claimRef: second.claimRef, recordRevision: second.recordRevision, claim: second.claim },
      references: referenceSummaries(snapshot.entities, [], [first, second]),
      predicates: snapshot.ontology.predicates.filter(p => names.has(p.name)).map(p => ({ name: p.name, description: p.description })),
    };
    const { record } = await evaluate(request);
    if (record.status === 'unavailable') throw new BusinessError({ code: 'DECISION_UNAVAILABLE', message: '暂时无法核对这条设定与已有设定是否一致。本次采用尚未保存，可以先保留为待定。', retryable: record.provider.status === 'unavailable' && record.provider.retryable, decisionRef: record.decisionRef });
    if (record.status !== 'decided' || record.provider.status !== 'answered' || !['compatible', 'perspective_difference', 'temporal_difference'].includes(record.provider.answer.choice)) {
      throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '这条设定与相关设定可能不一致，请核对人物认知和发生时间。可先保存为待定；修改原设定时请明确修订原断言。', retryable: false, decisionRef: record.decisionRef });
    }
    first.decisionRefs.push(record.decisionRef);
    if (changedRefs.has(second.claimRef)) second.decisionRefs.push(record.decisionRef);
  }
}
