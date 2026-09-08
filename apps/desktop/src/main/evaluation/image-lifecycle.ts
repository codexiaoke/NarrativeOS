import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createMediaGenerationCreateJobRequest,
  mediaGenerationCreateJobResponseSchema,
  type MediaGenerationJob,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { Logger } from '@narrativeos/diagnostics';
import { ComfyUiConnector } from '../comfyui-connector';
import { ComfyUiMediaGenerationExecutor } from '../media-generation-executor';
import type { MediaGenerationIpcDependencies } from '../media-generation-ipc';
import { ProjectMediaGenerationToolService } from '../project-media-generation-tool-service';

export async function evaluateImageLifecycle(options: {
  kernel: KernelClient;
  projectId: string;
  dependencies: MediaGenerationIpcDependencies;
  logger: Logger;
  evidenceRoot: string;
  assertAvailable: () => void;
}) {
  const reports: Record<string, unknown>[] = [];
  const save = () =>
    writeFile(
      path.join(options.evidenceRoot, 'image-lifecycle.json'),
      JSON.stringify({ projectId: options.projectId, reports }, null, 2),
    );
  class RecoveringConnector extends ComfyUiConnector {
    failNext = true;
    override createClient(proxyUrl: string, token?: string) {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('EVALUATION_INJECTED_CONNECTION_FAILURE');
      }
      return super.createClient(proxyUrl, token);
    }
  }
  const connector = new RecoveringConnector();
  const executor = new ComfyUiMediaGenerationExecutor({
    connector,
    credentialBroker: options.dependencies.credentialBroker,
    kernelClient: options.kernel,
    logger: options.logger,
    proxyManager: options.dependencies.proxyManager,
    temporaryRoot: path.join(options.evidenceRoot, 'lifecycle-tmp'),
  });
  const service = new ProjectMediaGenerationToolService(
    options.kernel,
    options.projectId,
    executor,
  );
  const ws = await service.getWorkspace({ waitSeconds: 0 });
  const preset = ws.presets.find((p) => p.name === '图片 · text');
  if (!preset) throw new Error('Text image preset required.');
  const base = {
    presetVersionId: preset.current.versionId,
    targetType: 'prop' as const,
    targetId: 'lifecycle-test-umbrella',
    role: 'reference',
    positivePrompt: 'A blue umbrella on a wooden table, natural light',
    negativePrompt: '',
    parameters: { candidateCount: 1 },
    context: { evaluation: true },
  };
  const wait = async (id: string, until: (job: MediaGenerationJob) => boolean) => {
    const deadline = Date.now() + 300_000;
    while (true) {
      options.assertAvailable();
      const job = (await service.getWorkspace({ jobId: id, waitSeconds: 0 })).jobs[0]!;
      if (until(job)) return job;
      if (Date.now() > deadline) throw new Error(`Timed out: ${job.status}`);
      await delay(200);
    }
  };
  const first = await service.createJob({ ...base, requestKey: 'lifecycle-failure-retry' });
  const failed = await wait(first.job.id, (j) => j.status === 'failed');
  await service.retryJob({ jobId: failed.id });
  const retried = await wait(
    failed.id,
    (j) => j.attempts.length > failed.attempts.length && ['completed', 'failed'].includes(j.status),
  );
  reports.push({
    name: 'retry',
    failureInjected: true,
    before: failed,
    after: retried,
    passed:
      retried.status === 'completed' &&
      retried.candidates.length > 0 &&
      retried.attempts.length === 2,
  });
  await save();
  const cancelJob = await service.createJob({
    ...base,
    requestKey: 'lifecycle-cancel',
    parameters: { candidateCount: 1, steps: 24 },
  });
  const submitted = await wait(
    cancelJob.job.id,
    (j) =>
      j.attempts.some((a) => a.externalJobId !== null) ||
      ['failed', 'completed'].includes(j.status),
  );
  await service.cancelJob({ jobId: submitted.id });
  const canceled = await wait(submitted.id, (j) =>
    ['canceled', 'failed', 'completed'].includes(j.status),
  );
  reports.push({
    name: 'cancel',
    before: submitted,
    after: canceled,
    passed: canceled.status === 'canceled' && canceled.candidates.length === 0,
  });
  await save();
  // Persist a job without starting an executor, then recover from Kernel storage.
  const stored = mediaGenerationCreateJobResponseSchema.parse(
    await options.kernel.request(
      createMediaGenerationCreateJobRequest(randomUUID(), {
        projectId: options.projectId,
        idempotencyKey: randomUUID(),
        presetVersionId: base.presetVersionId,
        targetId: base.targetId,
        targetType: base.targetType,
        role: base.role,
        contextSnapshot: base.context,
        parametersSnapshot: base.parameters,
        effectivePositivePrompt: base.positivePrompt,
        effectiveNegativePrompt: '',
      }),
    ),
  );
  if (!stored.ok) throw new Error(stored.error.message);
  await executor.recover();
  const recovered = await wait(stored.result.id, (j) => ['completed', 'failed'].includes(j.status));
  reports.push({
    name: 'durable-recovery',
    before: stored.result,
    after: recovered,
    passed: recovered.status === 'completed' && recovered.candidates.length > 0,
  });
  await save();
  return {
    reports,
    checks: Object.fromEntries(reports.map((r) => [String(r.name), r.passed])),
    passed: reports.every((r) => r.passed === true),
  };
}
