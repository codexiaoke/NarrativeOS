import { useEffect, useState } from 'react';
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
  const [page, setPage] = useState<'projects' | 'settings'>('projects');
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
    setAuthMode('login'); setError(SESSION_EXPIRED_MESSAGE);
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
    if (projectRef) try { setProject(await api('/api/projects/open', { projectRef }, ProjectOpenSchema)); } catch (e) { setError(message(e)); }
    setReady(true); setAuthMode('ready');
  }
  useEffect(() => { void (async () => {
    if (await initializeSession()) await loadAfterLogin();
    else setAuthMode(await accountConfigured() ? 'login' : 'setup');
  })().catch(e => setError(message(e))); }, []);
  async function openProject(projectRef: string) {
    setProject(undefined);
    const value = await api('/api/projects/open', { projectRef }, ProjectOpenSchema);
    setProject(value);
    const url = new URL(location.href); url.searchParams.set('project', projectRef); history.replaceState(null, '', url.pathname + url.search);
  }
  async function run(action: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await action(); } catch (e) { setError(message(e)); } finally { setBusy(false); } }
  async function save() {
    if (!configuration) return;
    const data = await api('/api/configuration/update', { expectedRevision: configuration.revision, changes: { jev: { apiUrl, model, ...(apiKey ? { apiKey } : {}) }, comfyui: { apiUrl: comfyUrl.trim() } } }, ConfigurationOutputSchema);
    applySettings(data); setCheck(undefined); setNotice('配置已保存。新的视频任务会使用当前 ComfyUI 地址。');
  }
  return <main className="mx-auto max-w-5xl px-5 py-8 sm:px-10">
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-2xl font-semibold tracking-tight">NarrativeOS</h1><p className="mt-1 text-sm text-muted-foreground">在熟悉的 AI 客户端中创作，在这里管理和核对。</p></div>
      {ready && <nav aria-label="主导航" className="flex gap-2"><Button variant={page === 'projects' ? 'default' : 'outline'} onClick={() => setPage('projects')}>作品</Button><Button variant={page === 'settings' ? 'default' : 'outline'} onClick={() => setPage('settings')}>设置</Button><Button variant="ghost" onClick={() => void run(async () => { await logout(); setReady(false); setAuthMode('login'); setProject(undefined); setProjects([]); })}>退出</Button></nav>}
    </header>
    {error && <div role="alert" className="mb-5 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {notice && <p role="status" className="mb-5 rounded-lg border p-4 text-sm">{notice}</p>}
    {authMode === 'loading' && !error && <p role="status">正在连接本机服务…</p>}
    {(authMode === 'login' || authMode === 'setup') && <AuthGate mode={authMode} setupCode={setupCode} onAuthenticated={loadAfterLogin} />}
    {ready && page === 'settings' && configuration && <Card className="max-w-2xl">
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
    </Card>}
    {ready && page === 'projects' && <section className="space-y-5" aria-label="作品列表">
      <div className="flex items-center justify-between"><h2 className="text-xl font-medium">你的作品</h2><Button variant="outline" disabled={busy} onClick={() => void run(refresh)}>刷新</Button></div>
      {!projects.length && <Card><CardContent className="pt-6"><p>还没有作品。</p><p className="mt-2 text-sm text-muted-foreground">连接 Codex 或 WorkBuddy 后，告诉 AI 你想讲一个什么故事。可以从一个人物或一个场景开始。</p></CardContent></Card>}
      <div className="grid gap-4 sm:grid-cols-2">{projects.map(item => <Card key={item.projectRef}><CardHeader><CardTitle>{item.name}</CardTitle><CardDescription>创建于 {new Date(item.createdAt).toLocaleDateString('zh-CN')}</CardDescription></CardHeader><CardFooter><Button variant="outline" aria-label={`查看${item.name}`} disabled={busy} onClick={() => void run(() => openProject(item.projectRef))}>查看作品</Button></CardFooter></Card>)}</div>
      {nextCursor && <Button variant="outline" disabled={busy} onClick={() => void run(async () => { const more = await api('/api/projects/list', { after: nextCursor }, ProjectListOutputSchema); setProjects(old => [...old, ...more.projects]); setNextCursor(more.nextCursor); })}>加载更多</Button>}
      {project && <ProjectReader key={project.project.projectRef} project={project} />}
    </section>}
  </main>;
}
function message(error: unknown) { return error instanceof Error ? error.message : '操作暂时无法完成。'; }
function checkMessage(check: ConfigurationCheckOutput): string {
  if (!check.isCurrent) return '检测期间配置已修改，请用当前配置重新检测。';
  if (check.result.status === 'answered') return check.result.answer.choice === 'two' ? `连接正常 · 实际模型 ${check.result.model} · ${check.result.elapsedMs} 毫秒` : '接口已连接，但检测答案不符合预期，请检查模型设置。';
  const messages = { not_configured: '请先保存 API 密钥。', invalid_credentials: '密钥未通过验证，请更新后重试。', invalid_request: '接口或模型设置未被接受，请检查配置。', rate_limited: '服务请求较多，请稍后再试。', timeout: '连接超时，请稍后再试。', network_error: '暂时无法连接，请检查网络和接口地址。', invalid_response: '接口返回了无法识别的结果，请检查接口地址。', provider_error: '判断服务暂时不可用，请稍后再试。' };
  return messages[check.result.reason];
}
