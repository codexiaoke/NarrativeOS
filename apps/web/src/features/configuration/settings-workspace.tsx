import { VideoApiSettings } from './video-api-settings';
import { useState, type ReactNode } from 'react';
import type { ConfigurationOutput } from '@narrativeos/contracts/configuration';
import { ContentFilter } from '@/components/ui/content-filter';
import { ServerSettings } from './server-settings';
import { AutoDLSettings } from './autodl-settings';
import { GlobalWorkflowSettings } from './global-workflow-settings';

export function SettingsWorkspace({ configuration, onSaved, onChanged, general, session }: { configuration: ConfigurationOutput; onSaved(value: ConfigurationOutput): void; onChanged(): Promise<void>; general: ReactNode; session: ReactNode }) {
  const [tab, setTab] = useState(() => location.hash === '#video-api-settings' ? 'video-api' : location.hash === '#autodl-settings' ? 'autodl' : location.hash === '#global-workflows' ? 'workflows' : location.hash === '#session' ? 'session' : 'servers');
  const [workflowRefresh, setWorkflowRefresh] = useState(0);
  return <section className="settings-workspace view-enter" aria-label="设置">
    <div className="view-heading"><div><h1>设置</h1><p className="view-description">管理生成所需的连接、工作流与访问会话。</p></div></div>
    <ContentFilter label="设置分类" value={tab} onChange={value => { setTab(value); history.replaceState(null, '', location.pathname + location.search + ({ 'video-api': '#video-api-settings', servers: '#compute-servers', workflows: '#global-workflows', autodl: '#autodl-settings', session: '#session' }[value] ?? '')); }} options={[{ value: 'servers', label: '算力服务器' }, { value: 'video-api', label: '视频 API' }, { value: 'workflows', label: '视频工作流' }, { value: 'autodl', label: 'AutoDL' }, { value: 'session', label: '登录会话' }]} />
    <div hidden={tab !== 'servers'}><ServerSettings configuration={configuration} onSaved={onSaved} /><details className="workspace-disclosure"><summary>默认 ComfyUI 连接</summary>{general}</details></div>
    <div hidden={tab !== 'video-api'}><VideoApiSettings configuration={configuration} onSaved={onSaved} /></div>
    <div hidden={tab !== 'workflows'}><GlobalWorkflowSettings configuration={configuration} refreshKey={workflowRefresh} /></div>
    <div hidden={tab !== 'autodl'}><AutoDLSettings configuration={configuration} onChanged={onChanged} onWorkflowSelected={() => setWorkflowRefresh(value => value + 1)} /></div>
    <div hidden={tab !== 'session'}>{session}</div>
  </section>;
}
