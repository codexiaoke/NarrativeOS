import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProjectCoverImportInputSchema, ProjectCoverSetInputSchema, type ProjectCover,
  type ProjectCoverImportInput, type ProjectCoverSetInput, type ProjectCoverState,
  type ProjectCoverReadInput, type ProjectCoverWriteOutput } from '@narrativeos/contracts/projects';
import type { Persistence, OperationRecord } from '../../ports/persistence.js';
import type { MediaFiles } from '../../ports/media.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';

const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这部作品或图片，请重新读取。', retryable: false }); };
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
type Write = ProjectCoverImportInput | ProjectCoverSetInput;
export function createProjectCovers({ persistence, system, files }: { persistence: Persistence; system: System; files?: MediaFiles }) {
  function project(projectRef: string, ctx: ExecutionContext, permission: 'read' | 'write', store = persistence.read) {
    authorize(ctx, permission, projectRef);
    return store.projects.open(projectRef) ?? missing();
  }
  function read(projectRef: string, store = persistence.read): ProjectCoverState {
    return store.projects.readCover(projectRef) ?? { projectRef, revision: 'cover:empty', cover: null };
  }
  function source(input: ProjectCoverSetInput, ctx: ExecutionContext, store = persistence.read) {
    if (!input.cover) return undefined;
    const { scopeRef, collection, assetRef, expectedSourceRevision } = input.cover;
    const origin = store.projects.openScope(scopeRef) ?? missing();
    authorize(ctx, 'read', origin.project.projectRef);
    if (origin.project.projectRef !== input.projectRef) invalid('请选择本作品的图片作为封面。');
    const state = (collection === 'character' ? store.media : store.studio).read(scopeRef) ?? missing();
    if (state.revision !== expectedSourceRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '来源素材已更新，请重新选择图片。', retryable: false, currentRevision: state.revision });
    return state.assets.find(asset => asset.assetRef === assetRef) ?? missing();
  }
  function replay(prior: OperationRecord | undefined, fingerprint: string): ProjectCoverWriteOutput | undefined {
    if (!prior) return undefined;
    if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于另一份封面设置。', retryable: false });
    if (!('cover' in prior.result)) throw new Error('Unexpected project cover operation result.');
    return { ...prior.result, replayed: true };
  }
  async function write(action: string, input: Write, ctx: ExecutionContext,
    prepare: () => Promise<ProjectCover | null>, validate?: (store: Persistence['read']) => void): Promise<ProjectCoverWriteOutput> {
    project(input.projectRef, ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: input.projectRef, key: input.idempotencyKey };
    const fingerprint = system.fingerprint(input);
    const check = (store: Persistence['read']) => {
      project(input.projectRef, ctx, 'write', store);
      const state = read(input.projectRef, store);
      if (state.revision !== input.expectedCoverRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '作品封面已更新，请重新读取后再设置。', retryable: false, currentRevision: state.revision });
      validate?.(store);
    };
    const prior = persistence.transaction(tx => { const saved = replay(tx.operations.find(operation), fingerprint); if (!saved) check(tx); return saved; });
    if (prior) return prior;
    const cover = await prepare();
    return persistence.transaction(tx => {
      const saved = replay(tx.operations.find(operation), fingerprint);
      if (saved) return saved;
      check(tx);
      const result: ProjectCoverWriteOutput = { projectRef: input.projectRef, revision: system.newRef('cover_rev'), cover, replayed: false };
      tx.projects.saveCover({ projectRef: result.projectRef, revision: result.revision, cover }, input.expectedCoverRevision);
      tx.operations.save({ ...operation, fingerprint, result });
      return result;
    });
  }
  const imageFiles = () => files ?? invalid('当前实例未启用图片存储。');
  return {
    projectCoverRead(input: ProjectCoverReadInput, ctx: ExecutionContext): ProjectCoverState {
      project(input.projectRef, ctx, 'read');
      return read(input.projectRef);
    },
    async projectCoverImport(input: ProjectCoverImportInput, ctx: ExecutionContext) {
      if (!Value.Check(ProjectCoverImportInputSchema, input)) invalid('封面上传参数不完整。');
      return write('project_cover_import', input, ctx, async () => {
        const bytes = Buffer.from(input.dataBase64, 'base64');
        if (bytes.toString('base64') !== input.dataBase64) invalid('图片编码无效，请重新选择原图。');
        const image = await imageFiles().put(bytes, input.declaredMimeType);
        return { ...image, assetRef: system.newRef('cover'), source: input.source, createdAt: system.now(), selectedBy: ctx.clientId };
      });
    },
    async projectCoverSet(input: ProjectCoverSetInput, ctx: ExecutionContext) {
      if (!Value.Check(ProjectCoverSetInputSchema, input)) invalid('封面设置参数不完整。');
      return write('project_cover_set', input, ctx, async () => {
        if (!input.cover) return null;
        const asset = source(input, ctx)!;
        // Freeze the exact original image; later source edits never replace a chosen cover.
        const image = await imageFiles().put(await imageFiles().read(asset.sha256), asset.mimeType);
        if (image.sha256 !== asset.sha256) invalid('来源图片校验失败，请重新导入原图。');
        return { ...image, assetRef: system.newRef('cover'), source: asset.source, createdAt: system.now(), selectedBy: ctx.clientId,
          selectedFrom: { scopeRef: input.cover.scopeRef, collection: input.cover.collection, assetRef: asset.assetRef, stateRevision: input.cover.expectedSourceRevision } };
      }, store => { source(input, ctx, store); });
    },
    async projectCoverFileRead(projectRef: string, assetRef: string, ctx: ExecutionContext) {
      project(projectRef, ctx, 'read');
      const cover = read(projectRef).cover;
      if (!cover || cover.assetRef !== assetRef) return missing();
      const bytes = await imageFiles().read(cover.sha256);
      return { asset: cover, bytes };
    },
  };
}
