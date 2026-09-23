import { BusinessError } from '@narrativeos/contracts/common';
import type { ContentSnapshot, EntityRecord } from '@narrativeos/contracts/changes';
import type { DecisionRequest, DecisionOutput } from '@narrativeos/contracts/decisions';
import { reviewRefs } from '../../domain/ontology/validate-content.js';

// Called only after deterministic reference/type checks. No client-supplied pass flags.
export async function checkConfirmations(snapshot: ContentSnapshot, changed: Set<string>, evaluate: (request: DecisionRequest) => Promise<DecisionOutput>, options: { restore?: boolean; previous?: ContentSnapshot } = {}): Promise<void> {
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
    const evidenceVersions = [...refs].map(entityRef => ({ entityRef, recordRevision: entities.get(entityRef)!.recordRevision }));
    function hold(reason: 'not_confirmed' | 'uncertain' | 'unavailable', decisionRef?: string) {
      const previous = options.previous?.entities.find(entity => entity.entityRef === target.entityRef);
      if (!options.restore && reason === 'not_confirmed' && previous?.confirmation && previous.payload.entityType === 'UserDecision') {
        throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '新描述与原话不一致，已确认的旧决定仍保留。请把新描述作为另一条待核对提案保存。', retryable: false, ...(decisionRef ? { decisionRef } : {}) });
      }
      target.pendingReview = { reason, ...(decisionRef ? { decisionRef } : {}), evidenceVersions };
      delete target.confirmation;
      if (target.payload.entityType === 'OpenQuestion') target.payload.data.status = 'pending';
    }
    // A verbatim, self-contained commitment needs no text model to establish
    // that the user said it. This does not resolve a separate OpenQuestion or
    // prove any claim derived from the commitment.
    if (choice === target && !question && !data.contextRefs?.length
      && data.text === source.payload.data.excerpt
      && (data.title === '用户原话' || data.title === data.text)) {
      const scope = /^(?:这轮|本轮|这次)只讨论(?!.*(?:还是|是否|也许|可能|如果))[^，,；;？?。！!]{1,120}。$/u.test(data.text);
      const barePointer = /^(?:我决定(?:用|选|要)|我(?:选|要)|就(?:用|选)|用|选)(?:这个|那个|这张|那张|第[一二三四五六七八九十\d]+个|上一[个版])[。！!]$/u.test(data.text);
      const explicit = !barePointer && /^我决定(?!.*(?:是否|还是|如果|也许|可能|暂时不确定))[^，,；;？?。！!\n]{2,120}。$/u.test(data.text);
      if (scope || explicit) {
        target.confirmation = { ruleId: scope ? 'literal_discussion_scope@1' : 'literal_explicit_decision@1', evidenceVersions };
        delete target.pendingReview;
        return;
      }
      // A bare question is not a decision, and a bare pointer has no option
      // text for Jev to inspect. Save both as pending without making a call.
      if (/[？?]$/u.test(data.text)) { hold('not_confirmed'); return; }
      if (barePointer) { hold('uncertain'); return; }
    }
    const request: DecisionRequest = { scenario: 'user_confirmation', decision: `${data.title}\n${data.text}`, originalUtterance: source.payload.data.excerpt,
      ...(context ? { context } : {}), ...(question ? { question } : {}) };
    // Leave room for the server-owned rubric and provider envelope (96 KiB limit).
    if (new TextEncoder().encode(JSON.stringify(request)).length > 80 * 1024) throw new BusinessError({ code: 'INVALID_INPUT', message: '这条决定引用的对话过长，请保存与当前选择直接相关的原话摘录。', retryable: false });
    const result = await evaluate(request);
    const record = result.record;
    const confirmed = record.status === 'decided' && record.provider.status === 'answered' && record.provider.answer.choice === 'confirmed';
    if (!confirmed) {
      const reason = record.status === 'unavailable' ? 'unavailable' : record.status === 'uncertain' ? 'uncertain' : 'not_confirmed';
      hold(reason, record.decisionRef);
      return;
    }
    target.confirmation = { decisionRef: record.decisionRef, evidenceVersions };
    delete target.pendingReview;
  }
  // Operation order must not make a resolution bypass its decision's check.
  for (const entity of snapshot.entities) if (changed.has(entity.entityRef) && entity.payload.entityType === 'UserDecision') await check(entity, entity);
  const stale = new Set(reviewRefs(snapshot));
  for (const entity of snapshot.entities) if (changed.has(entity.entityRef) && entity.payload.entityType === 'OpenQuestion' && entity.payload.data.status === 'resolved') {
    const choice = entities.get(entity.payload.data.decisionRef!)!;
    if (stale.has(choice.entityRef)) {
      entity.pendingReview = { reason: 'decision_pending', ...(choice.pendingReview?.decisionRef ? { decisionRef: choice.pendingReview.decisionRef } : {}), evidenceVersions: [{ entityRef: choice.entityRef, recordRevision: choice.recordRevision }] };
      delete entity.confirmation;
      entity.payload.data.status = 'pending';
      continue;
    }
    await check(entity, choice);
  }
}
