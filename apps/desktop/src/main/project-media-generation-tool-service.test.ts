import { readFileSync } from 'node:fs';
import {
  EXECUTION_GET_WORKFLOW_CATALOG_OPERATION,
  PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION,
  MEDIA_GENERATION_SAVE_PRESET_OPERATION,
  sceneMediaGenerationHandoffSchema,
  MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
  MEDIA_GENERATION_CANCEL_JOB_OPERATION,
  MEDIA_GENERATION_CREATE_JOB_OPERATION,
  MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
  MEDIA_GENERATION_RETRY_JOB_OPERATION,
  PROTOCOL_VERSION,
  type CharacterVisualCreativeDocument,
  type MediaGenerationJob,
  type MediaGenerationWorkspace,
  type WorkflowCatalog,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { describe, expect, it, vi } from 'vitest';

import type { MediaGenerationJobExecutor } from './media-generation-executor';
import {
  CHARACTER_TEXT_PRESET_NAME,
  CHARACTER_EXPRESSION_PRESET_NAME,
  CHARACTER_POSE_SHEET_PRESET_NAME,
  REMOTE_CHARACTER_REFERENCE_PROFILE_NAME,
  REMOTE_CHARACTER_TEXT_PROFILE_NAME,
} from './project-image-tools';
import {
  bundledMultiReferenceVideoWorkflowHash,
  MULTI_REFERENCE_VIDEO_INPUTS,
  MULTI_REFERENCE_VIDEO_PRESET_NAME,
} from './bundled-video-workflows';
import {
  ProjectMediaGenerationToolService,
  characterExecutionNegativePrompt,
  characterExecutionPrompt,
  characterVideoPrompt,
  selectCharacterReference,
} from './project-media-generation-tool-service';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const JOB_ID = '10000000-0000-4000-8000-000000000002';
const PRESET_VERSION_ID = '10000000-0000-4000-8000-000000000003';
const WORKFLOW_VERSION_ID = '10000000-0000-4000-8000-000000000004';
const CANDIDATE_ID = '10000000-0000-4000-8000-000000000005';
const ARTIFACT_ID = '10000000-0000-4000-8000-000000000006';
const ASSET_ID = '10000000-0000-4000-8000-000000000007';
const BINDING_ID = '10000000-0000-4000-8000-000000000008';
const CURRENT_VISUAL_VERSION_ID = '10000000-0000-4000-8000-000000000018';
const NOW = '2026-09-04T03:00:00.000Z';

describe('ProjectMediaGenerationToolService', () => {
  it('records new seeds per request, preserves replay and explicit seeds, and follows mapped parameter names', async () => {
    const job = generationJob('completed', true);
    const state = workspace(job);
    const catalog = workflowCatalog();
    catalog.profiles[0]!.manifest.inputSlots.push({
      slotId: 'seed',
      nodeId: '10',
      inputName: 'noise_seed',
      required: false,
      runtimeSource: { kind: 'parameter', parameterKey: 'noiseSeed', defaultValue: 123 },
      valueType: 'integer',
    });
    const submissions: Record<string, unknown>[] = [];
    const request = vi.fn(
      async (message: {
        operation: string;
        payload: { parametersSnapshot: Record<string, unknown> };
      }) => {
        if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
          return success(message.operation, state);
        if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
          return success(message.operation, catalog);
        if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION) {
          submissions.push(message.payload.parametersSnapshot);
          return success(message.operation, job);
        }
        throw new Error('Unexpected operation');
      },
    );
    const executor = generationExecutor();
    const service = createService(request, executor);
    for (const [requestKey, parameters] of [
      ['first', {}],
      ['second', {}],
      ['first', {}],
      ['explicit', { noiseSeed: 0 }],
    ] as const) {
      await service.createJob({
        characterReferenceCandidateId: CANDIDATE_ID,
        context: {},
        negativePrompt: '',
        parameters,
        positivePrompt: 'Preserve the portrait, add a slight smile.',
        presetVersionId: PRESET_VERSION_ID,
        requestKey,
        role: '正面全身标准图',
        targetId: 'lin-wanqiu',
        targetType: 'character',
      });
    }
    expect(Number.isSafeInteger(submissions[0]!.noiseSeed)).toBe(true);
    expect(submissions[0]!.noiseSeed).not.toBe(123);
    expect(submissions[0]!.noiseSeed).not.toBe(submissions[1]!.noiseSeed);
    expect(submissions[0]!.noiseSeed).toBe(submissions[2]!.noiseSeed);
    expect(submissions[3]!.noiseSeed).toBe(0);
    // These receipts replay already completed jobs; never launch them again.
    expect(executor.execute).not.toHaveBeenCalled();
    expect(catalog.profiles[0]!.manifest.inputSlots.at(-1)!.runtimeSource).toMatchObject({
      defaultValue: 123,
    });
  });
  it('does not send an accidentally appended negative section as positive image content', () => {
    const positive = characterExecutionPrompt(
      'Four poses, including wiping a counter.\n\nReverse: no contact with any counter',
      'pose_sheet',
    );
    expect(positive).toContain('wiping a counter');
    expect(positive).not.toContain('Reverse:');
    expect(positive).not.toContain('no contact');
  });

  it('prefers an adopted face for expressions and skips stale or rejected references', () => {
    const visual = characterVisualFixture().current.content.characters[0]!;
    const basePrompt = visual.prompts[0]!;
    const facePrompt = {
      ...basePrompt,
      assetKind: 'face_closeup' as const,
      view: 'face_closeup' as const,
      promptId: 'face-prompt',
      revision: 2,
    };
    const target = {
      name: visual.name,
      prompt: { view: 'expression_sheet' },
      prompts: [basePrompt, facePrompt],
      context: { lookId: 'base-look', visualVersionId: WORKFLOW_VERSION_ID },
    };
    const body = generationJob('completed', true);
    body.candidates[0]!.status = 'adopted';
    const face = structuredClone(body);
    face.id = 'face-job';
    face.role = '正面脸部近景';
    face.contextSnapshot = { ...face.contextSnapshot, promptId: 'face-prompt', promptRevision: 2 };
    expect(selectCharacterReference([body, face], ['lin-wanqiu'], target)?.job.id).toBe('face-job');
    face.contextSnapshot.promptRevision = 1;
    expect(selectCharacterReference([body, face], ['lin-wanqiu'], target)?.job.id).toBe(body.id);
    face.contextSnapshot.promptRevision = 2;
    face.candidates[0]!.status = 'pending';
    expect(selectCharacterReference([body, face], ['lin-wanqiu'], target)?.job.id).toBe(body.id);
    face.candidates[0]!.status = 'rejected';
    expect(selectCharacterReference([face], ['lin-wanqiu'], target)).toBeUndefined();
  });

  it('preserves the complete sheet directions for one-pass cloud reference editing', () => {
    const prompt =
      'Live-action realism. Four-panel full-body pose sheet, identical person repeated across all four panels. Subject identity and grey jacket stay fixed. Accessories present in every panel. Panel 1, neutral standing with hands down. Panel 2, natural walking stride. Panel 3, alert stance. Panel 4, contained emotional outburst. Lighting across the sheet consistent and restrained. Identical casting across all four frames.';
    const result = characterExecutionPrompt(prompt, 'pose_sheet');
    expect(result).toContain(prompt);
    expect(result).toContain('Follow the exact panel count, layout, and actions');
    expect(result).not.toContain('one exact 2-by-2 grid');
    expect(result).toMatch(/Four-panel|Panel 1,|across all four panels/u);
  });

  it('lets a saved expression prompt choose its own panel count and layout', () => {
    const prompt =
      'Use an exact 2-by-2 grid of four restrained expressions in this order: calm, reluctant, hesitant, relieved.';
    const result = characterExecutionPrompt(prompt, 'expression_sheet');
    expect(result).toContain(prompt);
    expect(result).toContain('Follow the exact panel count, layout, and expression order');
    expect(result).not.toContain('2-by-3');
    expect(result).not.toContain('six equal');
  });

  it('removes preserved identity facts from a contradictory negative prompt', () => {
    const positive =
      'Narrow elongated face, black straight hair in a tight low ponytail, black turtleneck, and dark brown flat ankle boots.';
    const negative =
      'anime face, malformed hands, narrow elongated face, black straight hair in a tight low ponytail, about 165 cm tall with dark brown flat ankle boots, identity: Chen He, light khaki cardigan, white tee';
    expect(
      characterExecutionNegativePrompt(
        positive,
        negative,
        'about 165 cm tall with dark brown flat ankle boots',
      ),
    ).toBe('anime face, malformed hands');
  });

  it('turns a character sheet prompt into a five-reference H3 video prompt', () => {
    const result = characterVideoPrompt(
      'Live-action Chinese woman, age 45. Composition: three-view turnaround reference sheet on a plain background.',
      'Inside a closed restaurant at night, she looks down at a brass key and then toward the door.',
    );
    expect(result).toContain('<Picture 1>');
    expect(result).toContain('<Picture 5>');
    expect(result).toContain('closed restaurant at night');
    expect(result).not.toContain('three-view turnaround');
    expect(result).toContain('no visible writing');
  });

  it('prepares the cloud five-reference workflow and submits one character video job', async () => {
    const source = generationJob('completed', true);
    source.role = '人物三视图合图';
    const created = generationJob('preparing');
    created.candidates = [];
    created.role = '人物动态测试';
    const state = workspace(source);
    state.presets = [];
    state.connections.push({
      baseUrl: 'http://192.0.2.10:8188',
      capabilitySnapshot: {},
      connectorType: 'comfyui',
      createdAt: NOW,
      credentialConfigured: false,
      deploymentMode: 'remote_self_hosted',
      id: '10000000-0000-4000-8000-000000000090',
      isDefault: true,
      lastCheckedAt: NOW,
      name: '云端 ComfyUI',
      proxyUrl: 'http://127.0.0.1:8189',
      status: 'available',
      updatedAt: NOW,
    } as never);
    const catalog = workflowCatalog();
    catalog.profiles = [];
    const videoProfileVersionId = '10000000-0000-4000-8000-000000000093';
    const videoPresetVersionId = '10000000-0000-4000-8000-000000000094';
    const ensureVideo = vi.fn(async () => {
      const manifest = workflowManifest();
      manifest.apiWorkflowArtifact.expectedSha256 = bundledMultiReferenceVideoWorkflowHash;
      manifest.capability.targetMedia = ['video'];
      manifest.capability.maximumReferenceCount = 5;
      manifest.inputSlots = [
        manifest.inputSlots[0]!,
        ...MULTI_REFERENCE_VIDEO_INPUTS.map(({ nodeId, inputName }, index) => ({
          inputName,
          nodeId,
          required: true,
          runtimeSource: { kind: 'artifact' as const },
          slotId: `custom.reference_image_${String(index + 1)}` as const,
          valueType: 'artifact' as const,
        })),
      ];
      catalog.profiles.push({
        ...workflowCatalog().profiles[0]!,
        capability: manifest.capability,
        manifest,
        profileVersionId: videoProfileVersionId,
      });
      state.presets.push({
        createdAt: NOW,
        current: {
          changeSummary: 'cloud H3',
          connectionId: state.connections[0]!.id,
          createdAt: NOW,
          defaultParameters: {
            durationFrames: 124,
            frameRate: 24,
            height: 736,
            steps: 8,
            width: 1280,
          },
          parentVersionId: null,
          promptTemplateVersionId: '10000000-0000-4000-8000-000000000091',
          supportedTargetTypes: ['character', 'scene'],
          version: 1,
          versionId: videoPresetVersionId,
          workflowProfileVersionId: videoProfileVersionId,
        },
        id: '10000000-0000-4000-8000-000000000095',
        mediaKind: 'video',
        name: MULTI_REFERENCE_VIDEO_PRESET_NAME,
        projectId: PROJECT_ID,
        updatedAt: NOW,
      });
    });
    const crops = MULTI_REFERENCE_VIDEO_INPUTS.map((_, index) =>
      index === 4
        ? null
        : {
            artifactId: `10000000-0000-4000-8000-${String(100 + index).padStart(12, '0')}`,
            sha256: String(index + 1).repeat(64),
            x: index * 100,
            y: 0,
            width: 100,
            height: index === 3 ? 400 : 1_536,
            sourceWidth: 1_024,
            sourceHeight: 1_536,
            purpose: index === 3 ? ('face' as const) : ('full_body' as const),
          },
    );
    const prepareReferences = vi.fn(async () => crops);
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, state);
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const visual = characterVisualFixture();
    visual.current.content.characters[0]!.prompts[0]!.view = 'turnaround_sheet';
    visual.current.content.characters[0]!.prompts[0]!.effectivePositivePrompt =
      'Live-action Chinese woman, age 45. Composition: three-view turnaround reference sheet.';
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      generationExecutor(),
      async () => visual,
      undefined,
      undefined,
      undefined,
      undefined,
      ensureVideo,
      prepareReferences,
    );
    const create = vi.spyOn(service, 'createJob').mockResolvedValue({
      contractVersion: 1,
      job: created,
      message: 'submitted',
    });

    await expect(
      service.generateCharacterVideo(
        {
          character: '林晚秋',
          action:
            'Inside a closed restaurant at night, she looks at a brass key, then toward the door.',
        },
        'consumer-video-turn',
      ),
    ).resolves.toMatchObject({ job: { role: '人物动态测试', status: 'preparing' } });
    expect(prepareReferences).toHaveBeenCalledWith({
      projectId: PROJECT_ID,
      artifactId: ARTIFACT_ID,
      expectedSha256: 'a'.repeat(64),
    });
    expect(ensureVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: state.connections[0]!.id,
        projectId: PROJECT_ID,
        referenceImages: expect.arrayContaining([
          expect.objectContaining({ nodeId: '5000', inputName: 'image', crop: crops[0] }),
          expect.objectContaining({ nodeId: '5004', inputName: 'image' }),
        ]),
      }),
    );
    expect(ensureVideo).toHaveBeenCalledWith(
      expect.not.objectContaining({ promptTemplateVersionId: expect.anything() }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: 'character',
        targetId: 'lin-wanqiu',
        role: '人物动态测试',
        presetVersionId: videoPresetVersionId,
        characterGenerationMode: 'reference_video',
        characterReferenceCandidateId: CANDIDATE_ID,
        positivePrompt: expect.stringContaining('<Picture 5>'),
        referenceImages: expect.arrayContaining([
          expect.objectContaining({ nodeId: '5003', crop: crops[3] }),
          expect.objectContaining({ nodeId: '5004', artifactId: ARTIFACT_ID }),
        ]),
      }),
    );
  });

  it('keeps polling compact while preserving exact generation evidence on explicit job lookup', async () => {
    const job = generationJob('completed', true);
    job.effectivePositivePrompt = '完整生成提示词'.repeat(8_000);
    job.contextSnapshot = {
      ...job.contextSnapshot,
      sourceText: '正式人物与场景依据'.repeat(8_000),
    };
    const original = structuredClone(job);
    const request = vi.fn(async (message: { readonly operation: string }) =>
      message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION
        ? success(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, workspace(job))
        : success(EXECUTION_GET_WORKFLOW_CATALOG_OPERATION, workflowCatalog()),
    );
    const service = createService(request, generationExecutor());
    const summary = await service.getAgentWorkspace({ jobId: JOB_ID });
    expect(summary.jobs[0]).toMatchObject({
      id: JOB_ID,
      status: 'completed',
      detailsOmitted: true,
      candidates: [
        { id: CANDIDATE_ID, artifactId: ARTIFACT_ID, sha256: 'a'.repeat(64), status: 'pending' },
      ],
    });
    expect(summary.jobs[0]).not.toHaveProperty('contextSnapshot');
    expect(summary.jobs[0]).not.toHaveProperty('effectivePositivePrompt');
    const detail = await service.getAgentWorkspace({
      jobId: JOB_ID,
      includeDetails: true,
    });
    expect(detail.jobs[0]).toEqual(original);
    expect(job).toEqual(original);
    expect(JSON.stringify(summary).length).toBeLessThan(JSON.stringify(detail).length / 10);
    await expect(service.getAgentWorkspace({ includeDetails: true })).rejects.toThrow('jobId');
  });

  it('validates and preserves the Agent-selected candidate presentation order', async () => {
    const first = generationJob('completed', true);
    const secondCandidateId = '10000000-0000-4000-8000-000000000019';
    first.candidates.push({
      ...first.candidates[0]!,
      artifactId: '10000000-0000-4000-8000-000000000020',
      id: secondCandidateId,
      ordinal: 1,
    });
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, workspace(first));
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const service = createService(request, generationExecutor());

    await expect(
      service.presentCandidates({
        candidateIds: [secondCandidateId, CANDIDATE_ID],
        title: '先比较动作，再看标准图',
      }),
    ).resolves.toEqual({
      contractVersion: 1,
      presentation: {
        candidateIds: [secondCandidateId, CANDIDATE_ID],
        title: '先比较动作，再看标准图',
      },
    });
    await expect(
      service.presentCandidates({
        candidateIds: ['10000000-0000-4000-8000-000000000099'],
      }),
    ).rejects.toThrow('当前项目');
  });

  it.each(['scene'] as const)(
    'rejects character-only reference arguments on %s instead of silently dropping them',
    async (targetType) => {
      const request = vi.fn();
      const executor = generationExecutor();
      const service = createService(request, executor);
      const input = {
        context: {},
        negativePrompt: '',
        parameters: {},
        positivePrompt: 'A young man entering an umbrella repair shop.',
        presetVersionId: PRESET_VERSION_ID,
        requestKey: 'shot-start-reference',
        role: '首帧',
        targetId: 'shot-start',
        targetType,
      };
      for (const reference of [
        { characterReferenceCandidateId: CANDIDATE_ID },
        { characterGenerationMode: 'reference' as const },
      ]) {
        await expect(service.createJob({ ...input, ...reference })).rejects.toThrow(
          '场景和分镜必须选择有图片输入的工作流',
        );
      }
      expect(request).not.toHaveBeenCalled();
      expect(executor.execute).not.toHaveBeenCalled();
    },
  );

  it.each([
    'reference',
    'latest',
    'ambiguous',
    'text_fallback',
    'missing',
    'outdated',
    'full_denoise',
    'conflicting_image',
    'stale_handoff',
  ] as const)('binds storyboard characters at the host boundary: %s', async (mode) => {
    const handoff = sceneMediaGenerationHandoffSchema.parse(
      JSON.parse(
        readFileSync(
          'docs/evaluations/2026-09-07/tide-text-production/fifth-current-formal-production.json',
          'utf8',
        ),
      ).handoff,
    );
    const unit = handoff.units.find((u) => u.kind === 'panel_image')!;
    unit.textSpecification!.subjects = [
      {
        ...unit.textSpecification!.subjects[0]!,
        kind: 'character',
        name: '林晚秋',
        storyEntityId: ASSET_ID,
      },
    ];
    const job = generationJob('completed', mode !== 'missing');
    job.role = '人物三视图合图';
    if (mode === 'outdated') job.contextSnapshot.lookId = 'old-look';
    if (mode === 'latest' || mode === 'ambiguous')
      job.candidates.push({
        ...job.candidates[0]!,
        id: PROJECT_ID,
        createdAt: '2026-09-01T00:00:00.000Z',
      });
    const state = workspace(job);
    state.presets[0]!.current.supportedTargetTypes = ['storyboard_panel'];
    const catalog = workflowCatalog();
    catalog.profiles[0]!.manifest.inputSlots = [
      catalog.profiles[0]!.manifest.inputSlots[0]!,
      {
        slotId: 'source_image',
        nodeId: '3',
        inputName: 'image',
        required: true,
        runtimeSource: { kind: 'artifact' },
        valueType: 'artifact',
      },
      {
        slotId: 'denoise',
        nodeId: '10',
        inputName: 'denoise',
        required: false,
        runtimeSource: { kind: 'parameter', parameterKey: 'denoise' },
        valueType: 'number',
      },
    ];
    let selectedVersion = PRESET_VERSION_ID;
    if (mode === 'text_fallback') {
      const textProfile = structuredClone(catalog.profiles[0]!);
      textProfile.profileVersionId = PROJECT_ID;
      textProfile.manifest.inputSlots = [textProfile.manifest.inputSlots[0]!];
      catalog.profiles.push(textProfile);
      const textPreset = structuredClone(state.presets[0]!);
      textPreset.current.versionId = PROJECT_ID;
      textPreset.current.workflowProfileVersionId = PROJECT_ID;
      state.presets.push(textPreset);
      selectedVersion = PROJECT_ID;
      state.presets[0]!.current.supportedTargetTypes = ['character'];
    }
    const visual = characterVisualFixture();
    visual.current.content.characters[0]!.prompts[0]!.view = 'turnaround_sheet';
    const request = vi.fn(async (message: { operation: string; payload?: unknown }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, state);
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      if (message.operation === PRODUCTION_GET_SCENE_MEDIA_HANDOFF_OPERATION)
        return success(message.operation, {
          projectId: PROJECT_ID,
          scriptSceneRef: handoff.scriptSceneRef,
          history: [],
          issues: [],
          currentHandoff: handoff,
          state: mode === 'stale_handoff' ? 'stale' : 'ready',
        });
      if (message.operation === MEDIA_GENERATION_SAVE_PRESET_OPERATION) {
        const preset = structuredClone(state.presets[0]!);
        preset.current.supportedTargetTypes = ['storyboard_panel'];
        return success(message.operation, preset);
      }
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION)
        return success(message.operation, { ...job, status: 'preparing', candidates: [] });
      throw new Error(`Unexpected ${message.operation}`);
    });
    const executor = generationExecutor();
    const preparedReference = {
      artifactId: '10000000-0000-4000-8000-000000000019',
      sha256: 'c'.repeat(64),
      x: 12,
      y: 0,
      width: 296,
      height: 960,
      sourceWidth: 960,
      sourceHeight: 960,
      purpose: 'full_body' as const,
    };
    const prepareStoryboardReference = vi.fn(async () => preparedReference);
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
      undefined,
      undefined,
      prepareStoryboardReference,
    );
    const result = service.createJob({
      targetType: 'storyboard_panel',
      targetId: unit.panelVersionIds[0]!,
      context: {
        scriptSceneId: handoff.scriptSceneRef.scriptSceneId,
        generationHandoffVersionId: handoff.generationHandoffVersionId,
      },
      presetVersionId: selectedVersion,
      role: '首帧',
      requestKey: 'consumer-frame',
      ...(mode === 'latest' ? { characterReferenceChoice: 'latest' as const } : {}),
      ...(mode === 'reference' ? { characterReferenceCandidateId: CANDIDATE_ID } : {}),
      positivePrompt: 'The woman enters the apartment.',
      negativePrompt: '',
      parameters: { seed: 23, ...(mode === 'full_denoise' ? { denoise: 1 } : {}) },
      ...(mode === 'conflicting_image'
        ? {
            referenceImages: [
              {
                nodeId: '3',
                inputName: 'image',
                artifactId: JOB_ID,
                expectedSha256: 'b'.repeat(64),
              },
            ],
          }
        : {}),
    });
    if (!['reference', 'latest', 'text_fallback'].includes(mode)) {
      await expect(result).rejects.toMatchObject({
        message: expect.stringContaining(
          mode === 'ambiguous'
            ? '多张人物参考图'
            : mode === 'stale_handoff'
              ? '生成规格已经变化'
              : mode === 'conflicting_image'
                ? '参考图冲突'
                : mode === 'full_denoise'
                  ? '重绘强度'
                  : '缺少当前装造',
        ),
      });
      expect(executor.execute).not.toHaveBeenCalled();
      expect(
        request.mock.calls.some(([m]) => m.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION),
      ).toBe(false);
      return;
    }
    await result;
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
        payload: expect.objectContaining({
          presetVersionId: PRESET_VERSION_ID,
          parametersSnapshot: { candidateCount: 2, seed: 23, denoise: 0.3 },
          contextSnapshot: expect.objectContaining({
            characterReferenceMethod: 'img2img',
            storyboardCharacterReferences: [
              expect.objectContaining({
                characterId: ASSET_ID,
                candidateId: CANDIDATE_ID,
                artifactId: ARTIFACT_ID,
              }),
            ],
            storyboardCharacterReferencePreparation: {
              artifactId: preparedReference.artifactId,
              sha256: preparedReference.sha256,
              sourceArtifactId: ARTIFACT_ID,
              sourceSha256: 'a'.repeat(64),
              sourceRegion: {
                x: preparedReference.x,
                y: preparedReference.y,
                width: preparedReference.width,
                height: preparedReference.height,
                sourceWidth: preparedReference.sourceWidth,
                sourceHeight: preparedReference.sourceHeight,
                purpose: preparedReference.purpose,
              },
              preparationVersion: 'turnaround-front-panel-v1',
            },
            workflowInputArtifacts: [
              {
                nodeId: '3',
                inputName: 'image',
                artifactId: preparedReference.artifactId,
                expectedSha256: preparedReference.sha256,
              },
            ],
          }),
        }),
      }),
    );
    expect(executor.execute).toHaveBeenCalledOnce();
    expect(prepareStoryboardReference).toHaveBeenCalledWith({
      projectId: PROJECT_ID,
      artifactId: ARTIFACT_ID,
      expectedSha256: 'a'.repeat(64),
    });
    expect(job.candidates[0]!.status).toBe('pending');
  });

  it('returns an active job immediately without waiting or polling', async () => {
    vi.useFakeTimers();
    try {
      let workspaceReadCount = 0;
      const request = vi.fn(async (message: { readonly operation: string }) => {
        if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION) {
          workspaceReadCount += 1;
          return success(
            MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
            workspace(generationJob(workspaceReadCount === 1 ? 'running' : 'completed', true)),
          );
        }
        if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION) {
          return success(EXECUTION_GET_WORKFLOW_CATALOG_OPERATION, workflowCatalog());
        }
        throw new Error(`unexpected operation ${message.operation}`);
      });
      const service = createService(request, generationExecutor());

      const result = await service.getWorkspace({ jobId: JOB_ID });

      expect(workspaceReadCount).toBe(1);
      expect(result.jobs).toHaveLength(1);
      expect(result.jobs[0]?.status).toBe('running');
      expect(result.jobs[0]?.candidates).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a valid character reference when an unrelated visual document edit advanced the version', async () => {
    const job = generationJob('completed', true);
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION) {
        return success(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, workspace(job));
      }
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION) {
        return success(EXECUTION_GET_WORKFLOW_CATALOG_OPERATION, workflowCatalog());
      }
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION) {
        return success(MEDIA_GENERATION_CREATE_JOB_OPERATION, {
          ...job,
          status: 'preparing',
          candidates: [],
        });
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const visual = characterVisualFixture();
    visual.current.versionId = CURRENT_VISUAL_VERSION_ID;
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
    );

    expect((await service.getWorkspace({})).characterReferenceCandidates).toEqual([
      expect.objectContaining({
        candidateId: CANDIDATE_ID,
        artifactId: ARTIFACT_ID,
        sourceJobId: JOB_ID,
      }),
    ]);
    const result = await service.createJob({
      context: { characterName: '林晚秋' },
      characterReferenceCandidateId: CANDIDATE_ID,
      negativePrompt: '',
      parameters: { candidateCount: 2 },
      positivePrompt:
        'Production-ready 2D animation character reference, strict front full-body view, natural stance, contemporary Chinese urban setting.',
      presetVersionId: PRESET_VERSION_ID,
      requestKey: 'lin-wanqiu-front-v1',
      role: '林晚秋正面全身参考图',
      targetId: 'lin-wanqiu',
      targetType: 'character',
    });

    expect(result.job.id).toBe(JOB_ID);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
        payload: expect.objectContaining({
          effectivePositivePrompt: expect.stringContaining('2D animation character reference'),
          role: '正面全身标准图',
          targetId: 'lin-wanqiu',
          contextSnapshot: expect.objectContaining({
            promptId: 'front-prompt',
            visualVersionId: CURRENT_VISUAL_VERSION_ID,
            lookId: 'base-look',
          }),
          projectId: PROJECT_ID,
        }),
      }),
    );
    expect(executor.execute).toHaveBeenCalledWith(JOB_ID, PROJECT_ID);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
        payload: expect.objectContaining({
          contextSnapshot: expect.objectContaining({
            characterGenerationMode: 'reference',
            characterReference: expect.objectContaining({
              candidateId: CANDIDATE_ID,
              sourceJobId: JOB_ID,
              artifactId: ARTIFACT_ID,
              visualVersionId: WORKFLOW_VERSION_ID,
            }),
            workflowInputArtifacts: [
              {
                nodeId: '3',
                inputName: 'image',
                artifactId: ARTIFACT_ID,
                expectedSha256: 'a'.repeat(64),
              },
            ],
          }),
        }),
      }),
    );
  });

  it('keeps a reference after confirmation changes only its prompt revision', async () => {
    const job = generationJob('completed', true);
    const state = workspace(job);
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION) {
        return success(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, state);
      }
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION) {
        return success(EXECUTION_GET_WORKFLOW_CATALOG_OPERATION, workflowCatalog());
      }
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION) {
        return success(MEDIA_GENERATION_CREATE_JOB_OPERATION, {
          ...job,
          status: 'preparing',
          candidates: [],
        });
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const visual = characterVisualFixture();
    const prompt = visual.current.content.characters[0]!.prompts[0]!;
    prompt.revision = 2;
    prompt.effectivePositivePrompt = job.effectivePositivePrompt;
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
    );

    await expect(
      service.createJob({
        characterReferenceCandidateId: CANDIDATE_ID,
        context: {},
        negativePrompt: '',
        parameters: {},
        positivePrompt: 'A new portrait based on the unchanged character reference.',
        presetVersionId: PRESET_VERSION_ID,
        requestKey: 'confirmed-reference',
        role: '正面全身标准图',
        targetId: 'lin-wanqiu',
        targetType: 'character',
      }),
    ).resolves.toMatchObject({ job: { id: JOB_ID } });
    expect(executor.execute).toHaveBeenCalledWith(JOB_ID, PROJECT_ID);
  });

  it.each([
    { presetDenoise: undefined, requestedDenoise: undefined, expected: 0.3 },
    { presetDenoise: 0.4, requestedDenoise: undefined, expected: 0.4 },
    { presetDenoise: 0.4, requestedDenoise: 0.2, expected: 0.2 },
  ])(
    'submits existing-model img2img with verified source and resolved denoise $expected',
    async ({ presetDenoise, requestedDenoise, expected }) => {
      const job = generationJob('completed', true);
      const catalog = workflowCatalog();
      catalog.profiles[0]!.manifest.inputSlots = [
        catalog.profiles[0]!.manifest.inputSlots[0]!,
        {
          slotId: 'source_image',
          nodeId: '3',
          inputName: 'image',
          required: true,
          runtimeSource: { kind: 'artifact' },
          valueType: 'artifact',
        },
        {
          slotId: 'denoise',
          nodeId: '10',
          inputName: 'denoise',
          required: false,
          runtimeSource: { kind: 'parameter', parameterKey: 'denoise' },
          valueType: 'number',
        },
      ];
      catalog.profiles[0]!.manifest.capability.controlCapabilities = [];
      const state = workspace(job);
      if (presetDenoise !== undefined)
        state.presets[0]!.current.defaultParameters.denoise = presetDenoise;
      const request = vi.fn(async (message: { operation: string }) => {
        if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
          return success(message.operation, state);
        if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
          return success(message.operation, catalog);
        if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION)
          return success(message.operation, { ...job, status: 'preparing', candidates: [] });
        throw new Error('Unexpected operation');
      });
      const executor = generationExecutor();
      await createService(request, executor).createJob({
        characterReferenceCandidateId: CANDIDATE_ID,
        context: { characterReferenceMethod: 'reference_conditioning' },
        parameters: requestedDenoise === undefined ? {} : { denoise: requestedDenoise },
        negativePrompt: '',
        positivePrompt: 'Preserve the portrait, add a slight smile.',
        presetVersionId: PRESET_VERSION_ID,
        requestKey: 'existing-model-img2img',
        role: '正面全身标准图',
        targetId: 'lin-wanqiu',
        targetType: 'character',
      });
      expect(request).toHaveBeenCalledWith(
        expect.objectContaining({
          operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
          payload: expect.objectContaining({
            parametersSnapshot: { candidateCount: 2, denoise: expected },
            contextSnapshot: expect.objectContaining({
              characterReferenceMethod: 'img2img',
              characterReference: expect.objectContaining({ candidateId: CANDIDATE_ID }),
              workflowInputArtifacts: [
                {
                  nodeId: '3',
                  inputName: 'image',
                  artifactId: ARTIFACT_ID,
                  expectedSha256: 'a'.repeat(64),
                },
              ],
            }),
          }),
        }),
      );
      expect(executor.execute).toHaveBeenCalledOnce();
    },
  );

  it('rejects a turnaround-to-face img2img retry that omits its crop before queueing', async () => {
    const job = generationJob('completed', true);
    job.role = '人物三视图合图';
    const catalog = workflowCatalog();
    catalog.profiles[0]!.manifest.inputSlots = [
      catalog.profiles[0]!.manifest.inputSlots[0]!,
      {
        slotId: 'source_image',
        nodeId: '3',
        inputName: 'image',
        required: true,
        runtimeSource: { kind: 'artifact' },
        valueType: 'artifact',
      },
      {
        slotId: 'denoise',
        nodeId: '10',
        inputName: 'denoise',
        required: false,
        runtimeSource: { kind: 'parameter', parameterKey: 'denoise' },
        valueType: 'number',
      },
    ];
    catalog.profiles[0]!.manifest.capability.controlCapabilities = [];
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, workspace(job));
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      throw new Error('A missing crop must not create a job');
    });
    const visual = characterVisualFixture();
    const prompt = visual.current.content.characters[0]!.prompts[0]!;
    visual.current.content.characters[0]!.prompts.push({
      ...prompt,
      promptId: 'front-prompt',
      view: 'turnaround_sheet',
      assetKind: 'turnaround',
    });
    prompt.view = 'face_closeup';
    prompt.assetKind = 'face_closeup';
    const executor = generationExecutor();
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
    );
    await expect(
      service.createJob({
        characterReferenceCandidateId: CANDIDATE_ID,
        context: {},
        parameters: { denoise: 0.3 },
        negativePrompt: '',
        positivePrompt: 'A face closeup with a relaxed expression.',
        presetVersionId: PRESET_VERSION_ID,
        requestKey: 'missing-crop-retry',
        role: '正面脸部近景',
        targetId: 'lin-wanqiu',
        targetType: 'character',
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('characterReferenceCrop'),
    });
    expect(executor.execute).not.toHaveBeenCalled();
    expect(
      request.mock.calls.some(
        ([message]) => message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION,
      ),
    ).toBe(false);
  });

  it.each([
    'missing',
    'artifact-instead-of-candidate',
    'other-character',
    'old-version',
    'rejected',
    'text-only',
    'bootstrap-bypass',
  ])('blocks invalid character references before GPU submission: %s', async (reason) => {
    const job = generationJob('completed', true);
    if (reason === 'other-character') job.targetId = 'other-character';
    if (reason === 'old-version')
      job.contextSnapshot = { ...job.contextSnapshot, promptRevision: 99 };
    if (reason === 'rejected') job.candidates[0]!.status = 'rejected';
    const catalog = workflowCatalog();
    if (reason === 'text-only')
      catalog.profiles[0]!.manifest.inputSlots = [catalog.profiles[0]!.manifest.inputSlots[0]!];
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, workspace(job));
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      throw new Error('Must not submit');
    });
    const executor = generationExecutor();
    await expect(
      createService(request, executor).createJob({
        context: {
          characterGenerationMode: 'initial_design',
          characterReference: { candidateId: CANDIDATE_ID },
        },
        ...(reason === 'missing'
          ? {}
          : {
              characterReferenceCandidateId:
                reason === 'artifact-instead-of-candidate' ? ARTIFACT_ID : CANDIDATE_ID,
            }),
        ...(reason === 'bootstrap-bypass'
          ? { characterGenerationMode: 'initial_design' as const }
          : {}),
        negativePrompt: '',
        parameters: {},
        positivePrompt: 'Close-up of the person in image 1.',
        presetVersionId: PRESET_VERSION_ID,
        requestKey: 'invalid-reference',
        role: '正面全身标准图',
        targetId: 'lin-wanqiu',
        targetType: 'character',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(executor.execute).not.toHaveBeenCalled();
    expect(
      request.mock.calls.some(
        ([message]) => message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION,
      ),
    ).toBe(false);
  });

  it('shares concurrent UI and Agent submissions and reuses a running job even for regenerate', async () => {
    const job = generationJob('running');
    const request = vi.fn(async (message: { operation: string }) =>
      message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION
        ? success(message.operation, workspace(job))
        : success(message.operation, workflowCatalog()),
    );
    const kernel = { request } as unknown as KernelClient;
    const executor = generationExecutor();
    const first = new ProjectMediaGenerationToolService(kernel, PROJECT_ID, executor, async () =>
      characterVisualFixture(),
    );
    const second = new ProjectMediaGenerationToolService(kernel, PROJECT_ID, executor, async () =>
      characterVisualFixture(),
    );
    const results = await Promise.all([
      first.generateCharacterImage(
        { character: 'lin-wanqiu', role: '正面全身标准图', regenerate: true },
        'ui-click',
      ),
      second.generateCharacterImage(
        { character: '林晚秋', role: 'front_full_body', regenerate: true },
        'agent-request',
      ),
    ]);
    expect(results.every((result) => result.reused && result.job.id === JOB_ID)).toBe(true);
    expect(
      request.mock.calls.filter(
        ([message]) => message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION,
      ),
    ).toHaveLength(1);
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('shows existing current candidates without submitting duplicate generation', async () => {
    const job = generationJob('completed', true);
    const request = vi.fn(async (message: { operation: string }) =>
      message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION
        ? success(message.operation, workspace(job))
        : success(message.operation, workflowCatalog()),
    );
    const executor = generationExecutor();
    const service = createService(request, executor);
    const result = await service.generateCharacterImage(
      { character: 'lin-wanqiu', role: '正面全身标准图' },
      'show-existing',
    );
    expect(result).toMatchObject({ reused: true, job: { id: JOB_ID, status: 'completed' } });
    expect(executor.execute).not.toHaveBeenCalled();
    expect(
      request.mock.calls.every(
        ([message]) => message.operation !== MEDIA_GENERATION_CREATE_JOB_OPERATION,
      ),
    ).toBe(true);
  });

  it('returns one plain-language error when a derived image lacks a reference preset', async () => {
    const job = generationJob('completed', true);
    job.role = '人物三视图合图';
    const state = workspace(job);
    state.presets[0]!.name = '人物正面脸部近景-文生图';
    const catalog = workflowCatalog();
    catalog.profiles[0]!.manifest.inputSlots = [catalog.profiles[0]!.manifest.inputSlots[0]!];
    const visual = characterVisualFixture();
    const prompt = visual.current.content.characters[0]!.prompts[0]!;
    prompt.assetKind = 'face_closeup';
    prompt.view = 'face_closeup';
    prompt.effectivePositivePrompt = 'Close-up using the current character reference';
    prompt.effectiveNegativePrompt = 'different person';
    const request = vi.fn(async (message: { operation: string }) =>
      message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION
        ? success(message.operation, state)
        : success(message.operation, catalog),
    );
    const executor = generationExecutor();
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
    );
    await expect(
      service.generateCharacterImage(
        { character: 'lin-wanqiu', role: '正面脸部近景' },
        'derive-face',
      ),
    ).rejects.toMatchObject({
      code: 'WORKFLOW_REQUIRED',
      message: '当前人物参考图工作流还没有准备好，请稍后再试。',
    });
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('prepares one reference workflow internally and continues the requested character image', async () => {
    const source = generationJob('completed', true);
    source.role = '人物三视图合图';
    source.contextSnapshot.promptId = 'turnaround-prompt';
    const created = { ...generationJob('preparing'), role: '六宫格表情表' };
    const state = workspace(source);
    state.connections.push({
      baseUrl: 'http://127.0.0.1:8188',
      capabilitySnapshot: {},
      connectorType: 'comfyui',
      createdAt: NOW,
      credentialConfigured: false,
      deploymentMode: 'local',
      id: '10000000-0000-4000-8000-000000000099',
      isDefault: true,
      lastCheckedAt: NOW,
      name: '本机 ComfyUI',
      proxyUrl: 'http://127.0.0.1:8189',
      status: 'available',
      updatedAt: NOW,
    } as never);
    const catalog = workflowCatalog();
    catalog.profiles[0]!.manifest.inputSlots = [catalog.profiles[0]!.manifest.inputSlots[0]!];
    const visual = characterVisualFixture();
    const prompt = visual.current.content.characters[0]!.prompts[0]!;
    prompt.assetKind = 'expression_sheet';
    prompt.view = 'expression_sheet';
    prompt.effectivePositivePrompt =
      'Live-action night contact sheet, six-panel grid, three panels per row, two rows, evenly spaced and equal in size. Same person, same wardrobe, same camera height and lens in every panel. Subject: a tired young courier in a grey-green jacket.\n\nHead turned front-facing to camera. Panels read left to right, top to bottom. Panel one: neutral. Panel two: joy. Panel three: anger. Panel four: sadness. Panel five: fear. Panel six: suspicion. All six expressions are restrained.';
    prompt.effectiveNegativePrompt = 'different person';
    const obsoleteExpression = {
      ...structuredClone(source),
      createdAt: '2026-09-04T04:00:00.000Z',
    };
    obsoleteExpression.id = '10000000-0000-4000-8000-000000000095';
    obsoleteExpression.role = '六宫格表情表';
    obsoleteExpression.contextSnapshot = {
      ...obsoleteExpression.contextSnapshot,
      promptId: prompt.promptId,
      promptRevision: prompt.revision,
      visualVersionId: visual.current.versionId,
      lookId: visual.current.content.characters[0]!.look.lookId,
    };
    obsoleteExpression.candidates[0]!.id = '10000000-0000-4000-8000-000000000094';
    obsoleteExpression.candidates[0]!.artifactId = '10000000-0000-4000-8000-000000000093';
    state.jobs.push(obsoleteExpression);
    const obsoletePreset = structuredClone(state.presets[0]!);
    obsoletePreset.id = '10000000-0000-4000-8000-000000000091';
    obsoletePreset.name = '人物表情表 · Z-Image 六分支';
    obsoletePreset.current.versionId = '10000000-0000-4000-8000-000000000092';
    state.presets.push(obsoletePreset);
    visual.current.content.characters[0]!.prompts.push({
      ...prompt,
      assetKind: 'turnaround',
      promptId: 'turnaround-prompt',
      view: 'turnaround_sheet',
    });
    const ensure = vi.fn(async () => {
      const profile = structuredClone(catalog.profiles[0]!);
      profile.profileVersionId = '10000000-0000-4000-8000-000000000098';
      profile.manifest.displayName = REMOTE_CHARACTER_REFERENCE_PROFILE_NAME;
      profile.manifest.capability.controlCapabilities = ['character_reference'];
      profile.manifest.inputSlots.push({
        inputName: 'image',
        nodeId: '41',
        required: true,
        runtimeSource: { kind: 'artifact' },
        slotId: 'character_reference',
        valueType: 'artifact',
      });
      catalog.profiles.push(profile);
      state.presets.push({
        ...structuredClone(state.presets[0]!),
        name: CHARACTER_EXPRESSION_PRESET_NAME,
        current: {
          ...state.presets[0]!.current,
          versionId: '10000000-0000-4000-8000-000000000097',
          workflowProfileVersionId: profile.profileVersionId,
        },
      });
    });
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, state);
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION)
        return success(message.operation, created);
      throw new Error('Unexpected operation');
    });
    const executor = generationExecutor();
    const crop = {
      artifactId: '10000000-0000-4000-8000-000000000096',
      sha256: 'c'.repeat(64),
      x: 0,
      y: 0,
      width: 256,
      height: 256,
      sourceWidth: 768,
      sourceHeight: 512,
      purpose: 'face' as const,
    };
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
      ensure,
      vi.fn(async () => crop),
    );
    const create = vi.spyOn(service, 'createJob').mockResolvedValue({
      contractVersion: 1,
      job: created,
      message: 'submitted',
    });
    await expect(
      service.generateCharacterImage(
        {
          character: 'lin-wanqiu',
          regenerate: true,
          role: '六宫格表情表',
          presetName: '模型臆测的不存在预设',
        },
        'derive-expression-automatically',
      ),
    ).resolves.toMatchObject({ job: { status: 'preparing' } });
    expect(ensure).toHaveBeenCalledWith(
      expect.objectContaining({
        connection: expect.objectContaining({ id: '10000000-0000-4000-8000-000000000099' }),
        presetName: CHARACTER_EXPRESSION_PRESET_NAME,
        defaultParameters: {
          candidateCount: 1,
        },
        reference: {
          artifactId: ARTIFACT_ID,
          expectedSha256: 'a'.repeat(64),
        },
      }),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        characterReferenceCrop: crop,
        context: expect.objectContaining({ characterPromptView: 'expression_sheet' }),
        positivePrompt: expect.stringMatching(/six-panel grid[\s\S]*Panel one:/u),
      }),
    );
    expect(create.mock.calls[0]![0].positivePrompt).toContain('Panels read left to right');
    prompt.assetKind = 'pose_sheet';
    prompt.view = 'pose_sheet';
    state.presets.find((entry) => entry.name === CHARACTER_EXPRESSION_PRESET_NAME)!.name =
      CHARACTER_POSE_SHEET_PRESET_NAME;
    await service.generateCharacterImage(
      { character: 'lin-wanqiu', regenerate: true, role: '动作姿态表' },
      'pose-original-reference',
    );
    expect(create.mock.calls.at(-1)![0]).toMatchObject({
      characterReferenceCandidateId: source.candidates[0]!.id,
    });
    expect(create.mock.calls.at(-1)![0]).not.toHaveProperty('characterReferenceCrop');

    const originalKey = create.mock.calls.at(-1)![0].requestKey;
    const poseRequest = { character: 'lin-wanqiu', regenerate: true, role: '动作姿态表' };
    await service.generateCharacterImage(poseRequest, 'pose-original-reference');
    expect(create.mock.calls.at(-1)![0].requestKey).toBe(originalKey);
    prompt.revision += 1;
    prompt.effectivePositivePrompt = 'Full-body walking pose, looking back over the shoulder.';
    await service.generateCharacterImage(poseRequest, 'pose-original-reference');
    expect(create.mock.calls.at(-1)![0].requestKey).not.toBe(originalKey);

    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('generates a first character image from a name without copying prompts or choosing technical modes', async () => {
    const job = generationJob('preparing');
    const state = workspace(job);
    state.jobs = [{ ...generationJob('completed', true), targetId: 'another-person' }];
    const catalog = workflowCatalog();
    catalog.profiles[0]!.manifest.inputSlots = [catalog.profiles[0]!.manifest.inputSlots[0]!];
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, state);
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION)
        return success(message.operation, { ...job, status: 'preparing', candidates: [] });
      throw new Error('Unexpected operation');
    });
    const visual = characterVisualFixture();
    const character = visual.current.content.characters[0]!;
    character.prompts[0]!.effectivePositivePrompt = 'A realistic character turnaround sheet';
    character.prompts[0]!.effectiveNegativePrompt = 'watermark';
    character.prompts.push({
      ...character.prompts[0]!,
      promptId: 'sheet-prompt',
      view: 'turnaround_sheet',
    });
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      generationExecutor(),
      async () => visual,
    );
    await service.generateCharacterImage(
      { character: character.name, role: '人物三视图合图' },
      'user-turn-1',
    );
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_CREATE_JOB_OPERATION,
        payload: expect.objectContaining({
          effectivePositivePrompt: character.prompts[0]!.effectivePositivePrompt,
          effectiveNegativePrompt: '',
          contextSnapshot: expect.objectContaining({
            characterGenerationMode: 'initial_design',
            promptId: 'sheet-prompt',
          }),
          parametersSnapshot: expect.objectContaining({ candidateCount: 1 }),
        }),
      }),
    );
  });

  it('prepares a compatible text workflow internally before the first character image', async () => {
    const created = generationJob('preparing');
    const state = workspace(created);
    state.jobs = [{ ...generationJob('completed', true), targetId: 'another-person' }];
    state.presets = [];
    state.connections.push({
      baseUrl: 'http://192.0.2.10:8188',
      capabilitySnapshot: {},
      connectorType: 'comfyui',
      createdAt: NOW,
      credentialConfigured: false,
      deploymentMode: 'remote_self_hosted',
      id: '10000000-0000-4000-8000-000000000090',
      isDefault: true,
      lastCheckedAt: NOW,
      name: '云端 ComfyUI',
      proxyUrl: 'http://127.0.0.1:8189',
      status: 'available',
      updatedAt: NOW,
    } as never);
    state.promptTemplates.push({
      createdAt: NOW,
      current: {
        changeSummary: 'built in',
        createdAt: NOW,
        negativeTemplate: 'watermark',
        parentVersionId: null,
        positiveTemplate: 'character turnaround',
        projectTypeConstraints: {},
        variableSchema: {},
        version: 1,
        versionId: '10000000-0000-4000-8000-000000000091',
      },
      id: '10000000-0000-4000-8000-000000000092',
      locale: 'zh-CN',
      mediaKind: 'image',
      name: '人物标准三视图',
      projectId: PROJECT_ID,
      scope: 'character',
      sourceType: 'builtin',
      updatedAt: NOW,
    });
    const catalog = workflowCatalog();
    const visual = characterVisualFixture();
    const character = visual.current.content.characters[0]!;
    character.prompts[0]!.effectivePositivePrompt = 'A realistic character turnaround sheet';
    character.prompts[0]!.effectiveNegativePrompt = 'watermark';
    character.prompts.push({
      ...character.prompts[0]!,
      promptId: 'sheet-prompt',
      view: 'turnaround_sheet',
    });
    const ensureText = vi.fn(async () => {
      const profile = structuredClone(catalog.profiles[0]!);
      profile.profileVersionId = '10000000-0000-4000-8000-000000000093';
      profile.manifest.displayName = REMOTE_CHARACTER_TEXT_PROFILE_NAME;
      profile.manifest.inputSlots = [profile.manifest.inputSlots[0]!];
      catalog.profiles.push(profile);
      state.presets.push({
        createdAt: NOW,
        current: {
          changeSummary: 'auto matched',
          connectionId: state.connections[0]!.id,
          createdAt: NOW,
          defaultParameters: { candidateCount: 1, cfg: 1, height: 1024, steps: 8, width: 1024 },
          parentVersionId: null,
          promptTemplateVersionId: state.promptTemplates[0]!.current.versionId,
          supportedTargetTypes: ['character'],
          version: 1,
          versionId: '10000000-0000-4000-8000-000000000094',
          workflowProfileVersionId: profile.profileVersionId,
        },
        id: '10000000-0000-4000-8000-000000000095',
        mediaKind: 'image',
        name: CHARACTER_TEXT_PRESET_NAME,
        projectId: PROJECT_ID,
        updatedAt: NOW,
      });
    });
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, state);
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
        return success(message.operation, catalog);
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      generationExecutor(),
      async () => visual,
      undefined,
      undefined,
      undefined,
      ensureText,
    );
    const create = vi.spyOn(service, 'createJob').mockResolvedValue({
      contractVersion: 1,
      job: created,
      message: 'submitted',
    });

    await expect(
      service.generateCharacterImage(
        { character: character.name, role: '人物三视图合图' },
        'first-character-image',
      ),
    ).resolves.toMatchObject({ job: { status: 'preparing' } });
    expect(ensureText).toHaveBeenCalledWith({
      connection: state.connections[0],
      connectionId: state.connections[0]!.id,
      projectId: PROJECT_ID,
      promptTemplateVersionId: state.promptTemplates[0]!.current.versionId,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        presetVersionId: state.presets[0]!.current.versionId,
        role: '人物三视图合图',
      }),
    );
  });

  it('submits a turnaround sheet as one candidate in one job and keeps legacy roles distinct', async () => {
    const job = generationJob('preparing');
    const request = vi.fn(async (message: { operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
        return success(message.operation, workspace(job));
      if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION) {
        const catalog = workflowCatalog();
        catalog.profiles[0]!.manifest.inputSlots = [catalog.profiles[0]!.manifest.inputSlots[0]!];
        return success(message.operation, catalog);
      }
      if (message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION)
        return success(message.operation, { ...job, status: 'preparing', candidates: [] });
      throw new Error('Unexpected operation');
    });
    const visual = characterVisualFixture();
    const character = visual.current.content.characters[0]!;
    character.prompts.push({
      ...character.prompts[0]!,
      promptId: 'sheet-prompt',
      view: 'turnaround_sheet',
    });
    const executor = generationExecutor();
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      executor,
      async () => visual,
    );
    await service.createJob({
      context: {},
      negativePrompt: '',
      parameters: { width: 1536, height: 1024 },
      positivePrompt:
        'One landscape image, front, left-side profile and back views of the same person.',
      presetVersionId: PRESET_VERSION_ID,
      requestKey: 'lin-turnaround-sheet-v1',
      characterGenerationMode: 'initial_design',
      role: '人物三视图合图',
      targetId: 'lin-wanqiu',
      targetType: 'character',
    });
    const submissions = request.mock.calls.filter(
      ([message]) => message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION,
    );
    expect(submissions).toHaveLength(1);
    expect(submissions[0]?.[0]).toMatchObject({
      payload: {
        role: '人物三视图合图',
        parametersSnapshot: { candidateCount: 1, width: 1536, height: 1024 },
        contextSnapshot: { promptId: 'sheet-prompt' },
      },
    });
    expect(executor.execute).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unknown-character', '正面全身标准图'],
    ['lin-wanqiu', '随便一张'],
  ])(
    'rejects unknown character bindings before creating a GPU job: %s / %s',
    async (targetId, role) => {
      const request = vi.fn(async (message: { operation: string }) => {
        if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
          return success(message.operation, workspace(generationJob('preparing')));
        if (message.operation === EXECUTION_GET_WORKFLOW_CATALOG_OPERATION)
          return success(message.operation, workflowCatalog());
        throw new Error('Must not submit an invalid binding');
      });
      const executor = generationExecutor();
      await expect(
        createService(request, executor).createJob({
          context: {},
          negativePrompt: '',
          parameters: {},
          positivePrompt: 'A full body character reference',
          presetVersionId: PRESET_VERSION_ID,
          requestKey: 'invalid-character',
          role,
          targetId,
          targetType: 'character',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
      expect(executor.execute).not.toHaveBeenCalled();
      expect(
        request.mock.calls.some(
          ([message]) => message.operation === MEDIA_GENERATION_CREATE_JOB_OPERATION,
        ),
      ).toBe(false);
    },
  );

  it('retries the same failed job without creating a duplicate job', async () => {
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_RETRY_JOB_OPERATION) {
        return success(MEDIA_GENERATION_RETRY_JOB_OPERATION, generationJob('failed'));
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const service = createService(request, executor);

    await service.retryJob({ jobId: JOB_ID });

    expect(request).toHaveBeenCalledOnce();
    expect(executor.execute).toHaveBeenCalledWith(JOB_ID, PROJECT_ID);
  });

  it('does not execute or report a retry when the Kernel rejects workflow compatibility', async () => {
    const request = vi.fn(async () => ({
      ok: false,
      operation: MEDIA_GENERATION_RETRY_JOB_OPERATION,
      protocolVersion: PROTOCOL_VERSION,
      requestId: PROJECT_ID,
      error: {
        code: 'DEPENDENCY_ERROR',
        message: '工作流已撤销。',
        retryable: false,
        traceId: PROJECT_ID,
      },
    }));
    const executor = generationExecutor();
    await expect(
      createService(request, executor).retryJob({ jobId: JOB_ID }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
    expect(executor.execute).not.toHaveBeenCalled();
  });

  it('cancels both the durable job and its active external execution', async () => {
    const canceling = generationJob('canceling');
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_CANCEL_JOB_OPERATION) {
        return success(MEDIA_GENERATION_CANCEL_JOB_OPERATION, canceling);
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const executor = generationExecutor();
    const service = createService(request, executor);

    await service.cancelJob({ jobId: JOB_ID });

    expect(executor.cancel).toHaveBeenCalledWith(JOB_ID);
  });

  it.each(['outdated', 'video'] as const)(
    'rejects %s character candidates before adoption',
    async (mode) => {
      const job = generationJob('completed', true);
      if (mode === 'outdated') job.contextSnapshot.promptRevision = 99;
      else job.candidates[0]!.mediaKind = 'video';
      const request = vi.fn(async (message: { operation: string }) => {
        if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION)
          return success(message.operation, workspace(job));
        throw new Error('Must not adopt an invalid character image');
      });
      await expect(
        createService(request, generationExecutor()).adoptCandidate({
          assetName: '人物正面全身',
          candidateId: CANDIDATE_ID,
          isPrimary: true,
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(request).toHaveBeenCalledTimes(1);
    },
  );

  it('derives the original target binding when a user adopts a real candidate', async () => {
    const completed = { ...generationJob('completed', true), role: '林晚秋正面全身参考图' };
    const request = vi.fn(async (message: { readonly operation: string }) => {
      if (message.operation === MEDIA_GENERATION_GET_WORKSPACE_OPERATION) {
        return success(MEDIA_GENERATION_GET_WORKSPACE_OPERATION, workspace(completed));
      }
      if (message.operation === MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION) {
        return success(MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION, {
          asset: {
            createdAt: NOW,
            current: {
              artifactId: ARTIFACT_ID,
              candidateId: CANDIDATE_ID,
              createdAt: NOW,
              generationSnapshot: {},
              id: '10000000-0000-4000-8000-000000000009',
              parentVersionId: null,
              version: 1,
            },
            id: ASSET_ID,
            mediaKind: 'image',
            name: '林晚秋正面全身图',
            projectId: PROJECT_ID,
            state: 'active',
            updatedAt: NOW,
          },
          bindingId: BINDING_ID,
        });
      }
      throw new Error(`unexpected operation ${message.operation}`);
    });
    const visual = characterVisualFixture();
    const basePrompt = visual.current.content.characters[0]!.prompts[0]!;
    visual.current.content.characters[0]!.prompts.push(
      {
        ...basePrompt,
        assetKind: 'face_closeup',
        promptId: 'face-prompt',
        view: 'face_closeup',
      },
      {
        ...basePrompt,
        assetKind: 'expression_sheet',
        promptId: 'expression-prompt',
        view: 'expression_sheet',
      },
      {
        ...basePrompt,
        assetKind: 'pose_sheet',
        promptId: 'pose-prompt',
        view: 'pose_sheet',
      },
      {
        ...basePrompt,
        assetKind: 'costume_reference',
        promptId: 'costume-prompt',
        view: 'costume_reference',
      },
    );
    const service = new ProjectMediaGenerationToolService(
      { request } as unknown as KernelClient,
      PROJECT_ID,
      generationExecutor(),
      async () => visual,
    );

    const result = await service.adoptCandidate({
      candidateId: CANDIDATE_ID,
      isPrimary: true,
    });

    expect(result).toMatchObject({
      characterAssetReadiness: {
        characterName: '林晚秋',
        complete: false,
        remainingRoles: ['正面脸部近景', '六宫格表情表', '动作姿态表', '服装拆解参考图'],
      },
      message: expect.stringContaining('人物资产尚未完成'),
    });

    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: MEDIA_GENERATION_ADOPT_CANDIDATE_OPERATION,
        payload: expect.objectContaining({
          role: '林晚秋正面全身参考图',
          assetId: null,
          assetName: '林晚秋正面全身参考图',
          targetId: 'lin-wanqiu',
          targetType: 'character',
        }),
      }),
    );
  });
});

function createService(request: ReturnType<typeof vi.fn>, executor: MediaGenerationJobExecutor) {
  return new ProjectMediaGenerationToolService(
    { request } as unknown as KernelClient,
    PROJECT_ID,
    executor,
    async () => characterVisualFixture(),
  );
}

function characterVisualFixture(): CharacterVisualCreativeDocument {
  return {
    current: {
      versionId: WORKFLOW_VERSION_ID,
      content: {
        characters: [
          {
            characterKey: 'lin-wanqiu',
            characterId: ASSET_ID,
            name: '林晚秋',
            look: { lookId: 'base-look' },
            prompts: [
              {
                promptId: 'front-prompt',
                view: 'front_full_body',
                assetKind: 'turnaround',
                revision: 1,
                status: 'confirmed',
              },
            ],
          },
        ],
      },
    },
  } as unknown as CharacterVisualCreativeDocument;
}

function generationExecutor(): MediaGenerationJobExecutor {
  return {
    cancel: vi.fn(async () => undefined),
    execute: vi.fn(),
    recover: vi.fn(async () => undefined),
  };
}

function generationJob(
  status: MediaGenerationJob['status'],
  withCandidate = false,
): MediaGenerationJob {
  return {
    attempts: [],
    candidates: withCandidate
      ? [
          {
            artifactId: ARTIFACT_ID,
            createdAt: NOW,
            height: 1_536,
            id: CANDIDATE_ID,
            jobId: JOB_ID,
            mediaKind: 'image',
            mediaType: 'image/png',
            ordinal: 0,
            sha256: 'a'.repeat(64),
            status: 'pending',
            width: 1_024,
          },
        ]
      : [],
    connectorType: 'comfyui',
    contextSnapshot: {
      visualVersionId: WORKFLOW_VERSION_ID,
      lookId: 'base-look',
      promptId: 'front-prompt',
      promptRevision: 1,
    },
    createdAt: NOW,
    effectiveNegativePrompt: '避免文字和水印',
    effectivePositivePrompt: '林晚秋正面全身图',
    finishedAt: status === 'completed' || status === 'failed' ? NOW : null,
    id: JOB_ID,
    parametersSnapshot: {},
    presetVersionId: PRESET_VERSION_ID,
    projectId: PROJECT_ID,
    role: '正面全身标准图',
    status,
    targetId: 'lin-wanqiu',
    targetType: 'character',
    updatedAt: NOW,
    workflowProfileVersionId: WORKFLOW_VERSION_ID,
  };
}

function workspace(job: MediaGenerationJob): MediaGenerationWorkspace {
  return {
    assets: [],
    bindings: [],
    connections: [],
    jobs: [job],
    presets: [
      {
        createdAt: NOW,
        current: {
          changeSummary: 'Test preset',
          connectionId: null,
          createdAt: NOW,
          defaultParameters: { candidateCount: 2 },
          parentVersionId: null,
          promptTemplateVersionId: '10000000-0000-4000-8000-000000000011',
          supportedTargetTypes: ['character'],
          version: 1,
          versionId: PRESET_VERSION_ID,
          workflowProfileVersionId: WORKFLOW_VERSION_ID,
        },
        id: '10000000-0000-4000-8000-000000000012',
        mediaKind: 'image',
        name: '2D character reference',
        projectId: PROJECT_ID,
        updatedAt: NOW,
      },
    ],
    projectId: PROJECT_ID,
    promptTemplates: [],
  };
}

function workflowCatalog(): WorkflowCatalog {
  return {
    candidates: [],
    dependencyReviews: [],
    isTruncated: false,
    profiles: [
      {
        capability: workflowManifest().capability,
        candidateId: '10000000-0000-4000-8000-000000000013',
        contentHash: 'a'.repeat(64),
        createdAt: NOW,
        createdBy: 'user',
        dependencyReviewIds: [],
        manifest: workflowManifest(),
        profileId: '10000000-0000-4000-8000-000000000014',
        profileVersionId: WORKFLOW_VERSION_ID,
        projectId: PROJECT_ID,
        publishedAt: NOW,
        revocation: null,
        status: 'published',
        validationReportId: '10000000-0000-4000-8000-000000000015',
        version: 1,
      },
    ],
    projectId: PROJECT_ID,
    validationReports: [],
  };
}

function workflowManifest(): WorkflowManifest {
  return {
    apiWorkflowArtifact: {
      artifactId: '10000000-0000-4000-8000-000000000016',
      expectedSha256: 'b'.repeat(64),
    },
    authorWorkflowArtifact: {
      artifactId: '10000000-0000-4000-8000-000000000017',
      expectedSha256: 'c'.repeat(64),
    },
    capability: {
      cancellation: 'reliable',
      controlCapabilities: ['character_reference'],
      maximumHeightPixels: 2048,
      maximumReferenceCount: 1,
      maximumWidthPixels: 2048,
      privacyModes: ['local_only'],
      scopes: ['single_shot'],
      targetMedia: ['still_image'],
    },
    compatibility: {
      adapterContractVersion: 1,
      maximumRuntimeVersion: null,
      minimumRuntimeVersion: '0.3.0',
      runtimeKind: 'comfyui',
    },
    dependencies: [
      {
        dependencyId: '10000000-0000-4000-8000-000000000018',
        kind: 'model',
        license: 'Apache-2.0',
        nodeTypes: ['UNETLoader'],
        packageName: 'z_image_turbo_int8_convrot.safetensors',
        registryId: null,
        sha256: 'd'.repeat(64),
        version: '1',
      },
    ],
    displayName: 'Z-Image Turbo character workflow',
    inputSlots: [
      {
        inputName: 'text',
        nodeId: '1',
        required: true,
        runtimeSource: { kind: 'positive_prompt' },
        slotId: 'positive_prompt',
        valueType: 'text',
      },
      {
        slotId: 'character_reference',
        nodeId: '3',
        inputName: 'image',
        valueType: 'artifact',
        required: true,
        runtimeSource: { kind: 'artifact' },
      },
    ],
    knownLimitations: ['Negative prompts are not supported.'],
    outputSlots: [
      {
        candidateEligible: true,
        mediaType: 'image/png',
        nodeId: '2',
        outputIndex: 0,
        quantityMaximum: 8,
        slotId: 'primary_image',
      },
    ],
    permissions: {
      customEndpoint: false,
      externalApi: false,
      networkAccess: false,
      projectFileRead: false,
      projectFileWrite: false,
    },
    reproducibility: 'seed_replayable',
    schemaVersion: 2,
  };
}

function success(operation: string, result: unknown) {
  return {
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId: '10000000-0000-4000-8000-000000000010',
    result,
  };
}
