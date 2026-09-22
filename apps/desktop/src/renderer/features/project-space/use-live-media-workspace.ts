import { useCallback, useEffect, useState } from 'react';
import type { MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from './project-space-model';

export function useLiveMediaWorkspace(
  bridge: ProjectSpaceBridge | undefined,
  projectId: string | undefined,
  initial: MediaGenerationWorkspace | undefined,
) {
  const [snapshot, setSnapshot] = useState({ initial, projectId, current: initial });
  const current =
    snapshot.initial === initial && snapshot.projectId === projectId ? snapshot.current : initial;
  const refresh = useCallback(async () => {
    if (bridge === undefined || projectId === undefined) return;
    const next = await bridge.mediaGeneration.getWorkspace(projectId);
    setSnapshot({ initial, projectId, current: next });
  }, [bridge, initial, projectId]);
  const active =
    current?.jobs.some((job) => !['canceled', 'completed', 'failed'].includes(job.status)) ?? false;
  useEffect(() => {
    if (bridge === undefined || projectId === undefined) return;
    let disposed = false;
    let pending = false;
    const poll = async () => {
      if (pending) return;
      pending = true;
      try {
        const next = await bridge.mediaGeneration.getWorkspace(projectId);
        if (!disposed) setSnapshot({ initial, projectId, current: next });
      } catch {
        // Keep the last verified images through a transient kernel reconnect.
      } finally {
        pending = false;
      }
    };
    // Agent generation can start and finish while the visible page is idle.
    if (initial === undefined) void poll();
    const onFocus = () => void poll();
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => void poll(), active ? 1_500 : 3_000);
    return () => {
      disposed = true;
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [bridge, initial, projectId, active]);
  return { current, refresh };
}
