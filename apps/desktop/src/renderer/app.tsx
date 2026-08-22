import { StatusBadge, type StatusTone } from '@narrativeos/ui';
import { useEffect, useState } from 'react';

type KernelState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly startedAt: string };

export function App() {
  const [kernelState, setKernelState] = useState<KernelState>({ kind: 'checking' });

  useEffect(() => {
    let active = true;

    void window.narrativeOS.system
      .getHealth()
      .then((health) => {
        if (active) {
          setKernelState({ kind: 'ready', startedAt: health.startedAt });
        }
      })
      .catch(() => {
        if (active) {
          setKernelState({
            kind: 'error',
            message: 'Production Kernel 暂不可用，请重新启动应用。',
          });
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const presentation = getKernelPresentation(kernelState);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            N
          </span>
          <div>
            <p className="eyebrow">LOCAL-FIRST PRODUCTION SYSTEM</p>
            <h1>NarrativeOS</h1>
          </div>
        </div>
        <StatusBadge tone={presentation.tone}>{presentation.label}</StatusBadge>
      </header>

      <section className="hero" aria-labelledby="foundation-title">
        <p className="eyebrow">DESKTOP FOUNDATION / 001</p>
        <h2 id="foundation-title">创作系统的安全底座已经就绪。</h2>
        <p className="hero__copy">
          当前纵向切片已连接 React Renderer、受控 Preload、Electron Main 与独立 Production
          Kernel。业务模块会在真实需求到来时沿着同一边界生长。
        </p>
      </section>

      <section className="system-card" aria-live="polite">
        <div>
          <p className="eyebrow">PRODUCTION KERNEL</p>
          <h3>{presentation.heading}</h3>
          <p>{presentation.detail}</p>
        </div>
        <div className={`pulse pulse--${presentation.tone}`} aria-hidden="true" />
      </section>

      <footer>
        <span>Renderer sandboxed</span>
        <span>Protocol v1</span>
        <span>Local process boundary</span>
      </footer>
    </main>
  );
}

interface KernelPresentation {
  readonly detail: string;
  readonly heading: string;
  readonly label: string;
  readonly tone: StatusTone;
}

function getKernelPresentation(state: KernelState): KernelPresentation {
  if (state.kind === 'ready') {
    const startedAt = new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(state.startedAt));

    return {
      detail: `内核启动于 ${startedAt}，跨进程契约校验通过。`,
      heading: 'Production Kernel 运行正常',
      label: 'SYSTEM READY',
      tone: 'positive',
    };
  }

  if (state.kind === 'error') {
    return {
      detail: state.message,
      heading: '无法连接 Production Kernel',
      label: 'ACTION REQUIRED',
      tone: 'warning',
    };
  }

  return {
    detail: '正在建立受控进程通道并验证协议版本。',
    heading: '检查 Production Kernel',
    label: 'CHECKING',
    tone: 'neutral',
  };
}
