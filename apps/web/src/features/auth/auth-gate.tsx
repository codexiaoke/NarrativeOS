import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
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
  return <>
    <div className="auth-backdrop" aria-hidden="true">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
        <defs>
          <linearGradient id="auth-contour-light" x1="0" y1="900" x2="1440" y2="0" gradientUnits="userSpaceOnUse">
            <stop stopColor="#73d9ff" stopOpacity="0" />
            <stop offset=".25" stopColor="#73d9ff" stopOpacity=".32" />
            <stop offset=".55" stopColor="#73d9ff" stopOpacity=".05" />
            <stop offset=".8" stopColor="#73d9ff" stopOpacity=".25" />
            <stop offset="1" stopColor="#73d9ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="url(#auth-contour-light)" strokeWidth="1">
          <path d="M-200 660C170 980 220 260 710 380S1160-60 1640 240" />
          <path d="M-200 700C170 1020 220 300 710 420S1160-20 1640 280" />
          <path d="M-200 740C170 1060 220 340 710 460S1160 20 1640 320" />
          <path d="M-200 780C170 1100 220 380 710 500S1160 60 1640 360" />
          <path d="M-200 820C170 1140 220 420 710 540S1160 100 1640 400" />
        </g>
      </svg>
    </div>
    <Card className="auth-panel">
      <CardHeader className="auth-panel-head">
        <h1 className="auth-panel-title">{mode === 'setup' ? '设置密码' : '登录'}</h1>
      </CardHeader>
      <form onSubmit={event => { void submit(event); }}>
        <CardContent className="auth-panel-fields">
          <div className="auth-field"><Label htmlFor="account-name">账号</Label><Input id="account-name" value="admin" readOnly autoComplete="username" /></div>
          <div className="auth-field">
            <Label htmlFor="account-password">密码</Label>
            <div className="auth-password-input">
              <Input id="account-password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} minLength={mode === 'setup' ? 10 : undefined} maxLength={256} required value={password} onChange={event => setPassword(event.target.value)} />
              <button className="auth-visibility" type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'} aria-controls="account-password" onClick={() => setShowPassword(value => !value)}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                  {showPassword && <path d="m3 3 18 18" />}
                </svg>
              </button>
            </div>
          </div>
          {mode === 'setup' && <div className="auth-field"><Label htmlFor="account-password-repeat">确认密码</Label><Input id="account-password-repeat" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={256} required value={repeat} onChange={event => setRepeat(event.target.value)} /></div>}
          {error && <p role="alert" className="auth-error">{error}</p>}
        </CardContent>
        <CardFooter className="auth-panel-foot"><Button className="auth-submit" type="submit" disabled={busy}>{busy ? '请稍候…' : mode === 'setup' ? '完成设置' : '登录'}</Button></CardFooter>
      </form>
    </Card>
  </>;
}
