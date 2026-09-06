import type { ChildProcess } from 'node:child_process';

/** The caller must spawn a detached child on POSIX so cleanup targets only its evaluation. */
export async function superviseEvaluationProcess(
  child: ChildProcess,
  deadlineMs: number,
  graceMs = 15_000,
): Promise<number> {
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const killGroup = () => {
    if (!child.pid) return;
    try {
      if (process.platform === 'win32') child.kill('SIGKILL');
      else process.kill(-child.pid, 'SIGKILL');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  };
  const stop = () => {
    if (killTimer) return;
    child.kill('SIGTERM');
    killTimer = setTimeout(killGroup, graceMs);
  };
  const deadline = setTimeout(stop, deadlineMs);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
  } finally {
    clearTimeout(deadline);
    clearTimeout(killTimer);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    if (process.platform !== 'win32') killGroup();
  }
}
