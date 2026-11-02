import { useState } from 'react';
import { TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import { ProductionWriteOutputSchema } from '@narrativeos/contracts/production';
import type { VideoJobReconcileInput } from '@narrativeos/contracts/production/video-api';
import { api } from '@/lib/api-client';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ReconcileVideoJob({ scopeRef, jobRef, disabled, onChanged }: { scopeRef: string; jobRef: string; disabled?: boolean; onChanged(): void }) {
  const [taskId, setTaskId] = useState(''), [note, setNote] = useState(''), [error, setError] = useState(''), [reading, setReading] = useState(false);
  const recovery = useWriteRecovery<VideoJobReconcileInput>(`video-job-reconcile:${scopeRef}:${jobRef}`);
  const locked = !!disabled || reading || recovery.busy || !!recovery.pending;
  async function reconcile() {
    setError(''); setReading(true);
    try {
      let input = recovery.pending;
      if (!input) {
        const result = await api('/api/tasks/read', { query: jobRef, kinds: ['video'] }, TaskReadOutputSchema);
        const task = result.tasks.find(row => row.kind === 'video' && row.scopeRef === scopeRef && row.taskRef === jobRef);
        if (task?.kind !== 'video' || task.job.status !== 'reconciling' || task.job.providerPromptId) throw new Error('任务状态已变化，请刷新后查看。');
        input = { scopeRef, jobRef, expectedJobVersion: task.jobControlVersion, idempotencyKey: crypto.randomUUID(), providerTaskId: taskId.trim(), note: note.trim() };
      }
      await recovery.run(input, request => api('/api/production/job/reconcile', request, ProductionWriteOutputSchema)); onChanged();
    } catch (error) { setError(error instanceof Error ? error.message : '暂时无法核对任务。'); }
    finally { setReading(false); }
  }
  return <details className="workspace-disclosure"><summary>关联已提交的 AutoDL 任务</summary>
    <p className="text-sm">从 AutoDL 调用记录找到本次生成的任务编号，核对时间、模型和内容后恢复跟踪。</p>
    <fieldset disabled={locked} className="space-y-2"><label className="block text-sm">云端任务编号<Input value={taskId} maxLength={128} onChange={event => setTaskId(event.target.value)} /></label>
      <label className="block text-sm">核对依据<textarea className="w-full rounded-md border bg-background p-2" value={note} maxLength={2000} onChange={event => setNote(event.target.value)} /></label></fieldset>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button size="sm" variant="outline" disabled={!!disabled || reading || recovery.busy || (!recovery.pending && (!taskId.trim() || !note.trim()))} onClick={() => void reconcile()}>{recovery.pending ? '核对上次关联结果' : '核对并恢复跟踪'}</Button>
  </details>;
}
