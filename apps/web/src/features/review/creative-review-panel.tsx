import { useEffect, useState } from 'react';
import { CreativeReviewReadOutputSchema, CreativeReviewWriteOutputSchema, type CreativeReviewReadOutput, type CreativeReviewTarget } from '@narrativeos/contracts/reviews';
import { ProductionReadOutputSchema } from '@narrativeos/contracts/production';
import { ContentReadOutputSchema, type ContentReadOutput } from '@narrativeos/contracts/changes';
import { api, ApiError } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
type Target = { label: string; target: CreativeReviewTarget };
const choices = { accept: '接受建议', defer: '暂缓', decline: '不采用建议' };
const statuses = { resolved: '已解决', persists: '仍存在', uncertain: '不确定', not_checked: '未检查' };
const checkStatuses = { reviewed: '已检查（见具体观察）', uncertain: '不确定', not_checked: '未检查' };
type IssueSelection = { issueRef: string; target: CreativeReviewTarget };
export function CreativeReviewPanel({ scopeRef, content, onRead, fixedTarget, refreshRevision }: { scopeRef: string; content?: ContentReadOutput; onRead?(ref: string, revision?: string): void; fixedTarget?: CreativeReviewTarget; refreshRevision?: string }) {
  const [page, setPage] = useState<CreativeReviewReadOutput>(), [rows, setRows] = useState<CreativeReviewReadOutput['records']>([]), [targets, setTargets] = useState<Target[]>([]);
  const [refresh, setRefresh] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [selected, setSelected] = useState(''), [goal, setGoal] = useState(''), [coverage, setCoverage] = useState(''), [observation, setObservation] = useState(''), [basis, setBasis] = useState(''), [suggestion, setSuggestion] = useState(''), [excerpt, setExcerpt] = useState('');
  const [issue, setIssue] = useState<IssueSelection>(), [choice, setChoice] = useState<keyof typeof choices>('defer'), [reason, setReason] = useState(''), [changes, setChanges] = useState('');
  const [revisionRef, setRevisionRef] = useState(''), [findingIssue, setFindingIssue] = useState(''), [status, setStatus] = useState<keyof typeof statuses>('uncertain'), [finding, setFinding] = useState(''), [newConcern, setNewConcern] = useState('');
  const [pending, setPending] = useState<{ path: string; input: Record<string, unknown> }>();
  const [hasIssue, setHasIssue] = useState(true), [checkArea, setCheckArea] = useState(''), [checkStatus, setCheckStatus] = useState<keyof typeof checkStatuses>('uncertain'), [checkObservation, setCheckObservation] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setPage(undefined); setRows([]); setError('');
    void Promise.all([api('/api/reviews/read', { scopeRef, ...(fixedTarget ? { targetRef: fixedTarget.ref } : {}) }, CreativeReviewReadOutputSchema, controller.signal), api('/api/production/read', { scopeRef }, ProductionReadOutputSchema, controller.signal)]).then(([reviews, production]) => {
      if (controller.signal.aborted) return; setPage(reviews); setRows(reviews.records);
      const entityTargets: Target[] = (content?.entities ?? []).filter(row => !['Source', 'UserDecision', 'OpenQuestion'].includes(row.payload.entityType)).map(row => ({ label: 'title' in row.payload.data ? String(row.payload.data.title) : 'name' in row.payload.data ? String(row.payload.data.name) : row.payload.entityType,
        target: { kind: 'entity', ref: row.entityRef, contentRevision: content!.revision } }));
      const shotTargets: Target[] = [...new Set(production.shots.map(row => row.shotRef))].map(ref => { const row = production.shots.filter(item => item.shotRef === ref).at(-1)!; return { label: `镜头 · ${row.title} · 第${row.version}版`, target: { kind: 'shot', ref, version: row.version } }; });
      const sequenceTargets: Target[] = [...new Set(production.sequences.map(row => row.sequenceRef))].map(ref => { const row = production.sequences.filter(item => item.sequenceRef === ref).at(-1)!; return { label: `剪辑 · ${row.title} · 第${row.version}版`, target: { kind: 'sequence', ref, version: row.version } }; });
      const planTargets: Target[] = [...new Set(production.plans.map(row => row.planRef))].map(ref => { const row = production.plans.filter(item => item.planRef === ref).at(-1)!; const shot = production.shots.find(shot => shot.shotRef === row.shotRef && shot.version === row.shotVersion); return { label: `视频方案 · ${shot?.title ?? '完整生成方案'} · 第${row.version}版`, target: { kind: 'video_plan', ref, version: row.version } }; });
      setTargets([...entityTargets, ...shotTargets, ...sequenceTargets, ...planTargets]);
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); }); return () => controller.abort();
  }, [scopeRef, content?.revision, content?.entities, fixedTarget?.ref, refreshRevision, refresh]);
  async function more() {
    if (!page?.nextCursor) return; setBusy(true); setError('');
    try { const value = await api('/api/reviews/read', { scopeRef, ...(fixedTarget ? { targetRef: fixedTarget.ref } : {}), after: page.nextCursor, catalogVersion: page.catalogVersion }, CreativeReviewReadOutputSchema); setPage(value); setRows(prior => [...prior, ...value.records]); }
    catch (error) { setError(error instanceof Error ? error.message : '暂时无法读取。'); } finally { setBusy(false); }
  }
  async function write(path: string, fields: Record<string, unknown>) {
    if (!page) return; setBusy(true); setError('');
    try {
      let request = pending;
      if (!request) {
        const target = fields.target as CreativeReviewTarget | undefined;
        // The client may have edited the script while this reading page stayed open.
        const current = path === '/api/reviews/revision/save' && target?.kind === 'entity'
          ? await api('/api/context/read', { scopeRef, entityRef: target.ref }, ContentReadOutputSchema) : undefined;
        request = { path, input: { scopeRef, expectedReviewRevision: page.revision, idempotencyKey: crypto.randomUUID(), source: { kind: 'user', note: '用户在网页填写的审读、取舍或复查' }, ...fields,
          ...(current && target ? { target: { ...target, contentRevision: current.revision } } : {}) } }; setPending(request);
      }
      await api(request.path, request.input, CreativeReviewWriteOutputSchema); setPending(undefined); setIssue(undefined); setRevisionRef(''); setRefresh(value => value + 1);
    }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) { setPending(undefined); setRefresh(value => value + 1); } setError(error instanceof Error ? error.message : '保存结果尚未确认，请核对重试。'); }
    finally { setBusy(false); }
  }
  const target = fixedTarget ?? targets.find(row => row.target.ref === selected)?.target;
  const revisions = rows.filter(row => row.kind === 'revision'), revision = revisions.find(row => row.record.ref === revisionRef)?.record;
  const disabled = busy || !!pending;
  const basisButton = (target: CreativeReviewTarget, label: string) => target.kind === 'entity' ? <button type="button" className="underline" onClick={() => onRead?.(target.ref, target.contentRevision)}>{label} · 查看当时原稿</button> : <span>{label} · 第{target.version}版</span>;
  const exactReviews = fixedTarget?.kind === 'video_plan' ? rows.filter(row => row.kind === 'review' && row.record.basis.target.kind === 'video_plan' && row.record.basis.target.version === fixedTarget.version) : [];
  return <details open={fixedTarget ? true : undefined} className="space-y-3 rounded-lg border p-4"><summary className="cursor-pointer font-medium">{fixedTarget ? '生成前导演与提示词评审' : '故事、剧本、分镜与视频方案审读'} · {page?.total ?? 0}条记录</summary>
    <p className="text-sm text-muted-foreground">记录具体意见和取舍，修改后关联返修并逐条复查。版本一致只表示目标仍是当前版本；输入依赖变化和质量须分别核对。</p>
    {fixedTarget?.kind === 'video_plan' && <p role="status" className="text-sm text-amber-500">{!page ? '正在读取本版评审…' : exactReviews.length ? `第${fixedTarget.version}版已有 ${exactReviews.length} 份审读；请查看问题、检查范围和复查记录，记录存在不代表通过。` : page.nextCursor ? '已加载记录尚未找到本版审读；请继续读取。' : `第${fixedTarget.version}版尚无整段评审；旧版结论不自动沿用。`}</p>}
    {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
    {pending && <Button disabled={busy} onClick={() => void write(pending.path, {})}>核对并重试上次保存</Button>}
    <Button variant="outline" size="sm" disabled={disabled} onClick={() => setRefresh(value => value + 1)}>重新读取审读</Button>
    <fieldset disabled={disabled} className="space-y-3"><details><summary className="cursor-pointer text-sm">添加审读意见</summary><div className="mt-3 space-y-2">
      {!fixedTarget && <label className="block text-sm">审读对象<select aria-label="审读对象" className="ml-2 rounded-md border bg-background p-1" value={selected} onChange={event => setSelected(event.target.value)}><option value="">请选择</option>{targets.map(row => <option key={`${row.target.kind}:${row.target.ref}`} value={row.target.ref}>{row.label}</option>)}</select></label>}
      {content?.nextCursor && <p className="text-xs">对象来自已读取内容；其他场次可在阅读页继续加载后选择。</p>}
      <label className="block text-sm"><input type="checkbox" checked={hasIssue} onChange={event => setHasIssue(event.target.checked)} /> 记录具体问题</label>
      {([['创作目标', goal, setGoal], ['本次审读范围', coverage, setCoverage], ['具体观察', observation, setObservation], ['判断依据', basis, setBasis], ['修改建议（可选）', suggestion, setSuggestion], ['引用原文（可选）', excerpt, setExcerpt]] as const).map(([label, value, set]) => <label key={label} className="block text-sm">{label}<textarea aria-label={label} className="mt-1 w-full rounded-md border bg-background p-2" rows={2} maxLength={4000} value={value} onChange={event => set(event.target.value)} /></label>)}
      <div className="space-y-2 rounded-md border p-2"><p className="text-xs">检查范围可单独记录。已检查不等于无问题，空问题列表不等于通过。</p><input aria-label="检查项" placeholder="检查项，例如柱边到门外的空间衔接" className="w-full rounded-md border bg-background p-2" value={checkArea} onChange={event => setCheckArea(event.target.value)} maxLength={4000} /><select aria-label="检查范围状态" className="rounded-md border bg-background p-1" value={checkStatus} onChange={event => setCheckStatus(event.target.value as keyof typeof checkStatuses)}>{Object.entries(checkStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><textarea aria-label="检查依据与局限" placeholder="实际检查了什么，哪些仍无法确认" className="w-full rounded-md border bg-background p-2" value={checkObservation} onChange={event => setCheckObservation(event.target.value)} maxLength={4000} /></div>
      <Button size="sm" disabled={!target || !goal.trim() || !coverage.trim() || (hasIssue && (!observation.trim() || !basis.trim())) || ((!hasIssue || !!checkArea.trim() || !!checkObservation.trim()) && (!checkArea.trim() || !checkObservation.trim()))} onClick={() => void write('/api/reviews/save', { target, goal, coverage, issues: hasIssue ? [{ observation, basis, ...(suggestion.trim() ? { suggestion } : {}), ...(excerpt.trim() ? { excerpt } : {}) }] : [], ...(checkArea.trim() ? { checks: [{ area: checkArea, status: checkStatus, observation: checkObservation }] } : {}) })}>保存审读意见</Button>
    </div></details>
    {rows.map(row => <article key={row.record.ref} className="space-y-2 rounded-md bg-muted/30 p-3">
      {row.kind === 'review' && <><p className="text-sm font-medium">审读 · {basisButton(row.record.basis.target, row.record.basis.label)}{!row.current && ' · 原稿已有变化'}</p><p className="text-sm">目标：{row.record.goal}；范围：{row.record.coverage}</p>{row.record.checks?.map((check, index) => <p key={index} className="text-sm">{check.area} · {checkStatuses[check.status]}：{check.observation}</p>)}{!row.record.issues.length && <p className="text-xs text-muted-foreground">此记录未列具体问题；仅在上述范围内成立，不表示整段或实片通过。</p>}{row.record.issues.map(item => <div key={item.issueRef} className="space-y-1 border-t pt-2"><p className="text-sm">{item.observation}</p>{item.excerpt && <blockquote className="text-sm">原文：{item.excerpt}</blockquote>}<p className="text-xs text-muted-foreground">依据：{item.basis}</p>{item.suggestion && <p className="text-sm">建议：{item.suggestion}</p>}<Button variant="outline" size="sm" onClick={() => { setIssue({ issueRef: item.issueRef, target: row.record.basis.target }); setReason(''); setChanges(''); }}>记录取舍或关联返修</Button></div>)}</>}
      {row.kind === 'decision' && <><p className="text-sm font-medium">取舍 · {row.record.source.note}</p>{row.record.choices.map(item => <p key={item.issueRef} className="text-sm">{choices[item.choice]}：{item.reason}<span className="block text-xs text-muted-foreground">针对：{rows.flatMap(row => row.kind === 'review' ? row.record.issues : []).find(issue => issue.issueRef === item.issueRef)?.observation ?? '相关意见可继续加载查看'}</span></p>)}</>}
      {row.kind === 'revision' && <><p className="text-sm font-medium">返修 · {basisButton(row.record.after.target, row.record.after.label)}{!row.current && ' · 返修稿已有更新'}</p><p className="text-sm">{row.record.changes}</p><Button size="sm" variant="outline" onClick={() => { setRevisionRef(row.record.ref); setFindingIssue(row.record.issueRefs[0] ?? ''); setFinding(''); setNewConcern(''); }}>复查这份返修稿</Button></>}
      {row.kind === 'recheck' && <><p className="text-sm font-medium">复查 · {basisButton(row.record.basis.target, row.record.basis.label)}{!row.current && ' · 仅适用于当时版本'}</p>{row.record.findings.map(item => <p key={item.issueRef} className="text-sm">{statuses[item.status]}：{item.observation}</p>)}{row.record.newConcerns.map((note, index) => <p key={index} className="text-sm">新问题：{note}</p>)}</>}
      <p className="text-xs text-muted-foreground">{row.record.source.kind === 'ai' ? 'AI意见' : '用户记录'} · {row.record.createdAt.slice(0, 16)}</p>
    </article>)}
    {issue && <div className="space-y-3 rounded-md border p-3"><label className="text-sm">如何处理<select aria-label="审读取舍" className="ml-2 rounded-md border bg-background p-1" value={choice} onChange={event => setChoice(event.target.value as keyof typeof choices)}>{Object.entries(choices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <textarea aria-label="取舍理由" className="w-full rounded-md border bg-background p-2" placeholder="取舍理由" maxLength={4000} value={reason} onChange={event => setReason(event.target.value)} /><Button size="sm" disabled={!reason.trim()} onClick={() => void write('/api/reviews/decision/save', { choices: [{ issueRef: issue.issueRef, choice, reason }] })}>保存取舍</Button>
      <textarea aria-label="返修改动说明" className="w-full rounded-md border bg-background p-2" placeholder="实际改稿后，说明改了什么" maxLength={4000} value={changes} onChange={event => setChanges(event.target.value)} /><Button size="sm" disabled={!changes.trim() || !targets.some(row => row.target.ref === issue.target.ref && row.target.kind === issue.target.kind)} onClick={() => void write('/api/reviews/revision/save', { issueRefs: [issue.issueRef], target: targets.find(row => row.target.ref === issue.target.ref && row.target.kind === issue.target.kind)!.target, changes })}>关联当前返修稿</Button>
      <Button size="sm" variant="ghost" onClick={() => setIssue(undefined)}>关闭</Button><p className="text-xs text-muted-foreground">接受建议不会自动改稿；可在 AI 客户端完成授权修改后刷新，再关联当前版本。</p>
    </div>}
    {revision && <div className="space-y-2 rounded-md border p-3"><label className="block text-sm">复查问题<select aria-label="复查问题" className="ml-2 rounded-md border bg-background p-1" value={findingIssue} onChange={event => setFindingIssue(event.target.value)}>{revision.issueRefs.map((ref, index) => <option key={ref} value={ref}>{rows.flatMap(row => row.kind === 'review' ? row.record.issues : []).find(item => item.issueRef === ref)?.observation ?? `意见${index + 1}`}</option>)}</select></label>
      <select aria-label="复查结论" className="rounded-md border bg-background p-1" value={status} onChange={event => setStatus(event.target.value as keyof typeof statuses)}>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      <textarea aria-label="复查观察" className="w-full rounded-md border bg-background p-2" maxLength={4000} value={finding} onChange={event => setFinding(event.target.value)} placeholder="对这份准确版本的具体观察" /><textarea aria-label="新增问题" className="w-full rounded-md border bg-background p-2" maxLength={4000} value={newConcern} onChange={event => setNewConcern(event.target.value)} placeholder="修改带来的新问题（可选）" />
      <Button size="sm" disabled={!finding.trim() || !findingIssue} onClick={() => void write('/api/reviews/recheck/save', { revisionRef, findings: [{ issueRef: findingIssue, status, observation: finding }], newConcerns: newConcern.trim() ? [newConcern] : [] })}>保存复查</Button><Button size="sm" variant="ghost" onClick={() => setRevisionRef('')}>关闭</Button>
    </div>}
    </fieldset>{page?.nextCursor && <Button size="sm" variant="outline" disabled={disabled} onClick={() => void more()}>继续读取审读记录</Button>}
  </details>;
}
