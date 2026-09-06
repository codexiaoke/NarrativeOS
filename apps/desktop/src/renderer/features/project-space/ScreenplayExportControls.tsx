import { useState } from 'react';
import type {
  ScreenplayExportInput,
  ScreenplayWorkspaceBridge,
  SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import css from './ScreenplayWorkspace.module.css';

export function ScreenplayExportControls({
  context,
  bridge,
}: {
  readonly context: SeriesCreativeDocumentContext;
  readonly bridge: ScreenplayWorkspaceBridge;
}) {
  const [scope, setScope] = useState('all');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (context.screenplays.length === 0) return null;
  const exportDocument = async (format: ScreenplayExportInput['format']) => {
    if (busy) return;
    const documents = context.screenplays.filter(
      (item) => scope === 'all' || String(item.current.content.episodeNumber) === scope,
    );
    if (!documents.length) {
      setError('所选分集已变化，请重新选择。');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const result = await bridge.exportDocument({
        projectId: context.project.projectId,
        format,
        episodes: documents.map((item) => ({
          episodeNumber: item.current.content.episodeNumber,
          versionId: item.current.versionId,
        })),
      });
      if (result.status === 'saved')
        setNotice(`已导出 ${result.episodeCount} 集：${result.filePath}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '导出失败，请重试。');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={css.exportControls} aria-label="导出当前剧本">
      <div className={css.exportBar}>
        <span>导出当前稿</span>
        <select
          aria-label="导出范围"
          value={scope}
          disabled={busy}
          onChange={(event) => setScope(event.target.value)}
        >
          <option value="all">全部已保存 · {context.screenplays.length} 集</option>
          {context.screenplays.map((item) => (
            <option key={item.documentId} value={item.current.content.episodeNumber}>
              第 {item.current.content.episodeNumber} 集 · v{item.current.versionNumber}
            </option>
          ))}
        </select>
        <div className={css.exportActions}>
          <button type="button" disabled={busy} onClick={() => void exportDocument('docx')}>
            导出 Word
          </button>
          <button type="button" disabled={busy} onClick={() => void exportDocument('pdf')}>
            导出 PDF
          </button>
        </div>
      </div>
      {busy && <small role="status">正在准备文档，完成后会打开保存窗口…</small>}
      {notice && (
        <p className={css.muted} role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
