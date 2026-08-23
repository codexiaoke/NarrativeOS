import { useEffect, useState } from 'react';

import { AppLayout, type AppLayoutStatus } from './layout/app-layout';

type KernelState =
  { readonly kind: 'checking' } | { readonly kind: 'error' } | { readonly kind: 'ready' };

export function App() {
  const [kernelState, setKernelState] = useState<KernelState>({ kind: 'checking' });

  useEffect(() => {
    let active = true;

    void window.narrativeOS.system
      .getHealth()
      .then(() => {
        if (active) {
          setKernelState({ kind: 'ready' });
        }
      })
      .catch(() => {
        if (active) {
          setKernelState({ kind: 'error' });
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
    return {
      label: 'SYSTEM READY',
      tone: 'positive',
    };
  }

  if (state.kind === 'error') {
    return {
      label: 'ACTION REQUIRED',
      tone: 'warning',
    };
  }

  return {
    label: 'CHECKING',
    tone: 'neutral',
  };
}
