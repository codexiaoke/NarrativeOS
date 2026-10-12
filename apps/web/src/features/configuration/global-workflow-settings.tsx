import { useEffect, useState } from 'react';
import { GlobalWorkflowReadOutputSchema, type GlobalWorkflowReadOutput } from '@narrativeos/contracts/production/workflows';
import type { ConfigurationOutput } from '@narrativeos/contracts/configuration';
import { api } from '@/lib/api-client';
import { WorkflowPanel } from '../projects/workflow-panel';
export function GlobalWorkflowSettings({ configuration, refreshKey = 0 }: { configuration: ConfigurationOutput; refreshKey?: number }) {
  const [library, setLibrary] = useState<GlobalWorkflowReadOutput>(), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const comfy = configuration.configuration.comfyui;
  const servers = [...(comfy.servers ?? []).filter(row => row.enabled)];
  if (comfy.apiUrl) servers.unshift({ serverRef: 'comfy:legacy', name: '原 ComfyUI 地址', apiUrl: comfy.apiUrl, enabled: true, maxConcurrent: 1 });
  const [serverRef, setServerRef] = useState(comfy.defaultServerRef ?? servers[0]?.serverRef ?? '');
  const selected = servers.find(row => row.serverRef === serverRef);
  useEffect(() => { let active = true; void api('/api/workflows/global/read', {}, GlobalWorkflowReadOutputSchema)
    .then(value => { if (active) { setLibrary(value); setError(''); } }).catch(e => { if (active) setError(e instanceof Error ? e.message : '读取全局工作流失败。'); });
    return () => { active = false; };
  }, [refresh, refreshKey]);
  return <section id="global-workflows" className="mt-6 space-y-4 rounded-xl border p-5" aria-label="全局视频工作流设置">
    <h2 className="font-medium">全局视频工作流库</h2>
    <p className="text-sm text-muted-foreground">导入一次即可供所有作品使用。新方案未指定工作流时使用全局默认项；作品也可以选择自己的工作流。</p>
    <label className="block text-sm">检查兼容性的服务器<select aria-label="全局工作流检查服务器" className="mt-1 w-full rounded-md border bg-background p-2" value={serverRef} onChange={e => setServerRef(e.target.value)}><option value="">选择服务器</option>{servers.map(row => <option key={row.serverRef} value={row.serverRef}>{row.name}</option>)}</select></label>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {library && <WorkflowPanel libraryMode data={{ revision: library.revision, workflows: library.workflows, ...(library.defaultWorkflowRef ? { defaultWorkflowRef: library.defaultWorkflowRef } : {}) }}
      {...(selected ? { serverRef: selected.serverRef, serverUrl: selected.apiUrl.trim() } : {})} onChanged={() => setRefresh(value => value + 1)} />}
  </section>;
}
