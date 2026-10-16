import { GlobalWorkflowSettings } from '../features/configuration/global-workflow-settings';
import { AutoDLSettings } from '../features/configuration/autodl-settings';
import { useEffect, useState } from 'react';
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
import { Shell } from './shell';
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
  const content = <>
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
    </Card><ServerSettings configuration={configuration} onSaved={setConfiguration} /><AutoDLSettings configuration={configuration} onChanged={refresh} onWorkflowSelected={() => setWorkflowRefresh(value => value + 1)} /><GlobalWorkflowSettings configuration={configuration} refreshKey={workflowRefresh} /><section className="session-settings"><h2>登录会话</h2><p>当前网页的访问会话。</p><Button variant="outline" disabled={busy} onClick={() => void run(async () => { await logout(); setReady(false); setAuthMode('login'); setProject(undefined); setProjects([]); setPage('projects'); })}>退出登录</Button></section></div>}
    {ready && page === 'projects' && <section className="view-enter space-y-5" aria-label="作品列表">
      <div className="view-heading"><h1>作品</h1><Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>刷新</Button></div>
      {!projects.length && <div className="empty-state"><p>还没有作品。</p><p className="mt-2 text-sm text-muted-foreground">在 AI 客户端开始创作后，作品会显示在这里。</p></div>}
      <div className="project-grid">{projects.map(item => <button type="button" key={item.projectRef} className="project-tile" aria-label={`查看${item.name}`} disabled={busy} onClick={() => void run(() => openProject(item.projectRef))}><span className="project-tile-arrow" aria-hidden="true">↗</span><span className="project-tile-copy"><span className="project-tile-title">{item.name}</span><time className="project-tile-date" dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleDateString('zh-CN')}</time></span></button>)}</div>
      {nextCursor && <Button variant="outline" disabled={busy} onClick={() => void run(async () => { const more = await api('/api/projects/list', { after: nextCursor }, ProjectListOutputSchema); setProjects(old => [...old, ...more.projects]); setNextCursor(more.nextCursor); })}>加载更多</Button>}
    </section>}
    {ready && project && projectPage && <ProjectReader key={`${project.project.projectRef}:${project.scope.scopeRef}`} project={project} view={page} />}
    {ready && page === 'tasks' && <TaskCenter />}
    </>;
  return ready ? <Shell page={page} project={project?.project} onNavigate={navigate}>{content}</Shell>
    : <div className={authMode === 'loading' ? 'auth-shell auth-shell-loading' : 'auth-shell'}>{authMode !== 'loading' && <AuthBackdrop />}<main className="auth-content">{content}</main></div>;
}
function message(error: unknown) { return error instanceof Error ? error.message : '操作暂时无法完成。'; }
