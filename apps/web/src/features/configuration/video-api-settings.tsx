import { useState } from 'react';
import { ConfigurationOutputSchema, type ConfigurationOutput } from '@narrativeos/contracts/configuration';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api-client';

export function VideoApiSettings({ configuration, onSaved }: { configuration: ConfigurationOutput; onSaved(value: ConfigurationOutput): void }) {
  const current = configuration.configuration.videoApi?.autodl;
  const [token, setToken] = useState(''), [enabled, setEnabled] = useState(current?.enabled ?? false);
  const [capacity, setCapacity] = useState(current?.maxConcurrent ?? 1), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  async function save(clear = false) {
    setBusy(true); setError(''); setMessage('');
    try {
      const saved = await api('/api/configuration/update', { expectedRevision: configuration.revision,
        changes: { videoApi: { autodl: { enabled: clear ? false : enabled, maxConcurrent: capacity,
          ...(clear ? { token: null } : token.trim() ? { token: token.trim() } : {}) } } } }, ConfigurationOutputSchema);
      setToken(''); setEnabled(saved.configuration.videoApi?.autodl.enabled ?? false); onSaved(saved); setMessage(clear ? '已移除视频 API Token。' : '视频 API 配置已保存。');
    } catch (error) { setError(error instanceof Error ? error.message : '保存失败'); }
    finally { setBusy(false); }
  }
  async function reload() {
    setBusy(true); setError('');
    try { const saved = await api('/api/configuration/read', {}, ConfigurationOutputSchema); onSaved(saved); setEnabled(saved.configuration.videoApi?.autodl.enabled ?? false); setCapacity(saved.configuration.videoApi?.autodl.maxConcurrent ?? 1); setToken(''); setMessage('已重新读取配置。'); }
    catch (error) { setError(error instanceof Error ? error.message : '读取失败'); } finally { setBusy(false); }
  }
  return <section aria-label="外部视频 API 设置" className="space-y-5">
    <div className="section-title"><div><h2>AutoDL 视频 API</h2><p className="view-description">直接调用托管模型生成视频，按供应商规则计费。</p></div></div>
    <p className="text-sm">已适配 Seedance 2.0、2.0 Fast、2.0 Mini 和 2.5，支持4至15秒、画幅选择及独立参考图。{current?.configured ? 'Token 已保存。' : '尚未配置 Token。'}</p>
    <p className="text-sm text-muted-foreground">请在 <a className="underline" href="https://autodl.art/large-model/tokens" target="_blank" rel="noreferrer">AutoDL 令牌管理</a> 创建具有 Seedance 模型调用权限的令牌。视频 API 令牌与算力实例管理的开发者 Token 分开保存。</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}
    <form onSubmit={event => { event.preventDefault(); void save(); }} className="space-y-4"><fieldset disabled={busy} className="space-y-4">
      <label className="block text-sm">视频 API Token<Input aria-label="视频 API Token" type="password" autoComplete="new-password" maxLength={4096} value={token} onChange={event => setToken(event.target.value)} placeholder={current?.configured ? '留空保留现有 Token' : '填写 AutoDL 大模型令牌'} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />启用新视频任务</label>
      <label className="block text-sm">同时生成上限<Input aria-label="API 同时生成上限" className="w-24" type="number" min={1} max={8} required value={capacity} onChange={event => setCapacity(Number(event.target.value))} /></label>
      <div className="flex flex-wrap gap-2"><Button type="submit">保存视频 API</Button><Button type="button" variant="outline" onClick={() => void reload()}>重新读取</Button>{current?.configured && <Button type="button" variant="outline" onClick={() => void save(true)}>移除 Token 并停用</Button>}</div>
    </fieldset></form>
    <p className="text-xs text-muted-foreground">已提交任务由后台查询并保存为候选。供应商暂未公开取消和提交对账接口；提交未确认时可核对云端任务编号后恢复跟踪。</p>
  </section>;
}
