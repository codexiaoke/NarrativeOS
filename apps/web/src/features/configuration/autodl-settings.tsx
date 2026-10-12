import { useEffect, useState } from 'react';
import { AutoDLSettingsOutputSchema, AutoDLListOutputSchema, AutoDLPowerOutputSchema, AutoDLApplicationCheckOutputSchema, type AutoDLSettingsOutput, type AutoDLListOutput, type AutoDLSettingsInput } from '@narrativeos/contracts/configuration/autodl';
import type { ConfigurationOutput } from '@narrativeos/contracts/configuration';
import { api } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RecommendedWorkflowSettings } from './recommended-workflow-settings';
import { AutoDLCreateForm } from './autodl-create-form';
import type { RecommendedWorkflowManifest } from '@narrativeos/contracts/production/recommended-workflows';

export function AutoDLSettings({ configuration, onChanged, onWorkflowSelected }: { configuration: ConfigurationOutput; onChanged(): Promise<void>; onWorkflowSelected(): void }) {
  const [data, setData] = useState<AutoDLSettingsOutput>();
  const [token, setToken] = useState('');
  const [instances, setInstances] = useState<AutoDLListOutput>();
  const [instanceUuid, setInstanceUuid] = useState('');
  const [serverRef, setServerRef] = useState('');
  const [presetBinding, setPresetBinding] = useState<{ presetRef: string; presetVersion: string }>();
  const [presets, setPresets] = useState<RecommendedWorkflowManifest[]>([]);
  const [autoStop, setAutoStop] = useState(false); const [minutes, setMinutes] = useState(5);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [feedbackArea, setFeedbackArea] = useState<'general' | 'binding'>('general');
  const servers = [...(configuration.configuration.comfyui.servers ?? [])];
  if (configuration.configuration.comfyui.apiUrl) servers.unshift({ serverRef: 'comfy:legacy', name: '原 ComfyUI 地址', apiUrl: configuration.configuration.comfyui.apiUrl, enabled: true, maxConcurrent: 1 });
  function apply(value: AutoDLSettingsOutput) { setData(value); setInstanceUuid(value.binding?.instanceUuid ?? ''); setServerRef(value.binding?.serverRef ?? ''); setPresetBinding(value.binding?.recommendedPreset); setAutoStop(value.idleShutdownMinutes !== null); setMinutes(value.idleShutdownMinutes ?? 5); }
  async function read() { const value = await api('/api/autodl/settings/read', {}, AutoDLSettingsOutputSchema); apply(value); }
  useEffect(() => { if (location.hash === '#autodl-settings') document.getElementById('autodl-settings')?.scrollIntoView({ block: 'start' }); }, []);
  useEffect(() => { void read().catch(e => setError(e instanceof Error ? e.message : '读取 AutoDL 设置失败。')); }, [configuration.revision]);
  async function run(action: () => Promise<void>, area: 'general' | 'binding' = 'general') { setFeedbackArea(area); setBusy(true); setError(''); setNotice(''); try { await action(); } catch (e) { setError(e instanceof Error ? e.message : '操作未能完成。'); } finally { setBusy(false); } }
  async function save(changes: Omit<AutoDLSettingsInput, 'expectedRevision'>) {
    if (!data) return;
    const value = await api('/api/autodl/settings/save', { ...changes, expectedRevision: data.revision }, AutoDLSettingsOutputSchema);
    apply(value); setToken(''); await onChanged(); setNotice('AutoDL 设置已保存。');
  }
  async function list(page = 1) { setInstances(await api('/api/autodl/instances/read', { page }, AutoDLListOutputSchema)); }
  async function saveBinding() {
    if (!instanceUuid) throw new Error('请先点击上方实例卡片，选择要绑定的 AutoDL 实例。');
    if (!serverRef) throw new Error('请选择对应的 ComfyUI 服务器；没有可选项时，先在上方保存并启用服务器。');
    if (autoStop && (!Number.isInteger(minutes) || minutes < 1 || minutes > 120)) throw new Error('持续空闲分钟数请填写 1–120 的整数。');
    await save({ binding: { instanceUuid, serverRef, ...(presetBinding ? { recommendedPreset: presetBinding } : {}) }, idleShutdownMinutes: autoStop ? minutes : null });
  }
  async function power(action: 'start' | 'stop') {
    if (!data?.binding) return;
    const value = await api('/api/autodl/power', { action, instanceUuid: data.binding.instanceUuid, expectedRevision: data.revision }, AutoDLPowerOutputSchema);
    setNotice(value.message); setData(await api('/api/autodl/settings/read', {}, AutoDLSettingsOutputSchema));
  }
  const state = data?.monitor.status;
  return <section id="autodl-settings" aria-label="AutoDL 算力与费用控制" className="mt-6 space-y-5 rounded-xl border p-5">
    <div><h2 className="font-medium">AutoDL 算力与费用控制</h2><p className="mt-2 text-sm text-muted-foreground">先在本机准备剧本、参考素材和工作流，再按需开机。生成结果下载完成后，可自动关闭空闲实例。</p></div>
    {feedbackArea === 'general' && <>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}</>}
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(() => save({ token: token.trim() })); }}>
      <label className="block text-sm">开发者 Token <span className="text-muted-foreground">{data?.tokenConfigured ? '（已配置；留空不替换）' : '（尚未配置）'}</span><Input aria-label="AutoDL 开发者 Token" type="password" autoComplete="new-password" value={token} onChange={e => setToken(e.target.value)} maxLength={4096} placeholder={data?.tokenConfigured ? '输入新 Token 才会替换' : '粘贴 AutoDL 开发者 Token'} disabled={busy} /></label>
      <p className="text-xs text-muted-foreground">Token 保存在本机受限配置文件，保存后不回显，也不会交给创作模型。<a className="underline" href="https://www.autodl.com/console/center/settings/token" target="_blank" rel="noreferrer">前往 AutoDL 获取 Token</a></p>
      <div className="flex flex-wrap gap-2"><Button disabled={busy || !data || !token.trim()} type="submit">保存 Token</Button><Button disabled={busy || !data?.tokenConfigured} type="button" variant="outline" onClick={() => void run(() => list())}>测试连接并读取实例</Button><Button disabled={busy || !data?.tokenConfigured} type="button" variant="ghost" onClick={() => void run(() => save({ clearToken: true }))}>清除 Token 并解除绑定</Button></div>
    </form>
    <RecommendedWorkflowSettings onCatalog={setPresets} onSelected={selected => { setPresetBinding(selected); onWorkflowSelected(); }} />
    <AutoDLCreateForm {...(data ? { settings: data } : {})} onCreated={async () => { await read(); await list(); }} />
    {instances && <div className="space-y-3"><p className="text-sm">连接成功 · 第 {instances.page} / {Math.max(1, instances.totalPages)} 页</p>
      {!instances.instances.length && <p className="text-sm text-muted-foreground">此页没有应用实例。请先在 AutoDL 控制台创建并安装所需应用。</p>}
      {!!instances.instances.length && <p className="text-sm">点击下方卡片选择实例，再保存绑定。选择和保存不会开机计费。</p>}
      <div className="space-y-2">{instances.instances.map(row => <label key={row.instanceUuid} className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm focus-within:ring-2 focus-within:ring-ring ${instanceUuid === row.instanceUuid ? 'border-primary bg-primary/10' : 'hover:bg-accent'}`}><input type="radio" name="autodl-instance" aria-label={`选择实例 ${row.instanceUuid}`} value={row.instanceUuid} checked={instanceUuid === row.instanceUuid} disabled={busy} onChange={() => { setInstanceUuid(row.instanceUuid); setError(''); setNotice(''); }} /><span><span className="block font-medium">{row.name || row.instanceUuid}</span><span className="block text-muted-foreground">{row.application} {row.applicationVersion ?? ''} · {row.gpu} · {row.region} · {row.status}</span><span className="block text-xs text-muted-foreground">{row.instanceUuid}{row.startedAt ? ` · 最近开机 ${new Date(row.startedAt).toLocaleString('zh-CN')}` : ''}</span><span className="mt-2 block font-medium text-primary">{instanceUuid === row.instanceUuid ? '已选择此实例' : '选择此实例'}</span></span></label>)}</div>
      <div className="flex gap-2"><Button size="sm" variant="outline" disabled={busy || instances.page <= 1} onClick={() => void run(() => list(instances.page - 1))}>上一页</Button><Button size="sm" variant="outline" disabled={busy || instances.page >= instances.totalPages} onClick={() => void run(() => list(instances.page + 1))}>下一页</Button></div>
    </div>}
    {(instances || data?.binding) && <form noValidate className="space-y-3 border-t pt-4" onSubmit={e => { e.preventDefault(); void run(saveBinding, 'binding'); }}>
      <p className="text-sm">所选实例：{instanceUuid || '请先选择'}</p>
      <label className="flex gap-2 text-sm"><input type="checkbox" aria-label="绑定时核对推荐应用版本" checked={!!presetBinding} disabled={busy || !presets.length} onChange={e => setPresetBinding(e.target.checked && presets[0] ? { presetRef: presets[0].presetRef, presetVersion: presets[0].version } : undefined)} />绑定时核对推荐应用的固定版本</label>
      {presetBinding && <select aria-label="绑定实例的推荐版本" className="w-full rounded-md border bg-background p-2 text-sm" value={JSON.stringify([presetBinding.presetRef, presetBinding.presetVersion])} disabled={busy} onChange={e => { const selected = presets.find(row => JSON.stringify([row.presetRef, row.version]) === e.target.value); if (selected) setPresetBinding({ presetRef: selected.presetRef, presetVersion: selected.version }); }}>{presets.map(row => <option key={`${row.presetRef}:${row.version}`} value={JSON.stringify([row.presetRef, row.version])}>{row.application.uuid}:{row.application.version} · 配套 {row.version}</option>)}</select>}
      {presetBinding && <Button type="button" size="sm" variant="outline" disabled={busy || !instanceUuid} onClick={() => void run(async () => { const checked = await api('/api/autodl/application/check', { instanceUuid, presetRef: presetBinding.presetRef, expectedPresetVersion: presetBinding.presetVersion }, AutoDLApplicationCheckOutputSchema); setNotice(`${checked.applicationUuid ?? '未知应用'}:${checked.applicationVersion ?? '未知版本'} · ${checked.message}`); }, 'binding')}>核对实际应用版本</Button>}
      <label className="block text-sm">对应的 ComfyUI 服务器<select aria-label="AutoDL 对应的 ComfyUI 服务器" className="mt-1 w-full rounded-md border bg-background p-2" value={serverRef} disabled={busy} required onChange={e => setServerRef(e.target.value)}><option value="">选择已保存的服务器</option>{servers.filter(s => s.enabled).map(s => <option key={s.serverRef} value={s.serverRef}>{s.name} · {s.apiUrl}</option>)}</select></label>
      <p className="text-xs text-muted-foreground">先在上方保存这台实例的 ComfyUI API 地址，再绑定。实例与地址必须对应，软件不会改写你的工作流。</p>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={autoStop} disabled={busy} onChange={e => setAutoStop(e.target.checked)} />这台实例由 NarrativeOS 独占使用，启用空闲自动关机</label>
      {autoStop && <label className="block text-sm">持续空闲分钟数<Input aria-label="空闲关机分钟数" className="mt-1 w-24" type="number" min={1} max={120} required value={minutes} disabled={busy} onChange={e => setMinutes(Number(e.target.value))} /></label>}
      <p className="text-xs text-muted-foreground">本机任务结束、视频已取回且 ComfyUI 队列为空后才开始计时；检查失败时保留开机状态。需要本机服务持续运行并能连接服务器。关机保留实例，不释放数据。</p>
      {!instanceUuid && <p className="text-sm text-muted-foreground">尚未选择实例：请先点击上方的实例卡片。</p>}
      {feedbackArea === 'binding' && <>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}</>}
      <div className="flex gap-2"><Button type="submit" disabled={busy || !data}>保存实例与关机设置</Button>{data?.binding && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => save({ binding: null }))}>解除绑定</Button>}</div>
    </form>}
    {data?.binding && <div className="space-y-3 border-t pt-4"><p className="text-sm font-medium">{data.binding.serverName} · {state}</p><p role="status" className="text-sm">{data.monitor.message}</p><p className="text-xs text-muted-foreground">未完成任务：{data.monitor.pendingJobs}{data.monitor.idleSince ? ` · 空闲开始 ${new Date(data.monitor.idleSince).toLocaleTimeString('zh-CN')}` : ''}</p>
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => void run(async () => { apply(await api('/api/autodl/status', {}, AutoDLSettingsOutputSchema)); })}>检查实例状态</Button><Button disabled={busy || !['stopped', 'shutdown'].includes(state ?? '')} onClick={() => void run(() => power('start'))}>开机 · 开始计费</Button><Button variant="outline" disabled={busy || state !== 'running' || data.monitor.pendingJobs > 0} onClick={() => void run(() => power('stop'))}>检查队列并关机</Button></div>
      <p className="text-xs text-muted-foreground">排队任务不会自动开机。计费单价和周期以 AutoDL 控制台为准。</p>
    </div>}
    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void run(read)}>重新读取设置</Button>
  </section>;
}
