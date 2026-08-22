import { useEffect, useState } from 'react';

import { AppLayout, type AppLayoutStatus } from './layout/app-layout';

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

  return <AppLayout systemStatus={presentation} />;
}

type KernelPresentation = AppLayoutStatus;

function getKernelPresentation(state: KernelState): KernelPresentation {
  if (state.kind === 'ready') {
    const startedAt = new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(state.startedAt));

    return {
      detail: `内核启动于 ${startedAt}，跨进程契约校验通过。`,
      label: 'SYSTEM READY',
      tone: 'positive',
    };
  }

  if (state.kind === 'error') {
    return {
      detail: state.message,
      label: 'ACTION REQUIRED',
      tone: 'warning',
    };
  }

  return {
    detail: '正在建立受控进程通道并验证协议版本。',
    label: 'CHECKING',
    tone: 'neutral',
  };
}
