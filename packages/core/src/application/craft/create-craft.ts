import { BusinessError, Value, type TSchema } from '@narrativeos/contracts/common';
import { CraftListInputSchema, CraftReadInputSchema, CraftPreviewInputSchema, ShotRecipeApplyInputSchema, LifeAssetApplyInputSchema, ExampleCreateInputSchema,
  type CraftListInput, type CraftListOutput, type CraftReadInput, type CraftPreviewInput, type ShotRecipeApplyInput, type LifeAssetApplyInput,
  type CraftApplyOutput, type ExampleCreateInput, type ExampleCreateOutput, type CraftRecord, type LifePack, type LifeAsset } from '@narrativeos/contracts/craft';
import type { ProjectCreateInput, ProjectCreateOutput } from '@narrativeos/contracts/projects';
import type { ChangesCommitInput } from '@narrativeos/contracts/changes';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { CraftCatalog } from '../../ports/craft.js';
import type { MediaFiles, StoredImage } from '../../ports/media.js';
import type { createContent } from '../changes/create-content.js';
import type { createMedia } from '../media/create-media.js';
import type { createStudio } from '../studio/create-studio.js';
import type { createProduction } from '../production/create-production.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到创作库条目、版本或作品对象，请重新读取。', retryable: false }); };
function check(schema: TSchema, input: unknown) { if (!Value.Check(schema, input)) invalid('参数不符合创作库契约。'); }
function revision(actual: string, expected: string) { if (actual !== expected) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: actual, message: '内容已变化，请读取最新版本后再应用。', retryable: false }); }
export function createCraft(ports: { persistence: Persistence; system: System; catalog?: CraftCatalog; files?: MediaFiles;
  content: ReturnType<typeof createContent>; media?: ReturnType<typeof createMedia>; studio?: ReturnType<typeof createStudio>;
  production?: ReturnType<typeof createProduction>; projectCreate: (input: ProjectCreateInput, ctx: ExecutionContext) => ProjectCreateOutput }) {
  const { persistence, system, catalog, files, content, media, studio, production, projectCreate } = ports;
  const records = catalog?.list() ?? [], catalogVersion = system.fingerprint(records);
  const exact = (input: CraftReadInput) => records.find(row => row.entryRef === input.entryRef && row.version === input.version) ?? missing();
  const asset = (input: CraftPreviewInput) => { const row = exact(input); if (row.kind !== 'asset-pack') return invalid('请选择生活资产包。'); return { pack: row, asset: row.assets.find(a => a.assetKey === input.assetKey) ?? missing() }; };
  const stepKey = (key: string, step: string) => system.fingerprint({ key, step });
  function scope(scopeRef: string, ctx: ExecutionContext) { authorize(ctx, 'write'); const project = persistence.read.projects.openScope(scopeRef) ?? missing(); authorize(ctx, 'write', project.project.projectRef); return project; }
  function globalWrite(ctx: ExecutionContext) { authorize(ctx, 'write'); if (ctx.allowedProjectRefs !== null) throw new BusinessError({ code: 'FORBIDDEN', message: '创建示例作品需要可创建作品的连接。', retryable: false }); }
  function replay(tx: UnitOfWork, action: string, input: { idempotencyKey: string; scopeRef?: string }, ctx: ExecutionContext) {
    const prior = tx.operations.find({ clientId: ctx.clientId, action, scopeRef: input.scopeRef ?? 'instance', key: input.idempotencyKey });
    if (!prior) return;
    if (prior.fingerprint !== system.fingerprint(input)) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于另一项选择。', retryable: false });
    if (!('sourceRef' in prior.result)) throw new Error('Unexpected craft operation result.');
    return { ...prior.result, replayed: true };
  }
  function save(tx: UnitOfWork, action: string, input: { idempotencyKey: string; scopeRef?: string }, ctx: ExecutionContext, result: CraftApplyOutput | ExampleCreateOutput) {
    tx.operations.save({ clientId: ctx.clientId, action, scopeRef: input.scopeRef ?? 'instance', key: input.idempotencyKey, fingerprint: system.fingerprint(input), result });
  }
  // The frozen source and selection are ordinary ontology-backed content. Their
  // creation and the actual target update share one synchronous transaction.
  function source(scopeRef: string, expectedRevision: string, key: string, row: CraftRecord, frozen: unknown, resultRefs: string[], note: string, ctx: ExecutionContext) {
    const result = content.commitContent({ scopeRef, expectedRevision, idempotencyKey: key, summary: `应用创作库：${row.name}`, operations: [
      { action: 'entity_create', localRef: 'new:craft_source', payload: { entityType: 'Source', data: { title: `${row.name} · v${row.version}`, kind: 'document', locator: `${row.entryRef}@${row.version}`, excerpt: JSON.stringify(frozen) } } },
      { action: 'entity_create', localRef: 'new:craft_selection', payload: { entityType: 'DevelopmentProposal', data: { title: `创作库选择：${row.name}`, status: 'adopted', description: note, sourceRefs: ['new:craft_source'], resultRefs } } },
    ] }, ctx);
    return { narrativeRevision: result.revision, sourceRef: result.created.find(r => r.localRef === 'new:craft_source')!.ref, selectionRef: result.created.find(r => r.localRef === 'new:craft_selection')!.ref };
  }
  async function stage(value: LifeAsset) {
    if (!files || !catalog) return invalid('当前服务未启用发行素材文件。');
    const image = await files.put(Buffer.from(await catalog.readImage(value)), value.image.mimeType);
    if (image.sha256 !== value.image.sha256 || image.sizeBytes !== value.image.sizeBytes || image.width !== value.image.width || image.height !== value.image.height || image.mimeType !== value.image.mimeType) invalid('发行素材元数据校验失败。');
    return image;
  }
  function assetRevision(scopeRef: string, kind: LifeAsset['kind']) { return kind === 'character' ? persistence.read.media.read(scopeRef)?.revision ?? 'media:empty' : persistence.read.studio.read(scopeRef)?.revision ?? 'studio:empty'; }
  function importAsset(input: LifeAssetApplyInput, pack: LifePack, item: LifeAsset, image: StoredImage, ctx: ExecutionContext): CraftApplyOutput {
    const project = scope(input.scopeRef, ctx); revision(project.scope.revision, input.expectedNarrativeRevision); revision(assetRevision(input.scopeRef, item.kind), input.expectedAssetRevision);
    const trace = source(input.scopeRef, input.expectedNarrativeRevision, stepKey(input.idempotencyKey, 'source'), { ...pack, name: item.name },
      { entryRef: pack.entryRef, version: pack.version, name: pack.name, culturalScope: pack.culturalScope, adaptation: pack.adaptation, asset: item }, [input.anchorRef], input.note, ctx);
    const origin = { kind: 'ai' as const, note: `原创发行素材 ${pack.entryRef}@${pack.version}/${item.assetKey}；来源 ${trace.sourceRef}。${input.note}`.slice(0, 2000) };
    const imageOrigin = { kind: 'client_generated' as const, client: 'Codex', note: origin.note };
    if (item.kind === 'character') {
      if (!media) return invalid('当前服务未启用人物素材。');
      const prepared = media.imagePrepare({ scopeRef: input.scopeRef, expectedMediaRevision: input.expectedAssetRevision, idempotencyKey: stepKey(input.idempotencyKey, 'prepare'), characterRef: input.anchorRef,
        look: { mode: 'save', name: item.name, description: item.description }, requirement: { purpose: 'full_body', brief: '一张独立人物设定板：左侧大幅正面脸部特写，右侧正面、严格侧面、背面完整全身；保持同一人物与造型。' },
        prompt: { framing: 'head_to_toe', focus: '左侧五官与自然肤质清楚；右侧三个全身从头顶到鞋底完整。', text: item.prompt }, source: origin }, ctx);
      const result = media.importPreparedAsset({ scopeRef: input.scopeRef, expectedMediaRevision: prepared.revision, idempotencyKey: stepKey(input.idempotencyKey, 'image'), requirementRef: prepared.prepared.requirementRef, promptRef: prepared.prepared.promptRef, source: imageOrigin }, image, ctx);
      return { ...trace, scopeRef: input.scopeRef, revision: result.revision, ref: result.ref, replayed: result.replayed };
    }
    if (!studio) return invalid('当前服务未启用视觉素材。');
    const subject = studio.visualSubjectSave({ scopeRef: input.scopeRef, expectedStudioRevision: input.expectedAssetRevision, idempotencyKey: stepKey(input.idempotencyKey, 'subject'), kind: item.kind, anchorRef: input.anchorRef, name: item.name, description: item.description, source: origin }, ctx);
    const prompt = studio.visualPromptSave({ scopeRef: input.scopeRef, expectedStudioRevision: subject.revision, idempotencyKey: stepKey(input.idempotencyKey, 'prompt'), subjectRef: subject.ref, purpose: item.kind === 'scene' ? '无人静态空间四宫格' : '独立道具基准', text: item.prompt, source: origin }, ctx);
    const result = studio.importPreparedAsset({ scopeRef: input.scopeRef, expectedStudioRevision: prompt.revision, idempotencyKey: stepKey(input.idempotencyKey, 'image'), subjectRef: subject.ref, promptRef: prompt.ref, source: imageOrigin }, image, ctx);
    return { ...trace, scopeRef: input.scopeRef, revision: result.revision, ref: result.ref, replayed: result.replayed };
  }
  return {
    list(input: CraftListInput, ctx: ExecutionContext): CraftListOutput {
      check(CraftListInputSchema, input); authorize(ctx, 'read'); if (input.catalogVersion) revision(catalogVersion, input.catalogVersion);
      if (input.after && !input.catalogVersion) invalid('翻页需要保留目录版本。');
      const latest = records.filter(r => !records.some(other => other.entryRef === r.entryRef && other.version > r.version));
      const filtered = latest.filter(r => (!input.kind || input.kind === r.kind) && (!input.category || input.category === r.category)
        && (!input.query || [r.name, r.summary, r.culturalScope, ...r.tags].join('\n').toLocaleLowerCase().includes(input.query.trim().toLocaleLowerCase()))).sort((a,b) => a.entryRef.localeCompare(b.entryRef));
      const page = filtered.filter(r => !input.after || r.entryRef.localeCompare(input.after) > 0), limit = input.limit ?? 30;
      return { catalogVersion, total: filtered.length, categories: [...new Set(latest.filter(r => !input.kind || r.kind === input.kind).map(r => r.category))],
        entries: page.slice(0, limit).map(r => ({ entryRef: r.entryRef, version: r.version, name: r.name, summary: r.summary, category: r.category, tags: r.tags, culturalScope: r.culturalScope, adaptation: r.adaptation, kind: r.kind,
          assetCount: r.kind === 'asset-pack' ? r.assets.length : r.kind === 'example' ? r.assets.length : 0, shotCount: r.kind === 'example' ? r.shots.length : 0,
          ...(r.kind === 'asset-pack' ? { previewAssetKey: r.assets[0]!.assetKey } : {}) })), nextCursor: page.length > limit ? page[limit-1]!.entryRef : null };
    },
    read(input: CraftReadInput, ctx: ExecutionContext) { check(CraftReadInputSchema, input); authorize(ctx, 'read'); return { entry: structuredClone(exact(input)) }; },
    previewRead(input: CraftPreviewInput, ctx: ExecutionContext) { check(CraftPreviewInputSchema, input); authorize(ctx, 'read'); return { asset: structuredClone(asset(input).asset) }; },
    async preview(input: CraftPreviewInput, ctx: ExecutionContext) { check(CraftPreviewInputSchema, input); authorize(ctx, 'read'); const item = asset(input).asset; return { bytes: await catalog!.readImage(item), mimeType: item.image.mimeType }; },
    shotApply(input: ShotRecipeApplyInput, ctx: ExecutionContext): CraftApplyOutput {
      check(ShotRecipeApplyInputSchema, input); scope(input.scopeRef, ctx);
      return persistence.transaction(tx => {
        const prior = replay(tx, 'shot_recipe_apply', input, ctx); if (prior && 'selectionRef' in prior) return prior;
        revision(scope(input.scopeRef, ctx).scope.revision, input.expectedNarrativeRevision);
        const recipe = exact(input); if (recipe.kind !== 'shot') return invalid('请选择镜头拍法。');
        if (!production) return invalid('当前服务未启用镜头制作。');
        const state = production.productionRead({ scopeRef: input.scopeRef }, ctx); revision(state.revision, input.expectedProductionRevision);
        const old = state.shots.filter(r => r.shotRef === input.shotRef).sort((a,b) => b.version-a.version)[0] ?? missing();
        const result = production.shotSave({ scopeRef: input.scopeRef, expectedProductionRevision: input.expectedProductionRevision, idempotencyKey: stepKey(input.idempotencyKey, 'shot'), shotRef: old.shotRef, sceneRef: old.sceneRef, blockRefs: old.blockRefs,
          title: old.title, action: old.action, camera: input.camera, durationSeconds: old.durationSeconds, characterRefs: old.characterRefs, visualSubjectRefs: old.visualSubjectRefs,
          ...(old.spatialLayoutRef ? { spatialLayoutRef: old.spatialLayoutRef } : {}), source: { kind: 'user', note: `${recipe.entryRef}@${recipe.version}：${input.note}`.slice(0,2000) } }, ctx);
        const trace = source(input.scopeRef, input.expectedNarrativeRevision, stepKey(input.idempotencyKey, 'source'), recipe, { recipe, shotRef: old.shotRef, shotVersion: result.version, camera: input.camera }, [old.sceneRef], input.note, ctx);
        const output = { ...trace, scopeRef: input.scopeRef, revision: result.revision, ref: result.ref, replayed: result.replayed }; save(tx, 'shot_recipe_apply', input, ctx, output); return output;
      });
    },
    async assetApply(input: LifeAssetApplyInput, ctx: ExecutionContext): Promise<CraftApplyOutput> {
      check(LifeAssetApplyInputSchema, input); scope(input.scopeRef, ctx);
      const previous = persistence.transaction(tx => replay(tx, 'life_asset_apply', input, ctx)); if (previous && 'selectionRef' in previous) return previous;
      const selected = asset(input); revision(scope(input.scopeRef,ctx).scope.revision,input.expectedNarrativeRevision); revision(assetRevision(input.scopeRef,selected.asset.kind), input.expectedAssetRevision);
      const image = await stage(selected.asset);
      return persistence.transaction(tx => {
        scope(input.scopeRef, ctx); const prior = replay(tx, 'life_asset_apply', input, ctx); if (prior && 'selectionRef' in prior) return prior;
        const result = importAsset(input, selected.pack, selected.asset, image, ctx); save(tx, 'life_asset_apply', input, ctx, result); return result;
      });
    },
    async exampleCreate(input: ExampleCreateInput, ctx: ExecutionContext): Promise<ExampleCreateOutput> {
      check(ExampleCreateInputSchema, input); globalWrite(ctx);
      const previous = persistence.transaction(tx => replay(tx, 'example_project_create', input, ctx)); if (previous && 'project' in previous) return previous;
      const entry = exact(input); if (entry.kind !== 'example') return invalid('请选择完整示例。');
      if (!production || !media || !studio) return invalid('当前服务未启用完整制作能力。');
      const images = await Promise.all(entry.assets.map(async binding => { const selected = asset({ entryRef: binding.packRef, version: binding.version, assetKey: binding.assetKey }); return { binding, ...selected, image: await stage(selected.asset) }; }));
      return persistence.transaction(tx => {
        globalWrite(ctx); const prior = replay(tx, 'example_project_create', input, ctx); if (prior && 'project' in prior) return prior;
        const project = projectCreate({ name: input.name, idempotencyKey: stepKey(input.idempotencyKey, 'project') }, ctx), scopeRef = project.scope.scopeRef;
        const committed = content.commitContent({ scopeRef, expectedRevision: project.scope.revision, idempotencyKey: stepKey(input.idempotencyKey, 'content'), summary: `创建原创示例：${entry.name}`,
          operations: entry.content.map(row => ({ action: 'entity_create', ...structuredClone(row) })) as ChangesCommitInput['operations'] }, ctx);
        const refs = new Map(committed.created.map(r => [r.localRef, r.ref]));
        const ref = (key: string) => refs.get(key) ?? invalid(`示例引用缺失：${key}`);
        const trace = source(scopeRef, committed.revision, stepKey(input.idempotencyKey, 'source'), entry,
          { entryRef: entry.entryRef, version: entry.version, fingerprint: system.fingerprint(entry), brief: entry.brief, culturalScope: entry.culturalScope, adaptation: entry.adaptation, performance: entry.performance, sound: entry.sound, productionNote: entry.productionNote },
          entry.content.filter(r => r.payload.entityType === 'StoryPlan' || r.payload.entityType === 'Scene').map(r => ref(r.localRef)), '创建为可改编的独立示例作品；镜头、对白和素材均为发行示例原稿。', ctx);
        for (const item of images) importAsset({ scopeRef, expectedNarrativeRevision: scope(scopeRef,ctx).scope.revision, expectedAssetRevision: assetRevision(scopeRef,item.asset.kind), entryRef: item.pack.entryRef, version: item.pack.version, assetKey: item.asset.assetKey, anchorRef: ref(item.binding.anchorRef), note: `用于示例《${entry.name}》；候选尚未采用。`, idempotencyKey: stepKey(input.idempotencyKey, `asset:${item.binding.assetKey}:${item.binding.anchorRef}`) }, item.pack, item.asset, item.image, ctx);
        let current = 'production:empty'; const shotRefs: string[] = [];
        const layoutRefs = new Map<string,string>();
        const creativeSource = { kind: 'ai' as const, note: `NarrativeOS 原创示例 ${entry.entryRef}@${entry.version}，来源 ${trace.sourceRef}` };
        for (const layout of entry.layouts) {
          const saved = production.spatialLayoutSave({ scopeRef, expectedProductionRevision: current, idempotencyKey: stepKey(input.idempotencyKey, `layout:${layout.locationRef}`), locationRef: ref(layout.locationRef), name: layout.name, fixedFacts: layout.fixedFacts, source: creativeSource }, ctx);
          layoutRefs.set(layout.locationRef, saved.ref); current = saved.revision;
        }
        for (const shot of entry.shots) {
          const scene = entry.content.find(row => row.localRef === shot.sceneRef)?.payload;
          const locationRef = scene?.entityType === 'Scene' ? scene.data.locationRef : undefined;
          const visualSubjectRefs = (persistence.read.studio.read(scopeRef)?.subjects ?? []).filter(subject => subject.kind === 'prop' ? subject.anchorRef === ref(shot.sceneRef) : subject.kind === 'scene' && locationRef && subject.anchorRef === ref(locationRef)).map(subject => subject.subjectRef);
          const layoutRef = locationRef ? layoutRefs.get(locationRef) : undefined;
          const saved = production.shotSave({ scopeRef, expectedProductionRevision: current, idempotencyKey: stepKey(input.idempotencyKey, shot.localRef), sceneRef: ref(shot.sceneRef), blockRefs: shot.blockRefs.map(ref), characterRefs: shot.characterRefs.map(ref), title: shot.title, action: shot.action, camera: shot.camera, durationSeconds: shot.durationSeconds, visualSubjectRefs, ...(layoutRef ? { spatialLayoutRef: layoutRef } : {}), source: creativeSource }, ctx);
          shotRefs.push(saved.ref);
          const prompt = production.videoPromptSave({ scopeRef, expectedProductionRevision: saved.revision, idempotencyKey: stepKey(input.idempotencyKey, `${shot.localRef}:prompt`), shotRef: saved.ref, positive: shot.prompt, source: creativeSource }, ctx); current = prompt.revision;
        }
        const sequence = production.sequenceSave({ scopeRef, expectedProductionRevision: current, idempotencyKey: stepKey(input.idempotencyKey, 'sequence'), title: entry.name,
          entries: entry.shots.map((shot,i) => ({ kind: 'shot' as const, shotRef: shotRefs[i]!, sourceInSeconds: 0, durationSeconds: shot.durationSeconds })),
          soundCues: [{ kind: 'ambience', atSeconds: 0, description: entry.sound.slice(0,500) }], source: creativeSource }, ctx);
        const result: ExampleCreateOutput = { ...project, scope: scope(scopeRef,ctx).scope, sourceRef: trace.sourceRef, assetCount: images.length, shotCount: shotRefs.length, sequenceRef: sequence.ref };
        save(tx, 'example_project_create', input, ctx, result); return result;
      });
    },
  };
}
