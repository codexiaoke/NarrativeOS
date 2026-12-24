import { useEffect, useRef, useState } from 'react';
import { RecommendedWorkflowReadOutputSchema, type RecommendedWorkflowReadOutput, type RecommendedWorkflowSelectInput } from '@narrativeos/contracts/production/recommended-workflows';
import { GlobalWorkflowReadOutputSchema, GlobalWorkflowWriteOutputSchema } from '@narrativeos/contracts/production/workflows';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';

export function RecommendedWorkflowSettings({ onSelected, onCatalog }: { onSelected(preset: { presetRef: string; presetVersion: string }): void; onCatalog(presets: RecommendedWorkflowReadOutput['presets']): void }) {
  const [data, setData] = useState<RecommendedWorkflowReadOutput>(), [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const pending = useRef<RecommendedWorkflowSelectInput | undefined>(undefined);
  useEffect(() => { let active = true;
    void api('/api/workflows/recommended/read', {}, RecommendedWorkflowReadOutputSchema).then(value => { if (active) { setData(value); onCatalog(value.presets); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : '读取推荐应用失败。'); });
    return () => { active = false; };
  }, []);
  async function select(presetRef: string, expectedPresetVersion: string, setDefault: boolean) {
    setBusy(true); setMessage(''); setError('');
    try {
      if (pending.current && (pending.current.presetRef !== presetRef || pending.current.expectedPresetVersion !== expectedPresetVersion || pending.current.setDefault !== setDefault))
        throw new Error('上次选择结果尚未确认，请先重试同一选择核对回执。');
      if (!pending.current) {
        const library = await api('/api/workflows/global/read', {}, GlobalWorkflowReadOutputSchema);
        pending.current = { presetRef, expectedPresetVersion, expectedLibraryRevision: library.revision, idempotencyKey: crypto.randomUUID(), setDefault };
      }
      const input = pending.current;
      const result = await api('/api/workflows/recommended/select', input, GlobalWorkflowWriteOutputSchema);
      pending.current = undefined;
      onSelected({ presetRef: input.presetRef, presetVersion: input.expectedPresetVersion });
      setMessage(input.setDefault ? `已选择配套工作流并设为全局默认（第 ${result.version} 版）。` : `配套工作流已加入全局库（第 ${result.version} 版）。`);
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) pending.current = undefined;
      setError(e instanceof Error ? e.message : '选择结果未能确认，请重试核对。');
    } finally { setBusy(false); }
  }
  return <div className="space-y-3 border-t pt-4" aria-label="AutoDL 推荐应用">
    <h3 className="text-sm font-medium">团队推荐应用与配套工作流</h3>
    {data?.presets.map(row => <article key={`${row.presetRef}:${row.version}`} className="space-y-3 rounded-md border p-3">
      <p className="text-sm font-medium">{row.name} · {row.application.uuid}:{row.application.version}</p>
      <p className="text-sm text-muted-foreground">{row.description}</p>
      <p className="text-xs text-muted-foreground">配套资源 {row.version} · {row.validationNote}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={busy} onClick={() => void select(row.presetRef, row.version, true)}>选择配套工作流并设为默认</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void select(row.presetRef, row.version, false)}>仅加入全局工作流库</Button>
        <a className="self-center text-sm underline" href={`/api/workflows/recommended/files/${encodeURIComponent(row.presetRef)}/${encodeURIComponent(row.version)}/api`}>下载 API 原图</a>
        <a className="self-center text-sm underline" href={`/api/workflows/recommended/files/${encodeURIComponent(row.presetRef)}/${encodeURIComponent(row.version)}/mapping`}>下载配套映射</a>
      </div>
      <p className="text-xs text-muted-foreground">选择工作流后，绑定对应版本的已有实例或另行创建。选择与下载均不启动计费；自定义原图仍可在全局工作流库导入。</p>
    </article>)}
    {data && !data.presets.length && <p className="text-sm text-muted-foreground">当前发行版未包含推荐资源，可继续导入自己的 API 原图。</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
