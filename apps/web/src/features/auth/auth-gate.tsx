import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { login, setupAccount } from '../../lib/api-client';

export function AuthGate({ mode, onAuthenticated }: { mode: 'login' | 'setup'; onAuthenticated(): Promise<void> }) {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setError('');
    if (mode === 'setup' && password !== repeat) { setError('两次输入的密码不一致。'); return; }
    setBusy(true);
    try {
      if (mode === 'setup') await setupAccount(password);
      else await login(password);
      setPassword(''); setRepeat('');
      await onAuthenticated();
    } catch (cause) { setError(cause instanceof Error ? cause.message : '暂时无法登录，请稍后再试。'); }
    finally { setBusy(false); }
  }
  return <div className="auth-layout">
    <section className="auth-hero" aria-label="NarrativeOS 创作工作台">
      <div className="auth-hero-copy">
        <span className="auth-kicker"><span className="auth-kicker-dot" /> 创作工作台</span>
        <h1>让故事<br /><span>成为画面。</span></h1>
        <p>从灵感到镜头，继续你的创作。</p>
      </div>
      <div className="auth-art" aria-hidden="true">
        <div className="auth-art-orbit auth-art-orbit-one" /><div className="auth-art-orbit auth-art-orbit-two" />
        <div className="auth-art-frame">
          <span className="auth-art-corner auth-art-corner-tl" /><span className="auth-art-corner auth-art-corner-tr" />
          <span className="auth-art-corner auth-art-corner-bl" /><span className="auth-art-corner auth-art-corner-br" />
          <span className="auth-art-horizon" /><span className="auth-art-light" />
          <span className="auth-art-line auth-art-line-one" /><span className="auth-art-line auth-art-line-two" />
        </div>
        <div className="auth-art-scan" />
      </div>
    </section>

    <Card className="auth-panel">
      <CardHeader className="auth-panel-head">
        <span className="auth-panel-eyebrow">{mode === 'setup' ? '初次使用' : '欢迎回来'}</span>
        <CardTitle className="auth-panel-title">{mode === 'setup' ? '设置访问密码' : '进入工作台'}</CardTitle>
        <CardDescription className="auth-panel-description">{mode === 'setup' ? '设置一次，即可使用本机固定地址访问。' : '输入密码，继续你的作品。'}</CardDescription>
      </CardHeader>
      <form onSubmit={event => { void submit(event); }}>
        <CardContent className="auth-panel-fields">
          <div className="auth-field"><Label htmlFor="account-name">账号</Label><Input id="account-name" value="admin" readOnly autoComplete="username" /></div>
          <div className="auth-field"><div className="auth-field-heading"><Label htmlFor="account-password">密码</Label><button className="auth-visibility" type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'} onClick={() => setShowPassword(!showPassword)}>{showPassword ? '隐藏' : '显示'}</button></div><Input id="account-password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} minLength={mode === 'setup' ? 10 : undefined} maxLength={256} required value={password} onChange={event => setPassword(event.target.value)} /></div>
          {mode === 'setup' && <div className="auth-field"><Label htmlFor="account-password-repeat">确认密码</Label><Input id="account-password-repeat" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={256} required value={repeat} onChange={event => setRepeat(event.target.value)} /></div>}
          {error && <p role="alert" className="auth-error">{error}</p>}
        </CardContent>
        <CardFooter className="auth-panel-foot"><Button className="auth-submit" type="submit" disabled={busy}>{busy ? '请稍候…' : mode === 'setup' ? '完成设置并进入作品' : '进入作品'}<span aria-hidden="true">↗</span></Button></CardFooter>
      </form>
    </Card>
  </div>;
}
