import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { login, setupAccount } from '../../lib/api-client';

export function AuthGate({ mode, setupCode, onAuthenticated }: { mode: 'login' | 'setup'; setupCode: string; onAuthenticated(): Promise<void> }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (mode === 'setup' && password !== repeat) { setError('两次输入的密码不一致。'); return; }
    if (mode === 'setup' && !setupCode) { setError('首次设置链接已缺失，请从安装器重新打开网页。'); return; }
    setBusy(true);
    try {
      if (mode === 'setup') await setupAccount(setupCode, password);
      else await login(password);
      setPassword(''); setRepeat('');
      await onAuthenticated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '暂时无法登录，请稍后再试。'); }
    finally { setBusy(false); }
  }
  return <Card className="mx-auto mt-10 max-w-md">
    <CardHeader><CardTitle>{mode === 'setup' ? '设置管理员密码' : '登录 NarrativeOS'}</CardTitle><CardDescription>{mode === 'setup' ? '首次设置后，可随时用固定网页地址登录。密码只保存在这台电脑上。' : '打开你的作品、关联记录与应用设置。'}</CardDescription></CardHeader>
    <form onSubmit={event => { void submit(event); }}>
      <CardContent className="space-y-4">
        {mode === 'setup' && !setupCode && <p role="alert" className="text-sm text-amber-300">请运行 NarrativeOS open，获取本机首次设置入口。</p>}
        <div className="space-y-2"><Label htmlFor="account-name">账号</Label><Input id="account-name" value="admin" readOnly autoComplete="username" /></div>
        <div className="space-y-2"><Label htmlFor="account-password">密码</Label><Input id="account-password" type="password" autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} minLength={mode === 'setup' ? 10 : undefined} maxLength={256} required value={password} onChange={event => setPassword(event.target.value)} /></div>
        {mode === 'setup' && <div className="space-y-2"><Label htmlFor="account-password-repeat">再次输入密码</Label><Input id="account-password-repeat" type="password" autoComplete="new-password" required value={repeat} onChange={event => setRepeat(event.target.value)} /></div>}
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      </CardContent>
      <CardFooter className="mt-6"><Button type="submit" disabled={busy || (mode === 'setup' && !setupCode)}>{busy ? '请稍候…' : mode === 'setup' ? '完成设置并进入作品' : '登录'}</Button></CardFooter>
    </form>
  </Card>;
}
