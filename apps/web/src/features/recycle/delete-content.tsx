import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { RecyclePreviewOutputSchema, RecycleWriteOutputSchema, type RecycleTarget, type RecyclePreviewOutput, type RecycleDeleteInput } from '@narrativeos/contracts/recycle';
import { api } from '@/lib/api-client';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { Button } from '@/components/ui/button';
import { recycleLabel } from './labels';
export function DeleteContent({ scopeRef, targets, onChanged, label = '删除' }: { scopeRef: string; targets: RecycleTarget[]; onChanged(): void | Promise<void>; label?: string }) {
  const [open, setOpen] = useState(false), [preview, setPreview] = useState<RecyclePreviewOutput>(), [error, setError] = useState(''), [reading, setReading] = useState(false), [include, setInclude] = useState(false);
  const recovery = useWriteRecovery<RecycleDeleteInput>(`recycle-delete:${scopeRef}`);
  const pendingMatches = recovery.pending && (targets.length === 0 || JSON.stringify(recovery.pending.targets) === JSON.stringify(targets));
  const locked = reading || recovery.busy || !!recovery.pending;
  async function inspect() {
    setOpen(true); setReading(true); setError(''); setInclude(false); setPreview(undefined);
    try { setPreview(await api('/api/recycle/preview', { scopeRef, targets }, RecyclePreviewOutputSchema)); }
    catch (error) { setError(message(error)); } finally { setReading(false); }
  }
  async function remove() {
    const request = recovery.pending ?? (preview ? { scopeRef, targets, expectedCatalogVersion: preview.catalogVersion, includeDependents: include,
      reason: `在网页删除：${preview.requested.map(row => row.title).join('、')}`.slice(0, 1000), idempotencyKey: crypto.randomUUID() } : undefined);
    if (!request) return;
    setError('');
    try { await recovery.run(request, input => api('/api/recycle/delete', input, RecycleWriteOutputSchema)); setOpen(false); setPreview(undefined); await onChanged(); }
    catch (error) { setError(message(error)); }
  }
  return <>
    <Button type="button" size="sm" variant="outline" disabled={locked || !targets.length} onClick={() => void inspect()}>{label}</Button>
    {pendingMatches && !recovery.busy && !open && <Button type="button" size="sm" variant="outline" onClick={() => void remove()}>核对并重试删除</Button>}
    <Dialog.Root open={open} onOpenChange={value => { if (!locked) setOpen(value); }}><Dialog.Portal><Dialog.Overlay className="shell-drawer-overlay" /><Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[81] max-h-[85vh] w-[min(92vw,42rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border bg-background p-6 shadow-xl">
      <Dialog.Title className="text-lg font-semibold">移入回收站</Dialog.Title>
      <p className="mt-3 text-sm text-muted-foreground">删除后从当前内容中移除，保留历史与文件，可在回收站恢复。</p>
      {reading && <p role="status">正在检查关联内容…</p>}
      {preview && <div className="my-4 space-y-3"><p>本次共涉及 {preview.affected.length} 项内容及关联记录。</p>
        <ul className="max-h-64 space-y-2 overflow-y-auto text-sm">{preview.affected.map(row => <li key={`${row.kind}:${row.ref}`}><span className="text-muted-foreground">{recycleLabel(row)} · </span>{row.title}{row.versions > 1 ? `（${row.versions} 个版本）` : ''}{row.automatic ? ' · 随内容移动' : ''}</li>)}</ul>
        {preview.requiresDependents && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={include} disabled={locked} onChange={event => setInclude(event.target.checked)} />同时移入上面列出的关联内容</label>}
        {preview.blockers.map((row, index) => <p key={index} role="alert" className="status-error">{row.message}</p>)}
      </div>}
      {error && <p role="alert" className="status-error my-3">{error}</p>}
      {recovery.pending && !recovery.busy && <p role="status" className="text-sm">删除结果尚未确认，核对并重试将继续原操作。</p>}
      <div className="mt-4 flex flex-wrap gap-2"><Button type="button" disabled={reading || recovery.busy || (!recovery.pending && (!preview || !!preview.blockers.length || (preview.requiresDependents && !include)))} onClick={() => void remove()}>{recovery.busy ? '正在处理…' : recovery.pending ? '核对并重试' : '确认移入回收站'}</Button>
        <Button type="button" variant="ghost" disabled={locked} onClick={() => setOpen(false)}>取消</Button>
        {error && !locked && <Button type="button" variant="outline" onClick={() => void inspect()}>重新检查关联</Button>}
      </div>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </>;
}
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
