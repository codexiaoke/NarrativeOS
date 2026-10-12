import { GlobalWorkflowSettings } from '../features/configuration/global-workflow-settings';
import { AutoDLSettings } from '../features/configuration/autodl-settings';
import { useEffect, useState, type ReactNode } from 'react';
import { ConfigurationOutputSchema, type ConfigurationOutput } from '@narrativeos/contracts/configuration';
import { ProjectListOutputSchema, ProjectOpenSchema, type Project, type ProjectOpen } from '@narrativeos/contracts/projects';
import { accountConfigured, api, initializeSession, logout, onSessionExpired, onWebUpdated, SESSION_EXPIRED_MESSAGE, WEB_UPDATED_MESSAGE } from '../lib/api-client';
import { ProjectReader } from '../features/projects';
import { ServerSettings } from '../features/configuration/server-settings';
import { TaskCenter } from '../features/tasks/task-center';
import { AuthGate } from '../features/auth/auth-gate';
import { AuthBackdrop } from '../features/auth/auth-backdrop';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { isProjectPage, navigationUrl, readNavigation, type Page } from './navigation';

export function App() {
  const [workflowRefresh, setWorkflowRefresh] = useState(0);
  const [page, setPage] = useState<Page>('projects');
  const [ready, setReady] = useState(false);
  const [authMode, setAuthMode] = useState<'loading' | 'login' | 'setup' | 'ready'>('loading');
  useEffect(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    if (params.has('setup') || params.has('bootstrap')) history.replaceState(null, '', location.pathname + location.search);
  }, []);
  const [error, setError] = useState('');
  useEffect(() => { if (authMode !== 'loading' || error) document.getElementById('boot-screen')?.remove(); }, [authMode, error]);
  const [notice, setNotice] = useState('');
  const [webUpdated, setWebUpdated] = useState(false);
  useEffect(() => onWebUpdated(setWebUpdated), []);
  const [configuration, setConfiguration] = useState<ConfigurationOutput>();
  const [comfyUrl, setComfyUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectOpen>();
  useEffect(() => onSessionExpired(() => {
    setReady(false); setConfiguration(undefined);
    setProject(undefined); setProjects([]); setNextCursor(null); setNotice('');
    setAuthMode('login'); setPage('projects'); setError(SESSION_EXPIRED_MESSAGE);
  }), []);
  function applySettings(data: ConfigurationOutput) {
    setConfiguration(data); setComfyUrl(data.configuration.comfyui.apiUrl);
  }
  async function refresh() {
    const [settings, list] = await Promise.all([api('/api/configuration/read', {}, ConfigurationOutputSchema), api('/api/projects/list', {}, ProjectListOutputSchema)]);
    applySettings(settings); setProjects(list.projects); setNextCursor(list.nextCursor);
  }
  async function loadAfterLogin() {
    setError('');
    await refresh();
    const navigation = readNavigation(location.search); setPage(navigation.page);
    if (navigation.projectRef) try { setProject(await api('/api/projects/open', { projectRef: navigation.projectRef }, ProjectOpenSchema)); }
    catch (e) { setError(message(e)); if (isProjectPage(navigation.page)) setPage('projects'); }
    setReady(true); setAuthMode('ready');
  }
  useEffect(() => { void (async () => {
    if (await initializeSession()) await loadAfterLogin();
    else setAuthMode(await accountConfigured() ? 'login' : 'setup');
  })().catch(e => setError(message(e))); }, []);
  async function openProject(projectRef: string) {
    setProject(undefined);
    const value = await api('/api/projects/open', { projectRef }, ProjectOpenSchema);
    setProject(value); navigate('reading', value);
  }
  function navigate(target: Page, selectedProject = project) {
    setPage(target); history.replaceState(null, '', navigationUrl(location.href, target, selectedProject?.project.projectRef));
  }
  async function run(action: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(false); } }
  async function save() {
    if (!configuration) return;
    const data = await api('/api/configuration/update', { expectedRevision: configuration.revision, changes: { comfyui: { apiUrl: comfyUrl.trim() } } }, ConfigurationOutputSchema);
    applySettings(data); setNotice('配置已保存。新的视频任务会使用当前 ComfyUI 地址。');
  }
  const projectPage = isProjectPage(page);
  const navItem = (target: Page, label: string, icon: ReactNode, disabled = false) => <button type="button" aria-label={label} title={label} aria-current={page === target ? 'page' : undefined} disabled={disabled} className="shell-nav-button" onClick={() => navigate(target)}>{icon}</button>;
  return <div className={ready ? 'app-shell' : authMode === 'loading' ? 'auth-shell auth-shell-loading' : 'auth-shell'}>
    {!ready && authMode !== 'loading' && <AuthBackdrop />}
    {ready && <aside className="shell-sidebar"><nav aria-label="主导航" className="shell-nav">
      {navItem('projects', '作品', <ShellIcon name="projects" />)}
      <span className="shell-nav-divider" />
      {navItem('reading', '阅读', <ShellIcon name="reading" />, !project)}
      {navItem('assets', '素材', <ShellIcon name="assets" />, !project)}
      {navItem('production', '制作', <ShellIcon name="production" />, !project)}
      {navItem('tasks', '任务', <ShellIcon name="tasks" />)}
    </nav><nav aria-label="账户" className="shell-nav shell-nav-bottom">
      {navItem('settings', '设置', <ShellIcon name="settings" />)}
      <button type="button" aria-label="退出" title="退出" className="shell-nav-button" onClick={() => void run(async () => { await logout(); setReady(false); setAuthMode('login'); setProject(undefined); setProjects([]); setPage('projects'); })}><ShellIcon name="logout" /></button>
    </nav></aside>}
    <div className="shell-body">
    <main className={ready ? 'shell-content' : 'auth-content'}>
    {webUpdated && <div role="alert" className="status-info mb-5 space-y-2"><p>{WEB_UPDATED_MESSAGE}</p><Button variant="outline" disabled={busy} onClick={() => location.reload()}>刷新网页</Button></div>}
    {error && <div role="alert" className="status-error mb-5">{error}</div>}
    {notice && <p role="status" className="status-info mb-5">{notice}</p>}
    {(authMode === 'login' || authMode === 'setup') && <AuthGate mode={authMode} onAuthenticated={loadAfterLogin} />}
    {ready && page === 'settings' && configuration && <div className="view-enter max-w-3xl"><div className="view-heading"><h1>设置</h1></div><Card className="settings-panel">
      <CardHeader><CardTitle>生成设置</CardTitle><CardDescription>内容与创作判断由你的 AI 客户端提供，软件保存结果与来源。</CardDescription></CardHeader>
      <form onSubmit={event => { event.preventDefault(); void run(save); }}>
        <CardContent className="space-y-5">
          <div className="space-y-2 border-t pt-4"><Label htmlFor="comfy-url">ComfyUI API 地址</Label><Input id="comfy-url" type="url" value={comfyUrl} onChange={e => setComfyUrl(e.target.value)} placeholder="http://192.0.2.10:8188" /><p className="text-xs text-muted-foreground">填写可直连的 API 地址；视频任务会在后台提交到你导入的工作流。</p></div>
        </CardContent>
        <CardFooter className="mt-6 flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? '正在处理…' : '保存配置'}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => void run(refresh)}>重新读取</Button></CardFooter>
      </form>
    </Card><ServerSettings configuration={configuration} onSaved={setConfiguration} /><AutoDLSettings configuration={configuration} onChanged={refresh} onWorkflowSelected={() => setWorkflowRefresh(value => value + 1)} /><GlobalWorkflowSettings configuration={configuration} refreshKey={workflowRefresh} /></div>}
    {ready && page === 'projects' && <section className="view-enter space-y-5" aria-label="作品列表">
      <div className="view-heading"><h1>作品</h1><Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>刷新</Button></div>
      {!projects.length && <div className="empty-state"><p>还没有作品。</p><p className="mt-2 text-sm text-muted-foreground">在 AI 客户端开始创作后，作品会显示在这里。</p></div>}
      <div className="project-grid">{projects.map(item => <button type="button" key={item.projectRef} className="project-tile" aria-label={`查看${item.name}`} disabled={busy} onClick={() => void run(() => openProject(item.projectRef))}><span className="project-tile-arrow" aria-hidden="true">↗</span><span className="project-tile-copy"><span className="project-tile-title">{item.name}</span><time className="project-tile-date" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString('zh-CN')}</time></span></button>)}</div>
      {nextCursor && <Button variant="outline" disabled={busy} onClick={() => void run(async () => { const more = await api('/api/projects/list', { after: nextCursor }, ProjectListOutputSchema); setProjects(old => [...old, ...more.projects]); setNextCursor(more.nextCursor); })}>加载更多</Button>}
    </section>}
    {ready && project && projectPage && <ProjectReader key={`${project.project.projectRef}:${project.scope.scopeRef}`} project={project} view={page} />}
    {ready && page === 'tasks' && <TaskCenter />}
    </main></div>
  </div>;
}
function ShellIcon({ name }: { name: 'projects' | 'reading' | 'assets' | 'production' | 'tasks' | 'settings' | 'logout' }) {
  const paths = {
    projects: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    reading: <><path d="M12 6c-2.2-1.7-5.4-2-9-1v14c3.6-1 6.8-.7 9 1 2.2-1.7 5.4-2 9-1V5c-3.6-1-6.8-.7-9 1Z" /><path d="M12 6v14" /></>,
    assets: <><rect x="3" y="4" width="17" height="16" rx="2" /><path d="m4 17 5-5 3 3 3-4 5 6" /><circle cx="8" cy="8" r="1" /></>,
    production: <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M3 7 2 4l18-3 1 6M7 3l3 4m4-5 3 5M10 11l5 3-5 3z" /></>,
    settings: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" /><circle cx="16" cy="17" r="2" /></>,
    tasks: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="m7 8 1 1 2-2m-3 7 1 1 2-2M13 8h4M13 14h4" /></>,
    logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 8l4 4-4 4M8 12h10" /></>,
  };
  return <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function message(error: unknown) { return error instanceof Error ? error.message : '操作暂时无法完成。'; }
