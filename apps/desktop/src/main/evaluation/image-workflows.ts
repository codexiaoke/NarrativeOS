import { randomUUID } from 'node:crypto';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import * as c from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import { ProjectMediaGenerationToolService } from '../project-media-generation-tool-service';
import type { MediaGenerationIpcDependencies } from '../media-generation-ipc';
import { validateComfyUiWorkflow } from '../workflow-validation';

/** Real GPU acceptance through the same Kernel, validator and durable executor as the app. */
export async function evaluateImageWorkflows(options: {
  kernel: KernelClient;
  dependencies: MediaGenerationIpcDependencies;
  projectRoot: string;
  evidenceRoot: string;
  referenceRoot: string;
  endpoint: string;
  runtime: Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel'>;
  events: readonly RuntimeEvent[];
  assertAvailable: () => void;
}) {
  const { kernel } = options;
  const invoke = async (request: Parameters<KernelClient['request']>[0]) => {
    const response = await kernel.request(request);
    if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
    return response.result;
  };
  const project = c.projectDetailsSchema.parse(
    await invoke(
      c.createProjectCreateRequest(randomUUID(), {
        name: 'ComfyUI 图片全流程验收',
        creationSource: 'blank',
        idempotencyKey: randomUUID(),
        deliveryClassification: {
          aspectRatio: '16:9',
          contentFormTermId: 'nos.delivery.form.short_drama',
          language: 'zh-CN',
          primaryPlatform: 'undecided',
          privacy: 'cloud-allowed',
          quality: 'premium',
          rights: 'original',
          structure: { kind: 'single', targetDurationSeconds: 90 },
        },
      }),
    ),
  );
  const projectId = project.projectId;
  const service = new ProjectMediaGenerationToolService(
    kernel,
    projectId,
    options.dependencies.jobExecutor,
  );
  const workspace = async () => service.getWorkspace({ waitSeconds: 0 });
  const connection = c.mediaGenerationConnectionSchema.parse(
    await invoke(
      c.createMediaGenerationSaveConnectionRequest(randomUUID(), {
        name: '本地 ComfyUI 验收',
        baseUrl: options.endpoint,
        proxyUrl: 'http://127.0.0.1:8190',
        deploymentMode: 'local',
        credentialRef: null,
        expectedUpdatedAt: null,
        isDefault: true,
      }),
    ),
  );
  await options.dependencies.proxyManager.ensureLocalProxy(connection);
  const capabilitySnapshot = await options.dependencies.connector.inspectConnection(connection);
  await invoke(
    c.createMediaGenerationMarkConnectionCheckedRequest(randomUUID(), {
      connectionId: connection.id,
      status: 'available',
      capabilitySnapshot,
    }),
  );
  const importFile = async (sourcePath: string) => {
    const metadata = await lstat(sourcePath);
    const grantId = randomUUID();
    return c.artifactRecordSchema.parse(
      await invoke(
        createInternalArtifactImportRequest(randomUUID(), {
          projectId,
          fileGrantId: grantId,
          idempotencyKey: randomUUID(),
          grant: {
            grantId,
            sourcePath,
            displayName: path.basename(sourcePath),
            byteSize: metadata.size,
            modifiedAtMilliseconds: Math.trunc(metadata.mtimeMs),
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        }),
      ),
    );
  };
  const reference = await importFile(
    path.join(options.referenceRoot, 'narrativeos_reference_dock.png'),
  );
  const mask = await importFile(path.join(options.referenceRoot, 'narrativeos_bag_mask.png'));
  const cases = [
    ['text', 'narrativeos-z-image-text-preview'],
    ['reference', 'z-image-int8-reference-img2img'],
    ['local-edit', 'z-image-int8-local-edit'],
    ['outpaint', 'z-image-int8-outpaint'],
    ['upscale', 'z-image-int8-upscale-refine'],
    ['multi-reference', 'z-image-int8-multireference-experiment'],
    ['strength-grid', 'z-image-int8-strength-grid'],
    ['pose', 'z-image-int8-pose-control'],
    ['depth', 'z-image-int8-depth-control'],
    ['canny', 'z-image-int8-reference-canny'],
  ] as const;
  const reports: Record<string, unknown>[] = [];
  const save = async () =>
    writeFile(
      path.join(options.evidenceRoot, 'image-workflows.json'),
      JSON.stringify({ projectId, connectionId: connection.id, reports }, null, 2),
    );
  await mkdir(path.join(options.evidenceRoot, 'images'), { recursive: true });
  let secondReference: { artifactId: string; sha256: string } | undefined;
  let textPreset: string | undefined;
  let adoptedAssetId: string | undefined;
  const selectedCases = process.env.NARRATIVEOS_EVAL_IMAGE_CASES?.split(',');
  for (const [name, file] of cases.filter(
    ([name]) => selectedCases === undefined || selectedCases.includes(name),
  )) {
    options.assertAvailable();
    const started = Date.now();
    const report: Record<string, unknown> = { name };
    reports.push(report);
    await save();
    try {
      const workflow = await importFile(
        path.join(options.projectRoot, 'workflows/comfyui', `${file}.api.json`),
      );
      const analysis = c.comfyUiWorkflowAnalysisSchema.parse(
        await invoke(
          c.createExecutionAnalyzeComfyUiWorkflowRequest(randomUUID(), {
            projectId,
            displayName: `图片 · ${name}`,
            mediaKind: 'image',
            workflowArtifact: { artifactId: workflow.artifactId, expectedSha256: workflow.sha256 },
          }),
        ),
      );
      if (!analysis.suggestedManifest) throw new Error(JSON.stringify(analysis.findings));
      const manifest = analysis.suggestedManifest;
      const candidate = c.workflowImportCandidateSchema.parse(
        await invoke(
          c.createExecutionImportWorkflowCandidateRequest(randomUUID(), {
            projectId,
            manifest,
            idempotencyKey: randomUUID(),
            reason: '用户授权的本地图片功能验收；保留工作流及输入版本',
          }),
        ),
      );
      report.candidateId = candidate.candidateId;
      const references = manifest.inputSlots.filter(c.isComfyUiImageSlot).map((slot) => {
        const artifact =
          slot.slotId === 'mask' || (name === 'local-edit' && slot.nodeId === '15')
            ? mask
            : name === 'multi-reference' && slot.nodeId === '15' && secondReference
              ? secondReference
              : reference;
        return {
          nodeId: slot.nodeId,
          inputName: slot.inputName,
          artifactId: artifact.artifactId,
          expectedSha256: artifact.sha256,
        };
      });
      report.referenceImages = references;
      // Existing user-owned local runtime and weights; approve only for this isolated test scope.
      for (const dependency of manifest.dependencies)
        await invoke(
          c.createExecutionReviewWorkflowDependencyRequest(randomUUID(), {
            projectId,
            candidateId: candidate.candidateId,
            dependencyId: dependency.dependencyId,
            decision: 'approved',
            idempotencyKey: randomUUID(),
            reason:
              '用户明确授权无 key 本地服务测试；仅使用仓库已记录且运行时实际存在的节点和本机权重，此记录不声称已核验远端权重文件哈希或商用许可。',
          }),
        );
      const validation = await validateComfyUiWorkflow(
        kernel,
        {
          projectId,
          candidateId: candidate.candidateId,
          connectionId: connection.id,
          referenceImages: references,
        },
        options.dependencies,
      );
      if (!validation.ok) throw new Error(validation.error.message);
      report.validation = validation.result;
      await save();
      if (validation.result.status !== 'passed') {
        report.status = 'blocked';
        continue;
      }
      const profile = c.workflowProfileVersionSchema.parse(
        await invoke(
          c.createExecutionPublishWorkflowProfileRequest(randomUUID(), {
            projectId,
            candidateId: candidate.candidateId,
            idempotencyKey: randomUUID(),
            profileId: null,
          }),
        ),
      );
      const ws = await workspace();
      const template = ws.promptTemplates.find((t) => t.mediaKind === 'image');
      if (!template) throw new Error('No image template');
      const preset = c.mediaGenerationPresetSchema.parse(
        await invoke(
          c.createMediaGenerationSavePresetRequest(randomUUID(), {
            projectId,
            changeSummary: '真实图片验收预设',
            connectionId: connection.id,
            defaultParameters: { candidateCount: 1 },
            expectedCurrentVersionId: null,
            mediaKind: 'image',
            name: `图片 · ${name}`,
            promptTemplateVersionId: template.current.versionId,
            supportedTargetTypes: ['character', 'prop', 'scene', 'storyboard_panel'],
            workflowProfileVersionId: profile.profileVersionId,
          }),
        ),
      );
      if (name === 'text') textPreset = preset.current.versionId;
      const created = await service.createJob({
        requestKey: `image-suite-${name}`,
        presetVersionId: preset.current.versionId,
        targetId: 'image-suite-scene',
        targetType: 'scene',
        role: 'location_reference',
        positivePrompt:
          name === 'text'
            ? 'An empty old umbrella repair shop at night, wooden counter, one yellow umbrella, warm desk lamp, rainy blue doorway, cinematic wide composition'
            : name === 'local-edit'
              ? 'A bright crimson red canvas duffel bag with brown leather handles, vivid red fabric, a red travel bag resting on a stone dock in the lower-left foreground. Photorealistic red cotton canvas texture, warm sunlight and realistic contact shadows. A woman in a floral dress stands beside the red bag at a ferry dock.'
              : 'A woman standing at a rainy harbor with a red handbag, preserve the composition and clothing, natural cinematic light',
        negativePrompt: '',
        parameters: { candidateCount: name === 'text' ? 2 : 1 },
        context: { evaluationCase: name },
        referenceImages: references,
      });
      report.jobId = created.job.id;
      await save();
      let job = created.job;
      const deadline = Date.now() + 600_000;
      while (!['completed', 'failed', 'canceled'].includes(job.status)) {
        options.assertAvailable();
        if (Date.now() > deadline) throw new Error('Generation timeout');
        await delay(1000);
        job = (await service.getWorkspace({ jobId: job.id, waitSeconds: 0 })).jobs[0]!;
      }
      report.job = job;
      if (job.status !== 'completed' || job.candidates.length === 0)
        throw new Error(`Generation ${job.status}`);
      for (const [index, result] of job.candidates.entries()) {
        const image = c.artifactReadImagePreviewResultSchema.parse(
          await invoke(
            c.createArtifactReadImagePreviewRequest(randomUUID(), {
              projectId,
              artifactId: result.artifactId,
            }),
          ),
        );
        await writeFile(
          path.join(options.evidenceRoot, 'images', `${name}-${index}.png`),
          image.bytes,
        );
      }
      if (name === 'text' && job.candidates[0]) secondReference = job.candidates[0];
      // The user explicitly authorized running all image functions in this isolated acceptance project.
      const adopted = await service.adoptCandidate({
        assetId: adoptedAssetId ?? null,
        assetName: '图片功能验收素材',
        candidateId: job.candidates[0]!.id,
        isPrimary: true,
      });
      report.adopted = adopted;
      adoptedAssetId = adopted.asset.id;
      report.status = 'passed';
    } catch (error) {
      report.status = 'failed';
      report.error = error instanceof Error ? error.message : String(error);
    } finally {
      report.elapsedMs = Date.now() - started;
      await save();
      console.log(`[image] ${name}: ${report.status}`);
    }
  }
  // A real natural-language turn must invoke the same durable executor, not merely describe it.
  if (textPreset) {
    const sessionId = options.runtime.startSession(`image-agent-${randomUUID()}`, projectId);
    const { runId } = await options.runtime.sendMessage(
      sessionId,
      '请用“图片 · text”预设，为本次图片验收场景生成一张雨夜修伞铺的场景参考图，木柜台上放一把黄色雨伞，灯光温暖、门外冷蓝。不要采用，生成候选供我查看。目标沿用已有图片验收场景即可。',
    );
    const deadline = Date.now() + 600_000;
    while (
      !options.events.some(
        (e) =>
          'runId' in e &&
          e.runId === runId &&
          ['run.completed', 'run.failed', 'run.cancelled'].includes(e.type),
      )
    ) {
      options.assertAvailable();
      if (Date.now() > deadline) {
        await options.runtime.cancel(sessionId);
        break;
      }
      await delay(200);
    }
    const ws = await workspace();
    reports.push({
      name: 'real-agent',
      runId,
      sessionId,
      events: options.events.filter(
        (e) =>
          'runId' in e &&
          e.runId === runId &&
          !['reasoning.delta', 'message.delta', 'message.updated'].includes(e.type),
      ),
      jobs: ws.jobs.filter((j) => !reports.some((r) => r.jobId === j.id)),
    });
    await save();
  }
  const finalWorkspace = await workspace();
  await writeFile(
    path.join(options.evidenceRoot, 'image-workspace.json'),
    JSON.stringify(finalWorkspace, null, 2),
  );
  const checks = {
    availableImagePaths: reports
      .filter((r) => !['pose', 'depth', 'canny', 'real-agent'].includes(String(r.name)))
      .every((r) => r.status === 'passed'),
    preservedVersions:
      (finalWorkspace.assets.find((a) => a.id === adoptedAssetId)?.versions?.length ?? 0) >= 2,
    agentImageTransport:
      options.events.some(
        (e) => e.type === 'tool.started' && e.toolName.includes('inspect_image'),
      ) &&
      !options.events.some(
        (e) => e.type === 'tool.completed' && e.output?.includes('image unavailable'),
      ),
    agentSubmitted: finalWorkspace.jobs.some((j) => !reports.some((r) => r.jobId === j.id)),
  };
  return {
    projectId,
    reports,
    checks,
    passed: Object.values(checks).every(Boolean),
    qualityAssessed: false,
  };
}
