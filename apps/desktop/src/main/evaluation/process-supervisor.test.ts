import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { superviseEvaluationProcess } from './process-supervisor';

it.skipIf(process.platform === 'win32')(
  'stops an unresponsive evaluation process after its grace period',
  async () => {
    const child = spawn(
      process.execPath,
      ['-e', "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000);"],
      {
        detached: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    await new Promise<void>((resolve) => child.stdout!.once('data', () => resolve()));
    const code = await superviseEvaluationProcess(child, 30, 30);
    expect(code).toBe(1);
    expect(child.signalCode).toBe('SIGKILL');
  },
);

it.skipIf(process.platform === 'win32')(
  'cleans up its own remaining child processes after a successful parent exit',
  async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `
    const worker = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    console.log(worker.pid);
    process.stdin.once('data', () => process.exit(0));
  `,
      ],
      { detached: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const workerPid = await new Promise<number>((resolve) =>
      child.stdout!.once('data', (data: Buffer) => resolve(Number(data.toString().trim()))),
    );
    const supervised = superviseEvaluationProcess(child, 5000);
    child.stdin!.write('finish');
    expect(await supervised).toBe(0);
    // A signal to the group must have reached the worker. On macOS it is reaped
    // immediately; on Linux /proc can briefly retain an already dead zombie.
    await expect
      .poll(
        () => {
          try {
            process.kill(workerPid, 0);
            return (
              process.platform === 'linux' &&
              /State:\s+Z/u.test(readFileSync(`/proc/${workerPid}/status`, 'utf8'))
            );
          } catch (error) {
            return (error as NodeJS.ErrnoException).code === 'ESRCH';
          }
        },
        { timeout: 2000 },
      )
      .toBe(true);
  },
);
