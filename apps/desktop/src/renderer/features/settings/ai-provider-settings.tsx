import { CheckCircle2, KeyRound, LoaderCircle, PlugZap, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import type { AiProviderCatalog } from '@narrativeos/contracts';

export function AiProviderSettings() {
  const [catalog, setCatalog] = useState<AiProviderCatalog | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.narrativeOS.aiProviders
      .getCatalog()
      .then((next) => {
        if (!cancelled) setCatalog(next);
      })
      .catch(() => {
        if (!cancelled) setError('无法读取 AI Provider 配置。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setCatalog(await window.narrativeOS.aiProviders.saveDeepSeekCredential(apiKey));
      setApiKey('');
      setMessage('DeepSeek API Key 已保存到系统加密存储。');
    } catch {
      setError('保存失败。请检查 API Key 格式和系统安全存储是否可用。');
    } finally {
      setBusy(false);
    }
  }

  async function remove(): Promise<void> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setCatalog(await window.narrativeOS.aiProviders.deleteDeepSeekCredential());
      setApiKey('');
      setMessage('DeepSeek API Key 已从本机移除。');
    } catch {
      setError('删除失败。请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  async function testConnection(): Promise<void> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await window.narrativeOS.aiProviders.testDeepSeekConnection();
      setMessage(`DeepSeek 连接正常 · ${formatCheckedAt(result.checkedAt)}`);
    } catch {
      setError('连接失败。请检查 API Key、网络或 DeepSeek 服务状态。');
    } finally {
      setBusy(false);
    }
  }

  const provider = catalog?.providers[0];
  const configured = provider?.configured ?? false;
  const secureStorageAvailable = provider?.secureStorageAvailable ?? true;

  return (
    <section className="settings-workspace" aria-labelledby="ai-provider-settings-title">
      <header className="settings-workspace__header">
        <span>全局设置</span>
        <h1 id="ai-provider-settings-title">AI Provider</h1>
        <p>配置一次，项目中的 Agent 即可调用。密钥不会写入项目文件。</p>
      </header>

      <article className="provider-settings-card">
        <header>
          <div className="provider-settings-card__identity">
            <span className="provider-settings-card__icon">
              <KeyRound aria-hidden="true" size={20} />
            </span>
            <div>
              <h2>DeepSeek</h2>
              <p>官方云 API · https://api.deepseek.com</p>
            </div>
          </div>
          <span className={`provider-status${configured ? ' is-configured' : ''}`}>
            {configured ? <CheckCircle2 aria-hidden="true" size={14} /> : null}
            {configured ? '已配置' : '未配置'}
          </span>
        </header>

        <form onSubmit={(event) => void save(event)}>
          <label htmlFor="deepseek-api-key">API Key</label>
          <div className="provider-settings-card__credential-row">
            <input
              autoComplete="new-password"
              disabled={busy || !secureStorageAvailable}
              id="deepseek-api-key"
              minLength={8}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={configured ? '输入新 Key 以替换现有配置' : 'sk-…'}
              required
              type="password"
              value={apiKey}
            />
            <button disabled={busy || !secureStorageAvailable || apiKey.length < 8} type="submit">
              {busy ? <LoaderCircle className="story-agent-panel__spinner" size={15} /> : null}
              {configured ? '替换 Key' : '保存 Key'}
            </button>
          </div>
        </form>

        <div className="provider-settings-card__security-note">
          <ShieldCheck aria-hidden="true" size={17} />
          <p>
            仅保存加密密文，页面只能读取“已配置”状态，无法取回明文。每次云端运行仍需单独确认数据出站。
          </p>
        </div>

        {!secureStorageAvailable ? (
          <p className="provider-settings-card__error">
            当前系统没有可用的安全凭据存储，已禁止保存 API Key。
          </p>
        ) : null}
        {message === null ? null : <p className="provider-settings-card__message">{message}</p>}
        {error === null ? null : <p className="provider-settings-card__error">{error}</p>}

        {configured ? (
          <footer>
            <button disabled={busy} onClick={() => void testConnection()} type="button">
              <PlugZap aria-hidden="true" size={14} />
              测试连接
            </button>
            <button disabled={busy} onClick={() => void remove()} type="button">
              <Trash2 aria-hidden="true" size={14} />
              删除本机凭据
            </button>
          </footer>
        ) : null}
      </article>
    </section>
  );
}

function formatCheckedAt(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value));
}
