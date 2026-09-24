import { useEffect, useState, type ReactNode } from 'react';
import { ConfigurationOutputSchema, ConfigurationCheckOutputSchema, type ConfigurationOutput, type ConfigurationCheckOutput } from '@narrativeos/contracts/configuration';
import { ProjectListOutputSchema, ProjectOpenSchema, type Project, type ProjectOpen } from '@narrativeos/contracts/projects';
import { accountConfigured, api, initializeSession, logout, onSessionExpired, SESSION_EXPIRED_MESSAGE } from '../lib/api-client';
import { ProjectReader } from '../features/projects';
import { AuthGate } from '../features/auth/auth-gate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/card';

export function App() {
  const [page, setPage] = useState<'projects' | 'reading' | 'assets' | 'production' | 'settings'>('projects');
  const [ready, setReady] = useState(false);
  const [authMode, setAuthMode] = useState<'loading' | 'login' | 'setup' | 'ready'>('loading');
  const [setupCode] = useState(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const code = params.get('setup') ?? params.get('bootstrap') ?? '';
    if (code) history.replaceState(null, '', location.pathname + location.search);
    return code;
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [configuration, setConfiguration] = useState<ConfigurationOutput>();
  const [apiKey, setApiKey] = useState('');
  const [apiUrl, setApiUrl] = useState('');
  const [model, setModel] = useState('');
  const [comfyUrl, setComfyUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState<ConfigurationCheckOutput>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectOpen>();
  useEffect(() => onSessionExpired(() => {
    setReady(false); setConfiguration(undefined); setApiKey(''); setCheck(undefined);
    setProject(undefined); setProjects([]); setNextCursor(null); setNotice('');
    setAuthMode('login'); setPage('projects'); setError(SESSION_EXPIRED_MESSAGE);
  }), []);
  function applySettings(data: ConfigurationOutput) {
    setConfiguration(data); setApiUrl(data.configuration.jev.apiUrl); setModel(data.configuration.jev.model); setApiKey(''); setComfyUrl(data.configuration.comfyui.apiUrl);
    setCheck(previous => previous?.checkedRevision === data.revision ? previous : undefined);
  }
  async function refresh() {
    const [settings, list] = await Promise.all([api('/api/configuration/read', {}, ConfigurationOutputSchema), api('/api/projects/list', {}, ProjectListOutputSchema)]);
    applySettings(settings); setProjects(list.projects); setNextCursor(list.nextCursor);
  }
  async function loadAfterLogin() {
    setError('');
    await refresh();
    const projectRef = new URLSearchParams(location.search).get('project');
    if (projectRef) try { setProject(await api('/api/projects/open', { projectRef }, ProjectOpenSchema)); setPage('reading'); } catch (e) { setError(message(e)); }
    setReady(true); setAuthMode('ready');
  }
  useEffect(() => { void (async () => {
    if (await initializeSession()) await loadAfterLogin();
    else setAuthMode(await accountConfigured() ? 'login' : 'setup');
  })().catch(e => setError(message(e))); }, []);
  async function openProject(projectRef: string) {
    setProject(undefined);
    const value = await api('/api/projects/open', { projectRef }, ProjectOpenSchema);
    setProject(value); setPage('reading');
    const url = new URL(location.href); url.searchParams.set('project', projectRef); history.replaceState(null, '', url.pathname + url.search);
  }
  async function run(action: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(false); } }
  async function save() {
    if (!configuration) return;
    const data = await api('/api/configuration/update', { expectedRevision: configuration.revision, changes: { jev: { apiUrl, model, ...(apiKey ? { apiKey } : {}) }, comfyui: { apiUrl: comfyUrl.trim() } } }, ConfigurationOutputSchema);
    applySettings(data); setCheck(undefined); setNotice('配置已保存。新的视频任务会使用当前 ComfyUI 地址。');
  }
  const projectPage = page === 'reading' || page === 'assets' || page === 'production';
  const pageTitle = page === 'projects' ? '作品' : page === 'reading' ? '阅读' : page === 'assets' ? '素材' : page === 'production' ? '制作' : '设置';
  const navItem = (target: typeof page, label: string, icon: ReactNode, disabled = false) => <button type="button" aria-label={label} title={label} aria-current={page === target ? 'page' : undefined} disabled={disabled} className="shell-nav-button" onClick={() => setPage(target)}>{icon}</button>;
  return <div className={ready ? 'app-shell' : 'auth-shell'}>
    {ready && <aside className="shell-sidebar"><nav aria-label="主导航" className="shell-nav">
      {navItem('projects', '作品', <ShellIcon name="projects" />)}
      <span className="shell-nav-divider" />
      {navItem('reading', '阅读', <ShellIcon name="reading" />, !project)}
      {navItem('assets', '素材', <ShellIcon name="assets" />, !project)}
      {navItem('production', '制作', <ShellIcon name="production" />, !project)}
    </nav><nav aria-label="账户" className="shell-nav shell-nav-bottom">
      {navItem('settings', '设置', <ShellIcon name="settings" />)}
      <button type="button" aria-label="退出" title="退出" className="shell-nav-button" onClick={() => void run(async () => { await logout(); setReady(false); setAuthMode('login'); setProject(undefined); setProjects([]); setPage('projects'); })}><ShellIcon name="logout" /></button>
    </nav></aside>}
    <div className="shell-body">
    {ready && <header className="shell-topbar"><div className="flex min-w-0 items-center gap-3"><button type="button" className="shell-crumb" onClick={() => setPage('projects')}>作品</button>{projectPage && project && <><span className="text-muted-foreground">/</span><span className="truncate font-medium">{project.project.name}</span></>}</div><span className="shell-topbar-label">{pageTitle}</span></header>}
    <main className={ready ? 'shell-content' : 'auth-content'}>
    {error && <div role="alert" className="status-error mb-5">{error}</div>}
    {notice && <p role="status" className="status-info mb-5">{notice}</p>}
    {authMode === 'loading' && !error && <p role="status">正在连接本机服务…</p>}
    {(authMode === 'login' || authMode === 'setup') && <AuthGate mode={authMode} setupCode={setupCode} onAuthenticated={loadAfterLogin} />}
    {ready && page === 'settings' && configuration && <div className="view-enter max-w-3xl"><div className="view-heading"><h1>设置</h1></div><Card>
      <CardHeader><CardTitle>Jev 判断服务</CardTitle><CardDescription>帮助识别创作意图、需要调研的问题与证据支持程度。创作模型仍由你的 AI 客户端提供。</CardDescription></CardHeader>
      <form onSubmit={event => { event.preventDefault(); void run(save); }}>
        <CardContent className="space-y-5">
          <div className="space-y-2"><Label htmlFor="api-key">API 密钥</Label><Input id="api-key" type="password" autoComplete="new-password" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={configuration.configuration.jev.apiKeyConfigured ? '已配置 · 留空保留当前密钥' : '填写 Jev API 密钥'} /><p className="text-xs text-muted-foreground">仅保存在本机应用配置中，不会显示在聊天或项目内容里。</p></div>
          <details><summary className="cursor-pointer text-sm">接口与模型</summary><div className="mt-4 space-y-4"><div className="space-y-2"><Label htmlFor="api-url">接口地址</Label><Input id="api-url" type="url" required value={apiUrl} onChange={e => setApiUrl(e.target.value)} /></div><div className="space-y-2"><Label htmlFor="model">模型</Label><Input id="model" required value={model} onChange={e => setModel(e.target.value)} /></div></div></details>
          <div className="space-y-2 border-t pt-4"><Label htmlFor="comfy-url">ComfyUI API 地址</Label><Input id="comfy-url" type="url" value={comfyUrl} onChange={e => setComfyUrl(e.target.value)} placeholder="http://192.0.2.10:8188" /><p className="text-xs text-muted-foreground">填写可直连的 API 地址；视频任务会在后台提交到你导入的工作流。</p></div>
          {check && <div role="status" className="rounded-lg bg-muted p-4 text-sm">{checkMessage(check)}</div>}
        </CardContent>
        <CardFooter className="mt-6 flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? '正在处理…' : '保存配置'}</Button><Button type="button" variant="outline" disabled={busy || !configuration.configuration.jev.apiKeyConfigured} onClick={() => void run(async () => { setCheck(await api('/api/configuration/check', {}, ConfigurationCheckOutputSchema)); })}>检测已保存的连接</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => void run(refresh)}>重新读取</Button></CardFooter>
      </form>
    </Card></div>}
    {ready && page === 'projects' && <section className="view-enter space-y-5" aria-label="作品列表">
      <div className="view-heading"><h1>作品</h1><Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>刷新</Button></div>
      {!projects.length && <Card><CardContent className="pt-6"><p>还没有作品。</p><p className="mt-2 text-sm text-muted-foreground">在 AI 客户端开始创作后，作品会显示在这里。</p></CardContent></Card>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{projects.map(item => <button type="button" key={item.projectRef} className="project-tile" aria-label={`查看${item.name}`} disabled={busy} onClick={() => void run(() => openProject(item.projectRef))}><span className="project-tile-mark"><ShellIcon name="reading" /></span><span className="min-w-0"><span className="block truncate text-lg font-semibold">{item.name}</span><span className="mt-2 block text-sm text-muted-foreground">{new Date(item.createdAt).toLocaleDateString('zh-CN')}</span></span><span className="project-tile-arrow" aria-hidden="true">↗</span></button>)}</div>
      {nextCursor && <Button variant="outline" disabled={busy} onClick={() => void run(async () => { const more = await api('/api/projects/list', { after: nextCursor }, ProjectListOutputSchema); setProjects(old => [...old, ...more.projects]); setNextCursor(more.nextCursor); })}>加载更多</Button>}
    </section>}
    {ready && project && projectPage && <ProjectReader key={project.project.projectRef} project={project} view={page} />}
    </main></div>
  </div>;
}
function ShellIcon({ name }: { name: 'projects' | 'reading' | 'assets' | 'production' | 'settings' | 'logout' }) {
  const paths = {
    projects: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    reading: <><path d="M12 6c-2.2-1.7-5.4-2-9-1v14c3.6-1 6.8-.7 9 1 2.2-1.7 5.4-2 9-1V5c-3.6-1-6.8-.7-9 1Z" /><path d="M12 6v14" /></>,
    assets: <><rect x="3" y="4" width="17" height="16" rx="2" /><path d="m4 17 5-5 3 3 3-4 5 6" /><circle cx="8" cy="8" r="1" /></>,
    production: <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M3 7 2 4l18-3 1 6M7 3l3 4m4-5 3 5M10 11l5 3-5 3z" /></>,
    settings: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" /><circle cx="16" cy="17" r="2" /></>,
    logout: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 8l4 4-4 4M8 12h10" /></>,
  };
  return <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function message(error: unknown) { return error instanceof Error ? error.message : '操作暂时无法完成。'; }
function checkMessage(check: ConfigurationCheckOutput): string {
  if (!check.isCurrent) return '检测期间配置已修改，请用当前配置重新检测。';
  if (check.result.status === 'answered') return check.result.answer.choice === 'two' ? `连接正常 · 实际模型 ${check.result.model} · ${check.result.elapsedMs} 毫秒` : '接口已连接，但检测答案不符合预期，请检查模型设置。';
  const messages = { not_configured: '请先保存 API 密钥。', invalid_credentials: '密钥未通过验证，请更新后重试。', invalid_request: '接口或模型设置未被接受，请检查配置。', rate_limited: '服务请求较多，请稍后再试。', timeout: '连接超时，请稍后再试。', network_error: '暂时无法连接，请检查网络和接口地址。', invalid_response: '接口返回了无法识别的结果，请检查接口地址。', provider_error: '判断服务暂时不可用，请稍后再试。' };
  return messages[check.result.reason];
}
