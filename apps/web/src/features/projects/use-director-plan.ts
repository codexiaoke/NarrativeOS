import { useEffect, useState } from 'react';
import { VideoPlanReadOutputSchema, type VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import { api } from '@/lib/api-client';
import type { DirectorPlanRecord } from './director-model';

export function useDirectorPlan(scopeRef: string, plan: DirectorPlanRecord | undefined, revision?: string) {
  const [data, setData] = useState<VideoPlanReadOutput>(), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setData(undefined); setError('');
    if (!plan) return;
    void api('/api/production/plan/read', { scopeRef, planRef: plan.planRef, planVersion: plan.version }, VideoPlanReadOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '无法读取本段生成输入'); });
    return () => controller.abort();
  }, [scopeRef, plan?.planRef, plan?.version, revision, retry]);
  // Never show the preceding video's input while the newly selected snapshot loads.
  return { data: data?.plan.planRef === plan?.planRef && data?.plan.version === plan?.version ? data : undefined, error, reload: () => setRetry(value => value + 1) };
}
