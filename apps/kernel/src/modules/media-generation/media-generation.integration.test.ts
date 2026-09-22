import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowManifest, WorkflowProfileVersion } from '@narrativeos/contracts';

import { createArtifactService } from '../artifact';
import { createWorkspaceProjectService } from '../workspace-project';
import type { DeliveryClassificationSelection } from '../workspace-project/domain/project';
import { MediaGenerationService } from './application/media-generation-service';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'premium',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 80, targetEpisodeDurationSeconds: 180 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('media generation platform', () => {
  it('seeds English execution templates and versions user templates without overwriting built-ins', async () => {
    const fixture = await createFixture();
    const connection = fixture.media.saveConnection({
      baseUrl: 'http://127.0.0.1:8189/',
      credentialRef: null,
      deploymentMode: 'local',
      expectedUpdatedAt: null,
      isDefault: true,
      name: '本机 ComfyUI',
      proxyUrl: 'http://127.0.0.1:8189/',
    });
    expect(connection).toMatchObject({
      baseUrl: 'http://127.0.0.1:8189',
      connectorType: 'comfyui',
      credentialConfigured: false,
      isDefault: true,
      status: 'unverified',
    });
    const checked = fixture.media.markConnectionChecked({
      capabilitySnapshot: { devices: ['cuda:0'], runtimeVersion: '0.3.60' },
      connectionId: connection.id,
      status: 'available',
    });
    expect(checked).toMatchObject({
      capabilitySnapshot: { devices: ['cuda:0'], runtimeVersion: '0.3.60' },
      status: 'available',
    });

    const initial = await fixture.media.getWorkspace(fixture.projectId);
    expect(initial.promptTemplates.map((template) => template.name)).toEqual([
      '人物标准三视图',
      '场景设定图',
      '分镜关键帧',
    ]);
    expect(initial.promptTemplates.every((template) => template.locale === 'zh-CN')).toBe(true);
    await expect(
      fixture.media.savePromptTemplate({
        changeSummary: '不允许直接修改。',
        expectedCurrentVersionId: initial.promptTemplates[0]!.current.versionId,
        id: initial.promptTemplates[0]!.id,
        locale: 'zh-CN',
        mediaKind: 'image',
        name: initial.promptTemplates[0]!.name,
        negativeTemplate: '错误',
        positiveTemplate: '错误',
        projectId: fixture.projectId,
        projectTypeConstraints: {},
        scope: 'character',
        variableSchema: {},
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const custom = await fixture.media.savePromptTemplate({
      changeSummary: '复制系统模板并调整风格。',
      expectedCurrentVersionId: null,
      locale: 'zh-CN',
      mediaKind: 'image',
      name: '午夜回响人物三视图',
      negativeTemplate: 'inconsistent identity, incorrect wardrobe, text, watermark',
      positiveTemplate:
        'contemporary Chinese city, live-action character reference, consistent facial identity, standard turnaround views',
      projectId: fixture.projectId,
      projectTypeConstraints: { visualMedium: 'live_action' },
      scope: 'character',
      variableSchema: { required: ['character.identity', 'character.look'] },
    });
    const revised = await fixture.media.savePromptTemplate({
      changeSummary: '补充自然站姿要求。',
      expectedCurrentVersionId: custom.current.versionId,
      id: custom.id,
      locale: custom.locale,
      mediaKind: custom.mediaKind,
      name: custom.name,
      negativeTemplate: custom.current.negativeTemplate,
      positiveTemplate: `${custom.current.positiveTemplate}, natural standing pose`,
      projectId: fixture.projectId,
      projectTypeConstraints: custom.current.projectTypeConstraints,
      scope: custom.scope,
      variableSchema: custom.current.variableSchema,
    });
    expect(revised.current).toMatchObject({
      parentVersionId: custom.current.versionId,
      version: 2,
    });
    await fixture.projects.close();
  });

  it.each(['character_reference', 'source_image'] as const)(
    'persists %s jobs and attempts, then adopts a candidate as a versioned bound asset',
    async (referenceSlot) => {
      const fixture = await createFixture();
      const connection = fixture.media.saveConnection({
        baseUrl: 'https://comfy.example.test/api',
        credentialRef: `media-generation:${randomUUID()}`,
        deploymentMode: 'remote_self_hosted',
        expectedUpdatedAt: null,
        isDefault: true,
        name: '云电脑 ComfyUI',
        proxyUrl: 'https://comfy.example.test/api',
      });
      const template = await fixture.media.savePromptTemplate({
        changeSummary: '建立项目人物图片模板。',
        expectedCurrentVersionId: null,
        locale: 'zh-CN',
        mediaKind: 'image',
        name: '项目人物正面全身图',
        negativeTemplate: 'inconsistent identity, extra limbs, text, watermark',
        positiveTemplate:
          'contemporary Chinese woman, live-action casting reference, strict front full-body view, natural standing pose',
        projectId: fixture.projectId,
        projectTypeConstraints: { visualMedium: 'live_action' },
        scope: 'character',
        variableSchema: { required: ['character.identity'] },
      });
      await expect(
        fixture.media.savePreset({
          changeSummary: '尝试保存无效候选数量。',
          connectionId: connection.id,
          defaultParameters: { candidateCount: 0 },
          expectedCurrentVersionId: null,
          mediaKind: 'image',
          name: '无效的人物图预设',
          projectId: fixture.projectId,
          promptTemplateVersionId: template.current.versionId,
          supportedTargetTypes: ['character'],
          workflowProfileVersionId: randomUUID(),
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: '默认参数中的候选数量必须是 1 至 8 的整数。',
      });
      const preset = await fixture.media.savePreset({
        changeSummary: '绑定用户 ComfyUI 工作流。',
        connectionId: connection.id,
        defaultParameters: { candidateCount: 4, height: 1536, width: 1024, denoise: 0.3 },
        expectedCurrentVersionId: null,
        mediaKind: 'image',
        name: '真人写实人物正面图',
        projectId: fixture.projectId,
        promptTemplateVersionId: template.current.versionId,
        supportedTargetTypes: ['character'],
        workflowProfileVersionId: randomUUID(),
      });
      const idempotencyKey = randomUUID();
      const createInput = {
        contextSnapshot: {
          character: { identity: '林晚秋，25岁，低马尾' },
          characterGenerationMode: 'initial_design',
          visualVersionId: randomUUID(),
          lookId: 'base-look',
          project: { country: '中国', era: '现代', visualMedium: '真人写实' },
        },
        effectiveNegativePrompt: template.current.negativeTemplate,
        effectivePositivePrompt: template.current.positiveTemplate,
        idempotencyKey,
        parametersSnapshot: preset.current.defaultParameters,
        presetVersionId: preset.current.versionId,
        projectId: fixture.projectId,
        role: '人物三视图合图',
        targetId: 'character:lin-wan-qiu',
        targetType: 'character' as const,
      };
      for (const slotId of ['character_reference', 'start_frame', 'audio', 'depth'] as const) {
        fixture.readWorkflowProfile.mockResolvedValueOnce({
          status: 'published',
          manifest: {
            inputSlots: [
              {
                slotId,
                required: true,
                inputName: 'image',
                nodeId: '2',
                runtimeSource: { kind: 'artifact' },
                valueType: 'artifact',
              },
            ],
          },
        });
        await expect(fixture.media.createJob(createInput)).rejects.toMatchObject({
          code: 'DEPENDENCY_ERROR',
          message: expect.stringContaining('不能沿用模板中的旧素材'),
        });
        expect((await fixture.media.getWorkspace(fixture.projectId)).jobs).toEqual([]);
      }
      fixture.readWorkflowProfile.mockResolvedValueOnce({
        status: 'published',
        manifest: {
          inputSlots: [
            {
              slotId: 'seed',
              required: true,
              inputName: 'seed',
              nodeId: '3',
              runtimeSource: { kind: 'parameter', parameterKey: 'seed' },
              valueType: 'integer',
            },
          ],
        },
      });
      await expect(fixture.media.createJob(createInput)).rejects.toMatchObject({
        code: 'DEPENDENCY_ERROR',
        message: expect.stringContaining('随机种子'),
      });
      fixture.readWorkflowProfile.mockResolvedValueOnce({
        status: 'revoked',
        manifest: { inputSlots: [] },
      });
      await expect(fixture.media.createJob(createInput)).rejects.toMatchObject({
        code: 'DEPENDENCY_ERROR',
      });
      expect((await fixture.media.getWorkspace(fixture.projectId)).jobs).toEqual([]);
      // Optional reference slots also reject stale template assets without a binding.
      fixture.readWorkflowProfile.mockResolvedValueOnce({
        status: 'published',
        manifest: {
          inputSlots: [
            {
              slotId: 'character_reference',
              required: false,
              inputName: 'image',
              nodeId: '2',
              runtimeSource: { kind: 'artifact' },
              valueType: 'artifact',
            },
          ],
        },
      });
      await expect(fixture.media.createJob(createInput)).rejects.toMatchObject({
        code: 'DEPENDENCY_ERROR',
        message: expect.stringContaining('不能沿用模板中的旧素材'),
      });
      expect((await fixture.media.getWorkspace(fixture.projectId)).jobs).toEqual([]);
      const job = await fixture.media.createJob(createInput);
      const profileReadCount = fixture.readWorkflowProfile.mock.calls.length;
      await expect(fixture.media.createJob(createInput)).resolves.toEqual(job);
      expect(fixture.readWorkflowProfile).toHaveBeenCalledTimes(profileReadCount);
      const attempt = await fixture.media.startAttempt({
        jobId: job.id,
        projectId: fixture.projectId,
      });
      await fixture.media.updateAttempt({
        attemptId: attempt.id,
        externalJobId: 'comfy-job-1',
        externalMetadata: { queue: 1 },
        progress: 0.5,
        projectId: fixture.projectId,
        status: 'running',
      });

      const bytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      const artifact = await fixture.artifacts.persistGeneratedArtifact({
        bytes,
        displayName: '林晚秋-正面全身-候选1.png',
        idempotencyKey: randomUUID(),
        mediaType: 'image/png',
        projectId: fixture.projectId,
        provenance: {
          modelId: 'comfy-workflow',
          promptHash: createHash('sha256')
            .update(createInput.effectivePositivePrompt)
            .digest('hex'),
          providerId: 'comfyui',
          source: 'media_generation',
          sourceRef: job.id,
        },
      });
      const candidate = await fixture.media.addCandidate({
        artifactId: artifact.artifactId,
        height: 1536,
        jobId: job.id,
        mediaKind: 'image',
        mediaType: artifact.mediaType,
        ordinal: 0,
        projectId: fixture.projectId,
        sha256: artifact.sha256,
        width: 1024,
      });
      // Replayed creation is stable even after the first design produced a candidate.
      await expect(fixture.media.createJob(createInput)).resolves.toMatchObject({ id: job.id });
      await expect(
        fixture.media.createJob({ ...createInput, idempotencyKey: randomUUID() }),
      ).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('已有图片') });
      await fixture.media.updateAttempt({
        attemptId: attempt.id,
        externalJobId: 'comfy-job-1',
        externalMetadata: { outputCount: 1 },
        progress: 0.9,
        projectId: fixture.projectId,
        status: 'collecting',
      });
      await fixture.media.updateAttempt({
        attemptId: attempt.id,
        externalJobId: 'comfy-job-1',
        externalMetadata: { outputCount: 1 },
        progress: 1,
        projectId: fixture.projectId,
        status: 'completed',
      });
      const adopted = await fixture.media.adoptCandidate({
        assetId: null,
        assetName: '林晚秋正面全身标准图',
        candidateId: candidate.id,
        isPrimary: true,
        projectId: fixture.projectId,
        role: '人物三视图合图',
        targetId: 'character:lin-wan-qiu',
        targetType: 'character',
      });
      const workspace = await fixture.media.getWorkspace(fixture.projectId);
      expect(workspace.jobs[0]).toMatchObject({
        attempts: [{ externalJobId: 'comfy-job-1', progress: 1, status: 'completed' }],
        candidates: [{ id: candidate.id, status: 'adopted' }],
        status: 'completed',
      });
      expect(workspace.assets).toEqual([adopted.asset]);
      expect(workspace.assets[0]).toMatchObject({
        current: {
          artifactId: artifact.artifactId,
          candidateId: candidate.id,
          generationSnapshot: {
            effectivePositivePrompt: createInput.effectivePositivePrompt,
            jobId: job.id,
          },
          version: 1,
        },
        mediaKind: 'image',
        name: '林晚秋正面全身标准图',
      });
      expect(workspace.bindings).toEqual([
        expect.objectContaining({
          assetId: adopted.asset.id,
          isPrimary: true,
          role: '人物三视图合图',
          targetId: 'character:lin-wan-qiu',
          targetType: 'character',
        }),
      ]);
      const crop = {
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        sourceWidth: 1,
        sourceHeight: 1,
        purpose: 'face',
        artifactId: artifact.artifactId,
        sha256: artifact.sha256,
      };
      const referenceContext = {
        ...createInput.contextSnapshot,
        characterGenerationMode: 'reference',
        characterReference: {
          candidateId: candidate.id,
          crop,
          sourceJobId: job.id,
          artifactId: artifact.artifactId,
          sha256: artifact.sha256,
          targetId: createInput.targetId,
          visualVersionId: createInput.contextSnapshot.visualVersionId,
          lookId: 'base-look',
        },
        workflowInputArtifacts: [
          {
            nodeId: '2',
            inputName: 'image',
            artifactId: artifact.artifactId,
            expectedSha256: artifact.sha256,
            crop,
          },
        ],
      };
      fixture.readWorkflowProfile.mockResolvedValue({
        status: 'published',
        manifest: {
          capability: {
            controlCapabilities:
              referenceSlot === 'character_reference' ? ['character_reference'] : [],
            cancellation: 'reliable',
            maximumHeightPixels: 2048,
            maximumWidthPixels: 2048,
            maximumReferenceCount: 1,
            privacyModes: ['local_only'],
            scopes: ['single_shot'],
            targetMedia: ['still_image'],
          },
          inputSlots: [
            {
              slotId: referenceSlot,
              nodeId: '2',
              inputName: 'image',
              runtimeSource: { kind: 'artifact' },
              valueType: 'artifact',
              required: true,
            },
            {
              slotId: 'denoise',
              nodeId: '10',
              inputName: 'denoise',
              required: false,
              runtimeSource: { kind: 'parameter', parameterKey: 'denoise' },
              valueType: 'number',
            },
          ],
        },
      });
      for (const change of [
        { candidateId: randomUUID() },
        { sourceJobId: randomUUID() },
        { artifactId: randomUUID() },
        { sha256: 'b'.repeat(64) },
        { targetId: 'another-character' },
        { visualVersionId: randomUUID() },
        { lookId: 'another-look' },
      ]) {
        await expect(
          fixture.media.createJob({
            ...createInput,
            idempotencyKey: randomUUID(),
            contextSnapshot: {
              ...referenceContext,
              characterReference: { ...referenceContext.characterReference, ...change },
            },
          }),
        ).rejects.toMatchObject({ code: expect.stringMatching(/CONFLICT|DEPENDENCY_ERROR/u) });
      }
      if (referenceSlot === 'source_image') {
        const uncroppedContext = structuredClone(referenceContext);
        Reflect.deleteProperty(uncroppedContext.characterReference, 'crop');
        for (const binding of uncroppedContext.workflowInputArtifacts)
          Reflect.deleteProperty(binding, 'crop');
        await expect(
          fixture.media.createJob({
            ...createInput,
            role: '正面脸部近景',
            idempotencyKey: randomUUID(),
            contextSnapshot: uncroppedContext,
          }),
        ).rejects.toMatchObject({
          code: 'DEPENDENCY_ERROR',
          message: expect.stringContaining('characterReferenceCrop'),
        });
      }
      const missingCrop = { ...crop, artifactId: randomUUID() };
      await expect(
        fixture.media.createJob({
          ...createInput,
          idempotencyKey: randomUUID(),
          contextSnapshot: {
            ...referenceContext,
            characterReference: { ...referenceContext.characterReference, crop: missingCrop },
            workflowInputArtifacts: referenceContext.workflowInputArtifacts.map((binding) => ({
              ...binding,
              crop: missingCrop,
            })),
          },
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('裁切参考图') });
      expect((await fixture.media.getWorkspace(fixture.projectId)).jobs).toHaveLength(1);
      const revisionJob = await fixture.media.createJob({
        ...createInput,
        contextSnapshot: referenceContext,
        effectivePositivePrompt: `${createInput.effectivePositivePrompt}, use soft rainy-night lighting`,
        idempotencyKey: randomUUID(),
      });
      const revisionCandidate = await fixture.media.addCandidate({
        artifactId: artifact.artifactId,
        height: 1536,
        jobId: revisionJob.id,
        mediaKind: 'image',
        mediaType: artifact.mediaType,
        ordinal: 0,
        projectId: fixture.projectId,
        sha256: artifact.sha256,
        width: 1024,
      });
      await fixture.media.adoptCandidate({
        assetId: null,
        assetName: '林晚秋正面全身标准图',
        candidateId: revisionCandidate.id,
        isPrimary: true,
        projectId: fixture.projectId,
        role: '人物三视图合图',
        targetId: 'character:lin-wan-qiu',
        targetType: 'character',
      });
      const versionedWorkspace = await fixture.media.getWorkspace(fixture.projectId);
      expect(versionedWorkspace.assets[0]).toMatchObject({
        current: { version: 2 },
        versions: [{ version: 2 }, { version: 1 }],
      });
      expect(versionedWorkspace.assets).toHaveLength(1);
      expect(versionedWorkspace.bindings).toHaveLength(1);
      const notSubmitted = await fixture.media.createJob({
        ...createInput,
        contextSnapshot: referenceContext,
        idempotencyKey: randomUUID(),
        role: 'side_full_body',
      });
      const canceledBeforeSubmission = await fixture.media.requestCancel(
        fixture.projectId,
        notSubmitted.id,
      );
      expect(canceledBeforeSubmission).toMatchObject({
        attempts: [],
        finishedAt: expect.any(String),
        status: 'canceled',
      });
      await expect(
        fixture.media.startAttempt({ jobId: notSubmitted.id, projectId: fixture.projectId }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      const collectingJob = await fixture.media.createJob({
        ...createInput,
        contextSnapshot: referenceContext,
        idempotencyKey: randomUUID(),
        role: 'pose_sheet',
      });
      const collectingAttempt = await fixture.media.startAttempt({
        jobId: collectingJob.id,
        projectId: fixture.projectId,
      });
      for (const status of ['running', 'queued', 'running', 'collecting'] as const) {
        await fixture.media.updateAttempt({
          attemptId: collectingAttempt.id,
          projectId: fixture.projectId,
          status,
          progress: 0,
        });
      }
      await fixture.media.requestCancel(fixture.projectId, collectingJob.id);
      await expect(
        fixture.media.updateAttempt({
          attemptId: collectingAttempt.id,
          projectId: fixture.projectId,
          status: 'completed',
          progress: 1,
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      for (const status of ['canceling', 'canceled'] as const) {
        await fixture.media.updateAttempt({
          attemptId: collectingAttempt.id,
          projectId: fixture.projectId,
          status,
          progress: 0,
        });
      }
      await expect(
        fixture.media.updateAttempt({
          attemptId: collectingAttempt.id,
          projectId: fixture.projectId,
          status: 'completed',
          progress: 1,
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      const failedJob = await fixture.media.createJob({
        ...createInput,
        contextSnapshot: referenceContext,
        idempotencyKey: randomUUID(),
        role: 'back_full_body',
      });
      const failedAttempt = await fixture.media.startAttempt({
        jobId: failedJob.id,
        projectId: fixture.projectId,
      });
      await fixture.media.updateAttempt({
        attemptId: failedAttempt.id,
        errorCode: 'WORKFLOW_DEPENDENCY_MISSING',
        errorMessage: '工作流缺少模型文件。',
        progress: 0,
        projectId: fixture.projectId,
        status: 'failed',
      });
      fixture.readWorkflowProfile.mockResolvedValueOnce({
        status: 'revoked',
        manifest: { inputSlots: [] },
      });
      await expect(
        fixture.media.requestRetry(fixture.projectId, failedJob.id),
      ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
      fixture.readWorkflowProfile.mockResolvedValueOnce({
        status: 'revoked',
        manifest: { inputSlots: [] },
      });
      await expect(
        fixture.media.startAttempt({ jobId: failedJob.id, projectId: fixture.projectId }),
      ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
      expect(
        (await fixture.media.getWorkspace(fixture.projectId)).jobs.find(
          (item) => item.id === failedJob.id,
        )?.attempts,
      ).toHaveLength(1);
      await expect(
        fixture.media.requestRetry(fixture.projectId, failedJob.id),
      ).resolves.toMatchObject({ id: failedJob.id, status: 'failed' });
      await fixture.artifacts.trashArtifact({
        artifactId: artifact.artifactId,
        projectId: fixture.projectId,
        idempotencyKey: randomUUID(),
      });
      await expect(
        fixture.media.requestRetry(fixture.projectId, failedJob.id),
      ).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('不可用') });
      await expect(
        fixture.media.startAttempt({ jobId: failedJob.id, projectId: fixture.projectId }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      await fixture.artifacts.restoreArtifact({
        artifactId: artifact.artifactId,
        projectId: fixture.projectId,
        idempotencyKey: randomUUID(),
      });
      const retriedAttempt = await fixture.media.startAttempt({
        jobId: failedJob.id,
        projectId: fixture.projectId,
      });
      expect(retriedAttempt.attemptNumber).toBe(2);
      await expect(fixture.media.requestRetry(fixture.projectId, job.id)).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      await fixture.projects.close();
    },
  );
});

async function createFixture() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-media-generation-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: '午夜回响',
  });
  const readWorkflowProfile = vi.fn(
    async (): Promise<{
      manifest: Pick<WorkflowManifest, 'inputSlots'> &
        Partial<Pick<WorkflowManifest, 'capability'>>;
      status: WorkflowProfileVersion['status'];
    }> => ({
      status: 'published',
      manifest: {
        inputSlots: [
          {
            slotId: 'positive_prompt',
            inputName: 'text',
            nodeId: '1',
            required: true,
            runtimeSource: { kind: 'positive_prompt' },
            valueType: 'text',
          },
        ],
      },
    }),
  );
  return {
    readWorkflowProfile,
    artifacts: await createArtifactService({ logger, projectScopes: projects }),
    media: new MediaGenerationService({
      projectScopes: projects,
      workspaceRoot,
      readWorkflowProfile,
    }),
    projectId: project.projectId,
    projects,
  };
}
