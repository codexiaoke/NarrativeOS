import { useCallback, useEffect, useState } from 'react';
import { LatentInspectOutputSchema, ProductionWriteOutputSchema, type LatentInspectOutput, type ProductionReadOutput, type VideoPlanSaveInput } from '@narrativeos/contracts/production';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
import { connectionNames, continuationCandidates, continuationStrategyNames, generationModeNames, existingContinuationInput, inspectedSourceMatches, parseTime, planSaveInput } from './continuation-model';
import { VideoRangePreview } from './video-range-preview';
import { ContinuationSourceReview } from './continuation-source-review';
type Plan = ProductionReadOutput['plans'][number];
const field = 'w-full rounded border bg-background p-2 text-sm';
function TimeField({ label, value, change, zero = false, max = 15 }: { label: string; value: string; change(value: string): void; zero?: boolean; max?: number }) {
  return <label className="space-y-1 text-xs"><span>{label}</span><Input aria-label={label} type="number" min={zero ? 0 : 0.001} max={max} step="any" value={value} onChange={event => change(event.target.value)} /></label>;
}
export function ContinuationWorkbench({ scopeRef, data, plan, blocked, historical, onChanged, onLockedChange }: { scopeRef: string; data: ProductionReadOutput; plan: Plan; blocked: boolean; historical: boolean; onChanged(): void; onLockedChange(key: string, value: boolean): void }) {
  const saved = existingContinuationInput(plan), workflow = data.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion), controls = workflow?.continuationControls;
  const [opened, setOpened] = useState(false), [editing, setEditing] = useState(false), [fork, setFork] = useState(false);
  const [generationMode, setGenerationMode] = useState<NonNullable<Plan['generationMode']> | ''>(plan.generationMode ?? '');
  const enabled = generationMode === 'latent_continuation';
  const [sourceJobRef, setSourceJobRef] = useState(saved?.sourceJobRef ?? ''), [slotId, setSlotId] = useState(saved?.slotId ?? workflow?.latentSlots?.[0]?.slotId ?? '');
  const [sourceEnd, setSourceEnd] = useState(saved ? String(saved.sourceEndSeconds) : ''), [context, setContext] = useState(saved ? String(saved.contextSeconds) : '');
  const [newStart, setNewStart] = useState(saved ? String(saved.newContentStartSeconds) : ''), [newDuration, setNewDuration] = useState(saved ? String(saved.newContentDurationSeconds) : '');
  const [redraw, setRedraw] = useState(saved?.redrawStrength !== undefined ? String(saved.redrawStrength) : ''), [note, setNote] = useState(saved?.note ?? '');
  const [intent, setIntent] = useState<NonNullable<VideoPlanSaveInput['connectionIntent']>['kind'] | ''>(plan.connectionIntent?.kind ?? ''), [intentNote, setIntentNote] = useState(plan.connectionIntent?.note ?? '');
  const [rawDuration, setRawDuration] = useState(plan.generationDuration !== undefined ? String(plan.generationDuration) : '');
  const [inspection, setInspection] = useState<LatentInspectOutput>(), [reading, setReading] = useState(false), [error, setError] = useState('');
  const [sourceReviewLocked, setSourceReviewLocked] = useState(false);
  const recovery = useWriteRecovery<VideoPlanSaveInput>(`production-continuation:${scopeRef}:${plan.planRef}:${plan.version}`), locked = blocked || recovery.busy || !!recovery.pending || sourceReviewLocked;
  const sourceReviewLock = useCallback((key: string, value: boolean) => { setSourceReviewLocked(value); onLockedChange(key, value); }, [onLockedChange]);
  const lockKey = `${plan.planRef}:${plan.version}`;
  useEffect(() => { onLockedChange(lockKey, recovery.busy || !!recovery.pending); return () => onLockedChange(lockKey, false); }, [lockKey, recovery.busy, recovery.pending, onLockedChange]);
  useEffect(() => {
    setInspection(undefined); if (!opened || !sourceJobRef || (!editing && !saved)) return;
    const request = new AbortController(); setReading(true);
    void api('/api/production/latent/inspect', { scopeRef, jobRef: sourceJobRef }, LatentInspectOutputSchema, request.signal)
      .then(result => { if (!request.signal.aborted) setInspection(result); }).catch(error => { if (!request.signal.aborted) setError(error instanceof Error ? error.message : '无法核对潜空间归档。'); }).finally(() => { if (!request.signal.aborted) setReading(false); });
    return () => request.abort();
  }, [scopeRef, sourceJobRef, editing, opened]);
  const candidates = continuationCandidates(data, plan, fork), targetJob = data.jobs.filter(row => row.planRef === plan.planRef && row.planVersion === plan.version && row.status === 'succeeded' && row.output).at(-1);
  const currentSource = data.jobs.find(row => row.jobRef === sourceJobRef), sourcePlan = data.plans.find(row => row.planRef === currentSource?.planRef && row.version === currentSource?.planVersion);
  const sourceTitle = data.shots.find(row => row.shotRef === sourcePlan?.shotRef && row.version === sourcePlan?.shotVersion)?.title ?? '上段候选';
  async function write(input: VideoPlanSaveInput) {
    setError('');
    try { await recovery.run(input, request => api('/api/production/plan/save', request, ProductionWriteOutputSchema)); setEditing(false); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') onChanged(); setError(isWriteRejection(error) ? error instanceof Error ? error.message : '无法保存续接方案。' : UNCONFIRMED_WRITE_MESSAGE); }
  }
  async function save() {
    try {
      if (enabled && sourceJobRef && (!controls || !workflow?.latentSlots?.some(row => row.slotId === slotId))) throw new Error('先导入带有明确潜空间入口的原始 API 图并绑定方案。');
      if (enabled && sourceJobRef && !inspectedSourceMatches(inspection, sourceJobRef)) throw new Error('请先核对所选候选的潜空间归档。');
      if (enabled && !fork && currentSource?.planRef === plan.planRef) throw new Error('本方案的候选不能续接回本方案，请选择“新建下一段方案”。');
      if (enabled && sourceJobRef && !note.trim()) throw new Error('请说明所选源候选与续接用途。');
      if (intent && !intentNote.trim()) throw new Error('请说明这一处声画怎样连接。');
      const continuation = enabled && inspectedSourceMatches(inspection, sourceJobRef) ? { slotId, sourceJobRef, artifactFilename: 'latent.safetensors' as const, sha256: inspection.metadata.sha256,
        sourceEndSeconds: parseTime(sourceEnd, '上段结束点'), contextSeconds: parseTime(context, '继承上下文'), newContentStartSeconds: parseTime(newStart, '净新增起点', false), newContentDurationSeconds: parseTime(newDuration, '净新增时长'),
        ...(redraw.trim() ? { redrawStrength: parseTime(redraw, '重绘强度', false) } : {}), note: note.trim() } : undefined;
      const input = planSaveInput(scopeRef, data.revision, plan, crypto.randomUUID(), fork, { ...(generationMode ? { generationMode } : {}), ...(continuation ? { continuation } : {}), ...(intent ? { connectionIntent: { kind: intent, note: intentNote.trim() } } : {}), ...(rawDuration.trim() ? { generationDuration: parseTime(rawDuration, '原始生成窗口') } : {}) });
      await write(input);
    } catch (error) { setError(error instanceof Error ? error.message : '请核对续接方案。'); }
  }
  return <details open={opened || !!recovery.pending || sourceReviewLocked} className="space-y-3 rounded border bg-background p-2" onToggle={event => setOpened(event.currentTarget.open)}><summary className="cursor-pointer text-xs font-medium">段落连接与潜空间 · {plan.generationMode ? generationModeNames[plan.generationMode] : '生成方式待确定'} · {plan.continuation ? '已绑定准确源候选' : '未绑定潜空间'}{plan.connectionIntent ? ` · ${connectionNames[plan.connectionIntent.kind]}` : ''}</summary>
    <div className="mt-3 space-y-3"><p className="text-xs text-muted-foreground">公共人物、场景和道具参考提供视觉基准；上段视频或潜空间提供动态上下文。先审片，再选择准确候选续接，保存方案后另行生成。</p>
      {plan.connectionIntent && <p className="text-xs">连接安排：{connectionNames[plan.connectionIntent.kind]} · {plan.connectionIntent.note}</p>}
      {plan.continuation && <div className="space-y-1 text-xs"><p>执行方式：{continuationStrategyNames[plan.continuation.strategy]} · 源方案第{plan.continuation.sourcePlanVersion}版</p><p>上段所选上下文：原片{(plan.continuation.sourceEndSeconds - plan.continuation.contextSeconds).toFixed(3)}–{plan.continuation.sourceEndSeconds.toFixed(3)}秒 · {plan.continuation.contextSeconds}秒</p><p>本段净新增区间：原片{plan.continuation.newContentStartSeconds}–{plan.continuation.newContentStartSeconds + plan.continuation.newContentDurationSeconds}秒 · {plan.continuation.newContentDurationSeconds}秒</p><p>{plan.continuation.note}</p><details><summary>查看固定来源</summary><p className="break-all">候选：{plan.continuation.sourceJobRef} · 文件指纹：{plan.continuation.sha256}</p><p>原工作流第{plan.continuation.sourceWorkflowVersion}版 · 已保存{(plan.continuation.sourceArtifactSizeBytes / 1048576).toFixed(2)} MB</p></details></div>}
      {reading && <p role="status" className="text-xs">正在核对源候选归档…</p>}{inspection && <div role="status" className="space-y-1 rounded bg-muted/40 p-2 text-xs"><p>{inspection.message}{inspection.sourceNeedsReview ? ' · 源方案存在变更；本段是否仍复用见下方来源复核。' : ''}</p>{inspection.metadata && <p>视频{inspection.metadata.video.frameCount}帧 · {inspection.metadata.video.durationSeconds.toFixed(3)}秒 · {inspection.metadata.video.width}×{inspection.metadata.video.height} · 音频{inspection.metadata.audio.durationSeconds.toFixed(3)}秒</p>}{inspection.lineageTruncated && <p>来源仅列前200段，来源依赖仍全量核对。</p>}{inspection.lineage.length > 0 && <details><summary>来源链 · {inspection.lineage.length}段{inspection.lineageTruncated ? '（展示截断）' : ''}</summary>{inspection.lineage.map(row => <p key={row.jobRef} className="break-all">方案第{row.planVersion}版 · 源结束点{row.sourceEndSeconds}秒 · 上下文{row.contextSeconds}秒 · {row.jobRef}</p>)}</details>}</div>}
      {plan.continuation && targetJob && <VideoRangePreview scopeRef={scopeRef} jobRef={targetJob.jobRef} start={plan.continuation.newContentStartSeconds} duration={plan.continuation.newContentDurationSeconds} label="本段净新增预览" />}
      {plan.continuation && <ContinuationSourceReview scopeRef={scopeRef} data={data} plan={plan} inspection={inspection} historical={historical} blocked={blocked || recovery.busy || !!recovery.pending} onChanged={onChanged} onLockedChange={sourceReviewLock} />}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}{recovery.pending && !recovery.busy && <div role="status" className="space-y-2"><p className="text-xs">上次续接保存的结果尚未确认。原请求保留，核对不会重复新建下一段。</p><Button type="button" size="sm" disabled={blocked} onClick={() => void write(recovery.pending!)}>核对并重试续接保存</Button></div>}
      {!historical && !editing && <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setEditing(true)}>安排本段连接</Button>}
      {editing && <form className="space-y-3 rounded border p-3" onSubmit={event => { event.preventDefault(); void save(); }}><fieldset disabled={locked} className="space-y-3">
        <label className="block space-y-1 text-xs"><span>保存方式</span><select aria-label="续接方案保存方式" className={field} value={fork ? 'fork' : 'revise'} onChange={event => { setFork(event.target.value === 'fork'); setSourceJobRef(''); }}><option value="fork">新建下一段方案</option><option value="revise">保存本方案下一版</option></select></label>
        <p className="text-xs text-muted-foreground">新建时复制当前镜头、提示词和公共参考作为起点；需要新剧情或表演时，先与创作客户端保存对应分镜与提示。</p>
        <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs"><span>声画连接方式</span><select aria-label="声画连接方式" className={field} value={intent} onChange={event => setIntent(event.target.value as typeof intent)}><option value="">暂不指定</option>{Object.entries(connectionNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {workflow?.durationControl && <TimeField label={`原始生成窗口（${workflow.durationControl.unit === 'frames' ? '帧' : '秒'}）`} value={rawDuration} change={setRawDuration} max={workflow.durationControl.maximum} />}</div>
        {!!intent && <textarea aria-label="声画连接说明" value={intentNote} onChange={event => setIntentNote(event.target.value)} className={field} maxLength={2000} placeholder="动作怎样接续、观众何时看见或听见信息？" />}
        <label className="block space-y-1 text-xs"><span>本段生成方式</span><select aria-label="本段生成方式" className={field} value={generationMode} onChange={event => { setGenerationMode(event.target.value as typeof generationMode); if (event.target.value !== 'latent_continuation') setSourceJobRef(''); }}><option value="" disabled={!!plan.generationMode}>暂未确定（仅保存草稿）</option>{Object.entries(generationModeNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {enabled && !sourceJobRef && <p className="text-xs text-muted-foreground">可先保存待绑定来源的续接草稿。上段完整保存并核对来源后，才能生成这一段。</p>}
        {!controls && <p className="text-xs text-muted-foreground">本方案工作流尚未声明潜空间续接入口。可保存连接说明；执行续接须先导入相应原始 API 图，由创作客户端绑定方案。</p>}
        {enabled && controls && <div className="space-y-3"><p className="text-xs">原图策略：{continuationStrategyNames[controls.strategy]}，按已声明端口执行。兼容性、采样执行与实片质量需分别核验。</p>
          <label className="block space-y-1 text-xs"><span>准确源候选</span><select aria-label="潜空间源候选" className={field} value={sourceJobRef} onChange={event => { setSourceJobRef(event.target.value); setSourceEnd(''); }}><option value="">选择已生成视频</option>{candidates.map(job => { const source = data.plans.find(row => row.planRef === job.planRef && row.version === job.planVersion), shot = data.shots.find(row => row.shotRef === source?.shotRef && row.version === source?.shotVersion); return <option key={job.jobRef} value={job.jobRef}>{shot?.title ?? '镜头'} · 方案第{job.planVersion}版 · {new Date(job.createdAt).toLocaleString('zh-CN')}{job.outputArtifacts?.some(row => row.filename === 'latent.safetensors') ? ' · 有潜空间归档' : ' · 无潜空间归档'}</option>; })}</select></label>
          <label className="block space-y-1 text-xs"><span>原图潜空间输入</span><select aria-label="潜空间输入槽位" className={field} value={slotId} onChange={event => setSlotId(event.target.value)}>{workflow?.latentSlots?.map(row => <option key={row.slotId} value={row.slotId}>{row.label}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2"><TimeField label="上段结束点（原片秒数）" value={sourceEnd} change={setSourceEnd} /><TimeField label="继承上下文（秒）" value={context} change={setContext} /><TimeField label="净新增起点（本段原片秒数）" value={newStart} change={setNewStart} zero /><TimeField label="净新增时长（秒）" value={newDuration} change={setNewDuration} />{controls.redrawPort && <TimeField label="原图重绘强度（0–1）" value={redraw} change={setRedraw} max={1} zero />}</div>
          <p className="text-xs text-muted-foreground">上下文也占原始生成窗口。净新增区间仅用于预览和剪辑取用，完整采样视频与潜空间原样保留；不会宣称遮罩已运行。</p>
          <textarea aria-label="源候选与续接用途" className={field} value={note} onChange={event => setNote(event.target.value)} maxLength={2000} placeholder="为什么选这条候选？哪些状态用于承接？" />
          {inspectedSourceMatches(inspection, sourceJobRef) && Number(context) > 0 && Number(sourceEnd) >= Number(context) && <VideoRangePreview scopeRef={scopeRef} jobRef={sourceJobRef} start={Number(sourceEnd) - Number(context)} duration={Number(context)} label={`${sourceTitle} · 所选上下文`} />}
        </div>}
      </fieldset><div className="flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={locked || reading || (enabled && !!sourceJobRef && !inspectedSourceMatches(inspection, sourceJobRef))}>保存连接方案</Button><Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setEditing(false)}>收起</Button></div></form>}
    </div>
  </details>;
}
