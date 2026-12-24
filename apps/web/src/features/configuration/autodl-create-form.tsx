import { useEffect, useRef, useState } from 'react';
import { AutoDLCreateOutputSchema, AutoDLCreateReadOutputSchema, type AutoDLCreateInput, type AutoDLSettingsOutput } from '@narrativeos/contracts/configuration/autodl';
import { RecommendedWorkflowReadOutputSchema, type RecommendedWorkflowReadOutput } from '@narrativeos/contracts/production/recommended-workflows';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function AutoDLCreateForm({ settings, onCreated }: { settings?: AutoDLSettingsOutput; onCreated(): Promise<void> }) {
  const [presets, setPresets] = useState<RecommendedWorkflowReadOutput['presets']>([]), [selected, setSelected] = useState('');
  const [requests, setRequests] = useState<{ requestRef: string; name: string; status: string; instanceUuid?: string; applicationVersion: string }[]>([]);
  const [name, setName] = useState('NarrativeOS H3'), [gpuSpec, setGpuSpec] = useState<AutoDLCreateInput['gpuSpec']>('5090-p');
  const [gpuAmount, setGpuAmount] = useState(1), [expand, setExpand] = useState(0), [regions, setRegions] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const pending = useRef<AutoDLCreateInput | undefined>(undefined);
  async function readRequests() { setRequests((await api('/api/autodl/creation/read', {}, AutoDLCreateReadOutputSchema)).requests); }
  useEffect(() => { let active = true;
    void api('/api/workflows/recommended/read', {}, RecommendedWorkflowReadOutputSchema).then(value => { if (active) { setPresets(value.presets); setSelected(value.presets[0] ? JSON.stringify([value.presets[0].presetRef, value.presets[0].version]) : ''); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : '读取推荐资源失败。'); });
    void readRequests().catch(e => { if (active) setError(e instanceof Error ? e.message : '读取创建记录失败。'); });
    return () => { active = false; };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : '创建结果尚未确认，请核对已有请求。'); }
    finally { setBusy(false); }
  }
  async function create() {
    const preset = presets.find(row => JSON.stringify([row.presetRef, row.version]) === selected);
    if (!preset || !settings) throw new Error('请先读取推荐资源和 AutoDL 设置。');
    if (!pending.current) pending.current = { expectedRevision: settings.revision, presetRef: preset.presetRef, expectedPresetVersion: preset.version,
      idempotencyKey: crypto.randomUUID(), name, gpuSpec, gpuAmount, expandSystemDiskGb: expand, dataCenters: regions.split(',').map(row => row.trim()).filter(Boolean), chargeType: 'payg' };
    try {
      const result = await api('/api/autodl/instances/create', pending.current, AutoDLCreateOutputSchema);
      pending.current = undefined; setMessage(result.message); await readRequests();
      if (result.status === 'created') await onCreated();
    } catch (e) { if (e instanceof ApiError && e.status < 500) pending.current = undefined; throw e; }
  }
  return <details className="space-y-3 border-t pt-4" aria-label="创建推荐应用实例">
    <summary className="cursor-pointer text-sm font-medium">创建推荐应用实例 · 按量计费</summary>
    <form className="space-y-3 pt-3" onSubmit={e => { e.preventDefault(); void run(create); }}>
      <fieldset className="space-y-3" disabled={busy || !!pending.current}>
      <label className="block text-sm">固定应用版本<select aria-label="创建实例的推荐应用" className="mt-1 w-full rounded-md border bg-background p-2" value={selected} disabled={busy} onChange={e => setSelected(e.target.value)}>{presets.map(row => <option key={`${row.presetRef}:${row.version}`} value={JSON.stringify([row.presetRef, row.version])}>{row.application.uuid}:{row.application.version} · 资源 {row.version}</option>)}</select></label>
      <label className="block text-sm">实例名称<Input aria-label="新实例名称" value={name} maxLength={60} required disabled={busy} onChange={e => setName(e.target.value)} /></label>
      <label className="block text-sm">GPU规格<select aria-label="新实例 GPU 规格" className="mt-1 w-full rounded-md border bg-background p-2" value={gpuSpec} disabled={busy} onChange={e => setGpuSpec(e.target.value as AutoDLCreateInput['gpuSpec'])}>{[['5090-p', '5090-32G 性能型'], ['pro6000-p', 'PRO6000-96G 性能型'], ['h800', 'H800-80G 通用型'], ['v-48g', '4090-48G 通用型'], ['v-32g-p', '4080(S)-32G 性能型'], ['v-48g-350w', '3090-48G 通用型']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm">GPU数量<Input aria-label="新实例 GPU 数量" type="number" min={1} max={4} required value={gpuAmount} disabled={busy} onChange={e => setGpuAmount(Number(e.target.value))} /></label>
        <label className="block text-sm">系统盘扩容 GB<Input aria-label="新实例系统盘扩容" type="number" min={0} max={500} required value={expand} disabled={busy} onChange={e => setExpand(Number(e.target.value))} /></label></div>
      <label className="block text-sm">地区<select aria-label="新实例地区" className="mt-1 w-full rounded-md border bg-background p-2" value={regions} disabled={busy} onChange={e => setRegions(e.target.value)}><option value="">由平台选择</option><option value="westDC3">西北区</option><option value="beijingDC2">北京区</option></select></label>
      <p className="text-xs text-muted-foreground">创建将使用 AutoDL 按量计费，具体费用与资源供应以平台为准。创建后读取实例列表，再保存实际 ComfyUI 地址并绑定。</p>
      </fieldset>
      <Button type="submit" disabled={busy || !settings?.tokenConfigured || !presets.length || requests.some(row => row.status === 'confirmation_pending')}>{pending.current ? '核对上次创建回执' : '创建实例 · 使用按量计费'}</Button>
    </form>
    {requests.map(row => <div key={row.requestRef} className="rounded-md border p-3 text-sm"><p>{row.name} · {row.applicationVersion} · {row.status === 'created' ? '创建已确认' : '创建结果待核对'}</p>{row.instanceUuid && <p className="text-xs text-muted-foreground">{row.instanceUuid}</p>}
      {row.status !== 'created' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => { const result = await api('/api/autodl/creation/status', { requestRef: row.requestRef }, AutoDLCreateOutputSchema); setMessage(result.message); await readRequests(); if (result.status === 'created') { pending.current = undefined; await onCreated(); } })}>核对已有创建结果</Button>}
    </div>)}
    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void run(readRequests)}>刷新创建记录</Button>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}
  </details>;
}
