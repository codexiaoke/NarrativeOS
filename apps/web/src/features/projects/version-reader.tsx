import { useEffect, useState, type ReactNode } from 'react';
import { VersionsListOutputSchema, VersionsCompareOutputSchema, type VersionsListOutput, type VersionsCompareOutput } from '@narrativeos/contracts/versions';
import type { EntityRecord, ClaimRecord } from '@narrativeos/contracts/changes';
import { api } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
export function VersionReader({ scopeRef, revision, renderEntity, renderClaim }: {
  scopeRef: string; revision: string;
  renderEntity(entity: EntityRecord, revision: string, stale: boolean): ReactNode;
  renderClaim(claim: ClaimRecord, revision: string, stale: boolean): ReactNode;
}) {
  const [history, setHistory] = useState<VersionsListOutput>();
  const [selected, setSelected] = useState(''); const [compared, setCompared] = useState<VersionsCompareOutput>();
  const [cursor, setCursor] = useState<string>(); const [diffCursor, setDiffCursor] = useState<string>();
  const [historyError, setHistoryError] = useState(''); const [compareError, setCompareError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false); const [compareLoading, setCompareLoading] = useState(false); const [retry, setRetry] = useState(0);
  const loading = historyLoading || compareLoading; const error = historyError || compareError;
  useEffect(() => {
    const controller = new AbortController(); setHistoryLoading(true); setHistoryError('');
    void api('/api/versions/list', { scopeRef, revision, ...(cursor ? { before: cursor } : {}) }, VersionsListOutputSchema, controller.signal)
      .then(data => { if (!controller.signal.aborted) setHistory(prior => cursor && prior ? { ...data, versions: [...new Map([...prior.versions, ...data.versions].map(v => [v.revision, v])).values()] } : data); })
      .catch(e => { if (!controller.signal.aborted) setHistoryError(e instanceof Error ? e.message : '读取历史失败，请重试。'); })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => { controller.abort(); };
  }, [scopeRef, revision, cursor, retry]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController(); setCompareLoading(true); setCompareError('');
    void api('/api/versions/compare', { scopeRef, fromRevision: selected, toRevision: revision, ...(diffCursor ? { after: diffCursor } : {}) }, VersionsCompareOutputSchema, controller.signal)
      .then(data => { if (!controller.signal.aborted) setCompared(prior => diffCursor && prior ? { ...data, differences: [...new Map([...prior.differences, ...data.differences].map(d => [d.cursor, d])).values()] } : data); })
      .catch(e => { if (!controller.signal.aborted) setCompareError(e instanceof Error ? e.message : '比较失败，请重试。'); })
      .finally(() => { if (!controller.signal.aborted) setCompareLoading(false); });
    return () => { controller.abort(); };
  }, [scopeRef, revision, selected, diffCursor, retry]);
  return <div className="version-reader mt-4 space-y-4">
    <p className="text-sm text-muted-foreground">选择一次保存，与本页读取的版本比较。恢复旧稿可在 AI 客户端中提出，恢复会新增记录，保留历史。</p>
    {error && <p role="alert">{error} <Button variant="outline" onClick={() => setRetry(n => n + 1)}>重试读取历史</Button></p>}
    {history && <div className="space-y-2"><p className="text-sm">选择保存版本</p>
      <div className="version-pick-list" role="group" aria-label="比较哪个保存版本">
        {history.versions.filter(v => v.revision !== revision).map(v => <button type="button" key={v.revision} className="version-pick-button" aria-pressed={selected === v.revision}
          aria-label={`${new Date(v.createdAt).toLocaleString('zh-CN')} · ${v.restoredFrom ? '恢复 · ' : ''}${v.summary}`}
          onClick={() => { setCompared(undefined); setDiffCursor(undefined); setSelected(v.revision); }}>
          <span className="version-pick-date">{new Date(v.createdAt).toLocaleString('zh-CN')}</span>
          <span className="version-pick-summary">{v.restoredFrom ? '恢复 · ' : ''}{v.summary}</span>
        </button>)}
        {history.versions.every(v => v.revision === revision) && <p className="text-sm text-muted-foreground">暂无更早的保存版本。</p>}
      </div>
    </div>}
    {history?.nextCursor && <Button variant="outline" disabled={loading} onClick={() => setCursor(history.nextCursor!)}>加载更早的保存记录</Button>}
    {loading && <p role="status">正在读取版本…</p>}
    {compared && <>
      <p className="text-sm">共 {compared.total} 项记录有变化（包括来源和检查记录）；已展示 {compared.differences.length} 项。</p>
      {!compared.total && <p>两个版本没有差异。</p>}
      {compared.differences.map(d => <section className="version-diff space-y-3" key={d.cursor} aria-label="版本变化">
        <p className="font-medium">{({ added: '新增', removed: '移除', modified: '修改' })[d.change]} · {d.kind === 'entity' ? '创作记录' : '事实与关联'}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-2"><h3 className="text-sm font-medium">所选历史版本</h3>{d.before ? d.kind === 'entity' ? renderEntity(d.before, compared.fromRevision, compared.fromReviewRefs.includes(d.ref)) : renderClaim(d.before, compared.fromRevision, compared.fromReviewRefs.includes(d.ref)) : <p className="text-sm text-muted-foreground">当时没有这项记录。</p>}</div>
          <div className="min-w-0 space-y-2"><h3 className="text-sm font-medium">本页版本</h3>{d.after ? d.kind === 'entity' ? renderEntity(d.after, compared.toRevision, compared.toReviewRefs.includes(d.ref)) : renderClaim(d.after, compared.toRevision, compared.toReviewRefs.includes(d.ref)) : <p className="text-sm text-muted-foreground">此版本已无这项记录；历史仍保留。</p>}</div>
        </div>
      </section>)}
      {compared.nextCursor && <Button variant="outline" disabled={loading} onClick={() => setDiffCursor(compared.nextCursor!)}>继续加载差异</Button>}
    </>}
  </div>;
}
