import { app, BrowserWindow } from 'electron';
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  createArtifactListRequest,
  createCreativeClassificationGetSnapshotRequest,
  createNarrativeGetOntologyRequest,
  createNarrativeGetOverviewRequest,
  createNarrativeInitializeRequest,
  createNarrativeRegisterTargetRealizationRequest,
  createNarrativeSetClassificationRequest,
  createProjectCreateRequest,
  createProjectListRequest,
  createProjectOpenRequest,
  createSystemHealthRequest,
  projectCreateResponseSchema,
  projectListResponseSchema,
  projectOpenResponseSchema,
  systemHealthResponseSchema,
  creativeClassificationGetSnapshotResponseSchema,
  narrativeGetOntologyResponseSchema,
  narrativeGetOverviewResponseSchema,
  narrativeInitializeResponseSchema,
  narrativeRegisterTargetRealizationResponseSchema,
  narrativeSetClassificationResponseSchema,
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import { createConsoleLogger } from '@narrativeos/diagnostics';
import { randomUUID } from 'node:crypto';

import { registerDesktopIpc } from './ipc';
import { startKernel, type KernelRuntime } from './kernel-runtime';
import { installSecurityPolicies } from './security';

const logger = createConsoleLogger('desktop-main');
let disposeIpc: (() => void) | undefined;
let kernelRuntime: KernelRuntime | undefined;

app.setPath('userData', resolveUserDataRoot());
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  void app
    .whenReady()
    .then(async () => {
      installSecurityPolicies(logger);
      kernelRuntime = startKernel(logger, resolveWorkspaceRoot());
      disposeIpc = registerDesktopIpc(kernelRuntime.client, logger);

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
    .catch(() => {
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

  const loadPromise = MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    : window.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));

  void loadPromise.catch(() => logger.error('desktop.renderer-load-failed'));
}

async function runSmokeTest(runtime: KernelRuntime): Promise<void> {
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
          rights: 'unknown',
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

  logger.info('smoke.ready', {
    artifactCount: artifactListResponse.result.items.length,
    classificationScopeCount: classificationSnapshotResponse.result.narrative.scopes.length,
    narrativeRealizationCount: narrativeOverviewResponse.result.realizations.length,
    ontologyFieldCount: ontologyResponse.result.release.fields.length,
    ontologyRelationCount: ontologyResponse.result.release.relations.length,
    ontologyTypeCount: ontologyResponse.result.release.types.length,
    projectCount: listResponse.result.items.length,
    protocolVersion: response.result.protocolVersion,
    status: response.result.status,
  });
}

function resolveWorkspaceRoot(): string {
  if (process.env.NARRATIVEOS_SMOKE_TEST === '1') {
    return readSmokeWorkspaceRoot();
  }

  return path.join(app.getPath('userData'), 'workspace');
}

function resolveUserDataRoot(): string {
  if (process.env.NARRATIVEOS_SMOKE_TEST === '1') {
    return path.join(readSmokeWorkspaceRoot(), '.electron');
  }

  return path.join(app.getPath('appData'), 'NarrativeOS');
}

function readSmokeWorkspaceRoot(): string {
  const smokeWorkspaceRoot = process.env.NARRATIVEOS_SMOKE_WORKSPACE_ROOT;

  if (smokeWorkspaceRoot === undefined || !path.isAbsolute(smokeWorkspaceRoot)) {
    throw new Error('Smoke test workspace root must be absolute.');
  }

  return smokeWorkspaceRoot;
}

function shutdown(): void {
  disposeIpc?.();
  disposeIpc = undefined;
  kernelRuntime?.stop();
  kernelRuntime = undefined;
}
