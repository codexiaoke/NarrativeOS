import { BusinessError, Value, type TSchema } from '@narrativeos/contracts/common';
import { StyleListInputSchema, StyleReadInputSchema, StylePreviewInputSchema, type StylePreviewInput, StyleSaveInputSchema, StyleFavoriteInputSchema, StyleArchiveInputSchema, StyleApplyInputSchema, StyleProjectReadInputSchema,
  type StyleLibraryState, type StyleRecord, type StyleListInput, type StyleListOutput, type StyleReadInput, type StyleReadOutput, type StyleSaveInput, type StyleFavoriteInput, type StyleArchiveInput, type StyleWriteOutput, type StyleApplyInput, type StyleProjectReadInput, type StyleProjectReadOutput } from '@narrativeos/contracts/styles';
import type { ChangesCommitInput, ChangesCommitOutput, ContentSnapshot } from '@narrativeos/contracts/changes';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { StyleCatalog } from '../../ports/styles.js';
import type { MediaFiles } from '../../ports/media.js';
import type { createContent } from '../changes/create-content.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这个风格或版本，请重新读取风格库。', retryable: false }); };
function check(schema: TSchema, input: unknown) { if (!Value.Check(schema, input)) invalid('参数不符合风格库契约。'); }
function revision(actual: string, expected: string) { if (actual !== expected) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: actual, message: '内容已更新，请重新读取后保存。', retryable: false }); }
export function createStyles(ports: { persistence: Persistence; system: System; catalog?: StyleCatalog; files?: MediaFiles; content: ReturnType<typeof createContent> }) {
  const { persistence, system, catalog, files, content } = ports;
  const builtins = catalog?.list() ?? [];
  const empty = (): StyleLibraryState => ({ revision: 'styles:empty', styles: [], favorites: [], archived: [] });
  const state = () => persistence.read.styles.read() ?? empty();
  const records = (value = state()) => [...builtins, ...value.styles];
  const exact = (ref: string, version: number, value = state()) => records(value).find(row => row.styleRef === ref && row.version === version) ?? missing();
  const latest = (ref: string, value = state()) => records(value).filter(row => row.styleRef === ref).sort((a,b) => b.version-a.version)[0] ?? missing();
  function globalWrite(ctx: ExecutionContext) { authorize(ctx, 'write'); if (ctx.allowedProjectRefs !== null) throw new BusinessError({ code: 'FORBIDDEN', message: '修改共享风格库需要全局写入权限。', retryable: false }); }
  function replay(tx: UnitOfWork, action: string, input: { idempotencyKey: string }, ctx: ExecutionContext): StyleWriteOutput | undefined {
    const prior = tx.operations.find({ clientId: ctx.clientId, action, scopeRef: 'instance', key: input.idempotencyKey });
    if (!prior) return;
    if (prior.fingerprint !== system.fingerprint(input)) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '操作标识已用于另一份修改。', retryable: false });
    if (!('styleRef' in prior.result)) throw new Error('Unexpected style operation result.');
    return { ...prior.result, replayed: true };
  }
  function write(action: string, input: { expectedLibraryRevision: string; idempotencyKey: string }, ctx: ExecutionContext, edit: (value: StyleLibraryState) => StyleRecord): StyleWriteOutput {
    globalWrite(ctx);
    return persistence.transaction(tx => {
      const prior = replay(tx, action, input, ctx); if (prior) return prior;
      const value = tx.styles.read() ?? empty(); revision(value.revision, input.expectedLibraryRevision);
      const record = edit(value); value.revision = system.newRef('styles'); tx.styles.save(value, input.expectedLibraryRevision);
      const result = { revision: value.revision, styleRef: record.styleRef, version: record.version, replayed: false };
      tx.operations.save({ clientId: ctx.clientId, action, scopeRef: 'instance', key: input.idempotencyKey, fingerprint: system.fingerprint(input), result }); return result;
    });
  }
  function projectSnapshot(input: StyleProjectReadInput, ctx: ExecutionContext, permission: 'read' | 'write' = 'read'): Pick<ContentSnapshot, 'revision' | 'entities'> {
    authorize(ctx, permission); const project = persistence.read.projects.openScope(input.scopeRef) ?? missing(); authorize(ctx, permission, project.project.projectRef);
    const rev = input.revision ?? project.scope.revision;
    const snapshot = persistence.read.content.read(input.scopeRef, rev);
    if (snapshot) return snapshot;
    // contentRead supplies the installed ontology for a legacy empty revision.
    const read = content.contentRead({ scopeRef: input.scopeRef, revision: rev, limit: 1 }, ctx);
    return { revision: read.revision, entities: [] };
  }
  function projectRead(input: StyleProjectReadInput, ctx: ExecutionContext): StyleProjectReadOutput {
    check(StyleProjectReadInputSchema, input); const snapshot = projectSnapshot(input, ctx);
    return { scopeRef: input.scopeRef, revision: snapshot.revision, selections: snapshot.entities.flatMap(row => row.payload.entityType === 'DevelopmentProposal' && row.payload.data.styleSelection?.active ? [{ entityRef: row.entityRef, recordRevision: row.recordRevision, selection: row.payload.data.styleSelection, resultRefs: row.payload.data.resultRefs ?? [] }] : []) };
  }
  function previewRead(input: StylePreviewInput, ctx: ExecutionContext) {
    check(StylePreviewInputSchema,input); authorize(ctx,'read');
    if(input.revision && !input.scopeRef) invalid('读取作品历史封面需要作品范围。');
    if(!input.scopeRef) return {style:exact(input.styleRef,input.version)};
    const snapshot=projectSnapshot({scopeRef:input.scopeRef,...(input.revision?{revision:input.revision}:{})},ctx);
    const style=snapshot.entities.flatMap(row=>row.payload.entityType==='DevelopmentProposal'&&row.payload.data.styleSelection?[row.payload.data.styleSelection.style]:[]).find(row=>row.styleRef===input.styleRef&&row.version===input.version)??missing();
    return {style};
  }
  return {
    previewRead,
    list(input: StyleListInput, ctx: ExecutionContext): StyleListOutput {
      check(StyleListInputSchema, input); authorize(ctx, 'read'); const value = state();
      const catalogVersion = system.fingerprint({ builtins, revision: value.revision }); if (input.catalogVersion) revision(catalogVersion, input.catalogVersion);
      if (input.after && !input.catalogVersion) invalid('翻页需要同时提供目录版本。');
      const all = [...new Set(records(value).map(row => row.styleRef))].map(ref => latest(ref, value));
      const categories = [...new Set(all.filter(row => !input.kind || row.definition.kind === input.kind).map(row => row.definition.category))];
      const filtered = all.filter(row => {
        const def = row.definition, archived = value.archived.includes(row.styleRef);
        return (input.view === 'archived' ? archived : !archived) && (!input.kind || def.kind === input.kind) && (!input.category || def.category === input.category)
          && (input.view !== 'mine' || row.origin === 'custom') && (input.view !== 'favorites' || value.favorites.includes(row.styleRef))
          && (!input.query || [def.name,def.summary,...def.tags,def.useCases].join('\n').toLocaleLowerCase().includes(input.query.toLocaleLowerCase()));
      }).sort((a,b) => a.styleRef.localeCompare(b.styleRef));
      const page = filtered.filter(row => !input.after || row.styleRef.localeCompare(input.after) > 0), limit = input.limit ?? 48;
      return { revision: value.revision, catalogVersion, categories, total: filtered.length, nextCursor: page.length > limit ? page[limit-1]!.styleRef : null,
        styles: page.slice(0,limit).map(row => ({ styleRef: row.styleRef, version: row.version, origin: row.origin, kind: row.definition.kind, category: row.definition.category, name: row.definition.name, summary: row.definition.summary, tags: row.definition.tags, ...(row.cover ? { cover: row.cover } : {}), favorite: value.favorites.includes(row.styleRef), archived: value.archived.includes(row.styleRef) })) };
    },
    read(input: StyleReadInput, ctx: ExecutionContext): StyleReadOutput { check(StyleReadInputSchema,input); authorize(ctx,'read'); const value = state(); return { revision: value.revision, style: exact(input.styleRef,input.version,value), favorite: value.favorites.includes(input.styleRef), archived: value.archived.includes(input.styleRef) }; },
    async preview(input: StylePreviewInput, ctx: ExecutionContext) {
      const {style} = previewRead(input,ctx); if (!style.cover) return missing();
      const bytes = style.origin === 'builtin' && !input.scopeRef ? await catalog!.readCover(style) : await (files ?? missing()).read(style.cover.sha256);
      return { bytes, mimeType: style.cover.mimeType };
    },
    async save(input: StyleSaveInput, ctx: ExecutionContext): Promise<StyleWriteOutput> {
      check(StyleSaveInputSchema,input); globalWrite(ctx);
      const prior = persistence.transaction(tx => replay(tx,'style_save',input,ctx)); if (prior) return prior;
      revision(state().revision,input.expectedLibraryRevision);
      if (input.definition.kind === 'visual' && !input.definition.sections.visual) invalid('画面风格需要填写美术方向。');
      if (input.definition.kind === 'creative' && (!input.definition.sections.script || !input.definition.sections.storyboard)) invalid('创作风格需要填写剧本与分镜示例。');
      if(input.copyFrom && input.styleRef) invalid('另存风格不能同时编辑原项。');
      let cover: StyleRecord['cover'];
      if(input.copyFrom && input.cover === undefined) {
        const source = exact(input.copyFrom.styleRef,input.copyFrom.version);
        if(source.definition.kind !== input.definition.kind) invalid('另存时不能改变风格类型。');
        if(source.cover) {
          if(!files) invalid('当前服务未启用图片保存。');
          const bytes = source.origin === 'builtin' ? await catalog!.readCover(source) : await files!.read(source.cover.sha256);
          cover = await files!.put(Buffer.from(bytes), source.cover.mimeType);
          if(cover.sha256 !== source.cover.sha256) invalid('来源封面校验不一致。');
        }
      }
      if (input.cover) {
        if (!files) invalid('当前服务未启用图片保存。');
        const bytes = Buffer.from(input.cover.dataBase64, 'base64');
        if (bytes.toString('base64') !== input.cover.dataBase64) invalid('图片内容不是有效的 Base64。');
        cover = await files!.put(bytes,input.cover.declaredMimeType);
      }
      return write('style_save',input,ctx,value => {
        const old = input.styleRef ? latest(input.styleRef,value) : undefined;
        if (old?.origin === 'builtin') invalid('内置风格保留发行版本，请另存为个人风格。');
        if (old && old.definition.kind !== input.definition.kind) invalid('风格类型不能在编辑时改变，请创建新风格。');
        const keptCover = input.cover === undefined ? cover ?? old?.cover : cover;
        const row: StyleRecord = { styleRef: old?.styleRef ?? system.newRef('style'), version: (old?.version ?? 0)+1, origin: 'custom', definition: structuredClone(input.definition), ...(keptCover ? { cover: keptCover } : {}), createdAt: system.now() };
        value.styles.push(row); return row;
      });
    },
    favorite(input: StyleFavoriteInput, ctx: ExecutionContext) { check(StyleFavoriteInputSchema,input); return write('style_favorite',input,ctx,value => { const row=latest(input.styleRef,value); value.favorites=value.favorites.filter(ref=>ref!==input.styleRef); if(input.favorite)value.favorites.push(input.styleRef); return row; }); },
    archive(input: StyleArchiveInput, ctx: ExecutionContext) { check(StyleArchiveInputSchema,input); return write('style_archive',input,ctx,value => { const row=latest(input.styleRef,value); if(row.origin!=='custom')invalid('内置风格不能归档。'); value.archived=value.archived.filter(ref=>ref!==input.styleRef); if(input.archived)value.archived.push(input.styleRef); return row; }); },
    projectRead,
    async apply(input: StyleApplyInput, ctx: ExecutionContext): Promise<ChangesCommitOutput> {
      check(StyleApplyInputSchema,input); const snapshot=projectSnapshot({scopeRef:input.scopeRef},ctx,'write');
      const fingerprint=system.fingerprint(input);
      const prior=persistence.transaction(tx=>tx.operations.find({clientId:ctx.clientId,action:'style_apply',scopeRef:input.scopeRef,key:input.idempotencyKey}));
      if(prior) { if(prior.fingerprint!==fingerprint)throw new BusinessError({code:'IDEMPOTENCY_CONFLICT',message:'这个操作标识已用于另一次风格选择。',retryable:false}); if(!('created' in prior.result))throw new Error('Unexpected style apply result.'); return {...prior.result,replayed:true}; }
      revision(snapshot.revision,input.expectedRevision);
      const existing=snapshot.entities.find(row=>row.payload.entityType==='DevelopmentProposal'&&row.payload.data.styleSelection?.style.definition.kind===input.kind);
      const old=existing?.payload.entityType==='DevelopmentProposal'?existing.payload.data:undefined;
      const operations: ChangesCommitInput['operations']=[];
      if(input.selection) {
        const selected=exact(input.selection.styleRef,input.selection.version);
        if(selected.definition.kind!==input.kind)invalid('请选择对应类型的风格。');
        if(state().archived.includes(selected.styleRef))invalid('这个个人风格已归档，请先恢复。');
        if(selected.cover&&selected.origin==='builtin') {
          if(!files)invalid('当前服务未启用图片保存。');
          const stored=await files!.put(Buffer.from(await catalog!.readCover(selected)),selected.cover.mimeType);
          if(stored.sha256!==selected.cover.sha256)invalid('风格封面校验不一致。');
        }
        operations.push({action:'entity_create',localRef:'new:style_source',payload:{entityType:'Source',data:{title:`风格库：${selected.definition.name} · v${selected.version}`,kind:'document',excerpt:JSON.stringify({styleRef:selected.styleRef,version:selected.version,summary:selected.definition.summary}),locator:`${selected.styleRef}@${selected.version}`}}});
        const data={...old,title:`${input.kind==='visual'?'画面':'创作'}风格：${selected.definition.name}`,status:'adopted' as const,description:selected.definition.summary,sourceRefs:['new:style_source'],resultRefs:input.resultRefs??old?.resultRefs??[],styleSelection:{active:true,style:structuredClone(selected),adjustment:input.selection.adjustment}};
        operations.push(existing?{action:'entity_replace',entityRef:existing.entityRef,payload:{entityType:'DevelopmentProposal',data}}:{action:'entity_create',localRef:'new:style_direction',payload:{entityType:'DevelopmentProposal',data}});
      } else {
        if(!existing||!old?.styleSelection)invalid('当前作品还没有这个类型的风格。');
        operations.push({action:'entity_replace',entityRef:existing!.entityRef,payload:{entityType:'DevelopmentProposal',data:{...old!,styleSelection:{...old!.styleSelection!,active:false}}}});
      }
      return content.changesCommit({scopeRef:input.scopeRef,expectedRevision:input.expectedRevision,idempotencyKey:input.idempotencyKey,summary:input.selection?'选择作品风格':'取消作品风格',operations},ctx,{styleApplyFingerprint:fingerprint});
    },
  };
}
