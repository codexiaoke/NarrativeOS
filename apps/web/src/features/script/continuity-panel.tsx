import { useEffect, useState } from 'react';
import { ContinuityReportOutputSchema, ContinuityPairCheckOutputSchema, type ContinuityReportOutput, type ContinuityPair } from '@narrativeos/contracts/continuity';
import { ScriptOutlineOutputSchema, type ScriptOutlineOutput } from '@narrativeos/contracts/script';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api-client';
const labels: Record<ContinuityPair['verdict'], string> = { locally_compatible: '本地规则已检查', compatible: '相容', perspective_difference: '认知或视角不同', temporal_difference: '发生时间不同', conflict: '存在冲突', needs_review: '需要复核', unavailable: '检查未完成', unchecked: '尚未检查', stale: '来源已变化' };
const statuses = { draft: '草稿', proposed: '待确认', adopted: '已采用', rejected: '已否决' };
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取报告。';
export function ContinuityPanel({ scopeRef, revision, onRead, onChanged }: { scopeRef: string; revision: string; onRead(ref: string, revision: string): void; onChanged(): void }) {
  const [opened, setOpened] = useState(false); const [episode, setEpisode] = useState('all');
  const [report, setReport] = useState<ContinuityReportOutput>(); const [outline, setOutline] = useState<ScriptOutlineOutput>();
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!opened) return;
    const request = new AbortController(); setBusy(true); setError(''); setReport(undefined);
    void Promise.all([
      api('/api/script/continuity/read', { scopeRef, revision, ...(episode === 'all' ? {} : { episodeRefs: [episode] }) }, ContinuityReportOutputSchema, request.signal),
      api('/api/script/outline', { scopeRef, revision }, ScriptOutlineOutputSchema, request.signal),
    ]).then(([data, directory]) => { if (!request.signal.aborted) { setReport(data); setOutline(directory); } })
      .catch(error => { if (!request.signal.aborted) setError(message(error)); }).finally(() => { if (!request.signal.aborted) setBusy(false); });
    return () => request.abort();
  }, [scopeRef, revision, episode, opened, refresh]);
  async function more(kind: 'pairs' | 'episodes') {
    if (!report || !outline || busy) return;
    setBusy(true); setError('');
    try {
      if (kind === 'pairs' && report.nextCursor) {
        const next = await api('/api/script/continuity/read', { scopeRef, revision: report.revision, after: report.nextCursor, ...(episode === 'all' ? {} : { episodeRefs: [episode] }) }, ContinuityReportOutputSchema);
        setReport({ ...next, pairs: [...report.pairs, ...next.pairs] });
      } else if (kind === 'episodes' && outline.nextCursor) {
        const next = await api('/api/script/outline', { scopeRef, revision: outline.revision, after: outline.nextCursor }, ScriptOutlineOutputSchema);
        setOutline({ ...next, episodes: [...outline.episodes, ...next.episodes] });
      }
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function check(pair: ContinuityPair) {
    if (!report || busy) return;
    setBusy(true); setError('');
    try {
      const result = await api('/api/script/continuity/check', { scopeRef, expectedRevision: report.revision, firstClaimRef: pair.first.claimRef, secondClaimRef: pair.second.claimRef }, ContinuityPairCheckOutputSchema);
      setReport({ ...report, pairs: report.pairs.map(row => row.first.claimRef === pair.first.claimRef && row.second.claimRef === pair.second.claimRef ? result.pair : row) });
    } catch (error) { setError(message(error)); if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') onChanged(); } finally { setBusy(false); }
  }
  const names = new Map(report?.references.map(row => [row.entityRef, row.title]));
  for (const row of outline?.episodes ?? []) names.set(row.episodeRef, `第${row.number}集 · ${row.title}`);
  return <details className="reader-disclosure" onToggle={event => setOpened(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">跨集连续性与覆盖报告</summary>
    <div className="mt-4 space-y-4">
      <p className="text-sm text-muted-foreground">检查已关联的设定。没有关联断言的正文需要另行审读；场次播放顺序不代表故事发生时间。</p>
      <div className="flex flex-wrap gap-2"><label className="text-sm">报告范围 <select aria-label="连续性报告范围" className="rounded-md border bg-background p-2" value={episode} disabled={busy} onChange={event => setEpisode(event.target.value)}><option value="all">全作品已关联设定</option>{outline?.episodes.map(row => <option key={row.episodeRef} value={row.episodeRef}>第{row.number}集 · {row.title}</option>)}</select></label><Button variant="outline" size="sm" disabled={busy} onClick={() => setRefresh(value => value + 1)}>重新读取报告</Button>
        {outline?.nextCursor && <Button variant="outline" size="sm" disabled={busy} onClick={() => void more('episodes')}>加载更多分集</Button>}</div>
      {busy && <p role="status" className="text-sm">正在读取或检查…</p>}{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {report && <>
        <p className="text-sm">{report.coverage.scenes}场中，{report.coverage.scenesWithAssertions}场关联了断言，{report.coverage.scenesWithoutAssertions}场尚未覆盖。共{report.coverage.manualAssertions}条设定，{report.coverage.adoptedAssertions}条已采用，{report.coverage.pendingAssertions}条待确认，{report.coverage.staleAssertions}条来源需复核。</p>
        {report.pairsTruncated && <p className="status-warning">相关设定超过10000对，请按集或关联对象缩小检查范围。</p>}
        <p className="text-xs text-muted-foreground">已读取{report.pairs.length} / {report.pairCount}对相关设定。结构引用不计为正文事实覆盖。</p>
        {!report.pairCount && <p className="text-sm">当前没有可成对比较的显式设定，不能据此判断全剧连续性已通过。</p>}
        <ul className="space-y-3">{report.pairs.map(pair => <li key={`${pair.first.claimRef}:${pair.second.claimRef}`} className="space-y-3 rounded-md border p-3">
          <p className={`text-sm font-medium${['conflict', 'stale', 'needs_review'].includes(pair.verdict) ? ' text-amber-300' : ''}`}>{labels[pair.verdict]} · {pair.method === 'jev' ? 'Jev 判断' : pair.method === 'local' ? '确定性规则' : '待核对'}</p>
          {[pair.first, pair.second].map(row => <div key={row.claimRef} className="text-sm"><p className="whitespace-pre-wrap">{row.claim.text}</p><p className="mt-1 text-xs text-muted-foreground">{statuses[row.claim.status]} · {row.episodeRefs.length ? row.episodeRefs.map(ref => names.get(ref) ?? '关联分集').join('、') : '未注明分集'}{row.claim.narrativeScope.timeLabel && ` · ${row.claim.narrativeScope.timeLabel}`}</p>
            <button className="mt-1 underline" onClick={() => onRead(row.claim.narrativeScope.sceneRef ?? row.claim.subjectRef, report.revision)}>查看{row.claim.narrativeScope.sceneRef ? '所属场次' : names.get(row.claim.subjectRef) ?? '关联对象'}</button></div>)}
          <p className="text-sm text-muted-foreground">{pair.message}</p>
          {pair.method !== 'local' && pair.verdict !== 'stale' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void check(pair)}>{pair.verdict === 'unchecked' ? '检查这对设定' : '重新检查这对设定'}</Button>}
        </li>)}</ul>
        {report.nextCursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => void more('pairs')}>继续加载相关设定</Button>}
      </>}
    </div>
  </details>;
}
