import { useMemo, useSyncExternalStore } from 'react';
import { writeRecoveryFor } from './write-recovery';
export function useWriteRecovery<Request>(key: string) {
  const recovery = useMemo(() => writeRecoveryFor<Request>(key), [key]);
  const state = useSyncExternalStore(recovery.subscribe, recovery.snapshot);
  return { ...state, run: <Result>(request: Request, send: (operation: Request) => Promise<Result>) => recovery.run(request, send) };
}
