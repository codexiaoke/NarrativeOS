import { BusinessError, Value } from '@narrativeos/contracts/common';
import { OntologySchema, type Ontology } from '@narrativeos/contracts/ontology';
import type { ContentSnapshot, EntityRecord, ClaimRecord } from '@narrativeos/contracts/changes';
import { SceneDataSchema, EpisodeDataSchema } from '@narrativeos/contracts/script';
import { seriesReferences, seriesTypes } from '../series/references.js';
import { developmentReferences, developmentTypes } from '../development/references.js';
import { sceneCharacters } from '../script/scene.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
export function validateOntology(value: unknown): Ontology {
  if (!Value.Check(OntologySchema, value)) return invalid('本体声明格式不受支持。');
  if (new Set(value.predicates.map(p => p.name)).size !== value.predicates.length) return invalid('本体谓词名称重复。');
  for (const p of value.predicates) if (p.subjectTypes.some(t => !value.entities.includes(t)) || p.objectTypes.some(t => !value.entities.includes(t)) || (p.objectKind === 'reference' && !p.objectTypes.length) || (p.objectKind === 'text' && p.objectTypes.length)) return invalid('本体关系端点声明不一致。');
  return value;
}
export function validateContent(snapshot: ContentSnapshot): void {
  const ontology = validateOntology(snapshot.ontology);
  if (snapshot.entities.length > 1000 || snapshot.claims.length > 4000) invalid('当前实例超过首轮单分支容量，请拆分项目。');
  const entities = new Map(snapshot.entities.map(e => [e.entityRef, e]));
  const blockRefs = new Set<string>();
  const episodeNumbers = new Set<string>();
  const seasonNumbers = new Set<string>();
  const documentParts = new Set<string>();
  const scenePositions = new Set<string>();
  if (entities.size !== snapshot.entities.length || new Set(snapshot.claims.map(c => c.claimRef)).size !== snapshot.claims.length) invalid('对象引用重复。');
  function entity(ref: string, types?: readonly string[], field = '关联对象'): EntityRecord {
    const found = entities.get(ref); if (!found) return invalid(`${field} 不存在于当前分支：${ref}`);
    if (types && !types.includes(found.payload.entityType)) return invalid(`${field} 类型不符：需要 ${types.join(' 或 ')}，实际为 ${found.payload.entityType}（${ref}）。`);
    return found;
  }
  for (const e of snapshot.entities) {
    if (!ontology.entities.includes(e.payload.entityType)) invalid('实体类型未被当前本体注册。');
    if (e.payload.entityType === 'Episode') {
      if (!Value.Check(EpisodeDataSchema, e.payload.data)) invalid('分集信息不符合格式要求。');
      if (!ontology.entities.includes('Season') && ['seasonRef', 'opening', 'change', 'ending', 'contextRefs'].some(key => Object.hasOwn(e.payload.data, key))) invalid('分季和系列创作字段需要先显式启用新版创作本体。');
      const number = JSON.stringify([e.payload.data.seasonRef ?? null, e.payload.data.number]);
      if (episodeNumbers.has(number)) invalid('同一季度（或未分季组）中的集数不能重复，请在同一次保存中调整集数。');
      episodeNumbers.add(number);
    }
    for (const ref of [...seriesReferences(e.payload), ...developmentReferences(e.payload)]) entity(ref.ref, ref.types);
    if (e.payload.entityType === 'Season') {
      const key = JSON.stringify([e.payload.data.ipBibleRef ?? null, e.payload.data.number]);
      if (seasonNumbers.has(key)) invalid('同一 IP 中的季度编号不能重复。');
      seasonNumbers.add(key);
    }
    if (e.payload.entityType === 'CharacterState' && e.payload.data.previousStateRef) {
      const previous = entity(e.payload.data.previousStateRef, ['CharacterState']);
      if (previous.payload.entityType === 'CharacterState' && previous.payload.data.characterRef !== e.payload.data.characterRef) invalid('前一人物状态必须属于同一人物。');
    }
    if (e.payload.entityType === 'StoryThread') for (const milestone of e.payload.data.milestones ?? []) {
      if (milestone.sceneRef) {
        const scene = entity(milestone.sceneRef, ['Scene']);
        if (scene.payload.entityType === 'Scene' && scene.payload.data.episodeRef !== milestone.episodeRef) invalid('伏笔节点引用的场次必须明确属于该集。');
      }
    }
    if (e.payload.entityType === 'Event') {
      if (e.payload.data.locationRef) entity(e.payload.data.locationRef, ['Location']);
      if (e.payload.data.plotlineRef) entity(e.payload.data.plotlineRef, ['Plotline']);
    }
    if (e.payload.entityType === 'Event' || e.payload.entityType === 'Plotline') {
      for (const ref of e.payload.data.characterRefs ?? []) entity(ref, ['Character']);
    }
    if (e.payload.entityType === 'Scene') {
      const data = e.payload.data;
      if (!Value.Check(SceneDataSchema, data)) invalid('场次段落不符合格式或长度要求。');
      if (data.body !== undefined && data.blocks !== undefined) invalid('场次正文不能同时保存为自由文本和结构化段落，请明确选择一种。');
      if ((data.blocks ?? []).reduce((total, b) => total + b.text.length, 0) > 30000) invalid('单场正文超过 30000 字符，请拆分场次。');
      for (const block of data.blocks ?? []) {
        if (blockRefs.has(block.blockRef)) invalid('场次段落引用不能重复或跨场次复用。');
        blockRefs.add(block.blockRef);
      }
      for (const ref of sceneCharacters(data)) entity(ref, ['Character']);
      if (data.locationRef) entity(data.locationRef, ['Location']);
      for (const ref of data.eventRefs ?? []) entity(ref, ['Event']);
      if (data.episodeRef) entity(data.episodeRef, ['Episode']);
      if (data.orderInEpisode != null) {
        if (!data.episodeRef) invalid('指定集内场次顺序前，请先选择所属分集。');
        const position = JSON.stringify([data.episodeRef, data.orderInEpisode]);
        if (scenePositions.has(position)) invalid('同一集中的场次顺序不能重复，请在同一次保存中调整顺序。');
        scenePositions.add(position);
      }
    }
    if (e.payload.entityType === 'Source' && e.payload.data.document) {
      const doc = e.payload.data.document; const key = JSON.stringify([doc.importRef, doc.part]);
      if (e.payload.data.kind !== 'document' || doc.part > doc.totalParts || documentParts.has(key)) invalid('导入原文的批次、片段编号或类型不一致。');
      documentParts.add(key);
    }
    if (e.payload.entityType === 'Source' && e.payload.data.kind === 'web') {
      if (!e.payload.data.url || !e.payload.data.accessedAt || !e.payload.data.locator) invalid('外部资料需要 URL、读取时间与原文定位；可先保存为尚未取得的待定问题。');
      try { const url = new URL(e.payload.data.url!); if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) invalid('来源 URL 无效。'); } catch { invalid('来源 URL 无效。'); }
      if (!Number.isFinite(Date.parse(e.payload.data.accessedAt!))) invalid('来源读取时间无效。');
    }
    if (e.payload.entityType === 'UserDecision') {
      const source = entity(e.payload.data.sourceRef, ['Source'], 'UserDecision.sourceRef');
      if (source.payload.entityType !== 'Source' || source.payload.data.kind !== 'user') invalid('用户决定必须引用用户原话来源，不能以 AI 推断代替。');
      for (const ref of e.payload.data.contextRefs ?? []) entity(ref, ['Source'], 'UserDecision.contextRefs');
    }
    if (e.payload.entityType === 'OpenQuestion' && e.payload.data.status !== 'open') {
      if (!e.payload.data.resolution || !e.payload.data.decisionRef) invalid('解决待定问题需要记录结论及用户决定。');
      entity(e.payload.data.decisionRef!, ['UserDecision']);
    }
  }
  for (const record of snapshot.claims) {
    if (record.origin?.kind === 'scene_structure') entity(record.origin.sceneRef, ['Scene']);
    if (record.origin?.kind === 'entity_structure') entity(record.origin.entityRef, ['Event', 'Plotline', ...seriesTypes, ...developmentTypes]);
    const claim = record.claim;
    const rule = ontology.predicates.find(p => p.name === claim.predicate);
    if (!rule) return invalid(`当前本体未注册谓词：${claim.predicate}`);
    entity(claim.subjectRef, rule.subjectTypes);
    if (rule.objectKind !== claim.object.kind) invalid('断言对象形式与本体不符。');
    if (claim.object.kind === 'reference') entity(claim.object.entityRef, rule.objectTypes);
    if (claim.perspective.kind === 'belief' && !claim.perspective.characterRef) invalid('人物信念必须注明是谁的认知。');
    if (claim.perspective.characterRef) entity(claim.perspective.characterRef, ['Character']);
    if (claim.narrativeScope.sceneRef) entity(claim.narrativeScope.sceneRef, ['Scene']);
    if (claim.narrativeScope.eventRef) entity(claim.narrativeScope.eventRef, ['Event']);
    for (const ref of claim.evidenceRefs) entity(ref, ['Source', 'UserDecision'], 'Claim.evidenceRefs');
  }
  // Explicit predecessor links are references, not a heuristic about episode order.
  for (const row of snapshot.entities) if (row.payload.entityType === 'CharacterState') {
    const visited = new Set<string>([row.entityRef]); let ref = row.payload.data.previousStateRef;
    while (ref) {
      if (visited.has(ref)) invalid('人物状态的前后引用形成循环。');
      visited.add(ref); const previous = entities.get(ref)!;
      ref = previous.payload.entityType === 'CharacterState' ? previous.payload.data.previousStateRef : undefined;
    }
  }
  // These two ontology relations express distinct strict orders. Only adopted
  // world assertions in the same explicit scope can establish a hard cycle.
  for (const predicate of ['precedes', 'revealed_before']) {
    const graphs = new Map<string, Map<string, string[]>>();
    for (const { claim } of snapshot.claims) {
      if (claim.status !== 'adopted' || claim.perspective.kind !== 'world' || claim.predicate !== predicate || claim.object.kind !== 'reference') continue;
      const scope = JSON.stringify([claim.narrativeScope.sceneRef ?? null, claim.narrativeScope.eventRef ?? null, claim.narrativeScope.timeLabel ?? null]);
      const graph = graphs.get(scope) ?? new Map<string, string[]>();
      if (!graphs.has(scope)) graphs.set(scope, graph);
      graph.set(claim.subjectRef, [...(graph.get(claim.subjectRef) ?? []), claim.object.entityRef]);
    }
    for (const graph of graphs.values()) {
      const visited = new Set<string>();
      const active = new Set<string>();
      function visit(ref: string): boolean {
        if (active.has(ref)) return true;
        if (visited.has(ref)) return false;
        visited.add(ref); active.add(ref);
        for (const next of graph.get(ref) ?? []) if (visit(next)) return true;
        active.delete(ref);
        return false;
      }
      for (const ref of graph.keys()) if (visit(ref)) invalid(predicate === 'precedes' ? '已采用的故事事件先后形成循环，请核对事件顺序或暂存为待定。' : '已采用的观众获知顺序形成循环，请核对揭示顺序或暂存为待定。');
    }
  }
}
export function reviewRefs(snapshot: ContentSnapshot): string[] {
  const entities = new Map(snapshot.entities.map(e => [e.entityRef, e.recordRevision]));
  const stale = new Set<string>();
  for (const entity of snapshot.entities) {
    const payload = entity.payload;
    if (!seriesTypes.some(type => type === payload.entityType) && !developmentTypes.some(type => type === payload.entityType) && payload.entityType !== 'UserDecision' && !(payload.entityType === 'OpenQuestion' && payload.data.status !== 'open')) continue;
    const dependencies = entity.contextVersions ?? entity.confirmation?.evidenceVersions ?? entity.pendingReview?.evidenceVersions ?? [];
    if (dependencies.some(e => entities.get(e.entityRef) !== e.recordRevision)) stale.add(entity.entityRef);
  }
  // A changed source also invalidates resolutions and claims relying on its decision.
  for (const entity of snapshot.entities) if (entity.payload.entityType === 'OpenQuestion' && entity.payload.data.status === 'resolved' && stale.has(entity.payload.data.decisionRef!)) stale.add(entity.entityRef);
  for (const claim of snapshot.claims) if (claim.evidenceVersions.some(e => entities.get(e.entityRef) !== e.recordRevision || stale.has(e.entityRef))) stale.add(claim.claimRef);
  return [...stale];
}
export function relatedClaims(claims: readonly ClaimRecord[], refs: Set<string>): ClaimRecord[] {
  return claims.filter(c => refs.has(c.claim.subjectRef) || (c.claim.object.kind === 'reference' && refs.has(c.claim.object.entityRef)) || c.claim.evidenceRefs.some(ref => refs.has(ref))
    || [c.claim.perspective.characterRef, c.claim.narrativeScope.sceneRef, c.claim.narrativeScope.eventRef].some(ref => ref !== undefined && refs.has(ref)));
}
