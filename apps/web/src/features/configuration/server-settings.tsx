import { Icon } from '@/components/ui/icon';
import { useState } from 'react';
import { ConfigurationOutputSchema, type ConfigurationOutput, type ConfigurationUpdateInput, type GenerationServer } from '@narrativeos/contracts/configuration';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
export function ServerSettings({ configuration, onSaved }: { configuration: ConfigurationOutput; onSaved(data: ConfigurationOutput): void }) {
  const [base, setBase] = useState(configuration);
  const [servers, setServers] = useState<GenerationServer[]>(configuration.configuration.comfyui.servers ?? []);
  const [defaultRef, setDefaultRef] = useState(configuration.configuration.comfyui.defaultServerRef ?? '');
  const [expandedServers, setExpandedServers] = useState<string[]>([]);
  const [pending, setPending] = useState<ConfigurationUpdateInput>(); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const locked = busy || !!pending;
  function apply(data: ConfigurationOutput) { setBase(data); setServers(data.configuration.comfyui.servers ?? []); setDefaultRef(data.configuration.comfyui.defaultServerRef ?? ''); onSaved(data); }
  async function save() {
    const input = pending ?? { expectedRevision: base.revision, changes: { comfyui: { servers, defaultServerRef: defaultRef || null } } };
    setPending(input); setBusy(true); setError(''); setNotice('');
    try { const saved = await api('/api/configuration/update', input, ConfigurationOutputSchema); setPending(undefined); apply(saved); setNotice('服务器已保存。已提交任务保留原服务器与容量。'); }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) setPending(undefined); setError(error instanceof Error ? error.message : '服务器配置暂时无法保存。'); }
    finally { setBusy(false); }
  }
  async function reload() {
    setBusy(true); setError('');
    try { const saved = await api('/api/configuration/read', {}, ConfigurationOutputSchema);
      if (pending) { const requested = pending.changes.comfyui;
        const actual = saved.configuration.comfyui;
        if (JSON.stringify(actual.servers ?? []) !== JSON.stringify(requested?.servers ?? []) || (actual.defaultServerRef ?? null) !== requested?.defaultServerRef) { setError('尚不能确认上次保存，请重试原请求；其他窗口的新配置未被覆盖。'); return; }
        setPending(undefined); setNotice('已核对上次服务器保存。');
      }
      apply(saved);
    } catch (error) { setError(error instanceof Error ? error.message : '读取配置失败。'); } finally { setBusy(false); }
  }
  function change(ref: string, patch: Partial<GenerationServer>) { setServers(rows => rows.map(row => row.serverRef === ref ? { ...row, ...patch } : row)); if (patch.enabled === false && ref === defaultRef) setDefaultRef(''); }
  const legacy = base.configuration.comfyui.apiUrl;
  return <section aria-label="算力服务器管理" className="server-settings space-y-5"><div className="section-title"><div><h2>生成服务器</h2><p className="view-description">选择新任务使用的连接和同时生成数量。</p></div><span>{servers.length} 台服务器</span></div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}
    {pending && <p className="text-sm">保存结果尚未确认，重试或重新读取会核对同一次保存。</p>}
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); void save(); }}>
      {servers.map((row, index) => <details key={row.serverRef} className="server-card" open={expandedServers.includes(row.serverRef)} onToggle={event => { const open = event.currentTarget.open; setExpandedServers(rows => open ? rows.includes(row.serverRef) ? rows : [...rows, row.serverRef] : rows.filter(ref => ref !== row.serverRef)); }}><summary><span className="server-card-icon"><Icon name="settings" /></span><span className="server-card-title"><strong>{row.name || `新服务器 ${index + 1}`}</strong><small>{row.apiUrl || '填写连接地址'}</small></span><span className="state-badge" data-state={row.enabled ? 'enabled' : 'cancelled'}>{row.enabled ? '接受新任务' : '已停用'}</span>{defaultRef === row.serverRef && <span className="server-default-label">默认</span>}</summary><fieldset disabled={locked} className="server-fields"><legend className="sr-only">服务器{index + 1}配置</legend>
        <label className="block text-sm">名称<Input aria-label={`服务器${index + 1}名称`} value={row.name} required maxLength={200} onChange={event => change(row.serverRef, { name: event.target.value })} /></label>
        <label className="block text-sm">API地址<Input aria-label={`服务器${index + 1}地址`} type="url" value={row.apiUrl} required maxLength={2048} placeholder="http://192.0.2.10:8188" onChange={event => change(row.serverRef, { apiUrl: event.target.value })} /></label>
        <div className="flex flex-wrap items-center gap-4"><label className="text-sm">同时生成上限<Input aria-label={`服务器${index + 1}容量`} className="mt-1 w-24" type="number" min={1} max={8} required value={row.maxConcurrent} onChange={event => change(row.serverRef, { maxConcurrent: Number(event.target.value) })} /></label><label className="flex gap-2 text-sm"><input aria-label={`启用服务器${index + 1}`} type="checkbox" checked={row.enabled} onChange={event => change(row.serverRef, { enabled: event.target.checked })} />接受新任务</label><Button type="button" size="sm" variant="outline" onClick={() => { setServers(rows => rows.filter(item => item.serverRef !== row.serverRef)); if (defaultRef === row.serverRef) setDefaultRef(''); }}>移除配置</Button></div>
      </fieldset></details>)}
      <Button type="button" variant="outline" size="sm" disabled={locked || servers.length >= 16} onClick={() => { const ref = `server_${crypto.randomUUID()}`; setServers(rows => [...rows, { serverRef: ref, name: '', apiUrl: '', enabled: true, maxConcurrent: 1 }]); setExpandedServers(rows => [...rows, ref]); }}>添加服务器</Button>
      <label className="block text-sm">默认服务器<select aria-label="默认算力服务器" className="mt-1 w-full rounded-md border bg-background p-2" disabled={locked} value={defaultRef} onChange={event => setDefaultRef(event.target.value)}><option value="">按原地址或唯一启用服务器</option>{legacy && <option value="comfy:legacy">原 ComfyUI 地址 · {legacy}</option>}{servers.filter(row => row.enabled).map(row => <option key={row.serverRef} value={row.serverRef}>{row.name || '未命名服务器'}</option>)}</select></label>
      <div className="settings-save-bar"><p>{pending ? '保存结果尚未确认，可重试同一次保存。' : '修改连接后，保存以供新任务使用。'}</p><Button type="submit" disabled={busy}>{pending ? '重试保存服务器' : '保存服务器'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => void reload()}>重新读取服务器配置</Button></div>
    </form>
  </section>;
}
