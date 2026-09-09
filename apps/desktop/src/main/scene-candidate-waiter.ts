import { waitForSceneProduction } from './scene-production-waiter';

export interface CandidateWorkspace {
  activeRun: { runId: string; status: string } | null;
}

/** Wait for this candidate task only; aggregate scene tasks are a separate workflow. */
export async function waitForSceneCandidate<Workspace extends CandidateWorkspace>(options: {
  initial: Workspace;
  read: () => Promise<Workspace>;
  signal: AbortSignal;
  maximumWaitMilliseconds?: number;
  /** Only the caller that started this run owns cancellation; readers merely detach. */
  cancelStartedRun?: (runId: string) => Promise<void>;
}) {
  let workspace = options.initial;
  const run = workspace.activeRun;
  if (!run) return { workspace, waitExpired: false };
  const checkpoint = (value: CandidateWorkspace, version: number) => {
    if (!value.activeRun || value.activeRun.runId !== run.runId)
      throw new Error('Candidate waiter received another task.');
    return {
      runId: value.activeRun.runId,
      version,
      status: ['prepared', 'running'].includes(value.activeRun.status) ? 'running' : 'completed',
    };
  };
  let version = 0;
  try {
    const result = await waitForSceneProduction({
      initial: checkpoint(workspace, version),
      read: async () => {
        workspace = await options.read();
        return checkpoint(workspace, ++version);
      },
      signal: options.signal,
      ...(options.maximumWaitMilliseconds === undefined
        ? {}
        : { maximumWaitMilliseconds: options.maximumWaitMilliseconds }),
    });
    return { workspace, waitExpired: result.waitExpired };
  } finally {
    if (options.signal.aborted && ['prepared', 'running'].includes(run.status))
      await options.cancelStartedRun?.(run.runId);
  }
}
