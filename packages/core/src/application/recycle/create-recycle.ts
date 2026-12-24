import { StyleLibraryStateSchema } from '@narrativeos/contracts/styles';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ContentSnapshotSchema } from '@narrativeos/contracts/changes';
import { MediaStateSchema } from '@narrativeos/contracts/media';
import { StudioStateSchema } from '@narrativeos/contracts/studio';
import { ProductionStateSchema, VideoPromptDeleteInputSchema, type VideoPromptDeleteInput, type ProductionWriteOutput } from '@narrativeos/contracts/production';
import { CreativeReviewStateSchema } from '@narrativeos/contracts/reviews';
import { GlobalWorkflowStateSchema } from '@narrativeos/contracts/production/workflows';
import { RecycleCatalogInputSchema, RecyclePreviewInputSchema, RecycleDeleteInputSchema, RecycleReadInputSchema, RecycleRestoreInputSchema,
  type RecycleBody, type RecycleState, type RecycleTarget, type RecycleCatalogInput, type RecyclePreviewInput, type RecyclePreviewOutput,
  type RecycleDeleteInput, type RecycleReadInput, type RecycleRestoreInput, type RecycleWriteOutput } from '@narrativeos/contracts/recycle';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { RecycleFiles } from '../../ports/recycle.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { validateContent, relatedClaims } from '../../domain/ontology/validate-content.js';
import { catalog, descriptors, rows, setRows, splitBody, targetKey, restoreOrders, mergeRows, type Node } from '../../domain/recycle/catalog.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这个内容或回收站记录，请重新读取。', retryable: false }); };
const conflict = (): never => { throw new BusinessError({ code: 'REVISION_CONFLICT', message: '内容、任务或回收站已变化，请重新读取并核对关联范围。', retryable: false }); };
const terminal = new Set(['succeeded', 'failed', 'cancelled']);
const target = (node: Node): RecycleTarget => ({ kind: node.item.kind, ref: node.item.ref });
export function createRecycle({ persistence, system, files }: { persistence: Persistence; system: System; files?: RecycleFiles }) {
  function access(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write', tx = persistence.read) {
    authorize(ctx, permission);
    if (scopeRef === 'instance') {
      if (ctx.allowedProjectRefs !== null) throw new BusinessError({ code: 'FORBIDDEN', message: '全局回收站需要全部作品的访问权限。', retryable: false });
      return undefined;
    }
    const project = tx.projects.openScope(scopeRef, true) ?? missing();
    authorize(ctx, permission, project.project.projectRef); return project;
  }
  function load(scopeRef: string, ctx: ExecutionContext, tx = persistence.read) {
    const project = access(scopeRef, ctx, 'read', tx);
    const recycle: RecycleState = tx.recycle.read(scopeRef) ?? { scopeRef, revision: 'recycle:empty', entries: [] };
    const body: RecycleBody = {};
    if (scopeRef === 'instance') { body.globalWorkflows = tx.globalWorkflows.read() ?? { revision: 'workflows:empty', workflows: [], defaultWorkflowRef: null }; body.styles = tx.styles.read() ?? { revision: 'styles:empty', styles: [], favorites: [], archived: [] }; }
    else {
      const content = tx.content.read(scopeRef, project!.scope.revision); if (content) body.content = content;
      for (const group of ['media', 'studio', 'production', 'reviews'] as const) {
        const state = tx[group].read(scopeRef); if (state) Object.assign(body, { [group]: state });
      }
    }
    const nodes = catalog(body);
    if (project && !tx.projects.deletion(project.project.projectRef)) nodes.unshift({ item: { kind: 'project', ref: project.project.projectRef, title: project.project.name, versions: 1, automatic: false }, rows: [], refs: new Set() });
    const projectStates = project ? tx.projects.listScopes({ allowedProjectRefs: [project.project.projectRef], includeDeleted: true }).map(row => ({
      scope: row.scope, production: tx.production.read(row.scope.scopeRef) })) : [];
    const catalogVersion = system.fingerprint({ body, recycle, projectStates, deletedAt: project && tx.projects.deletion(project.project.projectRef) });
    return { project, body, recycle, nodes, catalogVersion, projectStates };
  }
  function preview(input: RecyclePreviewInput, ctx: ExecutionContext, tx = persistence.read): RecyclePreviewOutput {
    if (!Value.Check(RecyclePreviewInputSchema, input)) invalid('删除预览参数无效。');
    const state = load(input.scopeRef, ctx, tx);
    if (state.project && tx.projects.deletion(state.project.project.projectRef)) invalid('作品已在回收站，请先恢复作品。');
    const roots = input.targets.map(row => state.nodes.find(node => targetKey(node.item) === targetKey(row)) ?? missing());
    if (roots.some(node => node.item.kind === 'workflow' && tx.globalWorkflows.read()?.workflows.some(row => row.workflowRef === node.item.ref))) invalid('这是全局工作流的作品内冻结副本。请在全局工作流库操作；已保存方案仍保留自己的副本。');
    if (roots.some(node => node.item.kind === 'project') && roots.length !== 1) invalid('删除整部作品须单独操作。');
    const selected = new Set(roots.map(node => targetKey(node.item))), dependencies: RecyclePreviewOutput['dependencies'] = [];
    if (roots[0]?.item.kind === 'project') for (const node of state.nodes) selected.add(targetKey(node.item));
    let changed = true;
    while (changed) {
      changed = false;
      const refOwners = new Map(state.nodes.filter(node => selected.has(targetKey(node.item))).map(node => [node.item.ref, node]));
      for (const node of state.nodes) if (!selected.has(targetKey(node.item))) {
        const dependency = [...node.refs].map(ref => refOwners.get(ref)).find(Boolean);
        if (dependency) { selected.add(targetKey(node.item)); dependencies.push({ from: target(dependency), to: target(node) }); changed = true; }
      }
    }
    const affected = state.nodes.filter(node => selected.has(targetKey(node.item)));
    const blockers = affected.filter(node => ['video', 'film_export'].includes(node.item.kind) && node.rows.some(row => !terminal.has(String(row.status))))
      .map(node => ({ target: target(node), message: '仍有任务正在执行或核对提交状态，请先取消并等待任务结束。' }));
    if (roots[0]?.item.kind === 'project') for (const row of state.projectStates) {
      for (const job of [...(row.production?.jobs ?? []), ...(row.production?.filmExports ?? [])]) if (!terminal.has(job.status) && !blockers.some(block => block.target.ref === ('jobRef' in job ? job.jobRef : job.exportRef))) {
        blockers.push({ target: { kind: 'jobRef' in job ? 'video' : 'film_export', ref: 'jobRef' in job ? job.jobRef : job.exportRef }, message: '作品中仍有任务在执行，请先取消并等待结束。' });
      }
    }
    if (roots[0]?.item.kind === 'project') {
      const sourceScopes = new Set(state.projectStates.map(row => row.scope.scopeRef));
      for (const consumer of tx.projects.listScopes({ allowedProjectRefs: null })) {
        if (sourceScopes.has(consumer.scope.scopeRef)) continue;
        const snapshot = tx.content.read(consumer.scope.scopeRef, consumer.scope.revision);
        if (snapshot?.entities.some(row => row.payload.entityType === 'IPBible' && row.payload.data.sharedBible && sourceScopes.has(row.payload.data.sharedBible.scopeRef))) {
          blockers.push({ target: target(roots[0]), message: '其他作品仍引用本作的固定 IP 版本，请先解除或迁移该引用，再删除作品。' }); break;
        }
      }
    }
    const requiresDependents = roots[0]?.item.kind !== 'project' && affected.some(node => !node.item.automatic && !roots.includes(node));
    return { scopeRef: input.scopeRef, catalogVersion: state.catalogVersion, requested: roots.map(node => node.item), affected: affected.map(node => node.item), dependencies, blockers, requiresDependents,
      message: '移入回收站后从当前列表移除，保留历史版本及媒体文件；恢复会合并原记录，不覆盖后来修改。全局工作流的作品内冻结副本保留。' };
  }
  function persistBody(before: RecycleBody, after: RecycleBody, scopeRef: string, ctx: ExecutionContext, tx: UnitOfWork, summary: string) {
    for (const group of ['content', 'media', 'studio', 'production', 'reviews', 'styles', 'globalWorkflows'] as const) {
      const state = after[group]; if (!state || system.fingerprint(before[group] ?? null) === system.fingerprint(state)) continue;
      const previousRevision = before[group]?.revision;
      state.revision = system.newRef(group === 'content' ? 'rev' : `${group}_rev`);
      if (group === 'content') {
        const content = after.content!; validateContent(content);
        for (const entity of content.entities) entity.coverage = relatedClaims(content.claims, new Set([entity.entityRef])).some(row => row.claim.status !== 'rejected') ? 'partial' : 'unlinked';
        const project = tx.projects.openScope(scopeRef)!;
        tx.content.save({ snapshot: content, expectedRevision: previousRevision!, projectRef: project.project.projectRef, branchRef: project.scope.branchRef, clientId: ctx.clientId, createdAt: system.now(), summary });
      } else {
        // Schemas and exact repository methods stay explicit at the persistence boundary.
        if (group === 'media') { if (!Value.Check(MediaStateSchema, state)) invalid('人物素材恢复格式无效。'); tx.media.save(after.media!, previousRevision ?? 'media:empty'); }
        if (group === 'studio') { if (!Value.Check(StudioStateSchema, state)) invalid('视觉素材恢复格式无效。'); tx.studio.save(after.studio!, previousRevision ?? 'studio:empty'); }
        if (group === 'production') { if (!Value.Check(ProductionStateSchema, state)) invalid('制作内容恢复格式无效。'); tx.production.save(after.production!, previousRevision ?? 'production:empty'); }
        if (group === 'reviews') { if (!Value.Check(CreativeReviewStateSchema, state)) invalid('审读恢复格式无效。'); tx.reviews.save(after.reviews!, previousRevision ?? 'review:empty'); }
        if (group === 'styles') { if (!Value.Check(StyleLibraryStateSchema, state)) invalid('个人风格恢复格式无效。'); tx.styles.save(after.styles!, previousRevision ?? 'styles:empty'); }
        if (group === 'globalWorkflows') { if (!Value.Check(GlobalWorkflowStateSchema, state)) invalid('工作流恢复格式无效。'); tx.globalWorkflows.save(after.globalWorkflows!, previousRevision ?? 'workflows:empty'); }
      }
    }
  }
  function write(action: 'recycle_delete' | 'recycle_restore', input: RecycleDeleteInput | RecycleRestoreInput, ctx: ExecutionContext): RecycleWriteOutput {
    access(input.scopeRef, ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey }, fingerprint = system.fingerprint(input);
    return persistence.transaction(tx => {
      const previous = tx.operations.find(operation);
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于不同的删除或恢复。', retryable: false });
        if (!('trashRef' in previous.result)) throw new Error('Unexpected recycle operation.');
        return { ...previous.result, replayed: true };
      }
      const state = load(input.scopeRef, ctx, tx);
      if (state.catalogVersion !== input.expectedCatalogVersion) conflict();
      const recycle = structuredClone(state.recycle);
      let trashRef: string, items: RecycleWriteOutput['items'];
      if ('targets' in input) {
        const checked = preview({ scopeRef: input.scopeRef, targets: input.targets }, ctx, tx);
        if (checked.blockers.length) invalid(checked.blockers[0]!.message);
        if (checked.requiresDependents && !input.includeDependents) invalid('存在关联内容，请先核对删除预览并明确选择一并删除，或先修改关联。');
        trashRef = system.newRef('trash'); items = checked.affected;
        const selected = new Set(items.map(targetKey));
        const projectDelete = input.targets[0]!.kind === 'project';
        const split = projectDelete ? { kept: state.body, removed: {} as RecycleBody } : splitBody(state.body, selected);
        const refs = new Set(state.nodes.filter(node => selected.has(targetKey(node.item))).flatMap(node => [...node.refs]));
        const requiredTargets = state.nodes.filter(node => !selected.has(targetKey(node.item)) && refs.has(node.item.ref)).map(target);
        recycle.entries.push({ trashRef, scopeRef: input.scopeRef, ...(state.project ? { projectRef: state.project.project.projectRef, projectName: state.project.project.name } : {}),
          deletedAt: system.now(), deletedBy: ctx.clientId, reason: input.reason, requested: input.targets, items, requiredTargets, orders: restoreOrders(state.body), body: split.removed });
        if (projectDelete) tx.projects.setDeleted(state.project!.project.projectRef, system.now());
        else persistBody(state.body, split.kept, input.scopeRef, ctx, tx, `移入回收站：${input.reason}`);
      } else {
        const entry = recycle.entries.find(row => row.trashRef === input.trashRef) ?? missing();
        if (entry.restoredAt) invalid('这条记录已经恢复，请重新读取当前内容。');
        trashRef = entry.trashRef; items = entry.items;
        const projectRestore = entry.requested[0]?.kind === 'project';
        if (!projectRestore && state.project && tx.projects.deletion(state.project.project.projectRef)) invalid('请先恢复所属作品，再恢复其中的内容。');
        const current = new Set(state.nodes.map(node => targetKey(node.item)));
        for (const required of entry.requiredTargets) if (!current.has(targetKey(required))) { const title = recycle.entries.flatMap(row => row.items).find(row => targetKey(row) === targetKey(required))?.title ?? '关联内容'; invalid(`请先从回收站恢复依赖：${title}，再恢复这一组内容。`); }
        if (projectRestore) {
          if (!tx.projects.deletion(entry.projectRef!)) conflict();
          tx.projects.setDeleted(entry.projectRef!, null);
        } else {
          for (const item of items) if (current.has(targetKey(item))) invalid(`同一引用已经存在，未覆盖：${item.title}。`);
          const merged = structuredClone(state.body);
          for (const group of Object.keys(entry.body) as (keyof RecycleBody)[]) if (!merged[group]) Object.assign(merged, { [group]: structuredClone(entry.body[group]) });
          for (const descriptor of descriptors) if (entry.body[descriptor.group]) {
            const restored = rows(entry.body, descriptor);
            const restoredRefs = new Set(restored.map(row => row[descriptor.key]));
            setRows(merged, descriptor, mergeRows(descriptor, rows(state.body, descriptor).filter(row => !restoredRefs.has(row[descriptor.key])), restored, entry.orders));
          }
          if (merged.styles && entry.body.styles) for (const field of ['favorites', 'archived'] as const) merged.styles[field] = [...new Set([...merged.styles[field], ...entry.body.styles[field]])];
          if (merged.globalWorkflows && !merged.globalWorkflows.defaultWorkflowRef && entry.body.globalWorkflows?.defaultWorkflowRef) merged.globalWorkflows.defaultWorkflowRef = entry.body.globalWorkflows.defaultWorkflowRef;
          // Validate the combined narrative, including graph endpoint types, ordering and cycles.
          if (merged.content && !Value.Check(ContentSnapshotSchema, merged.content)) invalid('恢复的剧本格式无效。');
          persistBody(state.body, merged, input.scopeRef, ctx, tx, `从回收站恢复：${entry.reason}`);
        }
        entry.restoredAt = system.now(); entry.restoredBy = ctx.clientId;
      }
      recycle.revision = system.newRef('recycle_rev'); tx.recycle.save(recycle, state.recycle.revision);
      const result = { scopeRef: input.scopeRef, trashRef, items, catalogVersion: load(input.scopeRef, ctx, tx).catalogVersion, replayed: false };
      tx.operations.save({ ...operation, fingerprint, result }); return result;
    });
  }
  return {
    catalogRead(input: RecycleCatalogInput, ctx: ExecutionContext) {
      if (!Value.Check(RecycleCatalogInputSchema, input)) invalid('内容目录参数无效。');
      const state = load(input.scopeRef, ctx);
      if (input.catalogVersion && input.catalogVersion !== state.catalogVersion) conflict();
      if (input.after && !input.catalogVersion) invalid('继续读取须复用目录版本。');
      const list = (state.project && persistence.read.projects.deletion(state.project.project.projectRef) ? [] : state.nodes)
        .filter(node => !node.item.automatic && (!input.kind || node.item.kind === input.kind) && (!input.query || node.item.title.includes(input.query) || node.item.ref === input.query))
        .map(node => node.item).sort((a, b) => targetKey(a).localeCompare(targetKey(b)));
      const start = input.after ? list.findIndex(row => targetKey(row) === input.after) + 1 : 0; if (input.after && !start) missing();
      const items = list.slice(start, start + (input.limit ?? 50));
      return { scopeRef: input.scopeRef, catalogVersion: state.catalogVersion, items, total: list.length, nextCursor: start + items.length < list.length ? targetKey(items.at(-1)!) : null };
    },
    preview,
    // Compatibility for older clients: stop using a prompt without deleting its
    // historical plans. New clients use preview + content_delete for whole groups.
    legacyPromptDelete(input: VideoPromptDeleteInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoPromptDeleteInputSchema, input)) invalid('删除视频提示词的参数无效。');
      access(input.scopeRef, ctx, 'write');
      const operation = { clientId: ctx.clientId, action: 'video_prompt_delete', scopeRef: input.scopeRef, key: input.idempotencyKey }, fingerprint = system.fingerprint(input);
      return persistence.transaction(tx => {
        const previous = tx.operations.find(operation);
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于另一份内容。', retryable: false });
          if (!('ref' in previous.result)) throw new Error('Unexpected prompt deletion.');
          return { revision: previous.result.revision, ref: previous.result.ref, replayed: true };
        }
        const state = load(input.scopeRef, ctx, tx), production = state.body.production ?? missing();
        if (state.project && tx.projects.deletion(state.project.project.projectRef)) missing();
        if (production.revision !== input.expectedProductionRevision) conflict();
        const selected = production.prompts.filter(row => row.promptRef === input.promptRef);
        if (!selected.length) missing();
        for (const job of production.jobs.filter(row => !terminal.has(row.status))) {
          const plan = production.plans.find(row => row.planRef === job.planRef && row.version === job.planVersion);
          if (plan?.promptRef === input.promptRef || plan?.shotPrompts?.some(row => row.promptRef === input.promptRef)) invalid('仍有未完成的视频任务使用这条提示词，请等待完成或取消任务后再删除。');
        }
        if (!selected.every(row => row.deletedAt)) {
          const root: RecycleTarget = { kind: 'video_prompt', ref: input.promptRef };
          const item = state.nodes.find(node => targetKey(node.item) === targetKey(root))!.item;
          const recycle = structuredClone(state.recycle), removed = splitBody(state.body, new Set([targetKey(root)])).removed;
          recycle.entries.push({ trashRef: system.newRef('trash'), scopeRef: input.scopeRef, projectRef: state.project!.project.projectRef, projectName: state.project!.project.name,
            deletedAt: system.now(), deletedBy: ctx.clientId, reason: '删除视频提示词（兼容客户端）', requested: [root], items: [item],
            orders: restoreOrders(state.body), requiredTargets: [...new Set(selected.map(row => row.shotRef))].map(ref => ({ kind: 'shot', ref })), body: removed });
          recycle.revision = system.newRef('recycle_rev'); tx.recycle.save(recycle, state.recycle.revision);
        }
        const updated = structuredClone(production);
        for (const row of updated.prompts) if (row.promptRef === input.promptRef) row.deletedAt ??= system.now();
        updated.revision = system.newRef('production_rev'); tx.production.save(updated, production.revision);
        const result = { revision: updated.revision, ref: input.promptRef, replayed: false }; tx.operations.save({ ...operation, fingerprint, result }); return result;
      });
    },
    delete(input: RecycleDeleteInput, ctx: ExecutionContext) { if (!Value.Check(RecycleDeleteInputSchema, input)) invalid('删除参数无效。'); return write('recycle_delete', input, ctx); },
    async restore(input: RecycleRestoreInput, ctx: ExecutionContext) {
      if (!Value.Check(RecycleRestoreInputSchema, input)) invalid('恢复参数无效。');
      access(input.scopeRef, ctx, 'write');
      if (persistence.read.recycle.read(input.scopeRef)?.entries.some(row => row.trashRef === input.trashRef && row.restoredAt)) return write('recycle_restore', input, ctx);
      const state = load(input.scopeRef, ctx);
      if (state.catalogVersion !== input.expectedCatalogVersion) conflict();
      const entry = state.recycle.entries.find(row => row.trashRef === input.trashRef) ?? missing();
      const bodies: RecycleBody[] = [];
      if (entry.requested[0]?.kind === 'project') {
        for (const row of state.projectStates) bodies.push(load(row.scope.scopeRef, ctx).body);
      } else {
        const body = structuredClone(entry.body);
        for (const group of ['media', 'studio'] as const) if (body[group]) {
          const refs = new Set(body[group]!.candidates.map(row => row.assetRef));
          body[group]!.assets = state.body[group]?.assets.filter(row => refs.has(row.assetRef)) ?? [];
          if ([...refs].some(ref => !body[group]!.assets.some(row => row.assetRef === ref))) invalid('图片原始记录缺失，未恢复。');
        }
        bodies.push(body);
      }
      for (const body of bodies) {
        const hasFiles = !!(body.media?.assets.length || body.studio?.assets.length || body.production?.referenceMedia?.length || body.production?.jobs.some(row => row.output || row.outputArtifacts?.length) || body.production?.filmExports?.some(row => row.artifact));
        if (hasFiles && !files) invalid('当前服务没有配置媒体校验能力，未恢复。');
        await files?.verify(body);
      }
      // Recheck the complete current version inside the transaction after file IO.
      return write('recycle_restore', input, ctx);
    },
    read(input: RecycleReadInput, ctx: ExecutionContext) {
      if (!Value.Check(RecycleReadInputSchema, input)) invalid('回收站读取参数无效。'); authorize(ctx, 'read');
      if (input.scopeRef) access(input.scopeRef, ctx, 'read');
      const allowed = new Set(persistence.read.projects.listScopes({ allowedProjectRefs: ctx.allowedProjectRefs, includeDeleted: true }).map(row => row.scope.scopeRef));
      const states = persistence.read.recycle.list().filter(row => (!input.scopeRef || row.scopeRef === input.scopeRef) && (allowed.has(row.scopeRef) || (row.scopeRef === 'instance' && ctx.allowedProjectRefs === null)));
      const catalogVersion = system.fingerprint(states);
      if (input.catalogVersion && input.catalogVersion !== catalogVersion) conflict();
      if (input.after && !input.catalogVersion) invalid('继续读取须复用回收站目录版本。');
      const entries = states.flatMap(row => row.entries).filter(row => (!input.trashRef || row.trashRef === input.trashRef) && (input.status === 'all' || (input.status === 'restored' ? !!row.restoredAt : !row.restoredAt)))
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt) || a.trashRef.localeCompare(b.trashRef));
      const start = input.after ? entries.findIndex(row => row.trashRef === input.after) + 1 : 0; if (input.after && !start) missing();
      const page = entries.slice(start, start + (input.limit ?? 20));
      return { catalogVersion, entries: page.map(({ body: _body, orders: _orders, ...summary }) => summary), total: entries.length, nextCursor: start + page.length < entries.length ? page.at(-1)!.trashRef : null };
    },
  };
}
