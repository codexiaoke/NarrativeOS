import { BusinessError } from '@narrativeos/contracts/common';
import type { ClaimRecord, ContentSnapshot } from '@narrativeos/contracts/changes';
import type { DecisionRequest, DecisionOutput } from '@narrativeos/contracts/decisions';
import { claimEndpoints, localContinuity, continuityRequest } from '../../domain/decisions/continuity-pairs.js';

// Bounded to explicit assertions with shared relation endpoints; never extracts facts from prose.
export async function checkContinuity(snapshot: ContentSnapshot, changed: readonly ClaimRecord[], evaluate: (request: DecisionRequest) => Promise<DecisionOutput>): Promise<void> {
  const adopted = snapshot.claims.filter(r => r.claim.status === 'adopted' && !r.origin);
  const changedRefs = new Set(changed.filter(r => r.claim.status === 'adopted').map(r => r.claimRef));
  const pairs: [ClaimRecord, ClaimRecord][] = [];
  const seen = new Set<string>();
  for (const first of adopted) {
    if (!changedRefs.has(first.claimRef)) continue;
    const refs = new Set(claimEndpoints(first));
    for (const second of adopted) {
      if (first === second || !claimEndpoints(second).some(ref => refs.has(ref))) continue;
      if (localContinuity(first, second)) continue;
      const key = JSON.stringify([first.claimRef, second.claimRef].sort());
      if (seen.has(key)) continue;
      seen.add(key); pairs.push([first, second]);
    }
  }
  // Never silently truncate a requested adoption or create an unbounded provider fan-out.
  if (pairs.length > 128) throw new BusinessError({ code: 'INVALID_INPUT', message: '这次采用涉及超过 128 对相关设定，需要先缩小采用范围或整理重复断言；草稿仍可保存。', retryable: false });
  for (const [first, second] of pairs) {
    const request = continuityRequest(snapshot, first, second);
    const { record } = await evaluate(request);
    if (record.status === 'unavailable') throw new BusinessError({ code: 'DECISION_UNAVAILABLE', message: '暂时无法核对这条设定与已有设定是否一致。本次采用尚未保存，可以先保留为待定。', retryable: record.provider.status === 'unavailable' && record.provider.retryable, decisionRef: record.decisionRef });
    if (record.status !== 'decided' || record.provider.status !== 'answered' || !['compatible', 'perspective_difference', 'temporal_difference'].includes(record.provider.answer.choice)) {
      throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '这条设定与相关设定可能不一致，请核对人物认知和发生时间。可先保存为待定；修改原设定时请明确修订原断言。', retryable: false, decisionRef: record.decisionRef });
    }
    first.decisionRefs.push(record.decisionRef);
    if (changedRefs.has(second.claimRef)) second.decisionRefs.push(record.decisionRef);
  }
}
