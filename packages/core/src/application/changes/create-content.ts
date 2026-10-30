import { createVersionReaders } from '../versions/create-versions.js';
import { BusinessError, Value, LocalRefSchema, type TSchema } from '@narrativeos/contracts/common';
import { GraphReadInputSchema, type GraphReadInput, type GraphReadOutput } from '@narrativeos/contracts/changes';
import { ChangesCommitInputSchema, ContentReadInputSchema, ImpactInputSchema, EntityPayloadSchema,
  type ChangesCommitInput, type ChangesCommitOutput, type ContentSnapshot, type ContentReadInput, type ContentReadOutput,
  type ImpactInput, type ImpactOutput, type EntityPayload, type ClaimInput, type ClaimRecord } from '@narrativeos/contracts/changes';
import { OntologyUpgradePreviewInputSchema, type Ontology, type OntologyUpgradePreviewInput, type OntologyUpgradePreviewOutput } from '@narrativeos/contracts/ontology';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { validateContent, validateOntology, relatedClaims, reviewRefs } from '../../domain/ontology/validate-content.js';
import { normalizeScene, editScene } from '../../domain/script/scene.js';
import { referenceSummaries } from '../../domain/ontology/references.js';
import { reconcileSceneClaims } from '../../domain/script/scene-claims.js';
import { assertAdditiveUpgrade } from '../../domain/ontology/upgrade.js';
import { createScriptReaders } from '../script/create-script-readers.js';
import { reconcilePlotClaims } from '../../domain/plot/plot-claims.js';
import { createContinuity } from '../script/create-continuity.js';
import { createSeriesReaders } from '../series/create-series-readers.js';
import { resolveSeriesReferences, seriesReferences, seriesTypes } from '../../domain/series/references.js';
import { developmentReferences, developmentTypes, resolveDevelopmentReferences } from '../../domain/development/references.js';
import { reconcileDevelopmentClaims } from '../../domain/development/development-claims.js';
import { reconcileSeriesClaims } from '../../domain/series/series-claims.js';
function invalid(message: string): never { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); }
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到当前项目中的对象或版本，请重新读取项目。', retryable: false }); };
function check(schema: TSchema, input: unknown) { if (!Value.Check(schema, input)) invalid('参数不符合业务契约。'); }
function revision(actual: string, expected: string) {
  if (actual !== expected) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: actual, message: '作品已更新，请先读取最新内容，再合并本次修改。', retryable: false });
}
export function createContent(ports: { persistence: Persistence; system: System; ontology?: Ontology; }) {
  const { persistence, system } = ports;
  const ontology = ports.ontology ? structuredClone(validateOntology(ports.ontology)) : undefined;
  function open(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write') {
    authorize(ctx, permission);
    const project = persistence.read.projects.openScope(scopeRef) ?? missing();
    authorize(ctx, permission, project.project.projectRef);
    return project;
  }
  function snapshot(scopeRef: string, version: string): ContentSnapshot {
    const stored = persistence.read.content.read(scopeRef, version);
    if (stored) return stored;
    if (!persistence.read.content.isInitialRevision(scopeRef, version)) return missing();
    if (!ontology) return invalid('当前服务没有安装本体定义，请修复安装后重试。');
    return { scopeRef, revision: version, ontology: structuredClone(ontology), entities: [], claims: [] };
  }
  function commitContent(input: ChangesCommitInput, ctx: ExecutionContext, internal?: { styleApplyFingerprint: string }): ChangesCommitOutput {
      check(ChangesCommitInputSchema, input);
      const project = open(input.scopeRef, ctx, 'write');
      const operation = { clientId: ctx.clientId, action: internal ? 'style_apply' : 'changes_commit', scopeRef: input.scopeRef, key: input.idempotencyKey };
      const fingerprint = internal?.styleApplyFingerprint ?? system.fingerprint(input);
      function replay(tx: UnitOfWork): ChangesCommitOutput | undefined {
        const prior = tx.operations.find(operation);
        if (!prior) return undefined;
        if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于不同内容。请读取原结果，为新修改使用新的操作标识。', retryable: false });
        if (!('created' in prior.result)) throw new Error('Unexpected stored operation result.');
        return { ...prior.result, replayed: true };
      }
      const prior = persistence.transaction(replay);
      if (prior) return prior;
      revision(project.scope.revision, input.expectedRevision);
      const initial = snapshot(input.scopeRef, input.expectedRevision);
      const upgrade = input.operations.find(op => op.action === 'ontology_upgrade');
      if (upgrade && input.operations.length !== 1) invalid('本体升级须单独提交，不能混合正文修改。');
      if (upgrade) {
        if (!ontology || ontology.namespace !== upgrade.namespace || ontology.version !== upgrade.version) invalid('目标本体未安装在当前服务中。');
        assertAdditiveUpgrade(initial.ontology, ontology);
      }
      const restore = input.operations.find(op => op.action === 'restore_revision');
      if (restore && input.operations.length !== 1) invalid('恢复版本须单独提交，不能混合其他修改。');
      if (restore?.revision === initial.revision) invalid('指定版本已是当前版本，无需恢复。');
      const restored = restore ? snapshot(input.scopeRef, restore.revision) : undefined;
      if (restored && system.fingerprint(restored.ontology) !== system.fingerprint(initial.ontology)) {
        // Restore old content into the already-adopted additive ontology, without
        // rewinding schema or changing either immutable historical snapshot.
        assertAdditiveUpgrade(restored.ontology, initial.ontology);
        restored.ontology = structuredClone(initial.ontology);
      }
      const next = structuredClone(restored ?? initial);
      if (upgrade) next.ontology = structuredClone(ontology!);
      // Choosing a style is explicit authorization to store this direction. Older
      // projects gain the installed additive schema in the same atomic revision.
      if (internal && !next.ontology.entities.includes('DevelopmentProposal')) {
        if (!ontology?.entities.includes('DevelopmentProposal')) invalid('当前服务尚未安装风格所需的本体能力。');
        assertAdditiveUpgrade(next.ontology, ontology!);
        next.ontology = structuredClone(ontology!);
      }
      next.revision = system.newRef('rev');
      const refs = new Map<string, string>();
      const newBlocks = new Set<string>();
      function register(localRef: string, kind: 'entity' | 'claim' | 'block') {
        if (!Value.Check(LocalRefSchema, localRef)) invalid('新对象的临时引用必须使用 new:名称。');
        if (refs.has(localRef)) invalid('一次保存中的临时引用不能重复。');
        const ref = system.newRef(kind); refs.set(localRef, ref);
        if (kind === 'block') newBlocks.add(ref);
      }
      for (const op of input.operations) {
        if ('localRef' in op) register(op.localRef, op.action === 'entity_create' ? 'entity' : 'claim');
        const payload = 'payload' in op ? op.payload : 'changes' in op ? op.changes : undefined;
        if (payload?.entityType === 'Scene') for (const block of payload.data.blocks ?? []) if (block.blockRef.startsWith('new:')) register(block.blockRef, 'block');
        if (op.action === 'scene_edit') for (const edit of op.edits) if (edit.action === 'insert') register(edit.localRef, 'block');
      }
      const resolveRef = (ref: string): string => ref.startsWith('new:') ? refs.get(ref) ?? invalid('临时引用未在本次保存中声明。') : ref;
      function payloadRefs(value: EntityPayload, previous?: EntityPayload): EntityPayload {
        const payload = structuredClone(value);
        if (payload.entityType === 'UserDecision') {
          payload.data.sourceRef = resolveRef(payload.data.sourceRef);
          if (payload.data.contextRefs) payload.data.contextRefs = payload.data.contextRefs.map(resolveRef);
        }
        if (payload.entityType === 'OpenQuestion' && payload.data.decisionRef) payload.data.decisionRef = resolveRef(payload.data.decisionRef);
        if (payload.entityType === 'Scene') payload.data = normalizeScene(payload.data, previous?.entityType === 'Scene' ? previous.data : undefined, resolveRef, newBlocks);
        if (payload.entityType === 'Event') {
          if (payload.data.locationRef) payload.data.locationRef = resolveRef(payload.data.locationRef);
          if (payload.data.plotlineRef) payload.data.plotlineRef = resolveRef(payload.data.plotlineRef);
        }
        if (payload.entityType === 'Event' || payload.entityType === 'Plotline') {
          if (payload.data.characterRefs) payload.data.characterRefs = payload.data.characterRefs.map(resolveRef);
        }
        resolveSeriesReferences(payload, resolveRef);
        resolveDevelopmentReferences(payload, resolveRef);
        return payload;
      }
      function claimRefs(value: ClaimInput): ClaimInput {
        const claim = structuredClone(value);
        claim.subjectRef = resolveRef(claim.subjectRef);
        if (claim.object.kind === 'reference') claim.object.entityRef = resolveRef(claim.object.entityRef);
        if (claim.perspective.characterRef) claim.perspective.characterRef = resolveRef(claim.perspective.characterRef);
        if (claim.narrativeScope.sceneRef) claim.narrativeScope.sceneRef = resolveRef(claim.narrativeScope.sceneRef);
        if (claim.narrativeScope.eventRef) claim.narrativeScope.eventRef = resolveRef(claim.narrativeScope.eventRef);
        claim.evidenceRefs = claim.evidenceRefs.map(resolveRef);
        return claim;
      }
      const changed = new Set<string>();
      const changedClaims: ClaimRecord[] = [];
      if (restored) {
        // A restore is a new atomic write, never a branch pointer rewind or reuse of old approvals.
        for (const entity of [...initial.entities, ...next.entities]) changed.add(entity.entityRef);
        for (const claim of [...initial.claims, ...next.claims]) changed.add(claim.claimRef);
        for (const entity of next.entities) { entity.recordRevision = next.revision; entity.clientId = ctx.clientId; delete entity.confirmation; delete entity.pendingReview; }
        for (const claim of next.claims) {
          claim.recordRevision = next.revision; claim.clientId = ctx.clientId; claim.decisionRefs = [];
        }
      }
      for (const op of input.operations) {
        if (op.action === 'restore_revision' || op.action === 'ontology_upgrade') continue;
        const ref = 'localRef' in op ? resolveRef(op.localRef) : 'entityRef' in op ? op.entityRef : op.action === 'scene_edit' ? resolveRef(op.sceneRef) : op.claimRef;
        if (changed.has(ref)) invalid('一次保存只能修改同一对象一次，请合并该对象的修改。');
        changed.add(ref);
        if (op.action === 'entity_create') {
          next.entities.push({ entityRef: ref, recordRevision: next.revision, payload: payloadRefs(op.payload), coverage: 'unlinked', clientId: ctx.clientId });
        } else if (op.action === 'entity_replace' || op.action === 'entity_update') {
          const entity = next.entities.find(e => e.entityRef === ref) ?? missing();
          if ((op.action === 'entity_replace' ? op.payload.entityType : op.changes.entityType) !== entity.payload.entityType) invalid('不能通过修改把对象变为另一种类型。');
          const replacement: unknown = op.action === 'entity_replace' ? op.payload : { entityType: op.changes.entityType, data: { ...entity.payload.data, ...op.changes.data } };
          if (!Value.Check(EntityPayloadSchema, replacement)) invalid('修改后的对象不符合业务契约。');
          entity.payload = payloadRefs(replacement, entity.payload); entity.recordRevision = next.revision; entity.clientId = ctx.clientId;
          delete entity.confirmation;
          delete entity.pendingReview;
        } else if (op.action === 'scene_edit') {
          const entity = next.entities.find(e => e.entityRef === ref) ?? missing();
          if (entity.payload.entityType !== 'Scene') invalid('局部场次编辑只能用于场次。');
          entity.payload = payloadRefs({ entityType: 'Scene', data: editScene(entity.payload.data, op.edits, resolveRef) }, entity.payload);
          entity.recordRevision = next.revision; entity.clientId = ctx.clientId;
        } else {
          const record: ClaimRecord = { claimRef: ref, recordRevision: next.revision, claim: claimRefs(op.claim), evidenceVersions: [], decisionRefs: [], clientId: ctx.clientId };
          if (op.action === 'claim_create') next.claims.push(record);
          else {
            const index = next.claims.findIndex(c => c.claimRef === ref);
            if (index < 0) return missing();
            if (next.claims[index]!.origin) invalid('这条关联来自明确填写的对象结构，请修改原对象的关联引用。');
            next.claims[index] = record;
          }
          changedClaims.push(record);
        }
      }
      const styleKinds = new Set<string>();
      for (const row of next.entities) {
        if (row.payload.entityType !== 'DevelopmentProposal') continue;
        const selection = row.payload.data.styleSelection;
        const before = initial.entities.find(old => old.entityRef === row.entityRef)?.payload;
        const previous = before?.entityType === 'DevelopmentProposal' ? before.data.styleSelection : undefined;
        if (!internal && !restored && JSON.stringify(selection) !== JSON.stringify(previous)) invalid('请通过作品风格选择接口修改风格，以保存准确的库版本与来源。');
        if (selection?.active) {
          if (styleKinds.has(selection.style.definition.kind)) invalid('同一作品分支的每类风格只能有一个当前选择。');
          styleKinds.add(selection.style.definition.kind);
        }
      }
      const deletedEntities = new Set((persistence.read.recycle.read(input.scopeRef)?.entries ?? []).filter(row => !row.restoredAt).flatMap(row => row.body.content?.entities.map(entity => entity.entityRef) ?? []));
      if (next.entities.some(entity => deletedEntities.has(entity.entityRef) && !initial.entities.some(previous => previous.entityRef === entity.entityRef))) invalid('这个内容仍在回收站，请通过回收站恢复，不能用正文版本恢复绕过关联恢复。');
      validateContent(next);
      for (const row of next.entities) if (changed.has(row.entityRef) && row.payload.entityType === 'IPBible' && row.payload.data.sharedBible) {
        const link = row.payload.data.sharedBible;
        if (link.scopeRef === input.scopeRef) invalid('共享 IP 请引用另一作品；本作品直接引用已有设定。');
        open(link.scopeRef, ctx, 'read');
        if (!snapshot(link.scopeRef, link.revision).entities.some(entity => entity.entityRef === link.entityRef && entity.payload.entityType === 'IPBible')) invalid('共享 IP 的指定版本中没有这份设定。');
      }
      reconcileSceneClaims(next, changed, () => system.newRef('claim'), ctx.clientId);
      reconcilePlotClaims(next, changed, () => system.newRef('claim'), ctx.clientId);
      reconcileSeriesClaims(next, changed, () => system.newRef('claim'), ctx.clientId);
      reconcileDevelopmentClaims(next, changed, () => system.newRef('claim'), ctx.clientId);
      validateContent(next);
      const entities = new Map(next.entities.map(e => [e.entityRef, e]));
      const versions = (refs: Iterable<string>) => [...new Set(refs)].map(entityRef => ({ entityRef, recordRevision: entities.get(entityRef)!.recordRevision }));
      for (const entity of next.entities) {
        entity.coverage = relatedClaims(next.claims, new Set([entity.entityRef])).some(c => c.claim.status !== 'rejected') ? 'partial' : 'unlinked';
        if (!changed.has(entity.entityRef)) continue;
        delete entity.confirmation; delete entity.pendingReview;
        const payload = entity.payload;
        if (seriesTypes.some(type => type === payload.entityType) || developmentTypes.some(type => type === payload.entityType)) entity.contextVersions = versions([...seriesReferences(payload), ...developmentReferences(payload)].map(link => link.ref));
        if (payload.entityType === 'UserDecision') entity.contextVersions = versions([payload.data.sourceRef, ...(payload.data.contextRefs ?? [])]);
        if (payload.entityType === 'OpenQuestion' && payload.data.decisionRef) entity.contextVersions = versions([payload.data.decisionRef]);
        else if (payload.entityType === 'OpenQuestion') delete entity.contextVersions;
      }
      for (const record of restored ? next.claims : changedClaims) {
        const claim = record.claim;
        const dependencies = new Set([claim.subjectRef, ...claim.evidenceRefs]);
        if (claim.object.kind === 'reference') dependencies.add(claim.object.entityRef);
        for (const ref of [claim.perspective.characterRef, claim.narrativeScope.sceneRef, claim.narrativeScope.eventRef]) if (ref) dependencies.add(ref);
        for (const ref of claim.evidenceRefs) {
          const payload = entities.get(ref)!.payload;
          if (payload.entityType === 'UserDecision') {
            dependencies.add(payload.data.sourceRef);
            for (const contextRef of payload.data.contextRefs ?? []) dependencies.add(contextRef);
          }
        }
        record.evidenceVersions = versions(dependencies);
      }
      return persistence.transaction(tx => {
        const repeated = replay(tx); if (repeated) return repeated;
        const latest = tx.projects.openScope(input.scopeRef) ?? missing();
        revision(latest.scope.revision, input.expectedRevision);
        // Pin the initial ontology too, including projects created before content support.
        if (!tx.content.read(input.scopeRef, initial.revision)) tx.content.initialize(initial);
        tx.content.save({ snapshot: next, expectedRevision: input.expectedRevision, projectRef: project.project.projectRef, branchRef: project.scope.branchRef, clientId: ctx.clientId, createdAt: system.now(), summary: input.summary, ...(restore ? { restoredFrom: restore.revision } : {}) });
        const result: ChangesCommitOutput = { scopeRef: input.scopeRef, revision: next.revision, created: [...refs].map(([localRef, ref]) => ({ localRef, ref })), changedRefs: [...changed], reviewRefs: reviewRefs(next), replayed: false };
        tx.operations.save({ ...operation, fingerprint, result });
        return result;
      });
    }
  return {
    ...createContinuity({ system,
      readSnapshot(scopeRef, version, ctx, permission) { const project = open(scopeRef, ctx, permission); return snapshot(scopeRef, version ?? project.scope.revision); } }),
    ...createSeriesReaders((scopeRef, version, ctx) => { const project = open(scopeRef, ctx, 'read'); return snapshot(scopeRef, version ?? project.scope.revision); }),
    ...createScriptReaders((scopeRef, version, ctx) => { const project = open(scopeRef, ctx, 'read'); return snapshot(scopeRef, version ?? project.scope.revision); }),
    ontologyUpgradePreview(input: OntologyUpgradePreviewInput, ctx: ExecutionContext): OntologyUpgradePreviewOutput {
      check(OntologyUpgradePreviewInputSchema, input);
      const project = open(input.scopeRef, ctx, 'read'); revision(project.scope.revision, input.expectedRevision);
      const state = snapshot(input.scopeRef, project.scope.revision);
      let canUpgrade = false;
      if (ontology && ontology.version !== state.ontology.version) {
        try { assertAdditiveUpgrade(state.ontology, ontology); canUpgrade = true; } catch (error) { if (!(error instanceof BusinessError)) throw error; }
      }
      return { revision: state.revision, namespace: state.ontology.namespace, currentVersion: state.ontology.version,
        ...(ontology ? { availableVersion: ontology.version } : {}), canUpgrade,
        message: canUpgrade ? '可启用新增创作能力；现有正文和图谱保持不变，升级会形成新的保存版本。' : ontology?.version === state.ontology.version ? '当前作品已使用服务安装的本体版本。' : '当前没有可直接采用的本体升级，请检查服务版本。',
        addedEntities: canUpgrade ? ontology!.entities.filter(type => !state.ontology.entities.includes(type)) : [],
        addedPredicates: canUpgrade ? ontology!.predicates.filter(row => !state.ontology.predicates.some(old => old.name === row.name)).map(row => row.name) : [] };
    },
    ...createVersionReaders({ persistence, system, readSnapshot(scopeRef, version, ctx) { const project = open(scopeRef, ctx, 'read'); return snapshot(scopeRef, version ?? project.scope.revision); } }),
    commitContent,
    async changesCommit(input: ChangesCommitInput, ctx: ExecutionContext, internal?: { styleApplyFingerprint: string }): Promise<ChangesCommitOutput> { return commitContent(input, ctx, internal); },
    contentRead(input: ContentReadInput, ctx: ExecutionContext): ContentReadOutput {
      check(ContentReadInputSchema, input);
      if (input.after && !input.revision && (input.episodeRef !== undefined || input.relatedToRef || input.entityTypes || input.query)) invalid('筛选内容翻页请沿用首次读取的版本。');
      const project = open(input.scopeRef, ctx, 'read');
      const state = snapshot(input.scopeRef, input.revision ?? project.scope.revision);
      if (input.entityRef && (input.after || input.episodeRef !== undefined || input.relatedToRef || input.entityTypes || input.query)) invalid('读取单个对象时不使用分页游标或列表筛选。');
      if (input.entityRef && !state.entities.some(e => e.entityRef === input.entityRef)) return missing();
      if (input.episodeRef && !state.entities.some(e => e.entityRef === input.episodeRef && e.payload.entityType === 'Episode')) return missing();
      if (input.relatedToRef && !state.entities.some(e => e.entityRef === input.relatedToRef)) return missing();
      const related = input.relatedToRef ? new Set(relatedClaims(state.claims, new Set([input.relatedToRef])).flatMap(row => [row.claim.subjectRef, ...(row.claim.object.kind === 'reference' ? [row.claim.object.entityRef] : [])])) : undefined;
      related?.add(input.relatedToRef!);
      const query = input.query?.trim().toLocaleLowerCase();
      if (input.query !== undefined && !query) invalid('检索文字不能为空白。');
      const text = (value: unknown): string => typeof value === 'string' ? value : Array.isArray(value) ? value.map(text).join('\n')
        : value && typeof value === 'object' ? Object.entries(value).filter(([key]) => !/Refs?$/.test(key)).map(([, item]) => text(item)).join('\n') : '';
      const sorted = state.entities.filter(e => (!input.entityRef || e.entityRef === input.entityRef)
        && (input.episodeRef === undefined || (e.payload.entityType === 'Scene' && (input.episodeRef === null ? !e.payload.data.episodeRef : e.payload.data.episodeRef === input.episodeRef)))
        && (!related || related.has(e.entityRef)) && (!input.entityTypes || input.entityTypes.includes(e.payload.entityType))
        && (!query || text(e.payload.data).toLocaleLowerCase().includes(query)))
        .sort((a, b) => input.episodeRef !== undefined
          ? (a.payload.entityType === 'Scene' ? a.payload.data.orderInEpisode ?? Infinity : Infinity) - (b.payload.entityType === 'Scene' ? b.payload.data.orderInEpisode ?? Infinity : Infinity) || a.entityRef.localeCompare(b.entityRef)
          : a.entityRef.localeCompare(b.entityRef));
      if (input.after && !sorted.some(e => e.entityRef === input.after)) return missing();
      const start = input.after ? sorted.findIndex(e => e.entityRef === input.after) + 1 : 0;
      const rows = sorted.slice(start, start + (input.limit ?? 20));
      const claims = relatedClaims(state.claims, new Set(rows.map(e => e.entityRef)));
      const full = input.detail === 'full';
      const pageClaims = claims.slice(0, input.claimsLimit ?? (full ? 200 : 10));
      const visible = new Set([...rows.map(row => row.entityRef), ...pageClaims.map(row => row.claimRef)]);
      return { scopeRef: state.scopeRef, revision: state.revision,
        ontology: full ? state.ontology : { namespace: state.ontology.namespace, version: state.ontology.version }, entities: rows,
        nextCursor: start + rows.length < sorted.length ? rows.at(-1)!.entityRef : null, total: sorted.length,
        references: referenceSummaries(state.entities, rows, pageClaims), claims: pageClaims, claimsTotal: claims.length,
        claimsTruncated: claims.length > pageClaims.length, reviewRefs: reviewRefs(state).filter(ref => full || visible.has(ref)) };
    },
    graphRead(input: GraphReadInput, ctx: ExecutionContext): GraphReadOutput {
      check(GraphReadInputSchema, input);
      const project = open(input.scopeRef, ctx, 'read');
      const state = snapshot(input.scopeRef, input.revision ?? project.scope.revision);
      if (input.entityRef && !state.entities.some(e => e.entityRef === input.entityRef)) return missing();
      const claims = (input.entityRef ? relatedClaims(state.claims, new Set([input.entityRef])) : [...state.claims]).sort((a, b) => a.claimRef.localeCompare(b.claimRef));
      if (input.after && !claims.some(c => c.claimRef === input.after)) return missing();
      const start = input.after ? claims.findIndex(c => c.claimRef === input.after) + 1 : 0;
      const page = claims.slice(start, start + (input.limit ?? 50));
      const stale = new Set(reviewRefs(state));
      return { scopeRef: state.scopeRef, revision: state.revision, claims: page, references: referenceSummaries(state.entities, [], page), total: claims.length, nextCursor: start + page.length < claims.length ? page.at(-1)!.claimRef : null, reviewRefs: page.filter(c => stale.has(c.claimRef)).map(c => c.claimRef) };
    },
    impactAssess(input: ImpactInput, ctx: ExecutionContext): ImpactOutput {
      check(ImpactInputSchema, input);
      const project = open(input.scopeRef, ctx, 'read');
      const state = snapshot(input.scopeRef, project.scope.revision);
      if (!state.entities.some(e => e.entityRef === input.entityRef)) return missing();
      const propagates = new Set(state.ontology.predicates.filter(p => p.propagatesImpact).map(p => p.name));
      const visited = new Set([input.entityRef]);
      const queue = [{ ref: input.entityRef, depth: 0 }];
      const affected: ImpactOutput['affected'] = []; let truncated = false;
      for (let index = 0; index < queue.length; index++) {
        const node = queue[index]!;
        for (const record of persistence.read.content.adjacent(input.scopeRef, node.ref)) {
          const claim = record.claim;
          if (!propagates.has(claim.predicate) || claim.status === 'rejected' || claim.object.kind !== 'reference' || claim.object.entityRef !== node.ref || visited.has(claim.subjectRef)) continue;
          // Draft dependencies also matter; this reports potential impact, never changes canon.
          if (node.depth >= (input.maxDepth ?? 3) || affected.length >= 200) { truncated = true; continue; }
          visited.add(claim.subjectRef);
          affected.push({ entityRef: claim.subjectRef, viaClaimRef: record.claimRef, depth: node.depth + 1 });
          queue.push({ ref: claim.subjectRef, depth: node.depth + 1 });
        }
      }
      // Evidence creates a review obligation, not a new ontology propagation rule.
      const citing = state.claims.filter(record => record.claim.status !== 'rejected' && record.claim.evidenceRefs.includes(input.entityRef));
      const evidenceAffected = citing.slice(0, 200).map(record => ({ claimRef: record.claimRef, subjectRef: record.claim.subjectRef }));
      return { revision: state.revision, affected, truncated, evidenceAffected, evidenceTruncated: citing.length > 200 };
    },
  };
}
