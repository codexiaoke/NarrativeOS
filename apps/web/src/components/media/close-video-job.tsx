import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import { ProductionWriteOutputSchema, type VideoJobCloseInput } from '@narrativeos/contracts/production';
import { api } from '@/lib/api-client';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { Button } from '@/components/ui/button';
export function CloseVideoJob({ scopeRef, jobRef, disabled, onChanged }: { scopeRef: string; jobRef: string; disabled?: boolean; onChanged(): void }) {
  const [open, setOpen] = useState(false), [version, setVersion] = useState(''), [reason, setReason] = useState(''), [error, setError] = useState(''), [reading, setReading] = useState(false);
  const recovery = useWriteRecovery<VideoJobCloseInput>(`video-job-close:${scopeRef}:${jobRef}`);
  const locked = reading || recovery.busy || !!recovery.pending;
  async function inspect() {
    setOpen(true); setReading(true); setError(''); setVersion('');
    try {
      const result = await api('/api/tasks/read', { query: jobRef, kinds: ['video'] }, TaskReadOutputSchema);
      const task = result.tasks.find(row => row.kind === 'video' && row.scopeRef === scopeRef && row.taskRef === jobRef);
      if (task?.kind !== 'video' || !task.canClose) throw new Error('任务状态已变化，请刷新任务列表；提交或保存过程中不能结束跟踪。');
      setVersion(task.jobControlVersion);
    } catch (error) { setError(message(error)); } finally { setReading(false); }
  }
  async function close() {
    const request = recovery.pending ?? { scopeRef, jobRef, expectedJobVersion: version, reason: reason.trim(), idempotencyKey: crypto.randomUUID() };
    setError('');
    try { await recovery.run(request, input => api('/api/production/job/close', input, ProductionWriteOutputSchema)); setOpen(false); onChanged(); }
    catch (error) { setError(message(error)); }
  }
  return <>
    <Button type="button" size="sm" variant="outline" disabled={disabled || locked} onClick={() => void inspect()}>结束本地跟踪</Button>
    {recovery.pending && !open && <Button size="sm" variant="outline" onClick={() => setOpen(true)}>核对结束跟踪结果</Button>}
    <Dialog.Root open={open} onOpenChange={value => { if (!locked) setOpen(value); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-[80] bg-black/60" /><Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[81] w-[min(92vw,36rem)] -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border bg-background p-6 shadow-xl">
      <Dialog.Title className="text-lg font-semibold">结束本地任务跟踪</Dialog.Title>
      <p className="text-sm">用于已请求取消但云端无法确认的旧任务。结束后可删除关联内容，原记录及结束原因仍会保留。</p>
      <p className="text-sm">这不代表云端已经取消。软件将停止核对和自动收回这项任务的结果，也不会自动重试。云端服务仍运行时，需另行确认它是否已停止。</p>
      {reading && <p role="status">正在核对当前任务…</p>}
      <label className="block text-sm">结束原因<textarea aria-label="结束跟踪原因" className="mt-2 w-full rounded-md border bg-background p-2" rows={3} maxLength={2000} value={reason} disabled={locked} onChange={event => setReason(event.target.value)} placeholder="例如：云机已关闭，清理旧分镜，不再等待此任务。" /></label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {recovery.pending && !recovery.busy && <p role="status">结果尚未确认；核对并重试会继续同一次请求。</p>}
      <div className="flex flex-wrap gap-2"><Button disabled={reading || recovery.busy || (!recovery.pending && (!version || !reason.trim()))} onClick={() => void close()}>{recovery.busy ? '正在处理…' : recovery.pending ? '核对并重试' : '确认结束本地跟踪'}</Button><Button variant="ghost" disabled={locked} onClick={() => setOpen(false)}>保留跟踪</Button>{error && !locked && <Button variant="outline" onClick={() => void inspect()}>刷新任务状态</Button>}</div>
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </>;
}
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法结束任务跟踪。';
