import { useEffect, useRef, useState } from 'react';
import { VideoPlanReadOutputSchema, type VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import { api } from '@/lib/api-client';
import type { DirectorSegment } from './director-model';
import { directorPlanKey } from './director-playlist';

// Immutable snapshots are shared by the full timeline and the active inspector.
export function useDirectorPlaylist(scopeRef: string, segments: readonly DirectorSegment[], enabled: boolean) {
  const cache = useRef<Record<string, VideoPlanReadOutput>>({});
  const [plans, setPlans] = useState<Record<string, VideoPlanReadOutput>>({}), [errors, setErrors] = useState<Record<string, string>>({}), [retry, setRetry] = useState(0);
  const signature = JSON.stringify(enabled ? segments.flatMap(segment => {
    const plan = segment.videoPlan ?? segment.latestPlan;
    return plan ? [{ planRef: plan.planRef, planVersion: plan.version }] : [];
  }) : []);
  useEffect(() => {
    const controller = new AbortController();
    const selections = JSON.parse(signature) as { planRef: string; planVersion: number }[];
    let cursor = 0;
    async function worker() {
      while (cursor < selections.length && !controller.signal.aborted) {
        const selection = selections[cursor++]!, key = `${selection.planRef}:${selection.planVersion}`, scoped = `${scopeRef}:${key}`;
        const existing = cache.current[scoped];
        if (existing) { setPlans(rows => rows[key] === existing ? rows : { ...rows, [key]: existing }); continue; }
        setErrors(rows => { const next = { ...rows }; delete next[key]; return next; });
        try {
          const data = await api('/api/production/plan/read', { scopeRef, ...selection }, VideoPlanReadOutputSchema, controller.signal);
          if (!controller.signal.aborted) { cache.current[scoped] = data; setPlans(rows => ({ ...rows, [key]: data })); }
        } catch (error) {
          if (!controller.signal.aborted) setErrors(rows => ({ ...rows, [key]: error instanceof Error ? error.message : '分镜读取失败，请重试。' }));
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, selections.length) }, worker));
    return () => controller.abort();
  }, [scopeRef, signature, retry]);
  const current: Record<string, VideoPlanReadOutput> = {};
  for (const segment of segments) {
    const key = directorPlanKey(segment.videoPlan ?? segment.latestPlan), plan = plans[key];
    if (plan?.scopeRef === scopeRef) current[key] = plan;
  }
  return { plans: current, errors, reload: () => setRetry(value => value + 1) };
}
