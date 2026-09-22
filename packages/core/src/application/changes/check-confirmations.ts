import { BusinessError } from '@narrativeos/contracts/common';
import type { ContentSnapshot, EntityRecord } from '@narrativeos/contracts/changes';
import type { DecisionRequest, DecisionOutput } from '@narrativeos/contracts/decisions';
import { reviewRefs } from '../../domain/ontology/validate-content.js';

// Called only after deterministic reference/type checks. No client-supplied pass flags.
export async function checkConfirmations(snapshot: ContentSnapshot, changed: Set<string>, evaluate: (request: DecisionRequest) => Promise<DecisionOutput>): Promise<void> {
  const entities = new Map(snapshot.entities.map(e => [e.entityRef, e]));
  async function check(target: EntityRecord, choice: EntityRecord) {
    if (choice.payload.entityType !== 'UserDecision') throw new Error('Expected validated user decision.');
    const data = choice.payload.data;
    const refs = new Set([data.sourceRef, ...(data.contextRefs ?? [])]);
    if (choice !== target) refs.add(choice.entityRef);
    const source = entities.get(data.sourceRef)!;
    if (source.payload.entityType !== 'Source') throw new Error('Expected validated source.');
    const context = (data.contextRefs ?? []).map(ref => {
      const payload = entities.get(ref)!.payload;
      if (payload.entityType !== 'Source') throw new Error('Expected validated context.');
      return payload.data.excerpt;
    }).join('\n\n');
    const question = target.payload.entityType === 'OpenQuestion' ? { text: target.payload.data.question, resolution: target.payload.data.resolution! } : undefined;
    const request: DecisionRequest = { scenario: 'user_confirmation', decision: `${data.title}\n${data.text}`, originalUtterance: source.payload.data.excerpt,
      ...(context ? { context } : {}), ...(question ? { question } : {}) };
    // Leave room for the server-owned rubric and provider envelope (96 KiB limit).
    if (new TextEncoder().encode(JSON.stringify(request)).length > 80 * 1024) throw new BusinessError({ code: 'INVALID_INPUT', message: '这条决定引用的对话过长，请保存与当前选择直接相关的原话摘录。', retryable: false });
    const result = await evaluate(request);
    const record = result.record;
    if (record.status === 'unavailable') throw new BusinessError({ code: 'DECISION_UNAVAILABLE', message: '暂时无法核对用户确认。这次保存尚未完成，可以先保留原话、草稿和待定问题，稍后再确认方向。', retryable: record.provider.status === 'unavailable' && record.provider.retryable, decisionRef: record.decisionRef });
    if (record.status !== 'decided' || record.provider.status !== 'answered' || record.provider.answer.choice !== 'confirmed') throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: question ? '这条结论还不能视为用户已解决的问题。请核对用户原话及对应问题，未确定的部分继续保留为待定。' : '用户原话还不能支持这条完整决定。请只记录已确认的内容；有指代时补充对应对话，其余保留为待定。', retryable: false, decisionRef: record.decisionRef });
    target.confirmation = { decisionRef: record.decisionRef, evidenceVersions: [...refs].map(entityRef => ({ entityRef, recordRevision: entities.get(entityRef)!.recordRevision })) };
  }
  // Operation order must not make a resolution bypass its decision's check.
  for (const entity of snapshot.entities) if (changed.has(entity.entityRef) && entity.payload.entityType === 'UserDecision') await check(entity, entity);
  const stale = new Set(reviewRefs(snapshot));
  for (const entity of snapshot.entities) if (changed.has(entity.entityRef) && entity.payload.entityType === 'OpenQuestion' && entity.payload.data.status === 'resolved') {
    const choice = entities.get(entity.payload.data.decisionRef!)!;
    if (stale.has(choice.entityRef)) throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '这个问题引用的决定需要重新核对，请先根据最新原话更新决定，再记录结论。', retryable: false });
    await check(entity, choice);
  }
}
