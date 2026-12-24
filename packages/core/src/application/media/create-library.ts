import { BusinessError, Value, type Static } from '@narrativeos/contracts/common';
import { AssetLibraryReadInputSchema, AssetLibraryReuseInputSchema, AssetLibraryReuseObjectSchema, type AssetLibraryReadInput,
  type AssetLibraryReadOutput, type AssetLibraryReuseInput, type LibraryAsset, type ReusableImage } from '@narrativeos/contracts/library';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import type { MediaWriteOutput } from '@narrativeos/contracts/media';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { MediaFiles } from '../../ports/media.js';
import type { ExecutionContext } from '../execution-context.js';
import type { createMedia } from './create-media.js';
import type { createStudio } from '../studio/create-studio.js';
import { authorize } from '../access/authorize.js';
import { createLibrarySemantics } from './create-library-semantics.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到所选来源素材或目标用途。', retryable: false }); };
const latest = <T extends { version: number }>(rows: readonly T[]) => rows.reduce<T | undefined>((a, b) => !a || b.version > a.version ? b : a, undefined);
export function createLibrary(ports: { persistence: Persistence; system: System; files: MediaFiles;
  media: ReturnType<typeof createMedia>; studio: ReturnType<typeof createStudio>; readProduction?: (scopeRef: string, ctx: ExecutionContext) => ProductionReadOutput }) {
  const { persistence, system, files, media, studio } = ports;
  function scope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write', tx = persistence.read) {
    authorize(ctx, permission);
    const project = tx.projects.openScope(scopeRef) ?? missing(); authorize(ctx, permission, project.project.projectRef); return project;
  }
  function source(input: Static<typeof AssetLibraryReuseObjectSchema>, ctx: ExecutionContext, tx = persistence.read) {
    const project = scope(input.sourceScopeRef, ctx, 'read', tx);
    const state = input.sourceCollection === 'character' ? tx.media.read(input.sourceScopeRef) : tx.studio.read(input.sourceScopeRef);
    if (!state) return missing();
    if (state.revision !== input.expectedSourceRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: state.revision, message: '来源素材已变化，请重新检索后复用。', retryable: false });
    const candidate = state.candidates.find(row => row.candidateRef === input.sourceCandidateRef) ?? missing();
    const asset = state.assets.find(row => row.assetRef === candidate.assetRef) ?? missing();
    let stale = false; let kind: LibraryAsset['kind'] = 'character'; let purpose = '';
    if ('requirements' in state && 'requirementRef' in candidate) {
      const person = tx.content.read(input.sourceScopeRef, project.scope.revision)?.entities.find(row => row.entityRef === candidate.characterRef && row.payload.entityType === 'Character');
      if (!person) stale = true;
      else stale = media.mediaRead({ scopeRef: input.sourceScopeRef, characterRef: candidate.characterRef }, ctx).candidateReviews.some(row => row.ref === candidate.candidateRef);
      purpose = latest(state.requirements.filter(row => row.requirementRef === candidate.requirementRef))?.purpose ?? '';
    } else if ('subjects' in state && 'subjectRef' in candidate) {
      const subject = latest(state.subjects.filter(row => row.subjectRef === candidate.subjectRef)) ?? missing(); kind = subject.kind;
      stale = studio.studioRead({ scopeRef: input.sourceScopeRef }, ctx).candidateReviews.some(row => row.ref === candidate.candidateRef);
    } else return missing();
    if (stale) throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '来源素材需要复核，请先在来源作品对照当前设定确认。', retryable: false });
    return { project, asset, kind, purpose };
  }
  function catalog(input: AssetLibraryReadInput, ctx: ExecutionContext) {
      if (!Value.Check(AssetLibraryReadInputSchema, input)) invalid('素材检索参数不符合契约。');
      authorize(ctx, 'read'); if (input.projectRef) authorize(ctx, 'read', input.projectRef);
      if (input.scopeRef) scope(input.scopeRef, ctx, 'read');
      if (input.after && !input.catalogVersion) invalid('素材翻页请沿用首次读取的目录版本。');
      const scopes = persistence.read.projects.listScopes({ allowedProjectRefs: ctx.allowedProjectRefs }).filter(row => (!input.projectRef || row.project.projectRef === input.projectRef) && (!input.scopeRef || row.scope.scopeRef === input.scopeRef));
      const rows: LibraryAsset[] = []; const versions: unknown[] = [];
      for (const project of scopes) {
        const scopeRef = project.scope.scopeRef, state = persistence.read.media.read(scopeRef), visual = persistence.read.studio.read(scopeRef), production = persistence.read.production.read(scopeRef);
        const includes = (collection: LibraryAsset['collection']) => !input.collections || input.collections.includes(collection);
        versions.push([scopeRef, project.scope.revision, includes('character') ? state?.revision : null, includes('studio') ? visual?.revision : null, includes('reference') || includes('generated') ? production?.revision : null]);
        const narrative = persistence.read.content.read(scopeRef, project.scope.revision);
        versions.push([scopeRef, persistence.read.library.read(scopeRef)?.revision ?? 'library:empty']);
        const common = { projectRef: project.project.projectRef, projectName: project.project.name, scopeRef };
        if (state && includes('character')) {
          const reviews = new Map<string, Set<string>>();
          for (const candidate of state.candidates) {
            const asset = state.assets.find(row => row.assetRef === candidate.assetRef); if (!asset) continue;
            const person = narrative?.entities.find(row => row.entityRef === candidate.characterRef && row.payload.entityType === 'Character');
            if (person && !reviews.has(candidate.characterRef)) reviews.set(candidate.characterRef, new Set(media.mediaRead({ scopeRef, characterRef: candidate.characterRef }, ctx).candidateReviews.map(row => row.ref)));
            const look = latest(state.looks.filter(row => row.lookRef === candidate.lookRef));
            const need = latest(state.requirements.filter(row => row.requirementRef === candidate.requirementRef));
            rows.push({ ...common, sourceStateRevision: state.revision, collection: 'character', kind: 'character', candidateRef: candidate.candidateRef,
              assetRef: asset.assetRef, sha256: asset.sha256, basisFingerprint: system.fingerprint({ candidate, personRevision: person?.recordRevision, lookVersion: look?.version, needVersion: need?.version, promptVersion: latest(state.prompts.filter(row => row.promptRef === candidate.promptRef))?.version }), title: `${person?.payload.entityType === 'Character' ? person.payload.data.name : '历史人物'} · ${look?.name ?? '造型'}`, purpose: need?.purpose ?? '人物参考',
              mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, width: asset.width, height: asset.height, createdAt: candidate.createdAt,
              adopted: state.adoptions.filter(row => row.requirementRef === candidate.requirementRef).at(-1)?.candidateRef === candidate.candidateRef,
              needsReview: !person || reviews.get(candidate.characterRef)?.has(candidate.candidateRef) === true });
          }
        }
        if (visual && includes('studio')) {
          const reviews = new Set(studio.studioRead({ scopeRef }, ctx).candidateReviews.map(row => row.ref));
          for (const candidate of visual.candidates) {
            const asset = visual.assets.find(row => row.assetRef === candidate.assetRef), subject = latest(visual.subjects.filter(row => row.subjectRef === candidate.subjectRef));
            if (!asset || !subject) continue;
            rows.push({ ...common, sourceStateRevision: visual.revision, collection: 'studio', kind: subject.kind, candidateRef: candidate.candidateRef, assetRef: asset.assetRef, sha256: asset.sha256, basisFingerprint: system.fingerprint({ candidate, subject, anchorRevision: narrative?.entities.find(row => row.entityRef === subject.anchorRef)?.recordRevision, promptVersion: latest(visual.prompts.filter(row => row.promptRef === candidate.promptRef))?.version }),
              title: subject.name, purpose: subject.description, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, width: asset.width, height: asset.height, createdAt: candidate.createdAt,
              adopted: visual.adoptions.filter(row => row.subjectRef === candidate.subjectRef).at(-1)?.candidateRef === candidate.candidateRef, needsReview: reviews.has(candidate.candidateRef) });
          }
        }
        if (production && (includes('reference') || includes('generated'))) {
          const planReviews = includes('generated') && ports.readProduction ? new Set(ports.readProduction(scopeRef, ctx).planReviews.map(row => row.ref)) : undefined;
          for (const asset of production.referenceMedia ?? []) rows.push({ ...common, sourceStateRevision: production.revision, collection: 'reference', kind: asset.kind, candidateRef: asset.assetRef, assetRef: asset.assetRef, sha256: asset.sha256, basisFingerprint: system.fingerprint(asset),
            title: asset.label, purpose: '音视频参考', mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, createdAt: asset.createdAt, adopted: false, needsReview: false });
          for (const job of production.jobs) if (job.status === 'succeeded' && job.output) {
            const plan = production.plans.find(row => row.planRef === job.planRef && row.version === job.planVersion);
            const shot = plan && production.shots.find(row => row.shotRef === plan.shotRef && row.version === plan.shotVersion);
            rows.push({ ...common, sourceStateRevision: production.revision, collection: 'generated', kind: 'video', candidateRef: job.jobRef, assetRef: job.output.assetRef, sha256: job.output.sha256, basisFingerprint: system.fingerprint({ output: job.output, plan, shot }),
              title: shot?.action ?? '生成视频', purpose: '视频候选', mimeType: job.output.mimeType, sizeBytes: job.output.sizeBytes, createdAt: job.createdAt,
              adopted: (production.videoAdoptions ?? []).filter(row => row.planRef === job.planRef).at(-1)?.jobRef === job.jobRef,
              needsReview: !plan || !planReviews || planReviews.has(job.planRef) || production.plans.filter(row => row.planRef === job.planRef).at(-1)?.version !== job.planVersion });
          }
        }
      }
      return { rows, versions };
  }
  const semantics = createLibrarySemantics({ persistence, system, catalog });
  return {
    ...semantics,
    assetLibraryRead(input: AssetLibraryReadInput, ctx: ExecutionContext): AssetLibraryReadOutput {
      const { rows: raw, versions } = catalog(input, ctx);
      const rows = raw.map(row => semantics.decorate(row));
      const query = input.query?.trim().toLocaleLowerCase(); if (input.query && !query) invalid('检索文字不能为空白。');
      const catalogVersion = system.fingerprint({ versions, projectRef: input.projectRef ?? null, scopeRef: input.scopeRef ?? null, collections: input.collections?.toSorted() ?? null, kind: input.kind ?? null, query: query ?? null });
      if (input.catalogVersion && input.catalogVersion !== catalogVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: catalogVersion, message: '素材目录已更新，请重新检索。', retryable: false });
      const key = (row: LibraryAsset) => system.fingerprint([row.scopeRef, row.collection, row.candidateRef]);
      const filtered = rows.filter(row => (!input.collections || input.collections.includes(row.collection)) && (!input.kind || input.kind === row.kind) && (!query || `${row.projectName}\n${row.title}\n${row.purpose}\n${row.semantics?.description ?? ''}\n${row.semantics?.concepts.join('\n') ?? ''}`.toLocaleLowerCase().includes(query))).sort((a, b) => key(a).localeCompare(key(b)));
      const start = input.after ? filtered.findIndex(row => key(row) === input.after) + 1 : 0; if (input.after && !start) missing();
      const page = filtered.slice(start, start + (input.limit ?? 20));
      return { catalogVersion, assets: page, total: filtered.length, nextCursor: start + page.length < filtered.length ? key(page.at(-1)!) : null };
    },
    async assetLibraryReuse(value: Static<typeof AssetLibraryReuseObjectSchema>, ctx: ExecutionContext): Promise<MediaWriteOutput> {
      if (!Value.Check(AssetLibraryReuseInputSchema, value)) invalid('复用时请选择一种目标用途及对应版本，不要混用人物和视觉设计字段。');
      const input = value as AssetLibraryReuseInput;
      scope(input.scopeRef, ctx, 'write'); scope(input.sourceScopeRef, ctx, 'read');
      const operation = { clientId: ctx.clientId, action: 'asset_library_reuse', scopeRef: input.scopeRef, key: input.idempotencyKey };
      const fingerprint = system.fingerprint(input);
      const replay = (tx: Pick<UnitOfWork, 'operations'>) => {
        const prior = tx.operations.find(operation); if (!prior) return undefined;
        if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于另一份素材。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected reuse result.'); return { ...prior.result, replayed: true };
      };
      const prior = persistence.transaction(replay); if (prior) return prior;
      const origin = source(input, ctx);
      const bytes = await files.read(origin.asset.sha256); const stored = await files.put(bytes, origin.asset.mimeType);
      if (stored.sha256 !== origin.asset.sha256) invalid('来源文件与已存校验值不符。');
      return persistence.transaction(tx => {
        const repeated = replay(tx); if (repeated) return repeated;
        const verified = source(input, ctx, tx);
        const asset: ReusableImage = { ...verified.asset, reusedFrom: { projectRef: verified.project.project.projectRef, scopeRef: input.sourceScopeRef, collection: input.sourceCollection,
          candidateRef: input.sourceCandidateRef, assetRef: verified.asset.assetRef, stateRevision: input.expectedSourceRevision, note: input.note } };
        if (input.targetKind === 'character') {
          if (verified.kind !== 'character') invalid('人物参考图只能复用到人物图片需求。');
          const target = tx.media.read(input.scopeRef)?.requirements.filter(row => row.requirementRef === input.requirementRef).at(-1) ?? missing();
          if (target.purpose !== verified.purpose) invalid('来源人物图片用途与目标用途不同，请选择对应的参考图。');
          return media.importStoredAsset(input, asset, ctx);
        }
        const target = tx.studio.read(input.scopeRef)?.subjects.filter(row => row.subjectRef === input.subjectRef).at(-1) ?? missing();
        if (target.kind !== verified.kind) invalid('道具、场景与分镜图须复用到对应类型的设计。');
        return studio.importStoredAsset(input, asset, ctx);
      });
    },
  };
}
