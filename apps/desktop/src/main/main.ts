import { createProjectInternalCharacterVisualService } from './project-internal-character-visual-service';
import { createProjectInternalProductionDesignService } from './project-internal-production-design-service';
import { createProjectImagePromptService } from './project-image-prompt-service';
import { createProjectInternalDirectorService } from './project-internal-director-service';
import { InternalCreationTaskService } from './internal-creation-task';
import { ProjectInternalWritingService } from './project-internal-writing-service';
import { validateComfyUiWorkflow } from './workflow-validation';
import { CharacterPromptPreparationService } from './character-prompt-preparation';
import { executeStructuredTextTask } from './screenplay-review-runtime';
import { smokeShippedDshWeb } from './dsh-web-smoke';
import { LocalWebService } from './local-web-service';
import { reviewScreenplay } from './screenplay-editorial-review';
import { registerWebAccessIpc } from './web-access-ipc';
import { registerScreenplayWorkspaceIpc } from './screenplay-workspace-ipc';
import { ScreenplayReviewStore } from './screenplay-review-store';
import { app, BrowserWindow, session } from 'electron';
import { desktopUserDataRoot } from './desktop-user-data-root';
import { existsSync } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  createArtifactListRequest,
  createCreativeClassificationGetSnapshotRequest,
  createLibraryEvaluateDirectingRulesRequest,
  createLibraryGetDirectingKnowledgeCatalogRequest,
  createNarrativeAssertStoryFactRequest,
  createNarrativeCreatePropositionRequest,
  createNarrativeCreateStoryEntityRequest,
  createNarrativeGetAudienceDisclosureRequest,
  createNarrativeGetCharacterKnowledgeRequest,
  createNarrativeGetOntologyRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeGetPlotPlanRequest,
  createNarrativeGetStructuredScriptRequest,
  createNarrativeGetDialogueFlowRequest,
  createNarrativeGetWorldStateRequest,
  createNarrativeInitializeRequest,
  createNarrativeRegisterTargetRealizationRequest,
  createNarrativeSetClassificationRequest,
  createNarrativeSetAudienceDisclosureStateRequest,
  createNarrativeSetCharacterEpistemicStateRequest,
  createNarrativeAnalyzePlotPlanRequest,
  createNarrativeAnalyzeStructuredScriptRequest,
  createNarrativeAssessScriptReleaseImpactRequest,
  createNarrativePublishScriptReleaseRequest,
  createNarrativePublishPlotPlanRequest,
  createNarrativeSaveStructuredScriptRequest,
  createProjectCreateRequest,
  createProjectBindDirectingKnowledgeRequest,
  createProjectGetDirectingKnowledgeBindingRequest,
  createProjectRollbackDirectingKnowledgeRequest,
  createProductionGetVisualClassificationRequest,
  createProductionSetVisualClassificationRequest,
  createProductionGetVisualBibleRequest,
  createProductionPublishVisualBibleRequest,
  createProductionSaveVisualBibleRequest,
  createProductionCreateCoveragePlanRequest,
  createProductionCreateDirectingProfileRequest,
  createProductionCreateSceneDramaticAnalysisRequest,
  createProductionCreateStagingPlanRequest,
  createProductionGetDirectingWorkspaceRequest,
  createProductionCreateShotPlanRequest,
  createProductionCreateShotSequenceRequest,
  createProductionReorderShotSequenceRequest,
  createProductionGetShotWorkspaceRequest,
  createProductionCreateStoryboardDraftRequest,
  createProductionSaveStoryboardDraftRequest,
  createProductionSubmitStoryboardDraftRequest,
  createAiProviderGetTextModelSettingsRequest,
  createProductionGetStoryboardWorkspaceRequest,
  createProductionEvaluateStoryboardContinuityRequest,
  createProductionCreateAnimaticTimelineRequest,
  createProductionPublishStoryboardReleaseRequest,
  createProductionGetStoryboardReleaseWorkspaceRequest,
  createProjectPublishDeliveryBriefRequest,
  createProjectListRequest,
  createProjectOpenRequest,
  createSystemHealthRequest,
  aiProviderGetTextModelSettingsResponseSchema,
  projectCreateResponseSchema,
  projectListResponseSchema,
  projectOpenResponseSchema,
  systemHealthResponseSchema,
  creativeClassificationGetSnapshotResponseSchema,
  libraryEvaluateDirectingRulesResponseSchema,
  libraryGetDirectingKnowledgeCatalogResponseSchema,
  narrativeGetOntologyResponseSchema,
  narrativeGetOverviewResponseSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativeGetDialogueFlowResponseSchema,
  narrativeAssertStoryFactResponseSchema,
  narrativeCreatePropositionResponseSchema,
  narrativeCreateStoryEntityResponseSchema,
  narrativeGetAudienceDisclosureResponseSchema,
  narrativeGetCharacterKnowledgeResponseSchema,
  narrativeGetWorldStateResponseSchema,
  narrativeInitializeResponseSchema,
  narrativeSetAudienceDisclosureStateResponseSchema,
  narrativeSetCharacterEpistemicStateResponseSchema,
  narrativeAnalyzePlotPlanResponseSchema,
  narrativeAnalyzeStructuredScriptResponseSchema,
  narrativeAssessScriptReleaseImpactResponseSchema,
  narrativePublishScriptReleaseResponseSchema,
  narrativePublishPlotPlanResponseSchema,
  narrativeSaveStructuredScriptResponseSchema,
  narrativeRegisterTargetRealizationResponseSchema,
  narrativeSetClassificationResponseSchema,
  projectPublishDeliveryBriefResponseSchema,
  projectBindDirectingKnowledgeResponseSchema,
  projectGetDirectingKnowledgeBindingResponseSchema,
  projectRollbackDirectingKnowledgeResponseSchema,
  productionGetVisualClassificationResponseSchema,
  productionSetVisualClassificationResponseSchema,
  productionGetVisualBibleResponseSchema,
  productionPublishVisualBibleResponseSchema,
  productionSaveVisualBibleResponseSchema,
  productionCreateCoveragePlanResponseSchema,
  productionCreateDirectingProfileResponseSchema,
  productionCreateSceneDramaticAnalysisResponseSchema,
  productionCreateStagingPlanResponseSchema,
  productionGetDirectingWorkspaceResponseSchema,
  productionCreateShotPlanResponseSchema,
  productionCreateShotSequenceResponseSchema,
  productionReorderShotSequenceResponseSchema,
  productionGetShotWorkspaceResponseSchema,
  productionCreateStoryboardDraftResponseSchema,
  productionSaveStoryboardDraftResponseSchema,
  productionSubmitStoryboardDraftResponseSchema,
  productionGetStoryboardWorkspaceResponseSchema,
  productionEvaluateStoryboardContinuityResponseSchema,
  productionCreateAnimaticTimelineResponseSchema,
  productionPublishStoryboardReleaseResponseSchema,
  productionGetStoryboardReleaseWorkspaceResponseSchema,
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  type PlotPlanDraft,
  type StructuredScriptDraft,
  type StoryboardDraftContent,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import { createConsoleLogger } from '@narrativeos/diagnostics';
import { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import { randomUUID } from 'node:crypto';

import { registerDesktopIpc } from './ipc';
import { AiProviderService, loadAiProviderPresets } from './ai-provider-service';
import { ComfyApiProxyManager } from './comfy-api-proxy-manager';
import { ComfyUiConnector } from './comfyui-connector';
import { FileCredentialBroker } from './credential-broker';
import { createElectronSecretEncryption } from './electron-secret-encryption';
import { registerDshIpc } from './dsh-ipc';
import { startKernel, type KernelRuntime } from './kernel-runtime';
import { installSecurityPolicies } from './security';
import { NarrativeToolGateway } from './narrative-tool-gateway';
import { ComfyUiMediaGenerationExecutor } from './media-generation-executor';

const logger = createConsoleLogger('desktop-main');
let disposeIpc: (() => void) | undefined;
let disposeDshIpc: (() => void) | undefined;
let disposeScreenplayIpc: (() => void) | undefined;
let kernelRuntime: KernelRuntime | undefined;
let dshRuntime: DshRuntimeAdapter | undefined;
let localWebService: LocalWebService | undefined;
let disposeWebIpc: (() => void) | undefined;
let narrativeToolGateway: NarrativeToolGateway | undefined;
let comfyApiProxyManager: ComfyApiProxyManager | undefined;

app.setPath('userData', resolveUserDataRoot());
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  void app
    .whenReady()
    .then(async () => {
      installSecurityPolicies(logger, resolveRendererEntryUrl());
      const credentialBroker = new FileCredentialBroker(
        app.getPath('userData'),
        createElectronSecretEncryption(),
      );
      const dshResourceRoot = resolveDshResourceRoot();
      localWebService = new LocalWebService({
        resourceRoot: path.join(dshResourceRoot, '..', 'search'),
        stateRoot: path.join(app.getPath('userData'), 'web-access'),
        logger,
        resolveSystemProxy: (url) => session.defaultSession.resolveProxy(url),
      });
      await localWebService.start();
      disposeWebIpc = registerWebAccessIpc(localWebService, resolveRendererEntryUrl());
      const aiProviderService = new AiProviderService(
        credentialBroker,
        await loadAiProviderPresets(path.join(dshResourceRoot, 'model-catalog.json')),
      );
      comfyApiProxyManager = new ComfyApiProxyManager(
        path.join(app.getPath('userData'), 'comfy-api-proxy'),
        logger,
      );
      kernelRuntime = startKernel(logger, resolveWorkspaceRoot());
      const modelConfigurationProvider = {
        get: async () => {
          const requestId = randomUUID();
          const response = aiProviderGetTextModelSettingsResponseSchema.parse(
            await kernelRuntime?.client.request(
              createAiProviderGetTextModelSettingsRequest(requestId),
            ),
          );
          if (!response.ok) throw new Error('Production Kernel rejected model settings.');
          return response.result;
        },
      };
      const comfyUiConnector = new ComfyUiConnector();
      const mediaGenerationExecutor = new ComfyUiMediaGenerationExecutor({
        connector: comfyUiConnector,
        credentialBroker,
        kernelClient: kernelRuntime.client,
        logger,
        proxyManager: comfyApiProxyManager,
        temporaryRoot: path.join(app.getPath('userData'), 'media-generation-tmp'),
      });
      await mediaGenerationExecutor.recover().catch((error: unknown) => {
        logger.warn('desktop.media-generation-recovery-start-failed', {
          errorKind: error instanceof Error ? error.name : 'UnknownError',
        });
      });
      disposeIpc = registerDesktopIpc(kernelRuntime.client, logger, aiProviderService, {
        connector: comfyUiConnector,
        credentialBroker,
        jobExecutor: mediaGenerationExecutor,
        proxyManager: comfyApiProxyManager,
      });
      const screenplayReviews = new ScreenplayReviewStore(
        path.join(app.getPath('userData'), 'screenplay-reviews'),
        (error) =>
          logger.warn('screenplay.review-cache-unavailable', {
            errorKind: error instanceof Error ? error.name : 'UnknownError',
          }),
      );
      const characterPrompts = new CharacterPromptPreparationService({
        root: path.join(app.getPath('userData'), 'character-prompt-tasks'),
        kernel: kernelRuntime.client,
        generate: async (request, task) => {
          if (!dshRuntime) throw new Error('图片提示词模型服务尚未就绪。');
          const settings = await modelConfigurationProvider.get();
          if (
            JSON.stringify({
              revision: settings.revision,
              profile: settings.profiles.find((profile) => profile.id === task.selection.provider),
            }) !== task.modelConfigurationKey
          )
            throw new Error('模型配置已变化，请按当前配置重新准备提示词。');
          return executeStructuredTextTask(
            dshRuntime,
            {
              ...settings,
              selection: {
                providerId: task.selection.provider,
                modelId: task.selection.modelId,
                reasoningEffort: task.selection.reasoningEffort,
              },
            },
            { ...request, maxModelSteps: 2 },
            task.signal,
          );
        },
      });
      const internalCreation = new InternalCreationTaskService({
        root: path.join(app.getPath('userData'), 'internal-creation-tasks'),
        modelConfigurationKey: async (task) => {
          const settings = await modelConfigurationProvider.get();
          return JSON.stringify({
            revision: settings.revision,
            profile: settings.profiles.find((p) => p.id === task.selection.provider),
          });
        },
        generate: async (request, task, configurationKey) => {
          if (!dshRuntime) throw new Error('内部创作模型服务尚未就绪。');
          const settings = await modelConfigurationProvider.get();
          if (
            JSON.stringify({
              revision: settings.revision,
              profile: settings.profiles.find((p) => p.id === task.selection.provider),
            }) !== configurationKey
          )
            throw new Error('模型配置已变化，请重新准备创作任务。');
          return executeStructuredTextTask(
            dshRuntime,
            {
              ...settings,
              selection: {
                providerId: task.selection.provider,
                modelId: task.selection.modelId,
                reasoningEffort: task.selection.reasoningEffort,
              },
            },
            { ...request, maxModelSteps: 2 },
            task.signal,
          );
        },
      });
      narrativeToolGateway = new NarrativeToolGateway(
        kernelRuntime.client,
        logger,
        modelConfigurationProvider,
        {
          mediaGenerationExecutor,
          internalCharacterVisual: createProjectInternalCharacterVisualService(
            kernelRuntime.client,
            internalCreation,
          ),
          internalProductionDesign: createProjectInternalProductionDesignService(
            kernelRuntime.client,
            internalCreation,
          ),
          internalImagePrompt: createProjectImagePromptService(
            kernelRuntime.client,
            internalCreation,
            path.join(app.getPath('userData'), 'image-prompt-preparations'),
          ),
          internalDirector: createProjectInternalDirectorService(
            kernelRuntime.client,
            internalCreation,
          ),
          internalWriting: new ProjectInternalWritingService(
            kernelRuntime.client,
            internalCreation,
          ),
          prepareCharacterPrompt: async (task) => {
            const settings = await modelConfigurationProvider.get();
            return characterPrompts.prepare({
              ...task,
              modelConfigurationKey: JSON.stringify({
                revision: settings.revision,
                profile: settings.profiles.find(
                  (profile) => profile.id === task.selection.provider,
                ),
              }),
            });
          },
          validateWorkflow: (input) =>
            validateComfyUiWorkflow(kernelRuntime!.client, input, {
              connector: comfyUiConnector,
              credentialBroker,
              proxyManager: comfyApiProxyManager!,
            }),
          draftRoot: path.join(app.getPath('userData'), 'agent-drafts'),
          reviewScreenplay: async ({ context, request, episodeNumber, selection, signal }) => {
            if (!dshRuntime) throw new Error('剧本审读服务尚未就绪。');
            const settings = await modelConfigurationProvider.get();
            const reviewSettings = {
              ...settings,
              selection: {
                providerId: selection.provider,
                modelId: selection.modelId,
                reasoningEffort: selection.reasoningEffort,
              },
            };
            return screenplayReviews.getOrReview(
              context,
              episodeNumber,
              request,
              reviewSettings,
              () =>
                reviewScreenplay(dshRuntime!, reviewSettings, request, context, {
                  episodeNumber,
                  signal,
                }),
              signal,
            );
          },
        },
      );
      await narrativeToolGateway.start();
      dshRuntime = new DshRuntimeAdapter({
        webAccess: localWebService.binding,
        credentialResolver: credentialBroker,
        dataRoot: path.join(app.getPath('userData'), 'dsh', 'sessions'),
        modelConfigurationProvider,
        onAgentRuntimeFailure: ({ message, phase, runId }) =>
          logger.error('dsh.agent-runtime-failed', { message, phase, runId }),
        resourceRoot: dshResourceRoot,
        sourceRoot: resolveDshSourceRoot(),
        toolBindingProvider: narrativeToolGateway,
        workspaceRoot: resolveWorkspaceRoot(),
      });
      kernelRuntime.setAgentRuntimeHandler(
        (request) =>
          dshRuntime?.handleAgentRuntimeRequest(request) ??
          Promise.reject(new Error('DSH Runtime is unavailable.')),
      );
      disposeDshIpc = registerDshIpc(dshRuntime, kernelRuntime.client);
      disposeScreenplayIpc = registerScreenplayWorkspaceIpc(
        kernelRuntime.client,
        dshRuntime,
        () => modelConfigurationProvider.get(),
        resolveRendererEntryUrl(),
        screenplayReviews,
      );

      if (process.env.NARRATIVEOS_SMOKE_TEST === '1') {
        await runSmokeTest(kernelRuntime);
        shutdown();
        app.quit();
        return;
      }

      createWindow();
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createWindow();
        }
      });
    })
    .catch((error: unknown) => {
      if (process.env.NARRATIVEOS_SMOKE_TEST === '1')
        console.error('Packaged smoke failed:', error);
      logger.error('desktop.startup-failed');
      shutdown();
      app.exit(1);
    });

  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];

    if (window === undefined) {
      if (app.isReady() && process.env.NARRATIVEOS_SMOKE_TEST !== '1') {
        createWindow();
      }

      return;
    }

    if (window.isMinimized()) {
      window.restore();
    }

    window.show();
    window.focus();
  });

  app.on('before-quit', shutdown);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

function createWindow(): void {
  const window = new BrowserWindow({
    backgroundColor: '#0b0e14',
    height: 800,
    minHeight: 640,
    minWidth: 960,
    show: false,
    title: 'NarrativeOS',
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 13 },
        }
      : {}),
    webPreferences: {
      allowRunningInsecureContent: false,
      contextIsolation: true,
      devTools: !app.isPackaged,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      webSecurity: true,
    },
    width: 1280,
  });

  window.once('ready-to-show', () => window.show());

  const loadPromise = window.loadURL(resolveRendererEntryUrl());

  void loadPromise.catch(() => logger.error('desktop.renderer-load-failed'));
}

function resolveRendererEntryUrl(): string {
  return MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? MAIN_WINDOW_VITE_DEV_SERVER_URL
    : pathToFileURL(
        path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
      ).toString();
}

async function runSmokeTest(runtime: KernelRuntime): Promise<void> {
  if (!localWebService) throw new Error('Packaged search service missing.');
  await localWebService.ensureReady();
  if (!(await localWebService.getStatus()).sourceAvailable)
    throw new Error('Packaged SearXNG corresponding source missing.');
  if (process.env.NARRATIVEOS_SMOKE_LIVE_WEB === '1') {
    const connectivity = await localWebService.testConnection();
    if (!connectivity.search.ok || !connectivity.fetch.ok)
      throw new Error(JSON.stringify(connectivity));
    logger.info('smoke.web-ready', {
      search: connectivity.search.ok,
      fetch: connectivity.fetch.ok,
    });
    logger.info(
      'smoke.web-tools-ready',
      await smokeShippedDshWeb(resolveDshResourceRoot(), localWebService.binding),
    );
  }
  const response = systemHealthResponseSchema.parse(
    await runtime.client.request(createSystemHealthRequest(randomUUID())),
  );

  if (!response.ok) {
    throw new Error(response.error.code);
  }

  const projectResponse = projectCreateResponseSchema.parse(
    await runtime.client.request(
      createProjectCreateRequest(randomUUID(), {
        deliveryClassification: {
          aspectRatio: '16:9',
          contentFormTermId: 'nos.delivery.form.unspecified',
          language: 'zh-CN',
          primaryPlatform: 'undecided',
          privacy: 'local-only',
          quality: 'standard',
          rights: 'original',
          structure: { kind: 'single', targetDurationSeconds: 60 },
        },
        creationSource: 'blank',
        idempotencyKey: randomUUID(),
        name: 'Smoke Test Project',
      }),
    ),
  );

  if (!projectResponse.ok) {
    throw new Error(projectResponse.error.code);
  }

  const listResponse = projectListResponseSchema.parse(
    await runtime.client.request(createProjectListRequest(randomUUID())),
  );

  if (!listResponse.ok) {
    throw new Error(listResponse.error.code);
  }

  const openResponse = projectOpenResponseSchema.parse(
    await runtime.client.request(
      createProjectOpenRequest(randomUUID(), projectResponse.result.projectId),
    ),
  );

  if (!openResponse.ok) {
    throw new Error(openResponse.error.code);
  }

  const directingCatalogResponse = libraryGetDirectingKnowledgeCatalogResponseSchema.parse(
    await runtime.client.request(createLibraryGetDirectingKnowledgeCatalogRequest(randomUUID())),
  );
  if (
    !directingCatalogResponse.ok ||
    directingCatalogResponse.result.vocabularyRelease.concepts.length !== 16 ||
    directingCatalogResponse.result.rulePackReleases.length !== 2
  ) {
    throw new Error('Directing knowledge catalog smoke query failed.');
  }
  const directingBindingV1Response = projectBindDirectingKnowledgeResponseSchema.parse(
    await runtime.client.request(
      createProjectBindDirectingKnowledgeRequest(randomUUID(), {
        cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
        directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
        expectedCurrentBindingVersionId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke locks directing knowledge v1.',
      }),
    ),
  );
  if (!directingBindingV1Response.ok || directingBindingV1Response.result.version !== 1) {
    throw new Error('Directing knowledge initial binding smoke failed.');
  }
  const directingBindingV2Response = projectBindDirectingKnowledgeResponseSchema.parse(
    await runtime.client.request(
      createProjectBindDirectingKnowledgeRequest(randomUUID(), {
        cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
        directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
        expectedCurrentBindingVersionId: directingBindingV1Response.result.bindingVersionId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke upgrades directing knowledge to v2.',
      }),
    ),
  );
  if (!directingBindingV2Response.ok || directingBindingV2Response.result.version !== 2) {
    throw new Error('Directing knowledge rebind smoke failed.');
  }
  const directingEvaluationResponse = libraryEvaluateDirectingRulesResponseSchema.parse(
    await runtime.client.request(
      createLibraryEvaluateDirectingRulesRequest(randomUUID(), {
        bindingVersionId: directingBindingV2Response.result.bindingVersionId,
        facts: [
          { fieldId: 'scene.character_count', state: 'known', value: 2 },
          { fieldId: 'scene.has_dialogue', state: 'known', value: true },
          {
            fieldId: 'scene.spatial_axis_defined',
            reason: 'Packaged smoke preserves missing staging evidence.',
            state: 'unknown',
          },
          { fieldId: 'coverage.beat_coverage_complete', state: 'known', value: true },
          { fieldId: 'coverage.has_master', state: 'known', value: false },
          { fieldId: 'shot.duration_frames', state: 'known', value: 48 },
          { fieldId: 'shot.has_attention_target', state: 'known', value: false },
          { fieldId: 'shot.rights_status', state: 'known', value: 'cleared' },
          {
            fieldId: 'shot.technical_capability_satisfied',
            state: 'known',
            value: true,
          },
        ],
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (
    !directingEvaluationResponse.ok ||
    !directingEvaluationResponse.result.items.some(
      (item) => item.status === 'insufficient_evidence',
    )
  ) {
    throw new Error('Directing rule evaluation smoke failed.');
  }
  const directingRollbackResponse = projectRollbackDirectingKnowledgeResponseSchema.parse(
    await runtime.client.request(
      createProjectRollbackDirectingKnowledgeRequest(randomUUID(), {
        expectedCurrentBindingVersionId: directingBindingV2Response.result.bindingVersionId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke explicitly rolls back to v1.',
        targetBindingVersionId: directingBindingV1Response.result.bindingVersionId,
      }),
    ),
  );
  const directingBindingHistoryResponse = projectGetDirectingKnowledgeBindingResponseSchema.parse(
    await runtime.client.request(
      createProjectGetDirectingKnowledgeBindingRequest(randomUUID(), {
        bindingVersionId: null,
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (
    !directingRollbackResponse.ok ||
    !directingBindingHistoryResponse.ok ||
    directingRollbackResponse.result.version !== 3 ||
    directingRollbackResponse.result.directingRulePackReleaseId !==
      FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID ||
    directingBindingHistoryResponse.result.currentBindingVersionId !==
      directingRollbackResponse.result.bindingVersionId ||
    directingBindingHistoryResponse.result.items.length !== 3
  ) {
    throw new Error('Directing knowledge rollback or history smoke failed.');
  }

  const artifactSourcePath = path.join(readSmokeWorkspaceRoot(), 'smoke-artifact.txt');
  await writeFile(artifactSourcePath, 'NarrativeOS Artifact smoke test.\n', 'utf8');
  const artifactSourceStat = await stat(artifactSourcePath);
  const fileGrantId = randomUUID();
  const artifactResponse = await runtime.client.request(
    createInternalArtifactImportRequest(randomUUID(), {
      fileGrantId,
      grant: {
        byteSize: artifactSourceStat.size,
        displayName: 'smoke-artifact.txt',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        grantId: fileGrantId,
        modifiedAtMilliseconds: Math.trunc(artifactSourceStat.mtimeMs),
        sourcePath: artifactSourcePath,
      },
      idempotencyKey: randomUUID(),
      projectId: projectResponse.result.projectId,
    }),
  );

  if (!artifactResponse.ok || artifactResponse.operation !== 'artifact.import') {
    throw new Error('Artifact smoke import failed.');
  }

  const artifactListResponse = await runtime.client.request(
    createArtifactListRequest(randomUUID(), projectResponse.result.projectId),
  );

  if (!artifactListResponse.ok || artifactListResponse.operation !== 'artifact.list') {
    throw new Error('Artifact smoke list failed.');
  }

  const imageSourcePath = path.join(readSmokeWorkspaceRoot(), 'smoke-reference.png');
  await writeFile(
    imageSourcePath,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const imageSourceStat = await stat(imageSourcePath);
  const imageGrantId = randomUUID();
  const imageArtifactResponse = await runtime.client.request(
    createInternalArtifactImportRequest(randomUUID(), {
      fileGrantId: imageGrantId,
      grant: {
        byteSize: imageSourceStat.size,
        displayName: 'smoke-reference.png',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        grantId: imageGrantId,
        modifiedAtMilliseconds: Math.trunc(imageSourceStat.mtimeMs),
        sourcePath: imageSourcePath,
      },
      idempotencyKey: randomUUID(),
      projectId: projectResponse.result.projectId,
    }),
  );
  if (!imageArtifactResponse.ok || imageArtifactResponse.operation !== 'artifact.import') {
    throw new Error('Visual reference Artifact smoke import failed.');
  }

  const narrativeInitializeResponse = narrativeInitializeResponseSchema.parse(
    await runtime.client.request(
      createNarrativeInitializeRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        logline: 'A packaged smoke test validates the Narrative vertical slice.',
        mode: 'original',
        projectId: projectResponse.result.projectId,
        title: 'Smoke Narrative',
      }),
    ),
  );
  if (!narrativeInitializeResponse.ok) {
    throw new Error(narrativeInitializeResponse.error.code);
  }

  const ontologyResponse = narrativeGetOntologyResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetOntologyRequest(randomUUID(), projectResponse.result.projectId),
    ),
  );
  if (!ontologyResponse.ok || ontologyResponse.result.state !== 'ready') {
    throw new Error('Narrative Ontology smoke query failed.');
  }

  const graphContext = narrativeInitializeResponse.result.currentStoryBaseline;
  const characterResponse = narrativeCreateStoryEntityResponseSchema.parse(
    await runtime.client.request(
      createNarrativeCreateStoryEntityRequest(randomUUID(), {
        aliases: [],
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        description: 'Packaged smoke test character.',
        displayName: 'Smoke Character',
        entityTypeId: 'nos.core.character',
        expectedStoryBaselineId: graphContext.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke test creates a Story Entity.',
      }),
    ),
  );
  if (!characterResponse.ok || characterResponse.result.changedEntity === null) {
    throw new Error('Story Entity smoke command failed.');
  }
  const locationResponse = narrativeCreateStoryEntityResponseSchema.parse(
    await runtime.client.request(
      createNarrativeCreateStoryEntityRequest(randomUUID(), {
        aliases: [],
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        description: 'Packaged smoke test location.',
        displayName: 'Smoke Location',
        entityTypeId: 'nos.core.location',
        expectedStoryBaselineId: characterResponse.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke test creates a Location.',
      }),
    ),
  );
  if (!locationResponse.ok || locationResponse.result.changedEntity === null) {
    throw new Error('Story Location smoke command failed.');
  }
  const assertionResponse = narrativeAssertStoryFactResponseSchema.parse(
    await runtime.client.request(
      createNarrativeAssertStoryFactRequest(randomUUID(), {
        assertion: {
          object: {
            kind: 'entity',
            storyEntityId: locationResponse.result.changedEntity.storyEntityId,
          },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
        },
        assertionKind: 'author_decision',
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: 'Packaged smoke test evidence.' }],
        expectedStoryBaselineId: locationResponse.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        realityFrameId: graphContext.mainRealityFrameId,
        reason: 'Packaged smoke test confirms a temporal Story fact.',
        subject: {
          kind: 'entity',
          storyEntityId: characterResponse.result.changedEntity.storyEntityId,
        },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    ),
  );
  if (!assertionResponse.ok) {
    throw new Error('Story Assertion smoke command failed.');
  }
  const worldStateResponse = narrativeGetWorldStateResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetWorldStateRequest(randomUUID(), {
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        entityIds: [],
        projectId: projectResponse.result.projectId,
        realityFrameId: graphContext.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: assertionResponse.result.baseline.storyBaselineId,
        worldOrdinal: 0,
      }),
    ),
  );
  if (!worldStateResponse.ok || worldStateResponse.result.assertions.length !== 1) {
    throw new Error('Temporal world-state smoke query failed.');
  }

  const propositionResponse = narrativeCreatePropositionResponseSchema.parse(
    await runtime.client.request(
      createNarrativeCreatePropositionRequest(randomUUID(), {
        canonicalExpression: 'Smoke Character is at Smoke Location',
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        claim: {
          object: {
            kind: 'entity',
            storyEntityId: locationResponse.result.changedEntity.storyEntityId,
          },
          predicateDefinitionId: 'nos.rel.located_at',
          predicateKind: 'relation',
          subject: {
            kind: 'entity',
            storyEntityId: characterResponse.result.changedEntity.storyEntityId,
          },
        },
        evidence: [{ kind: 'author_decision', note: 'Packaged cognition smoke evidence.' }],
        expectedStoryBaselineId: assertionResponse.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke test creates a Proposition without changing World Truth.',
      }),
    ),
  );
  if (!propositionResponse.ok || propositionResponse.result.changedProposition === null) {
    throw new Error('Proposition smoke command failed.');
  }
  const propositionId = propositionResponse.result.changedProposition.propositionId;
  const epistemicResponse = narrativeSetCharacterEpistemicStateResponseSchema.parse(
    await runtime.client.request(
      createNarrativeSetCharacterEpistemicStateRequest(randomUUID(), {
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        cause: { kind: 'author_decision', note: 'Packaged smoke cognition design.' },
        confidence: 0.7,
        evidence: [{ kind: 'author_decision', note: 'Packaged epistemic smoke evidence.' }],
        expectedStoryBaselineId: propositionResponse.result.baseline.storyBaselineId,
        holderCharacterId: characterResponse.result.changedEntity.storyEntityId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        propositionId,
        realityFrameId: graphContext.mainRealityFrameId,
        reason: 'Packaged smoke test confirms a character stance.',
        stance: 'misinformed',
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    ),
  );
  if (!epistemicResponse.ok) throw new Error('Character epistemic smoke command failed.');
  const disclosureResponse = narrativeSetAudienceDisclosureStateResponseSchema.parse(
    await runtime.client.request(
      createNarrativeSetAudienceDisclosureStateRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        disclosureState: 'hidden',
        discourseRange: { endOrdinal: null, startOrdinal: 0 },
        evidence: [{ kind: 'author_decision', note: 'Packaged disclosure smoke evidence.' }],
        expectedStoryBaselineId: epistemicResponse.result.baseline.storyBaselineId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        propositionId,
        realityFrameId: graphContext.mainRealityFrameId,
        reason: 'Packaged smoke test confirms audience disclosure independently.',
        source: { kind: 'author_decision', note: 'Packaged smoke disclosure design.' },
        supersedesDisclosureStateId: null,
      }),
    ),
  );
  if (!disclosureResponse.ok) throw new Error('Audience disclosure smoke command failed.');
  const knowledgeResponse = narrativeGetCharacterKnowledgeResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetCharacterKnowledgeRequest(randomUUID(), {
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        characterIds: [characterResponse.result.changedEntity.storyEntityId],
        projectId: projectResponse.result.projectId,
        propositionIds: [propositionId],
        realityFrameId: graphContext.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: disclosureResponse.result.baseline.storyBaselineId,
        worldOrdinal: 0,
      }),
    ),
  );
  const disclosureQueryResponse = narrativeGetAudienceDisclosureResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetAudienceDisclosureRequest(randomUUID(), {
        audienceScope: 'general',
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        discourseOrdinal: 0,
        projectId: projectResponse.result.projectId,
        propositionIds: [propositionId],
        realityFrameId: graphContext.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: disclosureResponse.result.baseline.storyBaselineId,
      }),
    ),
  );
  if (
    !knowledgeResponse.ok ||
    !disclosureQueryResponse.ok ||
    knowledgeResponse.result.states[0]?.stance !== 'misinformed' ||
    disclosureQueryResponse.result.states[0]?.disclosureState !== 'hidden'
  ) {
    throw new Error('Independent cognition smoke query failed.');
  }

  const plotPlanResponse = narrativePublishPlotPlanResponseSchema.parse(
    await runtime.client.request(
      createNarrativePublishPlotPlanRequest(randomUUID(), {
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        expectedCurrentPlotPlanVersionId: null,
        idempotencyKey: randomUUID(),
        plan: createSmokePlotPlan(
          characterResponse.result.changedEntity.storyEntityId,
          locationResponse.result.changedEntity.storyEntityId,
          propositionId,
        ),
        projectId: projectResponse.result.projectId,
        realityFrameId: graphContext.mainRealityFrameId,
        reason: 'Packaged smoke test publishes a typed Plot Plan.',
        storyBaselineId: disclosureResponse.result.baseline.storyBaselineId,
      }),
    ),
  );
  if (!plotPlanResponse.ok) throw new Error('Plot Plan smoke publish failed.');
  const plotPlanQueryResponse = narrativeGetPlotPlanResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetPlotPlanRequest(randomUUID(), projectResponse.result.projectId),
    ),
  );
  const plotAnalysisResponse = narrativeAnalyzePlotPlanResponseSchema.parse(
    await runtime.client.request(
      createNarrativeAnalyzePlotPlanRequest(randomUUID(), {
        discourseOrdinal: 75,
        plotPlanVersionId: plotPlanResponse.result.plotPlanVersionId,
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (
    !plotPlanQueryResponse.ok ||
    !plotAnalysisResponse.ok ||
    plotPlanQueryResponse.result.currentVersion?.plotPlanVersionId !==
      plotPlanResponse.result.plotPlanVersionId ||
    plotAnalysisResponse.result.obligations[0]?.dueStatus !== 'due'
  ) {
    throw new Error('Plot Plan smoke query or analysis failed.');
  }

  const realizationResponse = narrativeRegisterTargetRealizationResponseSchema.parse(
    await runtime.client.request(
      createNarrativeRegisterTargetRealizationRequest(randomUUID(), {
        artifactId: artifactResponse.result.artifactId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        realizationType: 'screenplay',
        title: 'Smoke Screenplay v1',
      }),
    ),
  );
  if (!realizationResponse.ok) {
    throw new Error(realizationResponse.error.code);
  }

  const screenplayRealization = realizationResponse.result.realizations.find(
    (realization) => realization.artifact.artifactId === artifactResponse.result.artifactId,
  );
  if (screenplayRealization === undefined) {
    throw new Error('Structured Script smoke realization was not registered.');
  }
  const sceneContract = plotPlanResponse.result.sceneContracts[0];
  const beatContract = plotPlanResponse.result.beatContracts[0];
  if (sceneContract === undefined || beatContract === undefined) {
    throw new Error('Structured Script smoke requires a Plot Plan scene and beat.');
  }
  const structuredScriptResponse = narrativeSaveStructuredScriptResponseSchema.parse(
    await runtime.client.request(
      createNarrativeSaveStructuredScriptRequest(randomUUID(), {
        branchId: graphContext.mainBranchId,
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        expectedCurrentStructuredScriptVersionId: null,
        idempotencyKey: randomUUID(),
        narrativeRealizationId: screenplayRealization.narrativeRealizationId,
        plotPlanVersionId: plotPlanResponse.result.plotPlanVersionId,
        projectId: projectResponse.result.projectId,
        realityFrameId: graphContext.mainRealityFrameId,
        reason: 'Packaged smoke test saves a typed Structured Script.',
        script: createSmokeStructuredScript(
          sceneContract.sceneContractId,
          beatContract.beatContractId,
          characterResponse.result.changedEntity.storyEntityId,
          propositionId,
        ),
        storyBaselineId: disclosureResponse.result.baseline.storyBaselineId,
      }),
    ),
  );
  if (!structuredScriptResponse.ok) {
    throw new Error(structuredScriptResponse.error.code);
  }
  const structuredScriptQueryResponse = narrativeGetStructuredScriptResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetStructuredScriptRequest(randomUUID(), {
        narrativeRealizationId: screenplayRealization.narrativeRealizationId,
        projectId: projectResponse.result.projectId,
        structuredScriptVersionId: null,
      }),
    ),
  );
  const structuredScriptAnalysisResponse = narrativeAnalyzeStructuredScriptResponseSchema.parse(
    await runtime.client.request(
      createNarrativeAnalyzeStructuredScriptRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        structuredScriptVersionId: structuredScriptResponse.result.structuredScriptVersionId,
      }),
    ),
  );
  if (
    !structuredScriptQueryResponse.ok ||
    !structuredScriptAnalysisResponse.ok ||
    structuredScriptQueryResponse.result.items[0]?.structuredScriptVersionId !==
      structuredScriptResponse.result.structuredScriptVersionId ||
    structuredScriptAnalysisResponse.result.diagnostics.length !== 0
  ) {
    throw new Error('Structured Script smoke query or analysis failed.');
  }

  const narrativeOverviewResponse = narrativeGetOverviewResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetOverviewRequest(randomUUID(), projectResponse.result.projectId),
    ),
  );
  if (!narrativeOverviewResponse.ok || narrativeOverviewResponse.result === null) {
    throw new Error('Narrative smoke overview failed.');
  }

  const classificationResponse = narrativeSetClassificationResponseSchema.parse(
    await runtime.client.request(
      createNarrativeSetClassificationRequest(randomUUID(), {
        canonScopeId: narrativeInitializeResponse.result.targetCanon.canonScopeId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke test confirms the target narrative classification path.',
        selection: {
          primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
          secondaryGenreTermIds: [],
          settingTermIds: ['nos.narrative.setting.urban'],
          storyEraTermId: 'nos.narrative.era.contemporary',
          toneTermIds: ['nos.narrative.tone.fast_paced'],
          worldModeTermId: 'nos.narrative.world.real_world',
        },
        vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
      }),
    ),
  );
  if (!classificationResponse.ok) {
    throw new Error(classificationResponse.error.code);
  }

  const classificationSnapshotResponse = creativeClassificationGetSnapshotResponseSchema.parse(
    await runtime.client.request(
      createCreativeClassificationGetSnapshotRequest(
        randomUUID(),
        projectResponse.result.projectId,
      ),
    ),
  );
  if (!classificationSnapshotResponse.ok) {
    throw new Error(classificationSnapshotResponse.error.code);
  }

  const targetClassification = classificationSnapshotResponse.result.narrative.scopes.find(
    (scope) => scope.canonScope.kind === 'target',
  )?.currentClassification;
  if (
    targetClassification?.narrativeClassificationVersionId !==
    classificationResponse.result.narrativeClassificationVersionId
  ) {
    throw new Error('Creative classification smoke snapshot failed.');
  }

  const deliveryBriefV1Response = projectPublishDeliveryBriefResponseSchema.parse(
    await runtime.client.request(
      createProjectPublishDeliveryBriefRequest(randomUUID(), {
        budget: {
          cloudExecutionRequiresApproval: true,
          currency: 'CNY',
          maximumCostMinorUnits: 50_000,
        },
        changeSummary: 'Packaged smoke locks the first Delivery Brief.',
        compatibilityDeclaration: 'First Delivery Brief has no predecessor.',
        deliverySpecification: {
          audioCodec: 'aac',
          audioSampleRateHz: 48_000,
          channelLayout: 'stereo',
          colorSpace: 'rec709',
          container: 'mp4',
          frameRate: { denominator: 1_001, numerator: 24_000 },
          heightPixels: 1_080,
          videoCodec: 'h264',
          widthPixels: 1_920,
        },
        expectedCurrentDeliveryBriefReleaseId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (!deliveryBriefV1Response.ok) {
    throw new Error(deliveryBriefV1Response.error.code);
  }

  const scriptReleaseResponse = narrativePublishScriptReleaseResponseSchema.parse(
    await runtime.client.request(
      createNarrativePublishScriptReleaseRequest(randomUUID(), {
        changeSummary: 'Packaged smoke locks the typed Structured Script.',
        compatibilityDeclaration: 'Story, Plot and delivery constraints are current.',
        deliveryBriefReleaseId: deliveryBriefV1Response.result.deliveryBriefReleaseId,
        expectedCurrentScriptReleaseId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke hands the Script Release to visual development.',
        structuredScriptVersionId: structuredScriptResponse.result.structuredScriptVersionId,
      }),
    ),
  );
  if (!scriptReleaseResponse.ok || scriptReleaseResponse.result.dependencies.length !== 6) {
    throw new Error('Script Release smoke publish failed.');
  }
  const dialogueFlowResponse = narrativeGetDialogueFlowResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetDialogueFlowRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptReleaseId: scriptReleaseResponse.result.scriptReleaseId,
        scriptSceneId: null,
      }),
    ),
  );
  if (
    !dialogueFlowResponse.ok ||
    scriptReleaseResponse.result.schemaVersion !== 2 ||
    scriptReleaseResponse.result.dialogueFlowLock?.contentHash !==
      dialogueFlowResponse.result.contentHash ||
    dialogueFlowResponse.result.scenes[0]?.dialogueInteractions.length !== 1 ||
    dialogueFlowResponse.result.scenes[0]?.performanceBeats.length !== 1 ||
    dialogueFlowResponse.result.scenes[0]?.continuationChains[0]?.length !== 2
  ) {
    throw new Error('Dialogue Flow packaged smoke failed.');
  }

  const visualClassificationResponse = productionSetVisualClassificationResponseSchema.parse(
    await runtime.client.request(
      createProductionSetVisualClassificationRequest(randomUUID(), {
        deliveryBriefReleaseId: deliveryBriefV1Response.result.deliveryBriefReleaseId,
        expectedCurrentVersionId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke explicitly confirms the visual development direction.',
        scriptReleaseId: scriptReleaseResponse.result.scriptReleaseId,
        selection: {
          motionStyleTermIds: ['nos.visual.motion.limited_animation'],
          paletteMoodTermIds: ['nos.visual.palette.muted'],
          realismLevelTermId: 'nos.visual.realism.stylized',
          renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
          styleFamilyTermIds: ['nos.visual.style.graphic_novel'],
          visualMediumTermId: 'nos.visual.medium.two_d_animation',
        },
        vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
      }),
    ),
  );
  if (!visualClassificationResponse.ok || visualClassificationResponse.result.version !== 1) {
    throw new Error('Visual Classification smoke command failed.');
  }
  const visualClassificationQueryResponse = productionGetVisualClassificationResponseSchema.parse(
    await runtime.client.request(
      createProductionGetVisualClassificationRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        visualClassificationVersionId: null,
      }),
    ),
  );
  const visualSnapshotResponse = creativeClassificationGetSnapshotResponseSchema.parse(
    await runtime.client.request(
      createCreativeClassificationGetSnapshotRequest(
        randomUUID(),
        projectResponse.result.projectId,
      ),
    ),
  );
  if (
    !visualClassificationQueryResponse.ok ||
    !visualSnapshotResponse.ok ||
    visualClassificationResponse.result.dependencies.length !== 2 ||
    visualClassificationQueryResponse.result.currentVersionId !==
      visualClassificationResponse.result.visualClassificationVersionId ||
    visualSnapshotResponse.result.visual.state !== 'ready' ||
    visualSnapshotResponse.result.visual.currentClassification.visualClassificationVersionId !==
      visualClassificationResponse.result.visualClassificationVersionId
  ) {
    throw new Error('Visual Classification smoke query or snapshot failed.');
  }

  const releasedScene = structuredScriptResponse.result.scenes[0];
  if (releasedScene === undefined) {
    throw new Error('Visual Bible smoke requires a released Script Scene.');
  }
  const visualBibleId = randomUUID();
  const styleBibleId = randomUUID();
  const characterLookId = randomUUID();
  const locationLookId = randomUUID();
  const continuityGroupId = randomUUID();
  const lookBindingId = randomUUID();
  const visualBibleResponse = productionSaveVisualBibleResponseSchema.parse(
    await runtime.client.request(
      createProductionSaveVisualBibleRequest(randomUUID(), {
        draft: {
          continuityGroups: [
            {
              allowDocumentedOverride: false,
              baselineVisualLookId: characterLookId,
              changeReason: 'Packaged smoke keeps the Character Look continuous in the Scene.',
              continuityGroupId,
              dimensions: ['hair', 'wardrobe'],
              expectedCurrentVersionId: null,
              label: 'Smoke Character continuity',
              sceneRefs: [
                { scriptSceneId: releasedScene.scriptSceneId, version: releasedScene.version },
              ],
              storyEntityId: characterResponse.result.changedEntity.storyEntityId,
              subjectKind: 'character',
              worldRange: { endOrdinal: 20, startOrdinal: 0 },
            },
          ],
          expectedCurrentVersionId: null,
          lookBindings: [
            {
              continuityGroupId,
              expectedCurrentVersionId: null,
              lookBindingId,
              overrideReason: null,
              sceneRef: {
                scriptSceneId: releasedScene.scriptSceneId,
                version: releasedScene.version,
              },
              storyEntityId: characterResponse.result.changedEntity.storyEntityId,
              subjectKind: 'character',
              visualLookId: characterLookId,
              worldRange: { endOrdinal: 20, startOrdinal: 0 },
            },
          ],
          looks: [
            {
              accessories: ['weathered brass compass'],
              colorPalette: [{ hex: '#243447', name: 'Deep Sea', usage: 'coat' }],
              designIntent: 'A restrained seafarer with a clearly repeatable identity.',
              expectedCurrentVersionId: null,
              hair: 'Short windblown hair.',
              kind: 'character',
              label: 'Smoke Character base Look',
              makeup: 'Subtle fatigue and salt exposure.',
              materialNotes: ['weathered wool and leather'],
              negativeConstraints: ['no contemporary brand marks'],
              referenceArtifacts: [
                {
                  artifactId: imageArtifactResponse.result.artifactId,
                  rightsBasis: 'original',
                  role: 'identity',
                },
              ],
              silhouette: 'Long narrow coat with a readable shoulder line.',
              storyEntityId: characterResponse.result.changedEntity.storyEntityId,
              visualLookId: characterLookId,
              wardrobe: ['deep blue long coat'],
            },
            {
              architecture: 'Stone tower and weathered metal stair.',
              colorPalette: [{ hex: '#6A7780', name: 'Fog Grey', usage: 'walls and air' }],
              designIntent: 'An isolated, damp location with visible age.',
              expectedCurrentVersionId: null,
              kind: 'location',
              label: 'Smoke Location base Look',
              lighting: 'Low-key rotating beacon light.',
              materialNotes: ['wet stone', 'rusted iron'],
              negativeConstraints: ['no contemporary displays'],
              referenceArtifacts: [],
              setDressing: ['old chart', 'oil lamp'],
              silhouette: 'Tall cylindrical interior.',
              spatialLayout: 'Spiral stair around a clear central void.',
              storyEntityId: locationResponse.result.changedEntity.storyEntityId,
              visualLookId: locationLookId,
              weather: 'Dense fog and light rain.',
            },
          ],
          styleBible: {
            compositionPrinciples: ['Keep tension between subject and negative space.'],
            expectedCurrentVersionId: null,
            lightingPrinciples: ['Use low-key directional light.'],
            lineAndShapePrinciples: ['Use vertical lines to reinforce pressure.'],
            materialPrinciples: ['Preserve wet surface response.'],
            negativeConstraints: ['Avoid unmotivated high-saturation colors.'],
            palette: [{ hex: '#243447', name: 'Deep Sea', usage: 'global primary' }],
            visualStyleBibleId: styleBibleId,
          },
          visualBibleId,
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke saves a typed Visual Bible.',
        scriptReleaseId: scriptReleaseResponse.result.scriptReleaseId,
        visualClassificationVersionId:
          visualClassificationResponse.result.visualClassificationVersionId,
      }),
    ),
  );
  if (
    !visualBibleResponse.ok ||
    visualBibleResponse.result.looks.length !== 2 ||
    visualBibleResponse.result.lookBindings[0]?.sceneRef.scriptSceneId !==
      releasedScene.scriptSceneId ||
    visualBibleResponse.result.looks[0]?.referenceArtifacts[0]?.sha256 !==
      imageArtifactResponse.result.sha256
  ) {
    throw new Error('Visual Bible smoke save failed.');
  }
  const visualBibleReleaseResponse = productionPublishVisualBibleResponseSchema.parse(
    await runtime.client.request(
      createProductionPublishVisualBibleRequest(randomUUID(), {
        changeSummary: 'Packaged smoke approves the Visual Bible for production.',
        compatibilityDeclaration: 'The locked Script and Visual Classification are current.',
        expectedCurrentReleaseId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        visualBibleVersionId: visualBibleResponse.result.visualBibleVersionId,
      }),
    ),
  );
  const visualBibleQueryResponse = productionGetVisualBibleResponseSchema.parse(
    await runtime.client.request(
      createProductionGetVisualBibleRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        visualBibleReleaseId: null,
        visualBibleVersionId: null,
      }),
    ),
  );
  if (
    !visualBibleReleaseResponse.ok ||
    !visualBibleQueryResponse.ok ||
    visualBibleQueryResponse.result.currentReleaseId !==
      visualBibleReleaseResponse.result.visualBibleReleaseId ||
    visualBibleQueryResponse.result.versions[0]?.contentHash !==
      visualBibleResponse.result.contentHash ||
    visualBibleReleaseResponse.result.scriptReleaseId !==
      scriptReleaseResponse.result.scriptReleaseId
  ) {
    throw new Error('Visual Bible smoke release or query failed.');
  }

  const releasedBeat = structuredScriptResponse.result.scriptBeats.find(
    (item) => item.scriptSceneId === releasedScene.scriptSceneId,
  );
  const releasedAction = structuredScriptResponse.result.actionBlocks.find(
    (item) => item.scriptBeatId === releasedBeat?.scriptBeatId,
  );
  const releasedDialogue = structuredScriptResponse.result.dialogueLines.find(
    (item) => item.scriptBeatId === releasedBeat?.scriptBeatId,
  );
  const directingConcept = directingCatalogResponse.result.vocabularyRelease.concepts[0];
  if (
    releasedBeat === undefined ||
    releasedAction === undefined ||
    releasedDialogue === undefined ||
    directingConcept === undefined
  ) {
    throw new Error('Directing plan smoke requires released typed anchors.');
  }
  const directingUpstream = {
    cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
    deliveryBriefReleaseId: deliveryBriefV1Response.result.deliveryBriefReleaseId,
    directingKnowledgeBindingVersionId: directingRollbackResponse.result.bindingVersionId,
    directingRulePackReleaseId: directingRollbackResponse.result.directingRulePackReleaseId,
    scriptReleaseId: scriptReleaseResponse.result.scriptReleaseId,
    visualBibleReleaseId: visualBibleReleaseResponse.result.visualBibleReleaseId,
  };
  const directingProfileResponse = productionCreateDirectingProfileResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateDirectingProfileRequest(randomUUID(), {
        draft: {
          allowedTechniqueConceptIds: [directingConcept.conceptId],
          audienceRelationship: 'intimate',
          continuityStrategy: 'classical',
          directingProfileId: randomUUID(),
          expectedCurrentVersionId: null,
          forbiddenTechniqueConceptIds: [],
          narrativePov: 'single_character',
          performancePrinciples: ['Protect the performance turn in the released Beat.'],
          pointOfViewCharacterIds: [characterResponse.result.changedEntity.storyEntityId],
          rhythmStrategy: 'Hold before the evidence is confirmed, then accelerate.',
          soundPrinciples: ['Preserve room tone as spatial evidence.'],
          visualPrinciples: ['Keep the character and evidence readable in the same geography.'],
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke creates a locked Directing Profile.',
        upstream: directingUpstream,
      }),
    ),
  );
  if (!directingProfileResponse.ok || directingProfileResponse.result.dependencies.length !== 6) {
    throw new Error('Directing Profile smoke command failed.');
  }
  const dramaticAnalysisResponse = productionCreateSceneDramaticAnalysisResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateSceneDramaticAnalysisRequest(randomUUID(), {
        draft: {
          audienceInformation: [
            {
              intent: 'understand',
              note: 'The audience confirms the evidence with the character.',
              propositionId,
            },
          ],
          beatAnalyses: [
            {
              audienceIntent: 'anticipate',
              conflict: 'The evidence threatens the character’s old belief.',
              objective: 'Verify whether the evidence is genuine.',
              performanceActions: ['inspect', 'hesitate', 'accept'],
              scriptBeatId: releasedBeat.scriptBeatId,
              strategy: 'Test the evidence before admitting its meaning.',
              subtext: 'The character fears what verification will require.',
              turningPoint: 'Verification makes the old belief impossible to maintain.',
            },
          ],
          conflict: 'Truth conflicts with the safety of the old belief.',
          directingProfileVersionId: directingProfileResponse.result.directingProfileVersionId,
          exitState: 'The character commits to acting on verified knowledge.',
          expectedCurrentVersionId: null,
          mustPreserve: ['The verification must precede the commitment.'],
          objective: 'Verify the location evidence.',
          pointOfViewCharacterIds: [characterResponse.result.changedEntity.storyEntityId],
          prohibitedEarlyDisclosurePropositionIds: [],
          requiredDialogueLineIds: [releasedDialogue.dialogueLineId],
          sceneDramaticAnalysisId: randomUUID(),
          sceneRef: {
            scriptSceneId: releasedScene.scriptSceneId,
            version: releasedScene.version,
          },
          valueShift: { from: 'protected doubt', to: 'costly certainty' },
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke analyzes the released Scene.',
      }),
    ),
  );
  if (!dramaticAnalysisResponse.ok) {
    throw new Error('Scene Dramatic Analysis smoke command failed.');
  }
  const entryAnchorId = randomUUID();
  const evidenceAnchorId = randomUUID();
  const stagingResponse = productionCreateStagingPlanResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateStagingPlanRequest(randomUUID(), {
        draft: {
          expectedCurrentVersionId: null,
          movements: [
            {
              description: 'The character crosses from the entry to inspect the evidence.',
              fromAnchorId: entryAnchorId,
              interactionEntityId: null,
              movementId: randomUUID(),
              order: 0,
              scriptActionBlockId: releasedAction.scriptActionBlockId,
              scriptBeatId: releasedBeat.scriptBeatId,
              storyEntityId: characterResponse.result.changedEntity.storyEntityId,
              toAnchorId: evidenceAnchorId,
            },
          ],
          participants: [
            {
              entryAnchorId,
              exitAnchorId: evidenceAnchorId,
              finalFacing: 'camera_left',
              initialEyelineTargetEntityId: null,
              initialFacing: 'scene_front',
              storyEntityId: characterResponse.result.changedEntity.storyEntityId,
            },
          ],
          sceneDramaticAnalysisVersionId:
            dramaticAnalysisResponse.result.sceneDramaticAnalysisVersionId,
          spatialAnchors: [
            {
              anchorKind: 'entry',
              label: 'Evidence room entry',
              spatialAnchorId: entryAnchorId,
              storyEntityId: null,
            },
            {
              anchorKind: 'prop_position',
              label: 'Evidence table',
              spatialAnchorId: evidenceAnchorId,
              storyEntityId: null,
            },
          ],
          spatialAxis: 'The entry-to-evidence line defines the stable screen axis.',
          stagingPlanId: randomUUID(),
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke stages the analyzed Scene.',
        visualBibleReleaseId: visualBibleReleaseResponse.result.visualBibleReleaseId,
      }),
    ),
  );
  if (!stagingResponse.ok) {
    throw new Error('Staging Plan smoke command failed.');
  }
  const coverageResponse = productionCreateCoveragePlanResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateCoveragePlanRequest(randomUUID(), {
        draft: {
          coveragePlanId: randomUUID(),
          coverageUnits: [
            {
              alternativeStrategy: 'Use matched singles while preserving every anchor.',
              continuityProtections: ['action', 'axis', 'eyeline', 'screen_direction'],
              coverageType: 'master',
              coverageUnitId: randomUUID(),
              coveredActionBlockIds: [releasedAction.scriptActionBlockId],
              coveredDialogueLineIds: [releasedDialogue.dialogueLineId],
              coveredScriptBeatIds: [releasedBeat.scriptBeatId],
              performanceActions: ['inspection turn', 'acceptance reaction'],
              purpose: 'Protect the full dramatic and editorial obligation.',
              required: true,
            },
          ],
          editorialRiskNotes: ['Losing the reaction breaks the value shift.'],
          expectedCurrentVersionId: null,
          sceneDramaticAnalysisVersionId:
            dramaticAnalysisResponse.result.sceneDramaticAnalysisVersionId,
          stagingPlanVersionId: stagingResponse.result.stagingPlanVersionId,
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke protects all required Scene anchors.',
      }),
    ),
  );
  const directingWorkspaceResponse = productionGetDirectingWorkspaceResponseSchema.parse(
    await runtime.client.request(
      createProductionGetDirectingWorkspaceRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (
    !coverageResponse.ok ||
    !directingWorkspaceResponse.ok ||
    directingWorkspaceResponse.result.state !== 'ready' ||
    directingWorkspaceResponse.result.scenes[0]?.coveragePlan?.coveragePlanVersionId !==
      coverageResponse.result.coveragePlanVersionId
  ) {
    throw new Error('Directing plan chain smoke query failed.');
  }

  const coverageUnit = coverageResponse.result.coverageUnits[0];
  const shotCharacter = characterResponse.result.changedEntity;
  if (shotCharacter === null) {
    throw new Error('Shot smoke requires the released Character identity.');
  }
  const characterLook = visualBibleResponse.result.looks.find(
    (look) => look.storyEntityId === shotCharacter.storyEntityId,
  );
  const characterLookBinding = visualBibleResponse.result.lookBindings.find(
    (binding) =>
      binding.storyEntityId === shotCharacter.storyEntityId &&
      binding.sceneRef.scriptSceneId === releasedScene.scriptSceneId,
  );
  if (
    coverageUnit === undefined ||
    characterLook === undefined ||
    characterLookBinding === undefined
  ) {
    throw new Error('Shot smoke requires Coverage and released Character Look bindings.');
  }
  const shotUpstream = {
    ...directingUpstream,
    coveragePlanVersionId: coverageResponse.result.coveragePlanVersionId,
    directingProfileVersionId: directingProfileResponse.result.directingProfileVersionId,
    sceneDramaticAnalysisVersionId: dramaticAnalysisResponse.result.sceneDramaticAnalysisVersionId,
    stagingPlanVersionId: stagingResponse.result.stagingPlanVersionId,
  };
  const createShotDraft = (shotId: string, purpose: string) => ({
    alternativeCoverageBoundary:
      'The scale may widen, but story, performance, geography and visual identity cannot change.',
    anchors: {
      coverageUnitIds: [coverageUnit.coverageUnitId],
      scriptActionBlockIds: [releasedAction.scriptActionBlockId],
      scriptBeatIds: [releasedBeat.scriptBeatId],
      scriptDialogueLineIds: [releasedDialogue.dialogueLineId],
    },
    attentionTargets: [
      {
        targetId: shotCharacter.storyEntityId,
        targetKind: 'story_entity' as const,
      },
    ],
    baseSequenceVersionId: null,
    camera: {
      angleConceptId: null,
      axisStrategy: 'preserve' as const,
      cameraHeight: 'eye_level' as const,
      compositionConceptIds: [],
      depthOfFieldIntent: 'Keep the character and evidence readable.',
      focusTarget: {
        targetId: shotCharacter.storyEntityId,
        targetKind: 'story_entity' as const,
      },
      lensIntent: 'Preserve natural perspective and spatial relationships.',
      movementConceptIds: [],
      scaleConceptId: directingConcept.conceptId,
      screenDirection: 'left_to_right' as const,
    },
    capabilityRequirement: {
      cancellation: 'required' as const,
      controlCapabilities: ['character_reference' as const, 'layout' as const],
      heightPixels: deliveryBriefV1Response.result.deliverySpecification.heightPixels,
      maximumReferenceCount: 4,
      privacy: 'local_only' as const,
      targetMedia: 'video' as const,
      widthPixels: deliveryBriefV1Response.result.deliverySpecification.widthPixels,
    },
    continuityIntents: [
      {
        dimension: 'action' as const,
        entryState: 'The character begins inspecting the evidence.',
        exitState: 'The character accepts the verified result.',
        note: 'The complete performance action must remain editable.',
        transition: 'must_change' as const,
      },
    ],
    directorRationale: 'Protect the verification and reaction as a producible contract.',
    emotionalTarget: 'Move from guarded doubt to costly certainty.',
    editorial: {
      cutInMotivation: 'Cut as the evidence is touched.',
      cutOutMotivation: 'Cut after the verification reaction completes.',
      rhythmRole: 'emphasis' as const,
      transitionIn: 'cut' as const,
      transitionOut: 'cut' as const,
    },
    expectedCurrentVersionId: null,
    eyelines: [
      {
        fromStoryEntityId: shotCharacter.storyEntityId,
        targetSpatialAnchorId: evidenceAnchorId,
        targetStoryEntityId: null,
      },
    ],
    fallbackPolicy: {
      allowedDegradations: ['candidate_count' as const, 'resolution' as const],
      neverChangeDimensions: ['story' as const, 'blocking' as const, 'look' as const],
      note: 'Never degrade story, blocking or released identity.',
    },
    lockSet: {
      lockedDimensions: ['story' as const, 'blocking' as const, 'look' as const],
      lockedReferenceIds: [
        characterLook.visualLookVersionId,
        characterLookBinding.lookBindingVersionId,
      ],
    },
    mustCommunicatePropositionIds: [propositionId],
    performanceActions: ['inspect', 'hesitate', 'accept'],
    purpose,
    reviewState: 'approved' as const,
    scriptSceneRef: { scriptSceneId: releasedScene.scriptSceneId, version: releasedScene.version },
    shotId,
    sound: {
      ambienceIntent: 'Preserve room tone and evidence handling sounds.',
      audiblePerspective: 'subjective' as const,
      dialogueLineIds: [releasedDialogue.dialogueLineId],
      postLapFrames: 0,
      preLapFrames: 0,
      silenceRequired: false,
      soundIntents: ['Lower ambience briefly before the spoken verification.'],
    },
    spatialAnchorIds: [entryAnchorId, evidenceAnchorId],
    subjectBindings: [
      {
        lookBindingVersionId: characterLookBinding.lookBindingVersionId,
        role: 'primary' as const,
        storyEntityId: shotCharacter.storyEntityId,
        visualLookVersionId: characterLook.visualLookVersionId,
      },
    ],
    timing: {
      frameRate: deliveryBriefV1Response.result.deliverySpecification.frameRate,
      handleInFrames: 12,
      handleOutFrames: 12,
      maximumDurationFrames: 96,
      minimumDurationFrames: 48,
      targetDurationFrames: 72,
    },
    upstream: shotUpstream,
    variationPolicy: {
      allowedDimensions: ['camera' as const, 'composition' as const, 'lighting' as const],
      candidateCount: 4,
      explorationDirections: ['Explore camera expression while preserving all locked dimensions.'],
      forbiddenDimensions: ['story' as const, 'blocking' as const, 'look' as const],
    },
  });
  const shotAResponse = productionCreateShotPlanResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateShotPlanRequest(randomUUID(), {
        draft: createShotDraft(randomUUID(), 'Protect the evidence inspection.'),
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke creates Shot A.',
      }),
    ),
  );
  const shotBResponse = productionCreateShotPlanResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateShotPlanRequest(randomUUID(), {
        draft: createShotDraft(randomUUID(), 'Protect the acceptance reaction.'),
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke creates Shot B.',
      }),
    ),
  );
  if (!shotAResponse.ok || !shotBResponse.ok) {
    throw new Error('ShotPlan packaged smoke failed.');
  }
  const shotSequenceId = randomUUID();
  const shotSequenceResponse = productionCreateShotSequenceResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateShotSequenceRequest(randomUUID(), {
        draft: {
          expectedCurrentVersionId: null,
          items: [shotAResponse.result, shotBResponse.result].map((plan) => ({
            existingSequenceItemId: null,
            shotPlanVersionId: plan.shotPlanVersionId,
            targetDurationFrames: plan.timing.targetDurationFrames,
            transitionIn: 'cut',
            transitionOut: 'cut',
          })),
          scriptSceneRef: {
            scriptSceneId: releasedScene.scriptSceneId,
            version: releasedScene.version,
          },
          shotSequenceId,
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke creates ShotSequence v1.',
      }),
    ),
  );
  if (!shotSequenceResponse.ok) throw new Error('ShotSequence packaged smoke failed.');
  const reorderedShotSequenceResponse = productionReorderShotSequenceResponseSchema.parse(
    await runtime.client.request(
      createProductionReorderShotSequenceRequest(randomUUID(), {
        expectedCurrentVersionId: shotSequenceResponse.result.shotSequenceVersionId,
        idempotencyKey: randomUUID(),
        orderedSequenceItemIds: [...shotSequenceResponse.result.items]
          .reverse()
          .map((item) => item.sequenceItemId),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke reorders ShotSequence.',
        shotSequenceId,
      }),
    ),
  );
  const shotWorkspaceResponse = productionGetShotWorkspaceResponseSchema.parse(
    await runtime.client.request(
      createProductionGetShotWorkspaceRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (
    !reorderedShotSequenceResponse.ok ||
    !shotWorkspaceResponse.ok ||
    reorderedShotSequenceResponse.result.version !== 2 ||
    reorderedShotSequenceResponse.result.items[0]?.shotPlanVersionId !==
      shotBResponse.result.shotPlanVersionId ||
    shotWorkspaceResponse.result.planVersions.length !== 2 ||
    shotWorkspaceResponse.result.sequenceVersions.length !== 2
  ) {
    throw new Error('Shot Sequence reorder/history packaged smoke failed.');
  }

  const storyboardDraftResponse = productionCreateStoryboardDraftResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateStoryboardDraftRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke creates a recoverable manual Storyboard draft.',
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (!storyboardDraftResponse.ok) {
    throw new Error('Storyboard Draft packaged smoke failed.');
  }
  const storyboardContent = expandSmokeStoryboard(
    storyboardDraftResponse.result.currentCheckpoint.content,
    imageArtifactResponse.result.artifactId,
    imageArtifactResponse.result.sha256,
  );
  const savedStoryboardResponse = productionSaveStoryboardDraftResponseSchema.parse(
    await runtime.client.request(
      createProductionSaveStoryboardDraftRequest(randomUUID(), {
        content: storyboardContent,
        draftSessionId: storyboardDraftResponse.result.draftSessionId,
        expectedRevision: storyboardDraftResponse.result.draftRevision,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (!savedStoryboardResponse.ok || savedStoryboardResponse.result.draftRevision !== 1) {
    throw new Error('Storyboard checkpoint packaged smoke failed.');
  }

  runtime.stop();
  runtime = startKernel(logger, resolveWorkspaceRoot());
  kernelRuntime = runtime;
  const recoveredDialogueFlowResponse = narrativeGetDialogueFlowResponseSchema.parse(
    await runtime.client.request(
      createNarrativeGetDialogueFlowRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptReleaseId: scriptReleaseResponse.result.scriptReleaseId,
        scriptSceneId: null,
      }),
    ),
  );
  if (
    !recoveredDialogueFlowResponse.ok ||
    recoveredDialogueFlowResponse.result.contentHash !== dialogueFlowResponse.result.contentHash ||
    recoveredDialogueFlowResponse.result.scenes[0]?.orderedElements.length !== 5
  ) {
    throw new Error('Dialogue Flow restart recovery packaged smoke failed.');
  }
  const recoveredStoryboardResponse = productionGetStoryboardWorkspaceResponseSchema.parse(
    await runtime.client.request(
      createProductionGetStoryboardWorkspaceRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (
    !recoveredStoryboardResponse.ok ||
    recoveredStoryboardResponse.result.currentDraft?.draftSessionId !==
      storyboardDraftResponse.result.draftSessionId ||
    recoveredStoryboardResponse.result.currentDraft.draftRevision !== 1 ||
    recoveredStoryboardResponse.result.checkpoints.length !== 2
  ) {
    throw new Error('Storyboard restart recovery packaged smoke failed.');
  }
  const submittedStoryboardResponse = productionSubmitStoryboardDraftResponseSchema.parse(
    await runtime.client.request(
      createProductionSubmitStoryboardDraftRequest(randomUUID(), {
        draftSessionId: recoveredStoryboardResponse.result.currentDraft.draftSessionId,
        expectedRevision: recoveredStoryboardResponse.result.currentDraft.draftRevision,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke explicitly submits recovered Storyboard Panel and Timing data.',
      }),
    ),
  );
  const formalStoryboardResponse = productionGetStoryboardWorkspaceResponseSchema.parse(
    await runtime.client.request(
      createProductionGetStoryboardWorkspaceRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (
    !submittedStoryboardResponse.ok ||
    !formalStoryboardResponse.ok ||
    submittedStoryboardResponse.result.panelVersions.length !== 6 ||
    submittedStoryboardResponse.result.timingPlanVersion.version !== 1 ||
    formalStoryboardResponse.result.currentDraft !== null ||
    formalStoryboardResponse.result.currentTimingPlan?.timingPlanVersionId !==
      submittedStoryboardResponse.result.timingPlanVersion.timingPlanVersionId ||
    formalStoryboardResponse.result.panelVersions.length !== 6 ||
    formalStoryboardResponse.result.checkpoints.length !== 2
  ) {
    throw new Error('Storyboard explicit submit/history packaged smoke failed.');
  }

  const continuityResponse = productionEvaluateStoryboardContinuityResponseSchema.parse(
    await runtime.client.request(
      createProductionEvaluateStoryboardContinuityRequest(randomUUID(), {
        expectedCurrentReportVersionId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke evaluates exact formal Storyboard continuity.',
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (
    !continuityResponse.ok ||
    continuityResponse.result.overallResult !== 'pass' ||
    continuityResponse.result.continuityStates.length !== 4 ||
    continuityResponse.result.continuityEdges.length !== 1 ||
    continuityResponse.result.continuityObligations.length !== 1 ||
    continuityResponse.result.continuityEdges[0]?.cutFrame !== 72
  ) {
    throw new Error('Storyboard Continuity packaged smoke failed.');
  }
  const firstTimingOccurrence = submittedStoryboardResponse.result.timingPlanVersion.items[0];
  if (firstTimingOccurrence === undefined) {
    throw new Error('Storyboard Timing packaged smoke has no occurrence.');
  }
  const animaticResponse = productionCreateAnimaticTimelineResponseSchema.parse(
    await runtime.client.request(
      createProductionCreateAnimaticTimelineRequest(randomUUID(), {
        draft: {
          expectedCurrentVersionId: null,
          previewArtifact: null,
          scratchCues: [
            {
              cueId: randomUUID(),
              kind: 'dialogue',
              label: 'Packaged smoke scratch dialogue',
              recordEndFrameExclusive: firstTimingOccurrence.recordStartFrame + 24,
              recordStartFrame: firstTimingOccurrence.recordStartFrame,
              scriptDialogueLineId: releasedDialogue.dialogueLineId,
              sequenceItemId: firstTimingOccurrence.sequenceItemId,
              soundIntentOrdinal: null,
            },
          ],
          timingPlanVersionId:
            submittedStoryboardResponse.result.timingPlanVersion.timingPlanVersionId,
        },
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        reason: 'Packaged smoke creates a structured integer-frame Animatic.',
        scriptSceneId: releasedScene.scriptSceneId,
      }),
    ),
  );
  if (
    !animaticResponse.ok ||
    animaticResponse.result.panelClips.length !== 6 ||
    animaticResponse.result.occurrenceTransitions.length !== 2 ||
    animaticResponse.result.totalDurationFrames !== 144 ||
    animaticResponse.result.scratchCues.length !== 1
  ) {
    throw new Error('Storyboard Animatic packaged smoke failed.');
  }
  const storyboardReleaseResponse = productionPublishStoryboardReleaseResponseSchema.parse(
    await runtime.client.request(
      createProductionPublishStoryboardReleaseRequest(randomUUID(), {
        animaticTimelineVersionId: animaticResponse.result.animaticTimelineVersionId,
        changeSummary: 'Packaged smoke publishes formal manual Storyboard.',
        compatibilityDeclaration:
          'Exact Script, Visual, Directing, Shot, Panel, Timing, Continuity and Animatic versions are confirmed.',
        continuityReportVersionId: continuityResponse.result.continuityReportVersionId,
        expectedCurrentReleaseId: null,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (
    !storyboardReleaseResponse.ok ||
    storyboardReleaseResponse.result.releaseSequence !== 1 ||
    storyboardReleaseResponse.result.panelVersionIds.length !== 6 ||
    storyboardReleaseResponse.result.continuityStateSnapshotIds.length !== 4
  ) {
    throw new Error('StoryboardRelease packaged smoke failed.');
  }

  runtime.stop();
  runtime = startKernel(logger, resolveWorkspaceRoot());
  kernelRuntime = runtime;
  const recoveredReleaseResponse = productionGetStoryboardReleaseWorkspaceResponseSchema.parse(
    await runtime.client.request(
      createProductionGetStoryboardReleaseWorkspaceRequest(randomUUID(), {
        projectId: projectResponse.result.projectId,
        scriptSceneId: releasedScene.scriptSceneId,
        storyboardReleaseId: storyboardReleaseResponse.result.storyboardReleaseId,
      }),
    ),
  );
  if (
    !recoveredReleaseResponse.ok ||
    recoveredReleaseResponse.result.state !== 'released' ||
    recoveredReleaseResponse.result.currentReleaseId !==
      storyboardReleaseResponse.result.storyboardReleaseId ||
    recoveredReleaseResponse.result.releases.length !== 1 ||
    recoveredReleaseResponse.result.continuityReports.length !== 1 ||
    recoveredReleaseResponse.result.animaticTimelineVersions.length !== 1 ||
    recoveredReleaseResponse.result.releases[0]?.manifestHash !==
      storyboardReleaseResponse.result.manifestHash
  ) {
    throw new Error('StoryboardRelease restart recovery packaged smoke failed.');
  }

  const deliveryBriefV2Response = projectPublishDeliveryBriefResponseSchema.parse(
    await runtime.client.request(
      createProjectPublishDeliveryBriefRequest(randomUUID(), {
        budget: {
          cloudExecutionRequiresApproval: true,
          currency: 'CNY',
          maximumCostMinorUnits: 100_000,
        },
        changeSummary: 'Packaged smoke revises technical delivery constraints.',
        compatibilityDeclaration: 'Narrative selectors are unchanged.',
        deliverySpecification: {
          ...deliveryBriefV1Response.result.deliverySpecification,
          heightPixels: 2_160,
          widthPixels: 3_840,
        },
        expectedCurrentDeliveryBriefReleaseId:
          deliveryBriefV1Response.result.deliveryBriefReleaseId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
      }),
    ),
  );
  if (!deliveryBriefV2Response.ok) {
    throw new Error(deliveryBriefV2Response.error.code);
  }

  const releaseImpactResponse = narrativeAssessScriptReleaseImpactResponseSchema.parse(
    await runtime.client.request(
      createNarrativeAssessScriptReleaseImpactRequest(randomUUID(), {
        candidateDeliveryBriefReleaseId: deliveryBriefV2Response.result.deliveryBriefReleaseId,
        idempotencyKey: randomUUID(),
        projectId: projectResponse.result.projectId,
        scriptReleaseId: scriptReleaseResponse.result.scriptReleaseId,
      }),
    ),
  );
  if (
    !releaseImpactResponse.ok ||
    releaseImpactResponse.result.overallResult !== 'compatible' ||
    releaseImpactResponse.result.freshness !== 'current'
  ) {
    throw new Error('Script Release impact smoke assessment failed.');
  }

  logger.info('smoke.ready', {
    artifactCount: artifactListResponse.result.items.length,
    classificationScopeCount: classificationSnapshotResponse.result.narrative.scopes.length,
    narrativeRealizationCount: narrativeOverviewResponse.result.realizations.length,
    storyAssertionCount: worldStateResponse.result.assertions.length,
    storyEntityCount: worldStateResponse.result.entities.length,
    characterKnowledgeCount: knowledgeResponse.result.states.length,
    audienceDisclosureCount: disclosureQueryResponse.result.states.length,
    ontologyFieldCount: ontologyResponse.result.release.fields.length,
    ontologyRelationCount: ontologyResponse.result.release.relations.length,
    ontologyTypeCount: ontologyResponse.result.release.types.length,
    plotDiagnosticCount: plotAnalysisResponse.result.diagnostics.length,
    plotPlanVersion: plotPlanResponse.result.version,
    deliveryBriefManifestHash: deliveryBriefV2Response.result.manifestHash.slice(0, 12),
    deliveryBriefReleaseSequence: deliveryBriefV2Response.result.releaseSequence,
    directingBindingVersion: directingRollbackResponse.result.version,
    directingEvaluationFindingCount: directingEvaluationResponse.result.items.filter(
      (item) => item.status === 'matched' || item.status === 'conflict',
    ).length,
    directingEvaluationInputHash: directingEvaluationResponse.result.inputHash.slice(0, 12),
    directingRulePackReleaseCount: directingCatalogResponse.result.rulePackReleases.length,
    directingVocabularyConceptCount:
      directingCatalogResponse.result.vocabularyRelease.concepts.length,
    directingProfileVersion: directingProfileResponse.result.version,
    dramaticAnalysisVersion: dramaticAnalysisResponse.result.version,
    stagingPlanVersion: stagingResponse.result.version,
    coveragePlanVersion: coverageResponse.result.version,
    shotPlanCount: shotWorkspaceResponse.result.planVersions.length,
    shotSequenceVersion: reorderedShotSequenceResponse.result.version,
    storyboardCheckpointCount: formalStoryboardResponse.result.checkpoints.length,
    storyboardPanelVersionCount: formalStoryboardResponse.result.panelVersions.length,
    storyboardTimingVersion: submittedStoryboardResponse.result.timingPlanVersion.version,
    continuityObligationCount: continuityResponse.result.continuityObligations.length,
    continuityStateCount: continuityResponse.result.continuityStates.length,
    animaticClipCount: animaticResponse.result.panelClips.length,
    animaticVersion: animaticResponse.result.version,
    storyboardReleaseManifestHash: storyboardReleaseResponse.result.manifestHash.slice(0, 12),
    storyboardReleaseSequence: storyboardReleaseResponse.result.releaseSequence,
    scriptReleaseDependencyCount: scriptReleaseResponse.result.dependencies.length,
    scriptReleaseImpactFreshness: releaseImpactResponse.result.freshness,
    scriptReleaseManifestHash: scriptReleaseResponse.result.manifestHash.slice(0, 12),
    scriptReleaseSequence: scriptReleaseResponse.result.releaseSequence,
    visualClassificationDependencyCount: visualClassificationResponse.result.dependencies.length,
    visualClassificationVersion: visualClassificationResponse.result.version,
    visualBibleLookCount: visualBibleResponse.result.looks.length,
    visualBibleManifestHash: visualBibleReleaseResponse.result.manifestHash.slice(0, 12),
    visualBibleReleaseSequence: visualBibleReleaseResponse.result.releaseSequence,
    visualBibleVersion: visualBibleResponse.result.version,
    structuredScriptDiagnosticCount: structuredScriptAnalysisResponse.result.diagnostics.length,
    structuredScriptDialogueLineCount: structuredScriptResponse.result.dialogueLines.length,
    structuredScriptVersion: structuredScriptResponse.result.version,
    projectCount: listResponse.result.items.length,
    protocolVersion: response.result.protocolVersion,
    status: response.result.status,
  });
}

function expandSmokeStoryboard(
  content: StoryboardDraftContent,
  artifactId: string,
  expectedSha256: string,
): StoryboardDraftContent {
  const panels: StoryboardDraftContent['panels'][number][] = [];
  const timingItems = content.timingItems.map((timing, occurrenceIndex) => {
    const source = content.panels.find((panel) => panel.panelId === timing.panelIds[0]);
    if (source === undefined) {
      throw new Error('Storyboard smoke Draft is missing its placeholder Panel.');
    }
    const start = {
      ...source,
      actionState: 'The occurrence begins in its locked performance and camera state.',
      artifact: null,
      caption: `Occurrence ${occurrenceIndex + 1} start`,
      kind: 'start' as const,
      relativeFrame: 0,
    };
    const key = {
      ...source,
      actionState: 'The protected evidence action reaches its key readable moment.',
      artifact: {
        artifactId,
        expectedSha256,
        source: 'imported' as const,
      },
      caption: `Occurrence ${occurrenceIndex + 1} key action`,
      expectedCurrentVersionId: null,
      kind: 'key_action' as const,
      panelId: randomUUID(),
      relativeFrame: Math.floor(timing.durationFrames / 2),
    };
    const end = {
      ...source,
      actionState: 'The occurrence exits after its required information and reaction are readable.',
      artifact: null,
      caption: `Occurrence ${occurrenceIndex + 1} end`,
      expectedCurrentVersionId: null,
      kind: 'end' as const,
      panelId: randomUUID(),
      relativeFrame: timing.durationFrames - 1,
    };
    panels.push(start, key, end);
    return { ...timing, panelIds: [start.panelId, key.panelId, end.panelId] };
  });
  return { panels, timingItems };
}

function createSmokeStructuredScript(
  sceneContractId: string,
  beatContractId: string,
  characterId: string,
  propositionId: string,
): StructuredScriptDraft {
  const scriptSceneId = randomUUID();
  const scriptBeatId = randomUUID();
  const firstDialogueLineId = randomUUID();
  const secondDialogueLineId = randomUUID();
  const continuationDialogueLineId = randomUUID();
  return {
    actionBlocks: [
      {
        order: 0,
        referencedStoryEventIds: [],
        scriptActionBlockId: randomUUID(),
        scriptBeatId,
        text: 'The character studies the location evidence and verifies its origin.',
      },
    ],
    dialogueLines: [
      {
        communicatedPropositionIds: [propositionId],
        continuationOfDialogueLineId: null,
        deliveryIntent: 'State the verified discovery clearly.',
        dialogueLineId: firstDialogueLineId,
        emotionalIntent: 'Accept the cost of knowing the truth.',
        isVoiceOver: false,
        language: 'en-US',
        order: 1,
        referencedStoryEventIds: [],
        scriptBeatId,
        speakerCharacterId: characterId,
        speechPresentationIntent: 'unspecified',
        targetDurationMilliseconds: 2_500,
        text: 'The evidence is real—I have to—',
      },
      {
        communicatedPropositionIds: [],
        continuationOfDialogueLineId: null,
        deliveryIntent: 'Cut into the unfinished conclusion.',
        dialogueLineId: secondDialogueLineId,
        emotionalIntent: 'Quiet confirmation.',
        isVoiceOver: false,
        language: 'en-US',
        order: 2,
        referencedStoryEventIds: [],
        scriptBeatId,
        speakerCharacterId: characterId,
        speechPresentationIntent: 'on_screen',
        targetDurationMilliseconds: 900,
        text: 'Then we move now.',
      },
      {
        communicatedPropositionIds: [],
        continuationOfDialogueLineId: firstDialogueLineId,
        deliveryIntent: 'Resume the interrupted thought without rewriting it.',
        dialogueLineId: continuationDialogueLineId,
        emotionalIntent: 'Costly resolve.',
        isVoiceOver: false,
        language: 'en-US',
        order: 3,
        referencedStoryEventIds: [],
        scriptBeatId,
        speakerCharacterId: characterId,
        speechPresentationIntent: 'on_screen',
        targetDurationMilliseconds: 1_100,
        text: '—act on it.',
      },
    ],
    dialogueInteractions: [
      {
        anchorDialogueLineId: firstDialogueLineId,
        dialogueInteractionId: randomUUID(),
        entrantDialogueLineId: secondDialogueLineId,
        interactionIntent: 'interruption',
        overlapIntent: { kind: 'qualitative', value: 'brief' },
        reason: 'The second line explicitly interrupts the unfinished first line.',
        timingRelation: 'overlap',
      },
    ],
    language: 'en-US',
    performanceBeats: [
      {
        actionBlockId: null,
        audibility: 'audible',
        characterIds: [characterId],
        durationIntent: { kind: 'qualitative', value: 'short' },
        kind: 'breath',
        note: 'A short breath lands the shared decision.',
        order: 4,
        scriptBeatId,
        scriptPerformanceBeatId: randomUUID(),
      },
    ],
    scenes: [
      {
        entryText: 'The character enters with the false belief still intact.',
        exitText: 'The evidence is verified and the old explanation is broken.',
        heading: 'INT. EVIDENCE ROOM - NIGHT',
        order: 0,
        productionNotes: 'Keep one point of view.',
        sceneContractId,
        scriptSceneId,
        summary: 'The character verifies evidence that contradicts the old belief.',
      },
    ],
    scriptBeats: [
      {
        beatContractId,
        order: 0,
        realizationSummary: 'Verification turns doubt into actionable knowledge.',
        scriptBeatId,
        scriptSceneId,
      },
    ],
    title: 'Smoke Structured Screenplay',
  };
}

function createSmokePlotPlan(
  characterId: string,
  locationId: string,
  propositionId: string,
): PlotPlanDraft {
  const ids = {
    arc: randomUUID(),
    beat: randomUUID(),
    climax: randomUUID(),
    episode: randomUUID(),
    obligation: randomUUID(),
    scene: randomUUID(),
    thread: randomUUID(),
  };
  return {
    arcContracts: [
      {
        arcContractId: ids.arc,
        cost: 'Lose the safety of the false belief.',
        criticalChoice: 'Act on verified truth.',
        desire: 'Keep the old explanation.',
        endState: 'Accepts evidence and responsibility.',
        forbiddenStoryEventIds: [],
        need: 'Choose truth over comfort.',
        obstacle: 'The false belief protects the character.',
        obligationIds: [ids.obligation],
        requiredStoryEventIds: [],
        startState: 'Relies on a false belief.',
        subject: { characterId, kind: 'character' },
        themeRelation: 'Truth requires a costly choice.',
        turningPoints: ['The location evidence contradicts the old belief.'],
      },
    ],
    beatContracts: [
      {
        action: 'The character verifies the location evidence.',
        beatContractId: ids.beat,
        goal: 'Test the old belief.',
        informationChange: 'The belief becomes knowledge.',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: 'The character commits to acting on the evidence.',
        referencedStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: 'The character acts publicly on the verified truth.',
      aftermath: 'The false explanation can no longer be restored.',
      allowedUnresolvedObligationIds: [],
      climaxContractId: ids.climax,
      cost: 'The character loses personal safety.',
      failureRisk: 'The opposing force retains control.',
      finalCharacterState: 'The character accepts responsibility.',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: ids.obligation,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [ids.obligation],
      opposingForce: 'The force protecting the false explanation.',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: ids.thread,
      protagonistCharacterId: characterId,
      requiredSetupObligationIds: [ids.obligation],
      themeQuestion: 'Is truth worth the cost?',
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: ids.obligation,
        expectedPayoff: 'The location evidence determines the climax choice.',
        importance: 5,
        kind: 'foreshadow',
        lifecycleState: 'opened',
        payoffDiscourseRange: { endOrdinal: 100, startOrdinal: 50 },
        plotThreadId: ids.thread,
        setupSceneContractId: ids.scene,
        title: 'Location evidence',
      },
    ],
    episodeContracts: [
      {
        endingHook: 'The evidence points to a larger deception.',
        episodeContractId: ids.episode,
        episodeNumber: 1,
        logline: 'The character tests a comforting belief against physical evidence.',
        openingHook: 'Evidence appears that should not exist under the old explanation.',
        sceneContractIds: [ids.scene],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: 'Verify the evidence',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [ids.arc],
        conflict: 'Truth conflicts with personal safety.',
        endSceneContractId: ids.scene,
        endingRequirement: 'The truth is acted on at a real cost.',
        goal: 'Resolve the false explanation.',
        kind: 'primary',
        participantCharacterIds: [characterId],
        phase: 'setup',
        plotThreadId: ids.thread,
        startSceneContractId: ids.scene,
        title: 'Smoke primary thread',
      },
    ],
    sceneContracts: [
      {
        advancesObligationIds: [ids.obligation],
        closesObligationIds: [],
        disclosureContract: {
          allowedReveals: [
            {
              mode: 'discovery',
              propositionId,
              targetAfterState: 'hinted',
              targetBeforeState: 'hidden',
            },
          ],
          mustNotRevealPropositionIds: [],
        },
        discourseRange: { endOrdinal: 20, startOrdinal: 0 },
        exitState: 'The character has verified evidence.',
        forbiddenStoryEventIds: [],
        goal: 'Verify the location evidence.',
        hook: 'The evidence points to a larger deception.',
        locationStoryEntityId: locationId,
        nextPreconditions: ['The evidence has been verified.'],
        obstacle: 'The character begins from a false belief.',
        plotThreadIds: [ids.thread],
        povCharacterId: characterId,
        preconditions: ['The character is at the location.'],
        presentCharacterIds: [characterId],
        productionNotes: 'Packaged smoke typed contract.',
        realizationConstraints: ['Keep one point of view.'],
        requiredActions: ['Verify the evidence.'],
        requiredChoices: ['Choose whether to accept the evidence.'],
        requiredStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [
          {
            fromStance: 'misinformed',
            holderCharacterId: characterId,
            kind: 'epistemic_transition_required',
            propositionId,
            toStance: 'knows',
          },
        ],
        title: 'Verify the evidence',
        turn: 'The false belief can no longer explain the evidence.',
        worldRange: { endOrdinal: 20, startOrdinal: 0 },
      },
    ],
    sceneTreatments: [],
    themeStatement: 'Truth requires a costly choice.',
  };
}

function resolveWorkspaceRoot(): string {
  if (process.env.NARRATIVEOS_SMOKE_TEST === '1') {
    return readSmokeWorkspaceRoot();
  }

  return path.join(app.getPath('userData'), 'workspace');
}

function resolveDshResourceRoot(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'dsh')
    : path.join(resolveProjectRoot(), 'resources', 'dsh');
}

function resolveDshSourceRoot(): string {
  const explicit = process.env.NARRATIVEOS_DSH_SOURCE_ROOT;
  if (explicit !== undefined && path.isAbsolute(explicit)) return explicit;
  const projectRoot = resolveProjectRoot();
  const owned = path.join(projectRoot, 'third_party', 'deepseek-harness');
  if (existsSync(path.join(owned, 'package.json'))) return owned;
  const sibling = path.join(
    path.dirname(projectRoot),
    'opc-desktop',
    'third_party',
    'deepseek-harness',
  );
  return sibling;
}

function resolveProjectRoot(): string {
  const bundledMainRoot = path.resolve(__dirname, '../../../..');
  if (existsSync(path.join(bundledMainRoot, 'package.json'))) return bundledMainRoot;
  const workspaceRoot = path.resolve(process.cwd(), '../..');
  return existsSync(path.join(workspaceRoot, 'package.json')) ? workspaceRoot : process.cwd();
}

function resolveUserDataRoot(): string {
  if (process.env.NARRATIVEOS_SMOKE_TEST === '1') {
    return path.join(readSmokeWorkspaceRoot(), '.electron');
  }

  return desktopUserDataRoot(app.getPath('appData'), process.env.NARRATIVEOS_USER_DATA_ROOT);
}

function readSmokeWorkspaceRoot(): string {
  const smokeWorkspaceRoot = process.env.NARRATIVEOS_SMOKE_WORKSPACE_ROOT;

  if (smokeWorkspaceRoot === undefined || !path.isAbsolute(smokeWorkspaceRoot)) {
    throw new Error('Smoke test workspace root must be absolute.');
  }

  return smokeWorkspaceRoot;
}

function shutdown(): void {
  disposeWebIpc?.();
  disposeWebIpc = undefined;
  localWebService?.close();
  localWebService = undefined;
  disposeDshIpc?.();
  disposeScreenplayIpc?.();
  disposeScreenplayIpc = undefined;
  disposeDshIpc = undefined;
  kernelRuntime?.setAgentRuntimeHandler(undefined);
  kernelRuntime?.setImageGenerationRuntimeHandler(undefined);
  void dshRuntime?.close();
  dshRuntime = undefined;
  void narrativeToolGateway?.close();
  narrativeToolGateway = undefined;
  disposeIpc?.();
  disposeIpc = undefined;
  comfyApiProxyManager?.dispose();
  comfyApiProxyManager = undefined;
  kernelRuntime?.stop();
  kernelRuntime = undefined;
}
