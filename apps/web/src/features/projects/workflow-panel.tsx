import { GlobalWorkflowWriteOutputSchema, type GlobalWorkflowRegisterInput } from '@narrativeos/contracts/production/workflows';
import { useRef, useState } from 'react';
import { ProductionWriteOutputSchema, WorkflowCheckOutputSchema, type ProductionReadOutput, type WorkflowCheckOutput, type WorkflowRegisterInput } from '@narrativeos/contracts/production';
import { api, ApiError } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buildWorkflowRegistration, emptyMapping, mappingFromSaved, parseWorkflowFile, type WorkflowFile, type WorkflowField, type MappingDraft } from './workflow-import-model';
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法完成工作流操作。';
const control = 'w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm';

function PortSelect({ label, fields, value, onChange, numeric = false }: { label: string; fields: WorkflowField[]; value: string; onChange(value: string): void; numeric?: boolean }) {
  return <label className="block min-w-0 space-y-1 text-sm"><span>{label}</span><select className={control} aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
    <option value="">请选择输入字段</option>{fields.filter(field => numeric ? field.numeric : typeof field.value === 'string').map(field => <option key={field.key} value={field.key}>{field.nodeLabel} · {field.label}（节点 {field.port.nodeId}）</option>)}
  </select></label>;
}
function Mirrors({ label, fields, value, onChange }: { label: string; fields: WorkflowField[]; value: string[]; onChange(value: string[]): void }) {
  return <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{label} · 已选 {value.length} 项</summary><p className="my-1">仅用于同一内容需要传入多个现有字段的工作流。按住 Ctrl 或 ⌘ 可多选。</p><select multiple size={4} aria-label={label} className={control} value={value} onChange={event => onChange([...event.target.selectedOptions].map(option => option.value))}>
    {fields.filter(field => typeof field.value === 'string').map(field => <option key={field.key} value={field.key}>{field.nodeLabel} · {field.label}（节点 {field.port.nodeId}）</option>)}
  </select></details>;
}
export function WorkflowPanel({ scopeRef, data, onChanged, serverRef, serverUrl, libraryMode = false }: { scopeRef?: string; libraryMode?: boolean; data: Pick<ProductionReadOutput, 'revision' | 'workflows' | 'globalWorkflowRevision' | 'defaultWorkflowRef'>; onChanged(): void; serverRef?: string; serverUrl?: string }) {
  const [open, setOpen] = useState(false), [file, setFile] = useState<WorkflowFile>(), [draft, setDraft] = useState<MappingDraft>(emptyMapping());
  const [editing, setEditing] = useState<ProductionReadOutput['workflows'][number]>();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [shareAsDefault, setShareAsDefault] = useState(false);
  const [checks, setChecks] = useState<Record<string, WorkflowCheckOutput>>({});
  const pending = useRef<{ signature: string; input: WorkflowRegisterInput | GlobalWorkflowRegisterInput } | undefined>(undefined);
  const pendingLibrary = useRef<{ signature: string; path: string; input: Record<string, unknown> } | undefined>(undefined);
  const change = <K extends keyof MappingDraft>(key: K, value: MappingDraft[K]) => setDraft(old => ({ ...old, [key]: value }));
  const workflows = [...new Set(data.workflows.map(row => row.workflowRef))].map(ref => data.workflows.filter(row => row.workflowRef === ref).reduce((a, b) => b.version > a.version ? b : a));
  const fields = file?.fields ?? [];
  async function chooseFile(selected?: File) {
    if (!selected) return;
    setBusy(true); setError(''); setFile(undefined); setNotice('');
    try {
      if (selected.size > 4_000_000) throw new Error('请选择 4 MB 以内的 API JSON 文件。');
      const loaded = parseWorkflowFile(selected.name, await selected.text());
      setFile(loaded); setDraft(editing ? mappingFromSaved(editing) : emptyMapping(selected.name.replace(/\.json$/i, '')));
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  function buildInput(): WorkflowRegisterInput | GlobalWorkflowRegisterInput {
    const common = buildWorkflowRegistration(file!, draft, scopeRef ?? 'global-workflows', data.revision, crypto.randomUUID());
    if (libraryMode || editing?.libraryScope === 'global') {
      const { scopeRef: _scope, expectedProductionRevision: _revision, ...fields } = common;
      return { ...fields, expectedLibraryRevision: libraryMode ? data.revision : data.globalWorkflowRevision!, setDefault: shareAsDefault };
    }
    return common;
  }
  async function libraryAction(action: 'publish' | 'default', workflowRef: string | null, version?: number) {
    setBusy(true); setError(''); setNotice('');
    try {
      const signature = JSON.stringify({ action, scopeRef, workflowRef, version });
      const common = { expectedLibraryRevision: libraryMode ? data.revision : data.globalWorkflowRevision!, idempotencyKey: crypto.randomUUID() };
      const request = pendingLibrary.current?.signature === signature ? pendingLibrary.current : { signature,
        path: action === 'publish' ? '/api/workflows/global/publish' : '/api/workflows/global/default',
        input: action === 'publish' ? { ...common, scopeRef, workflowRef, expectedWorkflowVersion: version } : { ...common, workflowRef } };
      pendingLibrary.current = request;
      await api(request.path, request.input, GlobalWorkflowWriteOutputSchema); pendingLibrary.current = undefined;
      setNotice(action === 'publish' ? '已共享到全局库，其他作品可以直接使用。' : '全局默认工作流已更新。已保存的方案和任务保留原版本。'); onChanged();
    } catch (error) { setError(message(error)); if (error instanceof ApiError && error.status >= 400 && error.status < 500) { pendingLibrary.current = undefined; if (error.code === 'REVISION_CONFLICT') onChanged(); } }
    finally { setBusy(false); }
  }
  async function save() {
    if (!file) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const signature = JSON.stringify({ scopeRef, libraryMode, editing: editing?.workflowRef, shareAsDefault, file: file.apiJson, fileName: file.fileName, draft });
      // Reuse the exact request after a lost response; the service replays it without importing twice.
      const input = pending.current?.signature === signature ? pending.current.input : buildInput();
      pending.current = { signature, input };
      await api(libraryMode || editing?.libraryScope === 'global' ? '/api/workflows/global/register' : '/api/production/workflow/register', input, ProductionWriteOutputSchema);
      pending.current = undefined; setOpen(false); setFile(undefined); setEditing(undefined); setNotice('工作流已保存。可检查服务器兼容性，再由创作客户端绑定镜头和素材。'); onChanged();
    } catch (error) {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        pending.current = undefined;
        if (error.code === 'REVISION_CONFLICT') onChanged();
      }
      setError(message(error));
    } finally { setBusy(false); }
  }
  async function check(workflow: ProductionReadOutput['workflows'][number]) {
    setBusy(true); setError('');
    try {
      const result = await api(libraryMode ? '/api/workflows/global/check' : '/api/production/workflow/check', { ...(libraryMode ? {} : { scopeRef }), workflowRef: workflow.workflowRef, expectedWorkflowVersion: workflow.version, ...(serverRef ? { serverRef } : {}) }, WorkflowCheckOutputSchema);
      setChecks(previous => ({ ...previous, [workflow.workflowRef]: result }));
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  function begin(workflow?: ProductionReadOutput['workflows'][number]) {
    setShareAsDefault(false); setEditing(workflow); setFile(undefined); setDraft(workflow ? mappingFromSaved(workflow) : emptyMapping()); setOpen(true); setError(''); setNotice(''); pending.current = undefined;
  }
  return <section aria-label="API 工作流" className="shot-entry space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="font-medium">{libraryMode ? '全局视频工作流' : 'API 工作流'}</h4><p className="text-sm text-muted-foreground">上传 ComfyUI 导出的 API JSON，选择需要传入内容的现有输入。每次生成最长15秒。{libraryMode ? '全局项供所有作品共用。' : '全局项与作品项均可选用。'}</p></div><Button variant="outline" disabled={busy} onClick={() => begin()}>导入工作流</Button></div>
    {data.defaultWorkflowRef && <p className="text-sm text-muted-foreground">全局默认：{workflows.find(row => row.workflowRef === data.defaultWorkflowRef)?.name ?? '已设置'}{libraryMode && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void libraryAction('default', null)}>清除默认</Button>}</p>}
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}{notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
    {!workflows.length && !open && <p className="text-sm text-muted-foreground">还没有工作流。请先从 ComfyUI 导出 API 格式，再在这里上传。</p>}
    {workflows.map(workflow => { const result = checks[workflow.workflowRef]; const current = result?.checkedWorkflowVersion === workflow.version && result.serverRef === serverRef && result.providerUrl === serverUrl;
      return <article key={workflow.workflowRef} className="space-y-2 rounded-md border p-3 text-sm"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{workflow.name} · 第 {workflow.version} 版 · {workflow.libraryScope === 'global' ? '全局' : '本作品'}{workflow.workflowRef === data.defaultWorkflowRef ? ' · 默认' : ''}</p><p className="break-all text-xs text-muted-foreground">{workflow.importedFileName ?? '历史工作流 · 需重新导入原始 API 文件'}</p></div><div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => void check(workflow)}>检查服务器</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => begin(workflow)}>重新映射</Button>{workflow.libraryScope === 'global' ? <Button size="sm" variant="outline" disabled={busy || workflow.workflowRef === data.defaultWorkflowRef} onClick={() => void libraryAction('default', workflow.workflowRef)}>设为全局默认</Button> : <Button size="sm" variant="outline" disabled={busy} onClick={() => void libraryAction('publish', workflow.workflowRef, workflow.version)}>共享到全局</Button>}</div></div>
        <p className="text-xs text-muted-foreground">{workflow.imageSlots.length} 个图片输入 · {workflow.referenceMediaSlots?.length ?? 0} 个音视频输入 · {workflow.latentSlots?.length ?? 0} 个潜空间输入 · {workflow.durationControl ? `按${workflow.durationControl.unit === 'seconds' ? '秒' : '帧'}调整片长` : '使用原图固定片长'}</p>
        {workflow.continuationControls && <p className="text-xs text-muted-foreground">原图续接策略：{workflow.continuationControls.strategy === 'guide' ? '尾部引导' : workflow.continuationControls.strategy === 'masked' ? '潜空间遮罩续接' : '引导与重绘'} · 节点能力仍须检查和实测。</p>}
        {!![...workflow.imageSlots, ...(workflow.referenceMediaSlots ?? [])].length && <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">{[...workflow.imageSlots, ...(workflow.referenceMediaSlots ?? [])].map(slot => <li key={slot.slotId}>{slot.label} · {slot.optional ? '可选' : '必填'}</li>)}</ul>}
        {current && result && <div role="status" className={result.status === 'ready' ? 'text-emerald-300' : 'text-amber-300'}><p>{result.message}</p>{result.issues.length > 0 && <ul className="mt-1 list-inside list-disc">{result.issues.map((issue, index) => <li key={index}>节点 {issue.nodeId}：{issue.description}</li>)}</ul>}{result.truncated && <p>缺项较多，此处展示前200项。</p>}<p className="mt-1 text-xs text-muted-foreground">检查时间：{new Date(result.checkedAt).toLocaleString()} · 更换服务器或安装模型后请重新检查。</p></div>}
      </article>;
    })}
    {open && <form className="space-y-5 rounded-md border p-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        {(libraryMode || editing?.libraryScope === 'global') && <label className="flex gap-2 text-sm"><input type="checkbox" checked={shareAsDefault} onChange={event => setShareAsDefault(event.target.checked)} />保存后设为全局默认工作流</label>}
        <div className="space-y-2"><p className="font-medium">{editing ? `重新映射：${editing.name}` : '导入原始 API 文件'}</p>{editing && <p className="text-xs text-muted-foreground">请上传同一份原始 API 图。不同的图请使用“导入工作流”保存为另一份。</p>}
          <input type="file" accept=".json,application/json" aria-label="选择 API JSON 文件" className="block max-w-full text-sm" onChange={event => void chooseFile(event.target.files?.[0])} />
          {file && <p className="text-xs text-muted-foreground">{file.fileName} · {Object.keys(file.graph).length} 个节点 · {file.fields.length} 个可选输入字段</p>}
        </div>
        {file && <>
          <div className="grid gap-3 md:grid-cols-2"><div className="space-y-1"><Label htmlFor="workflow-name">工作流名称</Label><Input id="workflow-name" value={draft.name} maxLength={200} onChange={event => change('name', event.target.value)} required /></div>
            <label className="space-y-1 text-sm"><span>视频输出节点</span><select aria-label="视频输出节点" value={draft.output} className={control} onChange={event => change('output', event.target.value)} required><option value="">选择保存视频的节点</option>{Object.entries(file.graph).map(([id, node]) => <option key={id} value={id}>{typeof node._meta?.title === 'string' ? node._meta.title : node.class_type}（节点 {id}）</option>)}</select></label>
            <label className="space-y-1 text-sm"><span>附加输出资料</span><select aria-label="附加输出资料" value={draft.outputPack} className={control} onChange={event => change('outputPack', event.target.value)}><option value="">仅保存视频</option>{Object.entries(file.graph).filter(([, node]) => node.class_type === 'NarrativeOSOutputPack').map(([id]) => <option key={id} value={id}>保存画面、原声与生成资料（节点 {id}）</option>)}</select></label>
            <PortSelect label="主提示词输入" fields={fields} value={draft.prompt} onChange={value => change('prompt', value)} />
            <PortSelect label="负面提示词输入（可不选）" fields={fields} value={draft.negative} onChange={value => change('negative', value)} />
          </div>
          <details className="space-y-3 text-sm"><summary className="cursor-pointer">共享提示与镜像输入</summary><PortSelect label="全局提示词输入（可不选）" fields={fields} value={draft.global} onChange={value => change('global', value)} /><Mirrors label="主提示词镜像" fields={fields} value={draft.promptMirrors} onChange={value => change('promptMirrors', value)} /><Mirrors label="负面提示词镜像" fields={fields} value={draft.negativeMirrors} onChange={value => change('negativeMirrors', value)} /></details>
          <div className="space-y-3"><h5 className="font-medium">片长</h5><label className="block space-y-1 text-sm"><span>原图怎样控制片长</span><select className={control} aria-label="片长控制方式" value={draft.durationMode} onChange={event => change('durationMode', event.target.value as MappingDraft['durationMode'])}><option value="fixed">固定帧数与帧率</option><option value="seconds">可传入秒数</option><option value="frames">可传入帧数</option></select></label>
            {draft.durationMode !== 'fixed' && <div className="grid gap-3 md:grid-cols-2"><PortSelect label="片长输入" fields={fields} numeric value={draft.duration} onChange={value => change('duration', value)} /><div className="grid grid-cols-2 gap-2"><label className="text-sm">最小值<Input aria-label="片长最小值" type="number" step="any" value={draft.minimum} onChange={event => change('minimum', event.target.value)} /></label><label className="text-sm">最大值<Input aria-label="片长最大值" type="number" step="any" value={draft.maximum} onChange={event => change('maximum', event.target.value)} /></label></div>{draft.durationMode === 'seconds' && <label className="text-sm"><input type="checkbox" checked={draft.integer} onChange={event => change('integer', event.target.checked)} /> 原图只接受整数秒</label>}</div>}
            <div className="grid gap-3 md:grid-cols-2"><PortSelect label={draft.durationMode === 'seconds' ? '帧率输入（可不选）' : '帧率输入'} fields={fields} numeric value={draft.fps} onChange={value => change('fps', value)} /><PortSelect label={draft.durationMode === 'fixed' ? '总帧数输入' : '总帧数输入（可不选）'} fields={fields} numeric value={draft.frames} onChange={value => change('frames', value)} /></div>
            <p className="text-xs text-muted-foreground">片长范围按原图实际能力填写；软件提交时另执行15秒上限。帧率仅用于读取片长依据。</p>
          </div>
          <div className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h5 className="font-medium">参考素材输入</h5><Button type="button" size="sm" variant="outline" disabled={draft.references.length >= 32} onClick={() => change('references', [...draft.references, { id: crypto.randomUUID(), label: '', type: 'other', field: '', mirrors: [], optional: false, shotSlotId: '' }])}>添加参考输入</Button></div>
            {draft.references.map((row, index) => { const update = (value: Partial<typeof row>) => change('references', draft.references.map(item => item.id === row.id ? { ...item, ...value } : item)); return <div key={row.id} className="space-y-2 rounded-md border p-3"><div className="flex items-center justify-between"><p className="text-sm">参考 {index + 1}</p><Button type="button" size="sm" variant="ghost" onClick={() => change('references', draft.references.filter(item => item.id !== row.id))}>移除映射</Button></div><div className="grid gap-3 md:grid-cols-2"><Input aria-label={`参考 ${index + 1} 用途`} placeholder="用途，例如人物、场景、音色" value={row.label} maxLength={120} onChange={event => update({ label: event.target.value })} />
              <select aria-label={`参考 ${index + 1} 类型`} className={control} value={row.type} onChange={event => update({ type: event.target.value as typeof row.type })}>{Object.entries({ character: '人物图片', scene: '场景图片', prop: '道具图片', storyboard: '分镜图片（不用于新生成）', other: '其他图片', audio: '音频参考', video: '视频参考' }).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
              <PortSelect label={`参考 ${index + 1} 文件输入`} fields={fields} value={row.field} onChange={value => update({ field: value })} />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.optional} onChange={event => update({ optional: event.target.checked })} />可选：未上传时保留原图空输入</label>
            </div><Mirrors label={`参考 ${index + 1} 镜像`} fields={fields} value={row.mirrors} onChange={value => update({ mirrors: value })} />{draft.shots.length > 0 && <select className={control} aria-label={`参考 ${index + 1} 所属镜头`} value={row.shotSlotId} onChange={event => update({ shotSlotId: event.target.value })}><option value="">全段共享参考</option>{draft.shots.map(slot => <option key={slot.id} value={slot.id}>{slot.label || '未命名镜头'}</option>)}</select>}</div>; })}
            <p className="text-xs text-muted-foreground">图片参考只用独立人物三视图、道具和无人场景，不用分镜、人物构图或视频抽帧。只登记原图已有输入；有用素材不足以满足必填槽时，需提供适用工作流，不能重复或裁剪凑数。可选输入及其镜像在原图中必须为空，并由原工作流处理空参考。</p>
          </div>
          <details className="space-y-3 text-sm"><summary className="cursor-pointer">潜空间续接输入</summary><p className="text-xs text-muted-foreground">仅登记用户原始 API 图中已有的联合音画潜空间加载与续接字段。软件不会加入节点；归档保存与实际续接执行分别核验。</p>
            <label className="flex items-center gap-2"><input type="checkbox" checked={draft.latent.enabled} onChange={event => change('latent', { ...draft.latent, enabled: event.target.checked })} />原图已有潜空间续接入口</label>
            {draft.latent.enabled && <div className="space-y-3 rounded-md border p-3"><Input aria-label="潜空间输入用途" value={draft.latent.label} maxLength={120} onChange={event => change('latent', { ...draft.latent, label: event.target.value })} />
              <div className="grid gap-3 md:grid-cols-2"><PortSelect label="潜空间文件输入" fields={fields} value={draft.latent.file} onChange={value => change('latent', { ...draft.latent, file: value })} /><PortSelect label="潜空间指纹输入" fields={fields} value={draft.latent.sha256} onChange={value => change('latent', { ...draft.latent, sha256: value })} />
                <label className="space-y-1"><span>原图续接策略</span><select aria-label="原图续接策略" className={control} value={draft.latent.strategy} onChange={event => change('latent', { ...draft.latent, strategy: event.target.value as MappingDraft['latent']['strategy'], ...(event.target.value !== 'guide_redraw' ? { redraw: '' } : {}) })}><option value="guide">尾部引导</option><option value="masked">潜空间遮罩续接</option><option value="guide_redraw">引导与重绘</option></select></label>
                <label className="space-y-1"><span>原图时间输入单位</span><select aria-label="原图时间输入单位" className={control} value={draft.latent.unit} onChange={event => change('latent', { ...draft.latent, unit: event.target.value as MappingDraft['latent']['unit'] })}><option value="seconds">秒</option><option value="frames">24帧视频帧数</option></select></label>
                <PortSelect label="续接结束点输入" fields={fields} numeric value={draft.latent.sourceEnd} onChange={value => change('latent', { ...draft.latent, sourceEnd: value })} /><PortSelect label="续接上下文长度输入" fields={fields} numeric value={draft.latent.context} onChange={value => change('latent', { ...draft.latent, context: value })} />
                <PortSelect label="续接策略输入（可不选）" fields={fields} value={draft.latent.strategyField} onChange={value => change('latent', { ...draft.latent, strategyField: value })} />{draft.latent.strategy === 'guide_redraw' && <PortSelect label="重绘强度输入" fields={fields} numeric value={draft.latent.redraw} onChange={value => change('latent', { ...draft.latent, redraw: value })} />}
                <label className="space-y-1"><span>续接运行报告节点（可不选）</span><select aria-label="续接运行报告节点（可不选）" className={control} value={draft.latent.report} onChange={event => change('latent', { ...draft.latent, report: event.target.value })}><option value="">不回收续接运行报告</option>{Object.entries(file.graph).map(([id, node]) => <option key={id} value={id}>{typeof node._meta?.title === 'string' ? node._meta.title : node.class_type}（节点{id}）</option>)}</select></label>
              </div><Mirrors label="潜空间文件镜像" fields={fields} value={draft.latent.mirrors} onChange={value => change('latent', { ...draft.latent, mirrors: value })} /><label className="flex items-center gap-2"><input type="checkbox" checked={draft.latent.optional} onChange={event => change('latent', { ...draft.latent, optional: event.target.checked })} />可选：未续接时原图支持空文件及空指纹</label>
              <p className="text-xs text-muted-foreground">格式为 NarrativeOS H3 联合音画归档；源候选、结束点、上下文和净新增区间在执行方案中明确选择。策略按原图实际能力声明。报告仅从所选节点的实际 history 回收，与潜空间归档分别保存。</p>
            </div>}
          </details>
          <details className="space-y-3"><summary className="cursor-pointer text-sm">高级：原图已有分段提示词与固定时间线</summary><p className="text-xs text-muted-foreground">仅适用于已有导演台槽位的原图。模型原生多镜头使用主提示词即可。</p>
            <Button type="button" size="sm" variant="outline" disabled={draft.shots.length >= 32} onClick={() => change('shots', [...draft.shots, { id: crypto.randomUUID(), label: '', field: '', mirrors: [], negative: '', negativeMirrors: [], start: '', length: '' }])}>添加已有镜头槽位</Button>
            {draft.shots.map((row, index) => { const update = (value: Partial<typeof row>) => change('shots', draft.shots.map(item => item.id === row.id ? { ...item, ...value } : item)); return <div key={row.id} className="space-y-2 rounded-md border p-3"><div className="flex justify-between"><p className="text-sm">镜头槽位 {index + 1}</p><Button type="button" size="sm" variant="ghost" onClick={() => { change('shots', draft.shots.filter(item => item.id !== row.id)); change('references', draft.references.map(item => item.shotSlotId === row.id ? { ...item, shotSlotId: '' } : item)); }}>移除映射</Button></div><Input aria-label={`镜头槽位 ${index + 1} 名称`} placeholder="镜头用途" value={row.label} onChange={event => update({ label: event.target.value })} /><div className="grid gap-3 md:grid-cols-2"><PortSelect label={`镜头 ${index + 1} 提示词`} fields={fields} value={row.field} onChange={value => update({ field: value })} /><PortSelect label={`镜头 ${index + 1} 负面提示（可不选）`} fields={fields} value={row.negative} onChange={value => update({ negative: value })} /><PortSelect label={`镜头 ${index + 1} 起始帧`} fields={fields} numeric value={row.start} onChange={value => update({ start: value })} /><PortSelect label={`镜头 ${index + 1} 帧数`} fields={fields} numeric value={row.length} onChange={value => update({ length: value })} /></div><Mirrors label={`镜头 ${index + 1} 提示词镜像`} fields={fields} value={row.mirrors} onChange={value => update({ mirrors: value })} /><Mirrors label={`镜头 ${index + 1} 负面提示镜像`} fields={fields} value={row.negativeMirrors} onChange={value => update({ negativeMirrors: value })} /></div>; })}
            {draft.shots.length > 0 && <div className="grid gap-3 md:grid-cols-2"><PortSelect label="已有拼接提示词输入（可不选）" fields={fields} value={draft.join} onChange={value => change('join', value)} /><label className="text-sm">原图拼接分隔符<Input aria-label="原图拼接分隔符" maxLength={8} value={draft.separator} onChange={event => change('separator', event.target.value)} /></label></div>}
          </details>
        </>}
      </fieldset>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !file}>{busy ? '处理中…' : '保存工作流'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => { setOpen(false); setFile(undefined); setEditing(undefined); }}>关闭</Button></div>
    </form>}
  </section>;
}
