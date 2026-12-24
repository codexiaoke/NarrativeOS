import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ConfigurationOutputSchema, type ConfigurationOutput } from '@narrativeos/contracts/configuration';
import { ProjectListOutputSchema, ProjectOpenSchema, type Project, type ProjectOpen } from '@narrativeos/contracts/projects';
import { accountConfigured, api, initializeSession, logout, onSessionExpired, onWebUpdated, SESSION_EXPIRED_MESSAGE, WEB_UPDATED_MESSAGE } from '../lib/api-client';
import { ProjectLibrary } from '../features/projects/project-library';
import { AuthGate } from '../features/auth/auth-gate';
import { AuthBackdrop } from '../features/auth/auth-backdrop';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';
import { Shell } from './shell';
import { withProjectCover, type CoverChange } from '@/lib/project-cover';
import { isProjectPage, navigationUrl, readNavigation, type Page, type ProjectPage } from './navigation';

const RecycleWorkspace = lazy(() => import('../features/recycle/recycle-workspace').then(module => ({ default: module.RecycleWorkspace })));
const CraftLibrary = lazy(() => import('../features/craft/craft-library').then(module => ({ default: module.CraftLibrary })));
const StyleLibrary = lazy(() => import('../features/styles/style-library').then(module => ({ default: module.StyleLibrary })));
const ProjectReader = lazy(() => import('../features/projects/project-reader').then(module => ({ default: module.ProjectReader })));
const TaskCenter = lazy(() => import('../features/tasks/task-center').then(module => ({ default: module.TaskCenter })));
const SettingsWorkspace = lazy(() => import('../features/configuration/settings-workspace').then(module => ({ default: module.SettingsWorkspace })));

export function App() {
  const navigationRequest = useRef(0);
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
  const coverChanged = useCallback((change: CoverChange) => {
    setProjects(current => current.map(item => withProjectCover(item, change)));
    setProject(current => current && current.project.projectRef === change.projectRef ? { ...current, project: withProjectCover(current.project, change) } : current);
  }, []);
  useEffect(() => onSessionExpired(() => {
    navigationRequest.current += 1; setReady(false); setConfiguration(undefined);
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
    const request = ++navigationRequest.current;
    setError('');
    await refresh();
    if (request !== navigationRequest.current) return;
    const navigation = readNavigation(location.search); setPage(navigation.page);
    if (navigation.projectRef) try {
      const opened = await api('/api/projects/open', { projectRef: navigation.projectRef, ...(navigation.branchRef ? { branchRef: navigation.branchRef } : {}) }, ProjectOpenSchema);
      if (request !== navigationRequest.current) return;
      setProject(opened);
    } catch (e) { if (request !== navigationRequest.current) return; setError(message(e)); if (isProjectPage(navigation.page)) setPage('projects'); }
    setReady(true); setAuthMode('ready');
  }
  useEffect(() => { void (async () => {
    if (await initializeSession()) await loadAfterLogin();
    else setAuthMode(await accountConfigured() ? 'login' : 'setup');
  })().catch(e => setError(message(e))); }, []);
  async function openProject(projectRef: string, target: ProjectPage = 'overview', branchRef?: string, jobRef?: string) {
    const request = ++navigationRequest.current;
    const value = await api('/api/projects/open', { projectRef, ...(branchRef ? { branchRef } : {}) }, ProjectOpenSchema);
    if (request !== navigationRequest.current) return;
    setProject(value);
    try { localStorage.setItem('narrativeos:last-project', projectRef); } catch { /* Navigation works without local storage. */ }
    navigate(target, value, jobRef);
  }
  function navigate(target: Page, selectedProject = project, jobRef?: string) {
    navigationRequest.current += 1;
    setPage(target);
    const url = navigationUrl(location.href, target, target === 'projects' ? undefined : selectedProject?.project.projectRef, selectedProject?.scope.branchRef, jobRef);
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url);
    window.scrollTo({ top: 0 });
  }
  useEffect(() => {
    if (!ready) return;
    const restore = () => {
      const request = ++navigationRequest.current;
      const navigation = readNavigation(location.search);
      setPage(navigation.page); setError('');
      if (!navigation.projectRef) { setProject(undefined); return; }
      setProject(undefined);
      void api('/api/projects/open', { projectRef: navigation.projectRef, ...(navigation.branchRef ? { branchRef: navigation.branchRef } : {}) }, ProjectOpenSchema)
        .then(value => { if (request === navigationRequest.current) setProject(value); })
        .catch(error => { if (request === navigationRequest.current) { setError(message(error)); setPage('projects'); } });
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [ready]);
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
    {ready && page === 'settings' && configuration && <SettingsWorkspace configuration={configuration} onSaved={setConfiguration} onChanged={refresh} general={<Card className="settings-panel">
      <CardHeader><CardTitle>生成设置</CardTitle><CardDescription>内容与创作判断由你的 AI 客户端提供，软件保存结果与来源。</CardDescription></CardHeader>
      <form onSubmit={event => { event.preventDefault(); void run(save); }}>
        <CardContent className="space-y-5">
          <div className="space-y-2 border-t pt-4"><Label htmlFor="comfy-url">ComfyUI API 地址</Label><Input id="comfy-url" type="url" value={comfyUrl} onChange={e => setComfyUrl(e.target.value)} placeholder="http://192.0.2.10:8188" /><p className="text-xs text-muted-foreground">填写可直连的 API 地址；视频任务会在后台提交到你导入的工作流。</p></div>
        </CardContent>
        <CardFooter className="mt-6 flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? '正在处理…' : '保存配置'}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => void run(refresh)}>重新读取</Button></CardFooter>
      </form>
    </Card>} session={<section className="session-settings"><h2>登录会话</h2><p>当前网页的访问会话。</p><Button variant="outline" disabled={busy} onClick={() => void run(async () => { await logout(); navigationRequest.current += 1; setReady(false); setAuthMode('login'); setProject(undefined); setProjects([]); setPage('projects'); })}>退出登录</Button></section>} />}
    {ready && page === 'projects' && <ProjectLibrary projects={projects} hasMore={!!nextCursor} busy={busy}
      onRefresh={() => void run(refresh)} onOpen={(ref, target, branchRef, jobRef) => void run(() => openProject(ref, target, branchRef, jobRef))}
      onMore={() => void run(async () => { const more = await api('/api/projects/list', { after: nextCursor }, ProjectListOutputSchema); setProjects(old => [...old, ...more.projects]); setNextCursor(more.nextCursor); })} />}
    {ready && project && projectPage && <ProjectReader key={`${project.project.projectRef}:${project.scope.scopeRef}`} project={project} view={page} onNavigate={navigate} onCoverChange={coverChanged} />}
    {ready && projectPage && !project && <p role="status">正在打开作品…</p>}
    {ready && page === 'craft' && <CraftLibrary {...(project ? { project } : {})} projects={projects} onProjectChange={async ref => { const value = await api('/api/projects/open', { projectRef: ref }, ProjectOpenSchema); setProject(value); navigate('craft', value); }} onApplied={(scopeRef, revision) => setProject(old => old?.scope.scopeRef === scopeRef ? { ...old, scope: { ...old.scope, revision } } : old)} onCreated={value => { setProject(value); setProjects(old => [value.project, ...old.filter(p => p.projectRef !== value.project.projectRef)]); navigate('reading', value); }} />}
    {ready && page === 'styles' && <StyleLibrary {...(project ? { project } : {})} projects={projects} onProjectChange={async ref => { const value = await api('/api/projects/open', { projectRef: ref }, ProjectOpenSchema); setProject(value); navigate('styles', value); }} onApplied={revision => setProject(old => old ? { ...old, scope: { ...old.scope, revision } } : old)} />}
    {ready && page === 'tasks' && <TaskCenter />}
    {ready && page === 'recycle' && <RecycleWorkspace projects={projects} {...(project ? { initialProjectRef: project.project.projectRef, initialBranchRef: project.scope.branchRef } : {})} onChanged={async () => { await refresh(); setProject(undefined); }} />}
    </>;
  return ready ? <Shell page={page} project={page !== 'projects' && project ? { ...project.project, branchRef: project.scope.branchRef, scopeRef: project.scope.scopeRef } : undefined} onNavigate={navigate}><Suspense fallback={<p role="status" className="text-sm text-muted-foreground">正在打开工作区…</p>}>{content}</Suspense></Shell>
    : <div className={authMode === 'loading' ? 'auth-shell auth-shell-loading' : 'auth-shell'}>{authMode !== 'loading' && <AuthBackdrop />}<main className="auth-content">{content}</main></div>;
}
function message(error: unknown) { return error instanceof Error ? error.message : '操作暂时无法完成。'; }
