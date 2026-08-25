import {
  CheckCircle2,
  Cloud,
  Cpu,
  KeyRound,
  LoaderCircle,
  PlugZap,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import type {
  AiProviderCatalog,
  TextModelSelection,
  TextModelSettings,
} from '@narrativeos/contracts';

export function AiProviderSettings() {
  const [catalog, setCatalog] = useState<AiProviderCatalog | null>(null);
  const [settings, setSettings] = useState<TextModelSettings | null>(null);
  const [providerId, setProviderId] = useState<'deepseek' | 'loopback_openai'>('loopback_openai');
  const [modelId, setModelId] = useState('qwen2.5:14b');
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434/v1');
  const [apiKey, setApiKey] = useState('');
  const [modelBusy, setModelBusy] = useState(false);
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      window.narrativeOS.aiProviders.getCatalog(),
      window.narrativeOS.aiProviders.getTextModelSettings(),
    ])
      .then(([nextCatalog, nextSettings]) => {
        if (cancelled) return;
        setCatalog(nextCatalog);
        applySettings(nextSettings);
      })
      .catch(() => {
        if (!cancelled) setError('无法读取全局 AI 模型配置。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function applySettings(next: TextModelSettings): void {
    setSettings(next);
    setProviderId(next.providerId);
    setModelId(next.modelId);
    if (next.providerId === 'loopback_openai') setBaseUrl(next.baseUrl);
  }

  async function saveModelSettings(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (settings === null) return;
    setModelBusy(true);
    clearFeedback();
    const selection: TextModelSelection =
      providerId === 'deepseek' ? { modelId, providerId } : { baseUrl, modelId, providerId };
    try {
      const next = await window.narrativeOS.aiProviders.setTextModelSettings({
        expectedRevision: settings.revision,
        idempotencyKey: crypto.randomUUID(),
        selection,
      });
      applySettings(next);
      setMessage('默认文本模型已保存，新的 Agent 对话将使用此配置。');
    } catch {
      setError('保存失败。请检查 Model ID、本地 Endpoint，或重新加载后再试。');
    } finally {
      setModelBusy(false);
    }
  }

  async function saveCredential(event: FormEvent): Promise<void> {
    event.preventDefault();
    setCredentialBusy(true);
    clearFeedback();
    try {
      setCatalog(await window.narrativeOS.aiProviders.saveDeepSeekCredential(apiKey));
      setApiKey('');
      setMessage('DeepSeek API Key 已保存到系统加密存储。');
    } catch {
      setError('保存失败。请检查 API Key 格式和系统安全存储是否可用。');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function removeCredential(): Promise<void> {
    setCredentialBusy(true);
    clearFeedback();
    try {
      setCatalog(await window.narrativeOS.aiProviders.deleteDeepSeekCredential());
      setApiKey('');
      setMessage('DeepSeek API Key 已从本机移除。');
    } catch {
      setError('删除失败。请稍后重试。');
    } finally {
      setCredentialBusy(false);
    }
  }

  async function testConnection(): Promise<void> {
    setCredentialBusy(true);
    clearFeedback();
    try {
      const result = await window.narrativeOS.aiProviders.testDeepSeekConnection();
      setMessage(`DeepSeek 连接正常 · ${formatCheckedAt(result.checkedAt)}`);
    } catch {
      setError('连接失败。请检查 API Key、网络或 DeepSeek 服务状态。');
    } finally {
      setCredentialBusy(false);
    }
  }

  function clearFeedback(): void {
    setError(null);
    setMessage(null);
  }

  const provider = catalog?.providers[0];
  const configured = provider?.configured ?? false;
  const secureStorageAvailable = provider?.secureStorageAvailable ?? true;
  const loading = settings === null || catalog === null;

  return (
    <section className="settings-workspace" aria-labelledby="ai-provider-settings-title">
      <header className="settings-workspace__header">
        <span>全局设置</span>
        <h1 id="ai-provider-settings-title">AI 模型</h1>
        <p>统一配置文本大模型。故事、剧情与剧本 Agent 会读取同一份默认设置。</p>
      </header>

      <article className="provider-settings-card text-model-settings-card">
        <header>
          <div className="provider-settings-card__identity">
            <span className="provider-settings-card__icon">
              {providerId === 'deepseek' ? (
                <Cloud aria-hidden="true" size={20} />
              ) : (
                <Cpu aria-hidden="true" size={20} />
              )}
            </span>
            <div>
              <h2>默认文本模型</h2>
              <p>所有创作工作台共用；修改只影响之后启动的 Agent。</p>
            </div>
          </div>
          {settings === null ? null : (
            <span className="provider-status">版本 {settings.revision}</span>
          )}
        </header>

        <form
          className="text-model-settings-form"
          onSubmit={(event) => void saveModelSettings(event)}
        >
          <label>
            <span>运行方式</span>
            <select
              disabled={loading || modelBusy}
              onChange={(event) => {
                const next = event.target.value as 'deepseek' | 'loopback_openai';
                setProviderId(next);
                setModelId(next === 'deepseek' ? 'deepseek-chat' : 'qwen2.5:14b');
              }}
              value={providerId}
            >
              <option value="deepseek">DeepSeek 云端</option>
              <option value="loopback_openai">本机 OpenAI-compatible</option>
            </select>
          </label>

          <label>
            <span>Model ID</span>
            <input
              disabled={loading || modelBusy}
              maxLength={120}
              onChange={(event) => setModelId(event.target.value)}
              placeholder={providerId === 'deepseek' ? 'deepseek-chat' : 'qwen2.5:14b'}
              required
              value={modelId}
            />
          </label>

          {providerId === 'loopback_openai' ? (
            <label>
              <span>本机 Endpoint</span>
              <input
                disabled={loading || modelBusy}
                maxLength={500}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="http://127.0.0.1:11434/v1"
                required
                type="url"
                value={baseUrl}
              />
              <small>只允许 localhost、127.0.0.1 或 ::1，不会连接任意远程代理。</small>
            </label>
          ) : (
            <div className="provider-settings-card__security-note">
              <ShieldCheck aria-hidden="true" size={17} />
              <p>
                固定连接 https://api.deepseek.com。项目仍需允许云端处理，`local-only`
                项目会拒绝运行。
              </p>
            </div>
          )}

          {providerId === 'deepseek' && !configured ? (
            <p className="provider-settings-card__error">请先在下方保存 DeepSeek API Key。</p>
          ) : null}

          <button
            className="text-model-settings-form__save"
            disabled={loading || modelBusy || modelId.trim().length === 0}
            type="submit"
          >
            {modelBusy ? <LoaderCircle className="story-agent-panel__spinner" size={15} /> : null}
            保存默认模型
          </button>
        </form>
      </article>

      <article className="provider-settings-card">
        <header>
          <div className="provider-settings-card__identity">
            <span className="provider-settings-card__icon">
              <KeyRound aria-hidden="true" size={20} />
            </span>
            <div>
              <h2>DeepSeek 凭据</h2>
              <p>官方云 API · https://api.deepseek.com</p>
            </div>
          </div>
          <span className={`provider-status${configured ? ' is-configured' : ''}`}>
            {configured ? <CheckCircle2 aria-hidden="true" size={14} /> : null}
            {configured ? '已配置' : '未配置'}
          </span>
        </header>

        <form onSubmit={(event) => void saveCredential(event)}>
          <label htmlFor="deepseek-api-key">API Key</label>
          <div className="provider-settings-card__credential-row">
            <input
              autoComplete="new-password"
              disabled={credentialBusy || !secureStorageAvailable}
              id="deepseek-api-key"
              minLength={8}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={configured ? '输入新 Key 以替换现有配置' : 'sk-…'}
              required
              type="password"
              value={apiKey}
            />
            <button
              disabled={credentialBusy || !secureStorageAvailable || apiKey.length < 8}
              type="submit"
            >
              {credentialBusy ? (
                <LoaderCircle className="story-agent-panel__spinner" size={15} />
              ) : null}
              {configured ? '替换 Key' : '保存 Key'}
            </button>
          </div>
        </form>

        <div className="provider-settings-card__security-note">
          <ShieldCheck aria-hidden="true" size={17} />
          <p>密钥只保存为系统加密密文，页面只能看到“已配置”状态，无法读取明文。</p>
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
            <button disabled={credentialBusy} onClick={() => void testConnection()} type="button">
              <PlugZap aria-hidden="true" size={14} />
              测试连接
            </button>
            <button disabled={credentialBusy} onClick={() => void removeCredential()} type="button">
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
