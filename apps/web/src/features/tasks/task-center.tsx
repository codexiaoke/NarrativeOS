import { ReconcileVideoJob } from '@/components/media/reconcile-video-job';
import { ContentFilter } from '@/components/ui/content-filter';
import { Icon } from '@/components/ui/icon';
import { CloseVideoJob } from '@/components/media/close-video-job';
import { OutputArtifacts } from '@/components/media/output-artifacts';
import { useEffect, useState } from 'react';
import { TaskReadOutputSchema, type TaskReadOutput, type TaskReadInput, type Task } from '@narrativeos/contracts/tasks';
import type { FilmExportCancelInput } from '@narrativeos/contracts/films';
import { GenerationServerCatalogSchema, type GenerationServerCatalog } from '@narrativeos/contracts/configuration';
import { ProjectListOutputSchema, type Project } from '@narrativeos/contracts/projects';
import { ProductionWriteOutputSchema, type VideoJobCancelInput, type VideoJobRetryInput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api-client';
import { durationText } from '../projects/job-timing';
import { TaskDetails } from './task-details';
import { FilmTaskCard } from './film-task-card';
const labels = { queued: '本地等待', submitting: '检查、上传与提交', running: '云端等待与生成', reconciling: '核对任务', collecting: '保存视频', succeeded: '已生成', failed: '失败', cancelled: '已取消' };
const groups: Record<string, TaskReadInput['statuses']> = { active: ['queued', 'submitting', 'running', 'reconciling', 'collecting', 'rendering'], completed: ['succeeded', 'failed', 'cancelled'], succeeded: ['succeeded'], failed: ['failed'], cancelled: ['cancelled'] };
type Pending = { family: 'video' | 'film'; action: 'cancel' | 'retry'; input: VideoJobCancelInput | VideoJobRetryInput | FilmExportCancelInput };
const message = (error: unknown) => error instanceof Error ? error.message : '任务中心暂时无法读取。';
export function TaskCenter() {
  const [data, setData] = useState<TaskReadOutput>(); const [servers, setServers] = useState<GenerationServerCatalog>();
  const [projects, setProjects] = useState<Project[]>([]); const [projectCursor, setProjectCursor] = useState<string | null>(null);
  const [projectRef, setProjectRef] = useState(''); const [serverFilter, setServerFilter] = useState(''); const [group, setGroup] = useState('all'); const [query, setQuery] = useState(''); const [search, setSearch] = useState('');
  const [serverRef, setServerRef] = useState(''); const [refresh, setRefresh] = useState(0); const [paged, setPaged] = useState(false);
  const [kind, setKind] = useState('all');
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(false); const [error, setError] = useState(''); const [pending, setPending] = useState<Pending>();
  const filters = (): TaskReadInput => ({ ...(projectRef ? { projectRef } : {}), ...(serverFilter ? { serverRef: serverFilter } : {}), ...(kind === 'all' ? {} : { kinds: [kind as 'video' | 'film'] }), ...(groups[group] ? { statuses: groups[group] } : {}), ...(search ? { query: search } : {}) });
  const selectedServer = servers?.servers.find(row => row.enabled && row.serverRef === (serverRef || servers.defaultServerRef)); const locked = busy || !!pending;
  useEffect(() => { const request = new AbortController(); void api('/api/projects/list', {}, ProjectListOutputSchema, request.signal).then(result => { if (!request.signal.aborted) { setProjects(result.projects); setProjectCursor(result.nextCursor); } }).catch(error => { if (!request.signal.aborted) setError(message(error)); }); return () => request.abort(); }, []);
  useEffect(() => {
    const request = new AbortController(); setLoading(true);
    void Promise.all([api('/api/tasks/read', filters(), TaskReadOutputSchema, request.signal), api('/api/production/servers/read', {}, GenerationServerCatalogSchema, request.signal)])
      .then(([tasks, catalog]) => { if (!request.signal.aborted) { setData(tasks); setServers(catalog); } }).catch(error => { if (!request.signal.aborted) setError(message(error)); }).finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [projectRef, serverFilter, group, kind, search, refresh]);
  useEffect(() => { if (!data?.active || paged || locked) return; const timer = setInterval(() => setRefresh(value => value + 1), 5000); return () => clearInterval(timer); }, [data?.active, paged, locked]);
  function reload() { setPaged(false); setError(''); setRefresh(value => value + 1); }
  async function more() {
    if (!data?.nextCursor || locked) return; setBusy(true); setError(''); setPaged(true);
    try { const page = await api('/api/tasks/read', { ...filters(), catalogVersion: data.catalogVersion, after: data.nextCursor }, TaskReadOutputSchema); setData({ ...page, tasks: [...data.tasks, ...page.tasks] }); }
    catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function moreProjects() { if (!projectCursor || locked) return; setBusy(true); try { const page = await api('/api/projects/list', { after: projectCursor }, ProjectListOutputSchema); setProjects(rows => [...rows, ...page.projects]); setProjectCursor(page.nextCursor); } catch (error) { setError(message(error)); } finally { setBusy(false); } }
  async function action(task: Task, action: 'cancel' | 'retry') {
    if (locked || (task.kind === 'video' && action === 'retry' && task.job.provider !== 'autodl' && !selectedServer)) return;
    const base = { scopeRef: task.scopeRef, expectedProductionRevision: task.productionRevision, idempotencyKey: crypto.randomUUID() };
    await write({ family: task.kind, action, input: task.kind === 'film' ? { ...base, exportRef: task.taskRef } : { ...base, jobRef: task.taskRef, ...(action === 'retry' && task.job.provider !== 'autodl' ? { serverRef: selectedServer!.serverRef } : {}) } });
  }
  async function write(operation: Pending) {
    const request = pending ?? operation; setPending(request); setBusy(true); setError('');
    try { await api(request.family === 'film' ? `/api/films/${request.action}` : `/api/production/job/${request.action}`, request.input, ProductionWriteOutputSchema); setPending(undefined); setPaged(false); setRefresh(value => value + 1); }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) { setPending(undefined); if (error.code === 'REVISION_CONFLICT') { setPaged(false); setRefresh(value => value + 1); } } setError(message(error)); }
    finally { setBusy(false); }
  }
  return <section aria-label="统一任务中心" className="task-workspace view-enter space-y-5"><div className="view-heading"><div><h1>任务</h1><p className="view-description">生成与导出的进度、结果，都在这里。</p></div><Button variant="outline" disabled={locked} onClick={reload}>刷新任务</Button></div>
    <ContentFilter label="任务状态分类" value={group} onChange={value => { setPaged(false); setData(undefined); setGroup(value); }} options={[{ value: 'all', label: '全部任务' }, { value: 'active', label: '处理中' }, { value: 'succeeded', label: '已完成' }, { value: 'failed', label: '失败' }, { value: 'cancelled', label: '已取消' }]} />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{pending && !busy && <div className="space-y-2"><p className="text-sm">上次操作的结果尚未确认，重试会核对同一次请求。</p><Button size="sm" onClick={() => void write(pending)}>核对并重试</Button></div>}
    <form className="task-filters" onSubmit={event => { event.preventDefault(); setPaged(false); if (search !== query.trim()) setData(undefined); setSearch(query.trim()); setError(''); }}>
      <select aria-label="任务作品" className="rounded-md border bg-background p-2 text-sm" value={projectRef} disabled={locked} onChange={event => { setPaged(false); setData(undefined); setProjectRef(event.target.value); }}><option value="">全部作品</option>{projects.map(row => <option key={row.projectRef} value={row.projectRef}>{row.name}</option>)}</select>
      <select aria-label="任务类型" className="rounded-md border bg-background p-2 text-sm" value={kind} disabled={locked} onChange={event => { setPaged(false); setData(undefined); setKind(event.target.value); }}><option value="all">全部任务</option><option value="video">视频生成</option><option value="film">成片与剪辑工程</option></select>

      <select aria-label="任务服务器筛选" className="rounded-md border bg-background p-2 text-sm" value={serverFilter} disabled={locked} onChange={event => { setPaged(false); setData(undefined); setServerFilter(event.target.value); }}><option value="">全部服务器</option>{servers?.servers.map(row => <option key={row.serverRef} value={row.serverRef}>{row.name}</option>)}</select>
      <Input aria-label="任务文字检索" maxLength={200} placeholder="作品、镜头、批次或服务器名称" value={query} disabled={locked} onChange={event => setQuery(event.target.value)} /><Button type="submit" disabled={locked}>检索任务</Button>
    </form>{projectCursor && <Button size="sm" variant="outline" disabled={locked} onClick={() => void moreProjects()}>加载更多作品筛选</Button>}
    <details className="task-retry-settings"><summary>重试服务器设置</summary><label className="block text-sm">重新提交的目标服务器<select aria-label="任务重试服务器" className="mt-1 w-full rounded-md border bg-background p-2" value={serverRef} disabled={locked} onChange={event => setServerRef(event.target.value)}><option value="">{servers?.defaultServerRef ? `默认：${servers.servers.find(row => row.serverRef === servers.defaultServerRef)?.name}` : '请选择服务器'}</option>{servers?.servers.map(row => <option key={row.serverRef} value={row.serverRef} disabled={!row.enabled}>{row.name}{row.enabled ? '' : ' · 已停用'}</option>)}</select></label></details>
    {loading && <p role="status" className="text-sm">正在读取进度…</p>}
    {data && <><div className="task-list-caption"><span>当前筛选 {data.total} 项 · 已加载 {data.tasks.length} 项</span><span>更新于 {new Date(data.observedAt).toLocaleTimeString()}{paged ? ' · 翻页时暂停刷新' : data.active ? ' · 自动更新中' : ''}</span></div>
      <div className="task-list">{data.tasks.map(task => task.kind === 'film' ? <FilmTaskCard key={task.taskRef} task={task} locked={locked} onAction={value => void action(task, value)} /> : <article key={task.taskRef} className="task-row"><header className="task-row-header"><span className="task-row-icon"><Icon name="production" /></span><div className="task-row-title"><h2>{task.title}</h2><p>{task.projectName} · {task.job.serverName ?? '原算力服务器'}{task.batchName ? ` · ${task.batchName}` : ''}</p></div><span className="state-badge" data-state={task.job.status}>{task.job.localClosure ? '已结束本地跟踪' : labels[task.job.status]}{task.adopted ? ' · 已采用' : ''}</span><span className="task-row-duration">{durationText(task.timing.totalMs)}</span><a className="task-open" href={`/?page=production&project=${encodeURIComponent(task.projectRef)}&branch=${encodeURIComponent(task.branchRef)}&job=${encodeURIComponent(task.job.jobRef)}`}>查看 <Icon name="arrow" /></a></header>
        <TaskDetails label={`任务详情与操作${task.needsReview ? ' · 对应方案需要复核' : ''}`}><div className="task-row-body"><div className="space-y-3"><p className="detail-muted">{task.job.stage}</p><p className="detail-muted">累计 {durationText(task.timing.totalMs)}{task.timing.stages.map(row => ` · ${row.label} ${durationText(row.milliseconds)}`).join('')}{task.timing.partial ? ' · 历史阶段记录不完整' : ''}</p>{task.job.localClosure && <p className="detail-muted">结束原因：{task.job.localClosure.reason}；云端取消未确认。</p>}{task.job.provider === 'autodl' && task.job.status === 'reconciling' && !task.job.providerPromptId && <ReconcileVideoJob scopeRef={task.scopeRef} jobRef={task.taskRef} disabled={locked} onChanged={reload} />}<OutputArtifacts job={task.job} scopeRef={task.scopeRef} />{task.needsReview && <p className="text-xs text-amber-300">对应方案已有变化或缺少有效依据，不能直接重新提交。</p>}<div className="flex flex-wrap gap-2">{task.canCancel && <Button size="sm" variant="outline" disabled={locked} onClick={() => void action(task, 'cancel')}>取消任务</Button>}{task.canClose && <CloseVideoJob scopeRef={task.scopeRef} jobRef={task.taskRef} disabled={locked} onChanged={reload} />}{task.canRetry && <Button size="sm" variant="outline" disabled={locked || (task.job.provider !== 'autodl' && !selectedServer)} onClick={() => void action(task, 'retry')}>重新提交</Button>}</div></div>{task.job.output && <video controls preload="none" aria-label={`${task.title}任务预览`} src={`/api/production/video/${encodeURIComponent(task.taskRef)}?scopeRef=${encodeURIComponent(task.scopeRef)}`} />}</div></TaskDetails>
      </article>)}</div>{!data.total && <p className="text-sm text-muted-foreground">没有匹配的任务。</p>}{data.nextCursor && <Button size="sm" variant="outline" disabled={locked || loading} onClick={() => void more()}>加载更多任务</Button>}</>}
  </section>;
}
