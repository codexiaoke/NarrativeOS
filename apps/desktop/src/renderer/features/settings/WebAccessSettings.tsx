import css from './NarrativeSettingsCenter.module.css';
import { useEffect, useState } from 'react';
import { Button, Input } from '@narrativeos/dsh-webui/primitives';
import type {
  WebAccessBridge,
  WebAccessSettings as Settings,
  WebAccessStatus,
  WebAccessTest,
} from '@narrativeos/contracts';

export function WebAccessSettings({ bridge }: { bridge: WebAccessBridge | undefined }) {
  const [status, setStatus] = useState<WebAccessStatus>();
  const [form, setForm] = useState<Settings>({ enabled: true, proxyMode: 'system', proxyUrl: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WebAccessTest>();
  useEffect(() => {
    if (!bridge) return;
    let live = true;
    void bridge
      .getStatus()
      .then((value) => {
        if (live) {
          setStatus(value);
          setForm(value.settings);
        }
      })
      .catch(() => {
        if (live) setError('无法读取联网设置。');
      });
    const timer = setInterval(() => {
      void bridge
        .getStatus()
        .then((value) => {
          if (live) setStatus(value);
        })
        .catch(() => {});
    }, 1500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [bridge]);
  if (!bridge) return <p>当前版本尚未提供联网设置。</p>;
  const save = async (test: boolean) => {
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      setStatus(await bridge.setSettings(form));
      if (test) setResult(await bridge.testConnection());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '联网设置失败。');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={css.page} aria-label="联网搜索设置">
      <header className={css.pageHeading}>
        <span>WEB ACCESS</span>
        <h1>联网搜索</h1>
      </header>
      <p>
        搜索由你的电脑通过内置 SearXNG 发出，无需部署服务或填写搜索 API Key，可搭配任意创作模型。
      </p>
      <label>
        <input
          type="checkbox"
          checked={form.enabled}
          onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
        />
        允许搜索和读取网页
      </label>
      <label style={{ display: 'block', marginTop: 20 }}>
        连接方式{' '}
        <select
          className={css.select}
          aria-label="联网代理方式"
          value={form.proxyMode}
          onChange={(event) =>
            setForm({ ...form, proxyMode: event.target.value as Settings['proxyMode'] })
          }
        >
          <option value="system">使用系统代理</option>
          <option value="direct">直接连接</option>
          <option value="custom">自定义代理</option>
        </select>
      </label>
      {form.proxyMode === 'custom' && (
        <label style={{ display: 'block', marginTop: 12 }}>
          代理地址
          <Input
            aria-label="联网代理地址"
            placeholder="http://127.0.0.1:7897"
            value={form.proxyUrl}
            onChange={(event) => setForm({ ...form, proxyUrl: event.target.value })}
          />
          <small>支持 HTTP、HTTPS 和 SOCKS5；搜索和网页读取均使用此代理。</small>
        </label>
      )}
      <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
        <Button disabled={busy} onClick={() => void save(false)}>
          保存设置
        </Button>
        <Button disabled={busy || !form.enabled} onClick={() => void save(true)}>
          {busy ? '正在处理…' : '保存并测试连接'}
        </Button>
      </div>
      <p className={css.notice} role="status">
        {status?.state === 'starting'
          ? '正在启动内置搜索服务…'
          : status?.state === 'disabled'
            ? '联网功能已关闭。'
            : status?.message}
      </p>
      {result && (
        <div aria-label="联网测试结果">
          <p>
            搜索：{result.search.ok ? '通过' : '未通过'} · {result.search.message}
          </p>
          <p>
            网页读取：{result.fetch.ok ? '通过' : '未通过'} · {result.fetch.message}
          </p>
        </div>
      )}
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
      <p>搜索会把关键词发送给所选搜索引擎。网页资料作为参考，不会自动覆盖故事、人物或世界设定。</p>
      <p>SearXNG 使用 AGPL-3.0-or-later 许可证。本软件随附其对应源码与构建说明。</p>
      <Button
        disabled={!status?.sourceAvailable}
        onClick={() => void bridge.openSources().catch(() => setError('无法打开源码目录。'))}
      >
        查看许可证与对应源码
      </Button>
    </section>
  );
}
