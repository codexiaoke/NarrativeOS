import { Icon } from '@/components/ui/icon';
import { AssetAdoptionBadge } from '@/components/media/asset-adoption-badge';
import { ProductionEpisodeCards, ProductionShotDirectory, ProductionPlanCards, VideoCandidateCards, videoStatusNames as statusName } from './production-browser';
import { productionEpisodes, readProductionStructure, selectedProductionEpisode } from './production-episodes';
import { ContentReadOutputSchema, type EntityRecord } from '@narrativeos/contracts/changes';
import { OutputArtifacts } from '@/components/media/output-artifacts';
import { useCallback, useEffect, useState } from 'react';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema, type ProductionReadOutput, type VideoJobSubmitInput, type VideoJobRetryInput, type VideoJobCancelInput, type VideoFeedbackSaveInput, type VideoAdoptInput, type ReferenceMediaImportInput } from '@narrativeos/contracts/production';
import { GenerationServerCatalogSchema, type GenerationServerCatalog } from '@narrativeos/contracts/configuration';
import { api, ApiError } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
import { ContentFilter } from '@/components/ui/content-filter';
import { SequenceWorkbench } from '../sequences/sequence-workbench';
import { VideoCompare } from './video-compare';
import { WorkflowPanel } from './workflow-panel';
import { BatchPanel } from './batch-panel';
import { jobTiming, durationText } from './job-timing';
import { PlanPacing } from './plan-pacing';
import { VideoInspection } from './video-inspection';
import { VideoRevisions } from './video-revisions';
import { ReferenceProvenance } from './reference-provenance';
import { PlanReferences } from './plan-references';
import { VideoReviewPlayer } from './video-review-player';
import { ContinuationWorkbench } from './continuation-workbench';
import { feedbackDimensions } from './video-feedback-labels';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
type JobOperation = { path: string; input: VideoJobSubmitInput | VideoJobRetryInput | VideoJobCancelInput };
type Operation = ({ kind: 'job' } & JobOperation) | { kind: 'feedback'; input: VideoFeedbackSaveInput } | { kind: 'adopt'; input: VideoAdoptInput } | { kind: 'reference'; input: ReferenceMediaImportInput };

const latest = <T extends { version: number }>(rows: readonly T[]) => rows.reduce<T | undefined>((a, b) => !a || b.version > a.version ? b : a, undefined);
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
function fileBase64(file: File) { return new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result.slice(reader.result.indexOf(',') + 1)) : reject(new Error('无法读取参考素材。'));
  reader.onerror = () => reject(new Error('无法读取参考素材。'));
  reader.readAsDataURL(file);
}); }
export function ProductionPanel({ scopeRef, mode = 'production', initialJobRef }: { scopeRef: string; mode?: 'production' | 'sequences'; initialJobRef?: string | undefined }) {
  const [data, setData] = useState<ProductionReadOutput>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const recovery = useWriteRecovery<Operation>(`production:${scopeRef}`);
  const busy = preparing || recovery.busy;
  const [servers, setServers] = useState<GenerationServerCatalog>(); const [serverRef, setServerRef] = useState('');
  const [batchLocked, setBatchLocked] = useState(false);
  const [sequenceLocked, setSequenceLocked] = useState(false);
  const [continuationLocks, setContinuationLocks] = useState<string[]>([]);
  const setContinuationLock = useCallback((key: string, value: boolean) => setContinuationLocks(rows => value ? rows.includes(key) ? rows : [...rows, key] : rows.includes(key) ? rows.filter(row => row !== key) : rows), []);
  const locked = busy || !!recovery.pending || batchLocked || sequenceLocked || continuationLocks.length > 0;
  const selectedServer = servers?.servers.find(row => row.enabled && row.serverRef === (serverRef || servers.defaultServerRef));
  const [referenceFile, setReferenceFile] = useState<File>();
  const [referenceLabel, setReferenceLabel] = useState('');
  const [feedbackChoice, setFeedbackChoice] = useState<{ jobRef: string; dimension: keyof typeof feedbackDimensions; at: string; description: string }>();
  const [adoptionChoice, setAdoptionChoice] = useState<{ jobRef: string; note: string }>();
  const [viewMode, setViewMode] = useState('candidates');
  const [shotRef, setShotRef] = useState('');
  const [episodeKey, setEpisodeKey] = useState('');
  const [episodeShotRefs, setEpisodeShotRefs] = useState<Record<string, string>>({});
  const [structure, setStructure] = useState<{ revision: string; entities: EntityRecord[] }>();
  const [structureError, setStructureError] = useState('');
  const [structureRefresh, setStructureRefresh] = useState(0);
  const [planKey, setPlanKey] = useState('');
  const [jobRef, setJobRef] = useState(initialJobRef ?? '');
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([api('/api/production/read', { scopeRef }, ProductionReadOutputSchema, controller.signal), api('/api/production/servers/read', {}, GenerationServerCatalogSchema, controller.signal)])
      .then(([value, catalog]) => { if (!controller.signal.aborted) { setData(value); setServers(catalog); if (!recovery.pending) setError(''); } })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, [scopeRef, refresh]);
  useEffect(() => {
    if (!data?.jobs.some(job => !['succeeded', 'failed', 'cancelled'].includes(job.status)) && !data?.filmExports.some(row => !['succeeded', 'failed', 'cancelled'].includes(row.status))) return;
    const timer = setInterval(() => setRefresh(value => value + 1), 5000);
    return () => clearInterval(timer);
  }, [data?.jobs, data?.filmExports]);
  useEffect(() => {
    if (!data || mode !== 'production') return;
    const controller = new AbortController(), revision = data.narrativeRevision;
    setStructureError('');
    void readProductionStructure(scopeRef, revision, input => api('/api/context/read', input, ContentReadOutputSchema, controller.signal))
      .then(entities => { if (!controller.signal.aborted) setStructure({ revision, entities }); })
      .catch(error => { if (!controller.signal.aborted) setStructureError(message(error)); });
    return () => controller.abort();
  }, [scopeRef, mode, data?.narrativeRevision, structureRefresh]);
  function refreshProgress() { setRefresh(value => value + 1); setStructureRefresh(value => value + 1); }
  async function submit(planRef: string, expectedPlanVersion: number) {
    if (!data || !selectedServer) return;
    await writeJob({ path: '/api/production/job/submit', input: { scopeRef, expectedProductionRevision: data.revision,
      idempotencyKey: crypto.randomUUID(), planRef, expectedPlanVersion, serverRef: selectedServer.serverRef } });
  }
  async function write(operation: Operation) {
    setError('');
    try {
      const kind = recovery.pending?.kind ?? operation.kind;
      await recovery.run(operation, request => api(request.kind === 'job' ? request.path : request.kind === 'feedback' ? '/api/production/video/feedback' : request.kind === 'adopt' ? '/api/production/video/adopt' : '/api/production/reference/import', request.input, ProductionWriteOutputSchema));
      if (kind === 'feedback') setFeedbackChoice(undefined);
      if (kind === 'adopt') setAdoptionChoice(undefined);
      if (kind === 'reference') { setReferenceFile(undefined); setReferenceLabel(''); }
      setRefresh(value => value + 1);
    } catch (error) { if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') setRefresh(value => value + 1); setError(isWriteRejection(error) ? message(error) : UNCONFIRMED_WRITE_MESSAGE); }
  }
  async function writeJob(operation: JobOperation) { await write({ kind: 'job', ...operation }); }
  async function jobAction(jobRef: string, action: 'cancel' | 'retry') {
    if (!data) return;
    if (action === 'retry' && !selectedServer) return;
    await writeJob({ path: `/api/production/job/${action}`, input: { scopeRef, expectedProductionRevision: data.revision,
      idempotencyKey: crypto.randomUUID(), jobRef, ...(action === 'retry' ? { serverRef: selectedServer!.serverRef } : {}) } });
  }
  async function saveFeedback() {
    if (!data || !feedbackChoice?.description.trim()) return;
    const atSeconds = feedbackChoice.at.trim() ? Number(feedbackChoice.at) : undefined;
    if (atSeconds !== undefined && (!Number.isFinite(atSeconds) || atSeconds < 0 || atSeconds > 600)) { setError('时间点需在 0 到 600 秒之间。'); return; }
    await write({ kind: 'feedback', input: { scopeRef, expectedProductionRevision: data.revision,
      idempotencyKey: crypto.randomUUID(), jobRef: feedbackChoice.jobRef, dimension: feedbackChoice.dimension,
      ...(atSeconds !== undefined ? { atSeconds } : {}), description: feedbackChoice.description.trim(),
      source: { kind: 'user', note: '网页反馈' } } });
  }
  async function adoptVideo() {
    if (!data || !adoptionChoice?.note.trim()) return;
    await write({ kind: 'adopt', input: { scopeRef, expectedProductionRevision: data.revision,
      idempotencyKey: crypto.randomUUID(), jobRef: adoptionChoice.jobRef, note: adoptionChoice.note.trim() } });
  }
  async function importReference() {
    if (!data || !referenceFile) return;
    const name = referenceFile.name.toLowerCase();
    const declaredMimeType = name.endsWith('.wav') ? 'audio/wav' as const : name.endsWith('.mp3') ? 'audio/mpeg' as const
      : name.endsWith('.mp4') ? 'video/mp4' as const : undefined;
    if (!declaredMimeType || referenceFile.size > 16 * 1024 * 1024) { setError('请选择 16 MB 以内的 WAV、MP3 或 MP4 文件。'); return; }
    setPreparing(true); setError('');
    try {
      await write({ kind: 'reference', input: { scopeRef, expectedProductionRevision: data.revision,
        idempotencyKey: crypto.randomUUID(), kind: declaredMimeType === 'video/mp4' ? 'video' : 'audio',
        label: referenceLabel.trim() || referenceFile.name, declaredMimeType, dataBase64: await fileBase64(referenceFile),
        source: { kind: 'user_import', note: '网页上传' } } });
    } catch (e) { setError(message(e)); } finally { setPreparing(false); }
  }
  const shots = data ? [...new Set(data.shots.map(item => item.shotRef))].map(ref => latest(data.shots.filter(item => item.shotRef === ref))!) : [];
  const requestedJob = data?.jobs.find(row => row.jobRef === jobRef);
  const requestedPlan = data?.plans.find(row => row.planRef === requestedJob?.planRef && row.version === requestedJob.planVersion);
  const structureReady = !!structure && structure.revision === data?.narrativeRevision;
  const episodes = structureReady ? productionEpisodes(shots, structure.entities) : [];
  const selectedEpisode = selectedProductionEpisode(episodes, episodeKey, shotRef || requestedPlan?.shotRef || '');
  const visibleShots = selectedEpisode?.shots ?? [];
  const selectedShot = visibleShots.find(row => row.shotRef === shotRef) ?? visibleShots.find(row => row.shotRef === requestedPlan?.shotRef) ?? visibleShots.find(row => data?.plans.some(plan => plan.shotRef === row.shotRef && data.jobs.some(job => job.planRef === plan.planRef))) ?? visibleShots[0];
  function selectEpisode(key: string) {
    if (selectedEpisode && selectedShot) setEpisodeShotRefs(current => ({ ...current, [selectedEpisode.key]: selectedShot.shotRef }));
    setEpisodeKey(key); setShotRef(episodeShotRefs[key] ?? ''); setPlanKey(''); setJobRef('');
  }
  const plans = data?.plans.filter(row => row.shotRef === selectedShot?.shotRef) ?? [];
  const selectedPlan = plans.find(row => `${row.planRef}:${row.version}` === planKey) ?? plans.find(row => row.planRef === requestedPlan?.planRef && row.version === requestedPlan.version) ?? plans.filter(row => latest(plans.filter(other => other.planRef === row.planRef))?.version === row.version).at(-1);
  const candidateJobs = data?.jobs.filter(row => row.planRef === selectedPlan?.planRef && row.planVersion === selectedPlan.version) ?? [];
  const selectedJob = candidateJobs.find(row => row.jobRef === jobRef) ?? candidateJobs.at(-1);

  return <section aria-label={mode === 'sequences' ? '剪辑与成片工作区' : '镜头与视频生成'} className="production-section space-y-4">
    {mode === 'production' && <fieldset disabled={locked} className="contents"><ContentFilter label="视频制作工作区" value={viewMode} onChange={setViewMode} options={[{ value: 'candidates', label: '视频候选' }, { value: 'plan', label: '生成方案' }, { value: 'resources', label: '参考与比较' }, { value: 'setup', label: '工作流与批次' }]} /></fieldset>}
    {error && <div role="alert" className="space-y-2 rounded-lg border border-rose-400/30 p-3 text-sm text-rose-300"><p>{error}</p><Button variant="outline" size="sm" disabled={locked} onClick={refreshProgress}>重新读取制作进度</Button></div>}
    {recovery.pending && !busy && <div role="status" className="space-y-2"><p className="text-sm">上次操作的结果尚未确认，重试会核对同一次请求。</p><Button size="sm" onClick={() => void write(recovery.pending!)}>核对并重试制作操作</Button></div>}
    {mode === 'production' && viewMode === 'setup' && <div className="production-setup space-y-6">    <label className="block text-sm">本次算力服务器<select aria-label="生成算力服务器" className="mt-1 w-full rounded-md border bg-background p-2" value={serverRef} disabled={locked} onChange={event => setServerRef(event.target.value)}><option value="">{servers?.defaultServerRef ? `默认：${servers.servers.find(row => row.serverRef === servers.defaultServerRef)?.name}` : '请选择已配置服务器'}</option>{servers?.servers.map(row => <option key={row.serverRef} value={row.serverRef} disabled={!row.enabled}>{row.name} · 容量{row.maxConcurrent}{row.enabled ? '' : ' · 已停用'}</option>)}</select>{!selectedServer && <span className="mt-1 block text-xs text-muted-foreground">在设置中添加或启用算力服务器后选择。</span>}</label>
    {data && <fieldset disabled={locked} className="contents"><WorkflowPanel key={scopeRef} scopeRef={scopeRef} data={data} {...(selectedServer ? { serverRef: selectedServer.serverRef, serverUrl: selectedServer.apiUrl.trim() } : {})} onChanged={() => setRefresh(value => value + 1)} /></fieldset>}
    {data && <BatchPanel scopeRef={scopeRef} data={data} {...(selectedServer ? { serverRef: selectedServer.serverRef } : {})} blocked={busy || !!recovery.pending || sequenceLocked || continuationLocks.length > 0} onLockedChange={setBatchLocked} onChanged={() => setRefresh(value => value + 1)} />}
{data && <VideoRevisions scopeRef={scopeRef} data={data} onChanged={() => setRefresh(value => value + 1)} />}</div>}
    {!data && !error && <p role="status">正在读取镜头和任务…</p>}
    {(mode === 'production' && viewMode === 'resources') && !!data?.spatialLayouts?.length && <div className="shot-entry space-y-2"><h4 className="font-medium">场景空间约束</h4>{[...new Set(data.spatialLayouts.map(item => item.layoutRef))].map(ref => { const layout = latest(data.spatialLayouts!.filter(item => item.layoutRef === ref))!; return <div key={ref} className="rounded-md bg-muted/40 p-2 text-sm"><p className="font-medium">{layout.name} · 第 {layout.version} 版</p><ul className="mt-1 list-inside list-disc space-y-1 text-muted-foreground">{layout.fixedFacts.map(fact => <li key={fact}>{fact}</li>)}</ul></div>; })}</div>}
    {(mode === 'production' && viewMode === 'resources') && data && <div className="shot-entry space-y-3"><h4 className="font-medium">生成参考音频与视频</h4><p className="text-xs text-muted-foreground">导入后可用于工作流的参考槽位；参考声音不会直接替换成片音轨。</p><div className="flex flex-wrap items-center gap-2"><label className="image-file-picker"><span className="image-file-picker-button" aria-disabled={locked}><input type="file" accept=".wav,.mp3,.mp4,audio/wav,audio/mpeg,video/mp4" aria-label="选择参考音频或视频" disabled={locked} className="sr-only" onChange={event => setReferenceFile(event.target.files?.[0])} />选择音视频</span>{referenceFile && <span className="image-file-picker-name">{referenceFile.name}</span>}</label><input disabled={locked} aria-label="参考素材名称" placeholder="用途或名称" value={referenceLabel} onChange={event => setReferenceLabel(event.target.value)} className="rounded-md border bg-background px-2 py-1 text-sm" maxLength={200} /><Button size="sm" variant="outline" disabled={locked || !referenceFile} onClick={() => void importReference()}>导入参考</Button></div>{!!data.referenceMedia?.length && <div className="grid gap-3 sm:grid-cols-2">{data.referenceMedia.map(asset => <div key={asset.assetRef} className="space-y-2 rounded-md border p-2 text-sm"><p className="font-medium">{asset.label} · {asset.kind === 'audio' ? '音频' : '视频'}</p><ReferenceProvenance asset={asset} />{asset.kind === 'audio' ? <audio controls preload="metadata" className="w-full" src={`/api/production/reference/${encodeURIComponent(asset.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} /> : <video controls preload="metadata" className="max-h-64 w-full bg-black" src={`/api/production/reference/${encodeURIComponent(asset.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} />}</div>)}</div>}</div>}
    {(mode === 'production' && viewMode === 'resources') && data && <VideoCompare data={data} scopeRef={scopeRef} />}
    {mode === 'sequences' && data && <SequenceWorkbench scopeRef={scopeRef} data={data} blocked={busy || !!recovery.pending || batchLocked || continuationLocks.length > 0} onChanged={() => setRefresh(value => value + 1)} onLockedChange={setSequenceLocked} />}
    {mode === 'production' && ['candidates', 'plan'].includes(viewMode) && data && <div className="production-episode-workspace">
      {structureError && <div role="alert" className="status-error">分集目录读取失败：{structureError}<Button variant="outline" size="sm" onClick={refreshProgress}>重新读取分集</Button></div>}
      {!structureReady && !structureError && <p role="status" className="detail-muted">正在读取分集与场次…</p>}
      {structureReady && <><ProductionEpisodeCards groups={episodes} data={data} selectedKey={selectedEpisode?.key ?? ''} disabled={locked} onSelect={selectEpisode} onRefresh={refreshProgress} />
      <div className="asset-browser production-browser">
      <ProductionShotDirectory key={selectedEpisode?.key} shots={visibleShots} data={data} selectedRef={selectedShot?.shotRef ?? ''} disabled={locked} onSelect={ref => { setEpisodeKey(selectedEpisode?.key ?? ''); setShotRef(ref); setPlanKey(''); setJobRef(''); }} />
      <div className="asset-browser-content">
        {!visibleShots.length && <div className="workspace-empty"><Icon name="production" /><h2>{selectedEpisode?.kind === 'episode' ? '本集还没有制作镜头' : '还没有镜头'}</h2><p>{selectedEpisode?.kind === 'episode' ? '与 AI 客户端保存本集分镜后，在这里查看方案与视频。' : '从一场戏开始，和 AI 讨论要呈现的画面。'}</p></div>}
    {(selectedShot ? [selectedShot] : []).map(shot => <article key={shot.shotRef} className={`shot-entry production-selected-shot space-y-3 ${viewMode === 'candidates' ? 'candidate-view' : ''}`}>
      <header className="production-shot-heading"><div><p>{selectedEpisode?.label} · 镜头 {String(visibleShots.indexOf(shot) + 1).padStart(2, '0')} · 约 {Number(shot.durationSeconds.toFixed(2))} 秒</p><h2>{shot.title}</h2></div></header>
      <ProductionPlanCards plans={plans} data={data} selected={selectedPlan} disabled={locked} onSelect={key => { setShotRef(shot.shotRef); setPlanKey(key); setJobRef(''); }} />
      <details className="shot-description" hidden={viewMode === 'candidates'}><summary>{shot.title} <span>约 {Number(shot.durationSeconds.toFixed(2))} 秒 · 镜头说明</span></summary><div><p className="text-xs text-muted-foreground">第 {shot.version} 版 · 约 {Number(shot.durationSeconds.toFixed(2))} 秒</p><h4 className="font-medium">{shot.title}</h4><p className="mt-1 text-sm">{shot.action}</p><p className="mt-1 text-xs text-muted-foreground">镜头：{shot.camera}</p>{shot.spatialLayoutRef && <p className="mt-1 text-xs text-muted-foreground">空间依据：{data?.spatialLayouts?.find(item => item.layoutRef === shot.spatialLayoutRef && item.version === shot.spatialLayoutVersion)?.name ?? '旧版布局'} · 第 {shot.spatialLayoutVersion} 版</p>}{data?.shotReviews.some(row => row.ref === shot.shotRef) && <p role="status" className="mt-1 text-sm text-amber-300">地点或布局已变化，请先复核镜头与参考图。</p>}</div></details>
      {plans.length === 0 && <div className="workspace-empty"><Icon name="production" /><h2>还没有生成方案</h2><p>和 AI 客户端确定本段的画面、提示词与工作流后，在这里生成和预览。</p></div>}
      {(selectedPlan ? [selectedPlan] : []).map(plan => { const workflow = data?.workflows.find(item => item.workflowRef === plan.workflowRef && item.version === plan.workflowVersion);
        const sharedPrompt = plan.shotPrompts?.length ? data?.prompts.find(item => item.promptRef === plan.promptRef && item.version === plan.promptVersion) : undefined;
        const historical = latest(data?.plans.filter(item => item.planRef === plan.planRef) ?? [])?.version !== plan.version;
        const review = historical ? undefined : data?.planReviews.find(item => item.ref === plan.planRef);
        const pacing = historical ? undefined : data?.pacingSummaries?.find(item => item.planRef === plan.planRef && item.planVersion === plan.version);
        const jobs = data?.jobs.filter(item => item.planRef === plan.planRef && item.planVersion === plan.version) ?? [];
        const adoptedRef = data?.videoAdoptions?.filter(item => item.planRef === plan.planRef && item.planVersion === plan.version).at(-1)?.jobRef;
        const modeReady = !!plan.generationMode && (plan.generationMode !== 'latent_continuation' || (!!plan.continuation && !!workflow?.latentSlots?.length && !!workflow.continuationControls));
        return <div key={`${plan.planRef}:${plan.version}`} className="shot-plan space-y-4 text-sm"><div hidden={viewMode !== 'plan'} className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">执行方案第 {plan.version} 版 · {workflow?.name ?? '工作流'}</p><p className="text-xs text-muted-foreground">{historical ? '历史版本 · 仅供回看 · ' : ''}{plan.references.length} 张参考图 · 工作流第 {plan.workflowVersion} 版 · {plan.nativeTimeline?.length
          ? `${plan.nativeTimeline.length} 个镜头 · 原生生成 ${plan.generationDuration} 秒`
          : plan.shotPrompts?.length
          ? `${plan.shotPrompts.length} 镜头同一任务 · 时间线约 ${plan.shotPrompts.reduce((sum, item) => sum + item.durationSeconds, 0).toFixed(1)} 秒`
          : plan.generationDuration !== undefined && workflow?.durationControl
            ? `生成素材 ${plan.generationDuration} ${workflow.durationControl.unit === 'seconds' ? '秒' : '帧'}` : '生成长度采用工作流默认值'}{plan.shotPrompts ? '' : ` · 成片预计用 ${Number(shot.durationSeconds.toFixed(2))} 秒`} · {plan.mediaReferences?.length ?? 0} 份参考音视频</p></div><Button size="sm" disabled={locked || !selectedServer || historical || !modeReady || !!review?.reasons.length} onClick={() => void submit(plan.planRef, plan.version)}>{historical ? '历史方案' : busy ? '提交中…' : '生成视频'}</Button></div>
          {!selectedServer && <p className="text-xs text-muted-foreground">还没有选择可用的算力服务器。<button type="button" className="ml-2 underline" disabled={locked} onClick={() => setViewMode('setup')}>选择服务器与工作流</button></p>}
          {!historical && !modeReady && <p role="status" className="text-xs text-muted-foreground">{!plan.generationMode ? '请在段落连接中确定本段生成方式，再提交生成。' : '续接草稿仍缺真实来源或适用工作流，请先完成绑定。'}</p>}
          {plan.shotPrompts && <ol className="list-inside list-decimal space-y-1 text-xs text-muted-foreground">{plan.shotPrompts.map(segment => <li key={segment.slotId}>{shots.find(item => item.shotRef === segment.shotRef)?.title ?? '镜头'} · 约 {segment.durationSeconds.toFixed(1)} 秒</li>)}</ol>}
          {!historical && <details className="workspace-disclosure"><summary>时长与节拍安排</summary><PlanPacing summary={pacing} /></details>}
          {data && <PlanReferences scopeRef={scopeRef} data={data} plan={plan} />}
          {data && <details className="workspace-disclosure" open={!modeReady}><summary>生成方式与前段连接</summary><ContinuationWorkbench key={`${plan.planRef}:${plan.version}`} scopeRef={scopeRef} data={data} plan={plan} historical={historical} previewsVisible={viewMode === 'plan'} blocked={busy || !!recovery.pending || batchLocked || sequenceLocked || continuationLocks.some(key => key !== `${plan.planRef}:${plan.version}` && !key.startsWith(`${plan.planRef}:${plan.version}:`))} onChanged={() => setRefresh(value => value + 1)} onLockedChange={setContinuationLock} /></details>}
          <details className="rounded-md border bg-background p-2 text-xs"><summary className="cursor-pointer font-medium">查看本次提示词和模型依据</summary><div className="mt-2 space-y-3">{plan.shotPrompts && <div className="space-y-1 rounded-md bg-muted/40 p-2"><p className="font-medium">全片共享提示词 · 第 {plan.promptVersion} 版</p>{sharedPrompt ? <>{sharedPrompt.modelContext && <p className="text-muted-foreground">{sharedPrompt.modelContext.modelId} · {sharedPrompt.modelContext.inputMode}{sharedPrompt.modelContext.guidelineRevision ? ` · 规范 ${sharedPrompt.modelContext.guidelineRevision.slice(0, 12)}` : ''}</p>}{sharedPrompt.global && <p className="whitespace-pre-wrap">全局补充：{sharedPrompt.global}</p>}<p className="whitespace-pre-wrap">共享正文：{sharedPrompt.positive}</p>{sharedPrompt.negative && <p className="whitespace-pre-wrap">限制：{sharedPrompt.negative}</p>}</> : <p>历史共享提示词不可用</p>}</div>}{(plan.shotPrompts ?? [{ slotId: 'single', promptRef: plan.promptRef, promptVersion: plan.promptVersion }]).map(segment => { const saved = data?.prompts.find(item => item.promptRef === segment.promptRef && item.version === segment.promptVersion); return <div key={segment.slotId} className="space-y-1 rounded-md bg-muted/40 p-2"><p className="font-medium">{segment.slotId} · 提示词第 {segment.promptVersion} 版</p>{saved?.modelContext && <p className="text-muted-foreground">{saved.modelContext.modelId} · {saved.modelContext.inputMode}{saved.modelContext.guidelineRevision ? ` · 规范 ${saved.modelContext.guidelineRevision.slice(0, 12)}` : ''}</p>}{saved?.global && <p className="whitespace-pre-wrap">全局：{saved.global}</p>}{saved?.positive && <p className="whitespace-pre-wrap">正文：{saved.positive}</p>}{saved?.negative && <p className="whitespace-pre-wrap">限制：{saved.negative}</p>}</div>; })}</div></details>
          {!!review?.reasons.length && <p role="status" className="text-amber-300">{review.reasons.some(reason => reason.startsWith('continuation_source_')) ? '续接源候选或上游方案已有变化或明确复核决定，请审看准确来源，再决定仍复用、另选或调整下游。已生成候选保留，不会自动重生成。' : review.reasons.includes('workflow_execution_policy') ? '请重新核对用户导入的原始 API 图与片长；缺少时长依据或超过15秒的方案不能生成。' : '剧本、镜头、提示词、工作流或参考图已变更，请先复核执行方案。'}</p>}
          </div>
          {viewMode === 'candidates' && <><VideoCandidateCards jobs={jobs} selectedRef={selectedJob?.jobRef} adoptedRef={adoptedRef} disabled={locked} onSelect={setJobRef} />{!jobs.length && <div className="workspace-empty candidate-empty"><Icon name="production" /><h2>画面准备好后，在这里播放</h2><p>当前方案还没有生成任务。先查看方案与参考，再生成视频候选。</p><Button variant="outline" disabled={locked} onClick={() => setViewMode('plan')}>查看生成方案</Button></div>}</>}
          {(viewMode === 'candidates' && selectedJob ? [selectedJob] : []).map(job => { const adopted = adoptedRef === job.jobRef;
            const feedbacks = data?.videoFeedbacks?.filter(item => item.jobRef === job.jobRef) ?? [];
            const timing = jobTiming(job);
            return <div key={job.jobRef} className="production-job space-y-3"><div className="candidate-status"><p role="status" className="font-medium">{job.cancelRequestedAt && !['succeeded', 'failed', 'cancelled'].includes(job.status) ? '正在请求取消' : statusName[job.status]}</p>{adopted && <AssetAdoptionBadge />}<p className="text-xs text-muted-foreground">{job.stage} · {job.serverName ?? "原算力服务器"}</p><p className="text-xs text-muted-foreground">累计 {durationText(timing.totalMs)}{timing.stages.map(stage => ` · ${stage.label} ${durationText(stage.milliseconds)}`).join('')}{timing.partial ? ' · 历史阶段记录不完整' : ''}</p></div><div className="candidate-workbench"><div className="candidate-main">{job.retryOfJobRef && <p className="text-xs text-muted-foreground">由上一次失败或取消的任务重试</p>}{job.output && <div className="candidate-player"><VideoReviewPlayer scopeRef={scopeRef} jobRef={job.jobRef} feedbacks={feedbacks} label={job.status === 'succeeded' ? '视频候选' : '任务诊断原片'} recordDisabled={locked || job.status !== 'succeeded'} onRecord={at => setFeedbackChoice({ jobRef: job.jobRef, dimension: 'pacing', at: String(at), description: '' })} /></div>}{!job.output && <div className="candidate-player candidate-placeholder"><Icon name="production" /><p>{statusName[job.status]}</p><span>{job.status === 'succeeded' ? '此任务没有可预览的原片，请查看输出文件。' : '任务状态会自动更新，可以离开页面稍后回来。'}</span></div>}</div><aside className="candidate-inspector" aria-label="候选信息与操作"><h3>当前候选</h3><p className="text-xs text-muted-foreground">{shot.title} · 方案第 {plan.version} 版</p>{historical && <p role="status" className="text-xs text-amber-300">历史方案的候选仅供回看。</p>}{!!review?.reasons.length && <p role="status" className="text-xs text-amber-300">关联依据已变化，请在生成方案中查看复核事项。</p>}<div className="flex flex-wrap gap-2">{!['succeeded', 'failed', 'cancelled'].includes(job.status) && <Button size="sm" variant="outline" disabled={locked} onClick={() => void jobAction(job.jobRef, 'cancel')}>{job.cancelRequestedAt ? '再次请求取消' : '取消任务'}</Button>}{['failed', 'cancelled'].includes(job.status) && <Button size="sm" variant="outline" disabled={locked || !selectedServer || historical || !!review?.reasons.length} onClick={() => void jobAction(job.jobRef, 'retry')}>{historical ? '旧版不可重试' : '重新提交'}</Button>}{job.status === 'succeeded' && <><Button size="sm" variant="outline" disabled={locked} onClick={() => setFeedbackChoice({ jobRef: job.jobRef, dimension: 'pacing', at: '', description: '' })}>记录问题</Button><Button size="sm" disabled={locked || historical || !!review?.reasons.some(reason => reason !== 'workflow_execution_policy') || adopted} onClick={() => setAdoptionChoice({ jobRef: job.jobRef, note: '' })}>{adopted ? '已采用' : historical ? '旧版候选' : '采用这段'}</Button></>}</div>{data && <PlanReferences scopeRef={scopeRef} data={data} plan={plan} />}<Button size="sm" variant="outline" disabled={locked} onClick={() => setViewMode('plan')}>查看生成方案</Button>{job.output && <details className="workspace-disclosure"><summary>画面信息与检查</summary><VideoInspection scopeRef={scopeRef} jobRef={job.jobRef} /></details>}{job.status === 'failed' && <p className="text-sm text-amber-300">这次未能完成，请检查工作流和云端服务后重新提交。{job.output ? '已保留原片供诊断；任务仍为失败，不能当作完成候选采用或续接。' : ''}</p>}<details className="workspace-disclosure"><summary>输出文件与任务记录</summary><OutputArtifacts job={job} scopeRef={scopeRef} /></details>{(job.status !== 'succeeded' || !job.output) && feedbacks.map(item => <p key={item.feedbackRef} className="rounded-md bg-muted/50 p-2 text-xs">{feedbackDimensions[item.dimension]}{item.atSeconds !== undefined ? ` · ${item.atSeconds} 秒` : ''}：{item.description}</p>)}{feedbackChoice?.jobRef === job.jobRef && <div className="space-y-2 rounded-md border p-2"><div className="flex flex-wrap gap-2"><select aria-label="问题类型" value={feedbackChoice.dimension} onChange={event => setFeedbackChoice({ ...feedbackChoice, dimension: event.target.value as keyof typeof feedbackDimensions })} className="rounded-md border bg-background px-2 py-1">{Object.entries(feedbackDimensions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><input aria-label="问题出现秒数" type="number" min={0} max={600} step="0.1" placeholder="秒数（可选）" value={feedbackChoice.at} onChange={event => setFeedbackChoice({ ...feedbackChoice, at: event.target.value })} className="w-32 rounded-md border bg-background px-2 py-1" /></div><textarea aria-label="具体问题和返修建议" rows={3} maxLength={2000} value={feedbackChoice.description} onChange={event => setFeedbackChoice({ ...feedbackChoice, description: event.target.value })} placeholder="哪一处不对？希望怎样改？" className="w-full rounded-md border bg-background p-2" /><div className="flex gap-2"><Button size="sm" disabled={locked || !feedbackChoice.description.trim()} onClick={() => void saveFeedback()}>保存反馈</Button><Button size="sm" variant="outline" onClick={() => setFeedbackChoice(undefined)}>取消</Button></div></div>}{adoptionChoice?.jobRef === job.jobRef && <div className="space-y-2 rounded-md border p-2"><label htmlFor={`video-adopt-${job.jobRef}`} className="block text-xs font-medium">采用理由与可用范围</label><textarea id={`video-adopt-${job.jobRef}`} rows={2} maxLength={2000} value={adoptionChoice.note} onChange={event => setAdoptionChoice({ jobRef: job.jobRef, note: event.target.value })} className="w-full rounded-md border bg-background p-2" /><div className="flex gap-2"><Button size="sm" disabled={locked || !adoptionChoice.note.trim()} onClick={() => void adoptVideo()}>确认采用</Button><Button size="sm" variant="outline" onClick={() => setAdoptionChoice(undefined)}>取消</Button></div></div>}</aside></div></div>;
          })}
        </div>;
      })}
    </article>)}
      </div>
      </div></>}
    </div>}
  </section>;
}
