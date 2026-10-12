import { BusinessError, Value } from '@narrativeos/contracts/common';
import { FilmExportSubmitInputSchema, FilmExportCancelInputSchema, FilmExportReadInputSchema, type FilmExportSubmitInput,
  type FilmExportCancelInput, type FilmExportRetryInput, type FilmExportReadInput, type FilmExportReadOutput,
  type FilmExportRecord, type FilmExportSummary, type FilmSpec } from '@narrativeos/contracts/films';
import { FilmPreviewSubmitInputSchema, type FilmPreviewSubmitInput, type FilmPreviewReadOutput } from '@narrativeos/contracts/films';
import type { ProductionState, ProductionWriteOutput, SequenceRecord } from '@narrativeos/contracts/production';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { FilmRenderer } from '../../ports/film-renderer.js';
import type { ExecutionContext } from '../execution-context.js';
import type { ProductionWriter } from './production-writer.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这份成片导出记录。', retryable: false }); };
const terminal = (row: FilmExportRecord) => ['succeeded', 'failed', 'cancelled'].includes(row.status);
export function filmSummaries(state: ProductionState, fingerprint: System['fingerprint']): FilmExportSummary[] {
  return (state.filmExports ?? []).map(({ spec: _spec, sequenceFingerprint, attemptRef: _attempt, leaseUntil: _lease, clientId: _client, preview: _preview, ...row }) => {
    const sequence = state.sequences.filter(item => item.sequenceRef === row.sequenceRef).sort((a, b) => b.version - a.version)[0];
    return { ...row, needsReview: !sequence || sequence.version !== row.sequenceVersion || fingerprint(sequence) !== sequenceFingerprint };
  });
}
export function createFilms(ports: { persistence: Persistence; system: System; renderer: FilmRenderer; write: ProductionWriter;
  authorize(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write'): void;
  executableSequence(state: ProductionState, narrative: ContentSnapshot, ref: string, version: number): SequenceRecord }) {
  const { persistence, system, renderer } = ports;
  function record(state: ProductionState, ref: string) { return state.filmExports?.find(row => row.exportRef === ref) ?? missing(); }
  function add(state: ProductionState, narrative: ContentSnapshot, input: FilmExportSubmitInput, ctx: ExecutionContext, preview = false) {
    const sequence = preview ? state.sequences.filter(row => row.sequenceRef === input.sequenceRef).sort((a, b) => b.version - a.version)[0]
      : ports.executableSequence(state, narrative, input.sequenceRef, input.expectedSequenceVersion);
    if (!sequence || sequence.version !== input.expectedSequenceVersion) invalid('剪辑方案已有新版或不存在，请重新读取后组装。');
    const selected = sequence!;
    const info: NonNullable<FilmExportRecord['preview']> = { missingEntries: [], originalSources: [] };
    let atSeconds = 0;
    if (selected.entries.some(row => row.durationSeconds < 1 / input.settings.fps)) invalid('片段短于所选帧率的一帧，请调整片长。');
    const entries: FilmSpec['entries'] = selected.entries.map(row => {
      const start = atSeconds; atSeconds += row.durationSeconds;
      if (row.kind === 'black') return { kind: 'black', entryRef: row.entryRef, durationSeconds: row.durationSeconds };
      const job = state.jobs.find(job => job.jobRef === row.jobRef);
      if (!row.jobRef || !job?.output || job.status !== 'succeeded') {
        if (!preview) return invalid('请先选择每段镜头的真实成功视频素材，再导出成片。');
        const title = state.shots.find(shot => shot.shotRef === row.shotRef && shot.version === row.shotVersion)?.title ?? '未完成镜头';
        const reason = !row.jobRef ? 'unselected' : !job ? 'missing' : 'unfinished';
        info.missingEntries.push({ entryRef: row.entryRef, shotRef: row.shotRef, title, reason, atSeconds: start, durationSeconds: row.durationSeconds });
        return { kind: 'black', entryRef: row.entryRef, durationSeconds: row.durationSeconds, label: `待制作：${title}` };
      }
      if (preview) info.originalSources.push({ entryRef: row.entryRef, shotRef: row.shotRef, jobRef: job.jobRef, sha256: job.output.sha256,
        title: state.shots.find(shot => shot.shotRef === row.shotRef && shot.version === row.shotVersion)?.title ?? '镜头素材',
        sourceInSeconds: row.sourceInSeconds, durationSeconds: row.durationSeconds });
      return { kind: 'video', entryRef: row.entryRef, sha256: job.output.sha256, mimeType: job.output.mimeType, sourceInSeconds: row.sourceInSeconds, durationSeconds: row.durationSeconds };
    });
    const audioFiles: FilmSpec['audioFiles'] = [...new Set(preview ? [] : selected.postProduction?.audioOverlays.map(row => row.assetRef) ?? [])].map(ref => {
      const asset = state.referenceMedia?.find(row => row.assetRef === ref);
      if (!asset || asset.kind !== 'audio' || (asset.mimeType !== 'audio/wav' && asset.mimeType !== 'audio/mpeg')) return invalid('后期音轨缺失，请重新选择。');
      return { assetRef: ref, sha256: asset.sha256, mimeType: asset.mimeType };
    });
    const exportRef = system.newRef('film_export'), now = system.now();
    const title = preview ? `讨论预览 · ${selected.title}` : selected.title;
    (state.filmExports ??= []).push({ exportRef, sequenceRef: selected.sequenceRef, sequenceVersion: selected.version,
      sequenceFingerprint: system.fingerprint(selected), title, format: input.format ?? 'mp4', status: 'queued', progress: 0,
      stage: preview ? `预览已保存，缺 ${info.missingEntries.length} 段，等待后台组装` : '导出已保存，等待后台制作',
      ...(preview ? { preview: info } : {}),
      spec: { title, format: input.format ?? 'mp4', settings: structuredClone(input.settings), entries, audioFiles,
        ...(!preview ? { soundCues: structuredClone(selected.soundCues), ...(selected.postProduction ? { postProduction: structuredClone(selected.postProduction) } : {}) } : {}) },
      clientId: ctx.clientId, createdAt: now, updatedAt: now });
    return { ref: exportRef };
  }
  function update(scopeRef: string, exportRef: string, attemptRef: string, change: (row: FilmExportRecord) => void) {
    return persistence.transaction(tx => {
      const state = structuredClone(tx.production.read(scopeRef)); if (!state) return false;
      const row = state.filmExports?.find(row => row.exportRef === exportRef);
      if (!row || row.attemptRef !== attemptRef || row.status !== 'rendering') return false;
      change(row); row.updatedAt = system.now();
      const revision = state.revision; state.revision = system.newRef('production_rev'); tx.production.save(state, revision); return true;
    });
  }
  return {
    filmReadiness(_input: Record<string, never>, ctx: ExecutionContext) { if (!ctx.permissions.includes('read')) throw new BusinessError({ code: 'FORBIDDEN', message: '需要读取权限。', retryable: false }); return renderer.check(); },
    filmExportRead(input: FilmExportReadInput, ctx: ExecutionContext): FilmExportReadOutput {
      if (!Value.Check(FilmExportReadInputSchema, input)) invalid('成片读取参数无效。'); ports.authorize(input.scopeRef, ctx, 'read');
      const state = persistence.read.production.read(input.scopeRef);
      return { revision: state?.revision ?? 'production:empty', exports: state ? filmSummaries(state, system.fingerprint).filter(row => !input.sequenceRef || row.sequenceRef === input.sequenceRef) : [] };
    },
    filmExportSubmit(input: FilmExportSubmitInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(FilmExportSubmitInputSchema, input)) invalid('成片导出参数无效。');
      return ports.write('film_export_submit', input, ctx, (state, narrative) => add(state, narrative, input, ctx));
    },
    filmPreviewSubmit(input: FilmPreviewSubmitInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(FilmPreviewSubmitInputSchema, input)) invalid('预览组装参数无效。');
      return ports.write('film_preview_submit', input, ctx, (state, narrative) => add(state, narrative, { ...input, format: 'mp4' }, ctx, true));
    },
    filmPreviewRead(input: FilmExportReadInput, ctx: ExecutionContext): FilmPreviewReadOutput {
      if (!Value.Check(FilmExportReadInputSchema, input)) invalid('预览读取参数无效。'); ports.authorize(input.scopeRef, ctx, 'read');
      const state = persistence.read.production.read(input.scopeRef);
      return { revision: state?.revision ?? 'production:empty', previews: !state ? [] : filmSummaries(state, system.fingerprint).flatMap(row => {
        const info = state.filmExports?.find(record => record.exportRef === row.exportRef)?.preview;
        return info && (!input.sequenceRef || row.sequenceRef === input.sequenceRef) ? [{ ...row, ...info }] : [];
      }) };
    },
    filmExportCancel(input: FilmExportCancelInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(FilmExportCancelInputSchema, input)) invalid('成片取消参数无效。');
      return ports.write('film_export_cancel', input, ctx, state => {
        const row = record(state, input.exportRef); if (terminal(row)) invalid('这次导出已结束。');
        if (row.status === 'queued') { row.status = 'cancelled'; row.stage = '已取消，尚未开始制作'; }
        else { row.cancelRequested = true; row.stage = '正在停止这次导出'; }
        row.updatedAt = system.now(); return { ref: row.exportRef };
      });
    },
    filmExportRetry(input: FilmExportRetryInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(FilmExportCancelInputSchema, input)) invalid('成片重试参数无效。');
      return ports.write('film_export_retry', input, ctx, (state, narrative) => {
        const previous = record(state, input.exportRef); if (!['failed', 'cancelled'].includes(previous.status)) invalid('只有失败或取消的导出可以重试。');
        return add(state, narrative, { ...input, sequenceRef: previous.sequenceRef, expectedSequenceVersion: previous.sequenceVersion, settings: previous.spec.settings, format: previous.spec.format ?? 'mp4' }, ctx, !!previous.preview);
      });
    },
    pendingExports() {
      return persistence.read.projects.listScopes({ allowedProjectRefs: null }).flatMap(({ scope }) => (persistence.read.production.read(scope.scopeRef)?.filmExports ?? [])
        .filter(row => !terminal(row) && (row.status === 'queued' || !row.leaseUntil || row.leaseUntil <= system.now()))
        .map(row => ({ scopeRef: scope.scopeRef, exportRef: row.exportRef, createdAt: row.createdAt }))).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async advanceExport(scopeRef: string, exportRef: string) {
      const claimed = persistence.transaction(tx => {
        const state = structuredClone(tx.production.read(scopeRef)); if (!state) return undefined;
        const row = state.filmExports?.find(row => row.exportRef === exportRef); if (!row || terminal(row)) return undefined;
        const now = system.now();
        if (tx.projects.listScopes({ allowedProjectRefs: null }).some(({ scope }) => (tx.production.read(scope.scopeRef)?.filmExports ?? []).some(item => item.status === 'rendering' && item.leaseUntil && item.leaseUntil > now))) return undefined;
        row.status = 'rendering'; row.attemptRef = system.newRef('render_attempt'); row.leaseUntil = new Date(Date.parse(now) + 90_000).toISOString(); row.updatedAt = now; row.stage = '正在核对素材并制作';
        const revision = state.revision; state.revision = system.newRef('production_rev'); tx.production.save(state, revision); return structuredClone(row);
      });
      if (!claimed) return;
      const attempt = claimed.attemptRef!, fingerprint = system.fingerprint(claimed.spec);
      const isCancelled = () => persistence.read.production.read(scopeRef)?.filmExports?.find(row => row.exportRef === exportRef)?.cancelRequested === true;
      let lastUpdate = -Infinity;
      try {
        if (isCancelled()) throw { cancelled: true };
        const ready = await renderer.check(); if (!ready.ready) throw { code: 'renderer_unavailable', message: ready.message };
        const artifact = await renderer.lookup(exportRef, fingerprint) ?? await renderer.render({ exportRef, fingerprint, spec: claimed.spec, isCancelled,
          onProgress(progress, stage) { const now = Date.parse(system.now()); if (now - lastUpdate < 3000) return; lastUpdate = now;
            update(scopeRef, exportRef, attempt, row => { row.progress = Math.max(row.progress, Math.min(0.99, progress)); row.stage = stage; row.leaseUntil = new Date(Date.parse(system.now()) + 90_000).toISOString(); }); } });
        update(scopeRef, exportRef, attempt, row => { if (row.cancelRequested) { row.status = 'cancelled'; row.stage = '已取消'; } else { row.status = 'succeeded'; row.progress = 1; row.artifact = artifact; row.stage = row.preview ? `讨论预览已组装，缺 ${row.preview.missingEntries.length} 段` : artifact.mimeType === 'application/zip' ? '剪辑工程已导出' : '成片已导出'; } delete row.leaseUntil; });
      } catch (error) {
        const detail = error as { cancelled?: boolean; resumable?: boolean; code?: string; message?: string };
        update(scopeRef, exportRef, attempt, row => {
          if (row.cancelRequested || detail.cancelled) { row.status = 'cancelled'; row.stage = '已取消'; }
          else if (detail.resumable) { row.status = 'queued'; row.stage = '导出已保存，服务重启后继续'; }
          else { row.status = 'failed'; row.errorCode = detail.code ?? 'render_failed'; row.stage = detail.message ?? '导出未完成，请核对素材与渲染环境后重试'; }
          delete row.leaseUntil;
        });
      }
    },
    stopExports() { renderer.shutdown(); },
    async filmFileInfo(scopeRef: string, exportRef: string, ctx: ExecutionContext) {
      ports.authorize(scopeRef, ctx, 'read'); const state = persistence.read.production.read(scopeRef) ?? missing(), row = record(state, exportRef);
      if (row.status !== 'succeeded' || !row.artifact) invalid('这次导出还没有可读取的成片。');
      if (await renderer.fileSize(row.artifact!.sha256) !== row.artifact!.sizeBytes) invalid('成片文件大小发生变化，请重新导出。');
      return { ...row.artifact!, title: row.title };
    },
    async filmFileRead(scopeRef: string, exportRef: string, ctx: ExecutionContext, range?: { start: number; end: number }) {
      ports.authorize(scopeRef, ctx, 'read'); const state = persistence.read.production.read(scopeRef) ?? missing(), row = record(state, exportRef);
      if (row.status !== 'succeeded' || !row.artifact) invalid('这次导出还没有可读取的成片。');
      if (range && (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end < range.start || range.end >= row.artifact!.sizeBytes)) invalid('成片读取范围无效。');
      const file = await renderer.file(row.artifact!.sha256, range);
      if (file.sizeBytes !== row.artifact!.sizeBytes) invalid('成片文件大小发生变化，请重新导出。');
      return { ...file, mimeType: row.artifact!.mimeType, title: row.title };
    },
  };
}
