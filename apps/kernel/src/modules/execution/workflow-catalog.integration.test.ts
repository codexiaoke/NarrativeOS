import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createExecutionAnalyzeComfyUiWorkflowRequest,
  createExecutionGetWorkflowCatalogRequest,
  createExecutionImportWorkflowCandidateRequest,
  createExecutionValidateWorkflowCandidateRequest,
  createProjectCreateRequest,
  workflowRuntimeValidationSchema,
  type DeliveryClassificationSelection,
  type WorkflowManifest,
  type WorkflowRuntimeValidation,
  type WorkflowValidationFinding,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import { createArtifactService } from '../artifact';
import { createWorkspaceProjectService } from '../workspace-project';
import { createWorkflowCatalogService, type WorkflowRuntimeInspector } from './index';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.film_previsualization',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 120 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Execution Workflow Catalog', () => {
  it('saves a UI-format cloud workflow as a blocked analysis draft', async () => {
    const fixture = await createFixture();
    const uiPath = path.join(fixture.workspaceRoot, 'cloud-ui-workflow.json');
    const uiGraph = {
      last_node_id: 3,
      links: [
        [1, 1, 0, 2, 0, 'CONDITIONING'],
        [2, 2, 0, 3, 0, 'IMAGE'],
      ],
      nodes: [
        {
          id: 1,
          inputs: [{ name: 'text', type: 'STRING', widget: { name: 'text' } }],
          outputs: [{ links: [1], name: 'CONDITIONING', type: 'CONDITIONING' }],
          type: 'CLIPTextEncode',
          widgets_values: ['portrait'],
        },
        {
          id: 2,
          inputs: [
            { link: 1, name: 'positive', type: 'CONDITIONING' },
            { name: 'seed', type: 'INT', widget: { name: 'seed' } },
          ],
          outputs: [{ links: [2], name: 'IMAGE', type: 'IMAGE' }],
          type: 'KSampler',
          widgets_values: [42],
        },
        {
          id: 3,
          inputs: [{ link: 2, name: 'images', type: 'IMAGE' }],
          outputs: [],
          type: 'SaveImage',
        },
      ],
    };
    await writeFile(uiPath, JSON.stringify(uiGraph), 'utf8');
    const artifact = await importArtifact(fixture.artifacts, fixture.projectId, uiPath);
    const analysis = await fixture.catalog.analyzeComfyUiWorkflow({
      displayName: '云端界面工作流',
      mediaKind: 'image',
      projectId: fixture.projectId,
      workflowArtifact: {
        artifactId: artifact.artifactId,
        expectedSha256: artifact.sha256,
      },
    });
    expect(analysis).toMatchObject({
      executable: false,
      format: 'ui',
      suggestedManifest: { schemaVersion: 2 },
    });
    if (analysis.suggestedManifest === null) throw new Error('Analysis draft is missing.');
    const candidate = await fixture.catalog.importCandidate({
      idempotencyKey: randomUUID(),
      manifest: analysis.suggestedManifest,
      projectId: fixture.projectId,
      reason: '保存云端界面工作流分析草稿。',
    });
    expect(candidate).toMatchObject({
      graphSummary: { nodeCount: 3 },
      staticFindings: [expect.objectContaining({ code: 'API_GRAPH_INVALID' })],
      status: 'blocked',
    });
  });

  it('registers, validates, approves, publishes, matches and revokes a safe Profile', async () => {
    const fixture = await createFixture(new CompatibleRuntimeInspector());
    const manifest = createManifest(fixture.authorArtifact, fixture.apiArtifact);
    const idempotencyKey = randomUUID();
    const [candidate, replay] = await Promise.all([
      fixture.catalog.importCandidate({
        idempotencyKey,
        manifest,
        projectId: fixture.projectId,
        reason: '登记本地分镜图片工作流。',
      }),
      fixture.catalog.importCandidate({
        idempotencyKey,
        manifest,
        projectId: fixture.projectId,
        reason: '登记本地分镜图片工作流。',
      }),
    ]);
    expect(replay).toEqual(candidate);
    expect(candidate).toMatchObject({ status: 'imported', staticFindings: [] });
    await expect(
      fixture.catalog.importCandidate({
        idempotencyKey,
        manifest: { ...manifest, displayName: '复用幂等键的另一工作流' },
        projectId: fixture.projectId,
        reason: '制造幂等冲突。',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const validation = await fixture.catalog.validateCandidate({
      candidateId: candidate.candidateId,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(validation).toMatchObject({
      runtime: { dryRunPassed: true, status: 'compatible' },
      staticValidationPassed: true,
      status: 'passed',
    });
    await expect(
      fixture.catalog.publishProfile({
        candidateId: candidate.candidateId,
        idempotencyKey: randomUUID(),
        profileId: null,
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });

    const dependency = manifest.dependencies[0];
    if (dependency === undefined) throw new Error('Dependency fixture is missing.');
    const review = await fixture.catalog.reviewDependency({
      candidateId: candidate.candidateId,
      decision: 'approved',
      dependencyId: dependency.dependencyId,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
      reason: '版本、哈希、许可和权限均已人工确认。',
    });
    const profile = await fixture.catalog.publishProfile({
      candidateId: candidate.candidateId,
      idempotencyKey: randomUUID(),
      profileId: null,
      projectId: fixture.projectId,
    });
    expect(profile).toMatchObject({
      dependencyReviewIds: [review.reviewId],
      status: 'published',
      validationReportId: validation.validationReportId,
      version: 1,
    });

    const matched = await fixture.catalog.matchProfiles({
      projectId: fixture.projectId,
      requirement: {
        cancellation: 'required',
        controlCapabilities: ['character_reference', 'layout'],
        heightPixels: 1_080,
        maximumReferenceCount: 4,
        privacy: 'local_only',
        targetMedia: 'still_image',
        widthPixels: 1_920,
      },
      scope: 'single_shot',
    });
    expect(matched).toMatchObject({
      selectedProfileVersionId: profile.profileVersionId,
      status: 'matched',
      unavailableCode: null,
    });

    const revoked = await fixture.catalog.revokeProfile({
      idempotencyKey: randomUUID(),
      profileVersionId: profile.profileVersionId,
      projectId: fixture.projectId,
      reason: '停止新的生成选择，保留历史追溯。',
    });
    expect(revoked).toMatchObject({ status: 'revoked' });
    const unavailable = await fixture.catalog.matchProfiles({
      projectId: fixture.projectId,
      requirement: matched.requirement,
      scope: 'single_shot',
    });
    expect(unavailable).toMatchObject({
      entries: [{ isEligible: false, reasonCodes: ['PROFILE_REVOKED'] }],
      selectedProfileVersionId: null,
      status: 'unavailable',
      unavailableCode: 'WORKFLOW_CAPABILITY_UNAVAILABLE',
    });
    const catalog = await fixture.catalog.getCatalog({ limit: 100, projectId: fixture.projectId });
    expect(catalog).toMatchObject({
      candidates: [{ candidateId: candidate.candidateId, status: 'validated' }],
      dependencyReviews: [{ reviewId: review.reviewId }],
      profiles: [{ profileVersionId: profile.profileVersionId, status: 'revoked' }],
      validationReports: [{ validationReportId: validation.validationReportId }],
    });

    const database = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(count(database, 'execution_workflow_commands')).toBe(5);
      expect(count(database, 'execution_workflow_audit_log')).toBe(5);
      expect(count(database, 'execution_workflow_outbox')).toBe(5);
      expect(database.pragma('foreign_key_check')).toEqual([]);
    } finally {
      database.close();
    }
    await fixture.projects.close();
  });

  it('blocks undeclared nodes and an unavailable Runtime without executing the graph', async () => {
    const fixture = await createFixture();
    const manifest = createManifest(fixture.authorArtifact, fixture.apiArtifact);
    const candidate = await fixture.catalog.importCandidate({
      idempotencyKey: randomUUID(),
      manifest: { ...manifest, dependencies: [] },
      projectId: fixture.projectId,
      reason: '验证未知节点默认拒绝。',
    });
    expect(candidate.status).toBe('blocked');
    expect(candidate.staticFindings.map((finding) => finding.code)).toContain(
      'CUSTOM_NODE_UNDECLARED',
    );
    const validation = await fixture.catalog.validateCandidate({
      candidateId: candidate.candidateId,
      idempotencyKey: randomUUID(),
      projectId: fixture.projectId,
    });
    expect(validation.status).toBe('blocked');
    expect(validation.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining(['CUSTOM_NODE_UNDECLARED', 'RUNTIME_UNAVAILABLE']),
    );
    await expect(
      fixture.catalog.publishProfile({
        candidateId: candidate.candidateId,
        idempotencyKey: randomUUID(),
        profileId: null,
        projectId: fixture.projectId,
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
    await fixture.projects.close();
  });

  it('exposes named Workflow commands and queries through the public Kernel protocol', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-workflow-kernel-'));
    cleanupPaths.push(workspaceRoot);
    const kernel = await createKernelService({ logger, workspaceRoot });
    const created = await kernel.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: 'Workflow Kernel 契约测试',
      }),
    );
    if (created?.ok !== true || created.operation !== 'project.create') {
      throw new Error('Project fixture could not be created.');
    }
    const authorPath = path.join(workspaceRoot, 'kernel-author.json');
    const apiPath = path.join(workspaceRoot, 'kernel-api.json');
    await writeFile(authorPath, JSON.stringify({ nodes: [{ id: 1 }] }), 'utf8');
    await writeFile(
      apiPath,
      JSON.stringify({
        1: { class_type: 'CLIPTextEncode', inputs: { text: '' } },
        2: { class_type: 'SaveImage', inputs: { images: ['1', 0] } },
        3: { class_type: 'LoadImage', inputs: { image: 'character.png' } },
        4: { class_type: 'LoadImage', inputs: { image: 'layout.png' } },
      }),
      'utf8',
    );
    const author = await importThroughKernel(kernel, created.result.projectId, authorPath);
    const api = await importThroughKernel(kernel, created.result.projectId, apiPath);
    const analyzed = await kernel.handle(
      createExecutionAnalyzeComfyUiWorkflowRequest(randomUUID(), {
        displayName: '本机图片工作流',
        mediaKind: 'image',
        projectId: created.result.projectId,
        workflowArtifact: { artifactId: api.artifactId, expectedSha256: api.sha256 },
      }),
    );
    expect(analyzed).toMatchObject({
      ok: true,
      operation: 'execution.analyzeComfyUiWorkflow',
      result: {
        executable: true,
        format: 'api',
        suggestedManifest: {
          inputSlots: expect.arrayContaining([
            expect.objectContaining({ slotId: 'positive_prompt' }),
          ]),
          outputSlots: [{ slotId: 'primary_image' }],
        },
      },
    });
    const manifest = createManifest(author, api);
    const imported = await kernel.handle(
      createExecutionImportWorkflowCandidateRequest(randomUUID(), {
        idempotencyKey: randomUUID(),
        manifest,
        projectId: created.result.projectId,
        reason: '通过 Kernel Command Bus 登记。',
      }),
    );
    expect(imported).toMatchObject({
      ok: true,
      operation: 'execution.importWorkflowCandidate',
      result: { status: 'imported' },
    });
    if (imported?.ok !== true || imported.operation !== 'execution.importWorkflowCandidate') {
      throw new Error('Workflow Candidate fixture could not be imported.');
    }
    const validation = await kernel.handle(
      createExecutionValidateWorkflowCandidateRequest(randomUUID(), {
        candidateId: imported.result.candidateId,
        idempotencyKey: randomUUID(),
        projectId: created.result.projectId,
      }),
    );
    expect(validation).toMatchObject({
      ok: true,
      operation: 'execution.validateWorkflowCandidate',
      result: { runtime: { status: 'unavailable' }, status: 'blocked' },
    });
    const compatible = await kernel.handle(
      createExecutionValidateWorkflowCandidateRequest(randomUUID(), {
        candidateId: imported.result.candidateId,
        idempotencyKey: randomUUID(),
        projectId: created.result.projectId,
        runtimeSnapshot: {
          availableModels: [],
          availableNodeTypes: ['CLIPTextEncode', 'SaveImage', 'LoadImage'],
          checkedAt: new Date().toISOString(),
          dryRunPassed: false,
          runtimeVersion: '0.33.1',
        },
      }),
    );
    expect(compatible).toMatchObject({
      ok: true,
      result: {
        findings: [
          expect.objectContaining({
            code: 'DRY_RUN_FAILED',
            message: '工作流尚未在当前 ComfyUI 上完成真实试跑。',
          }),
        ],
        runtime: { dryRunPassed: false, status: 'compatible' },
        status: 'blocked',
      },
    });
    const catalog = await kernel.handle(
      createExecutionGetWorkflowCatalogRequest(randomUUID(), {
        limit: 100,
        projectId: created.result.projectId,
      }),
    );
    expect(catalog).toMatchObject({
      ok: true,
      operation: 'execution.getWorkflowCatalog',
      result: {
        candidates: [{ candidateId: imported.result.candidateId, status: 'blocked' }],
        profiles: [],
      },
    });
    await kernel.close();
  });

  it('backs up and migrates a v21 project before adding Workflow Catalog storage', async () => {
    const fixture = await createFixture();
    await fixture.projects.close();
    const database = new Database(fixture.databasePath);
    try {
      database.pragma('foreign_keys = OFF');
      for (const table of [
        'execution_workflow_outbox',
        'execution_workflow_audit_log',
        'execution_workflow_commands',
        'execution_workflow_profile_versions',
        'execution_workflow_profiles',
        'execution_workflow_dependency_reviews',
        'execution_workflow_validation_reports',
        'execution_workflow_import_candidates',
      ]) {
        database.exec(`DROP TABLE ${table}`);
      }
      database
        .prepare(
          "DELETE FROM schema_migrations WHERE migration_id = '0022_project_workflow_catalog'",
        )
        .run();
    } finally {
      database.close();
    }
    const reopened = await createWorkspaceProjectService({
      logger,
      workspaceRoot: fixture.workspaceRoot,
    });
    await reopened.openProject(fixture.projectId);
    await expect(
      readFile(
        path.join(
          fixture.workspaceRoot,
          'backups',
          'migrations',
          'projects',
          fixture.projectId,
          'before-0022_project_workflow_catalog',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ).resolves.toContain('0022_project_workflow_catalog');
    const migrated = new Database(fixture.databasePath, { readonly: true });
    try {
      expect(
        migrated
          .prepare('SELECT count(*) AS count FROM schema_migrations WHERE migration_id = ?')
          .get('0022_project_workflow_catalog'),
      ).toEqual({ count: 1 });
      expect(count(migrated, 'artifacts')).toBe(2);
      expect(migrated.pragma('foreign_key_check')).toEqual([]);
    } finally {
      migrated.close();
    }
    await reopened.close();
  });
});

class CompatibleRuntimeInspector implements WorkflowRuntimeInspector {
  public inspect(): Promise<{
    readonly findings: readonly WorkflowValidationFinding[];
    readonly runtime: WorkflowRuntimeValidation;
  }> {
    return Promise.resolve({
      findings: [],
      runtime: workflowRuntimeValidationSchema.parse({
        adapterContractVersion: 1,
        dryRunPassed: true,
        runtimeKind: 'comfyui',
        runtimeSnapshotId: randomUUID(),
        runtimeVersion: '0.3.50',
        status: 'compatible',
        validatedAt: new Date().toISOString(),
      }),
    });
  }
}

async function createFixture(runtimeInspector?: WorkflowRuntimeInspector) {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-workflow-'));
  cleanupPaths.push(workspaceRoot);
  const projects = await createWorkspaceProjectService({ logger, workspaceRoot });
  const project = await projects.createProject({
    creationSource: 'blank',
    deliveryClassification,
    idempotencyKey: randomUUID(),
    name: 'Workflow Catalog 测试',
  });
  const artifacts = await createArtifactService({ logger, projectScopes: projects });
  const authorPath = path.join(workspaceRoot, 'author.json');
  const apiPath = path.join(workspaceRoot, 'api.json');
  await writeFile(
    authorPath,
    JSON.stringify({ links: [], nodes: [{ id: 1, type: 'CLIPTextEncode' }] }),
    'utf8',
  );
  await writeFile(
    apiPath,
    JSON.stringify({
      1: { class_type: 'CLIPTextEncode', inputs: { text: '' } },
      2: { class_type: 'SaveImage', inputs: { images: ['1', 0] } },
      3: { class_type: 'LoadImage', inputs: { image: 'character.png' } },
      4: { class_type: 'LoadImage', inputs: { image: 'layout.png' } },
    }),
    'utf8',
  );
  const authorArtifact = await importArtifact(artifacts, project.projectId, authorPath);
  const apiArtifact = await importArtifact(artifacts, project.projectId, apiPath);
  return {
    apiArtifact,
    artifacts,
    authorArtifact,
    catalog: createWorkflowCatalogService({
      artifacts,
      logger,
      projectScopes: projects,
      ...(runtimeInspector === undefined ? {} : { runtimeInspector }),
    }),
    databasePath: path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    ),
    projectId: project.projectId,
    projects,
    workspaceRoot,
  };
}

async function importArtifact(
  artifacts: Awaited<ReturnType<typeof createArtifactService>>,
  projectId: string,
  sourcePath: string,
) {
  const sourceStat = await lstat(sourcePath);
  const grantId = randomUUID();
  return artifacts.importArtifact({
    fileGrantId: grantId,
    grant: {
      byteSize: sourceStat.size,
      displayName: path.basename(sourcePath),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      grantId,
      modifiedAtMilliseconds: Math.trunc(sourceStat.mtimeMs),
      sourcePath,
    },
    idempotencyKey: randomUUID(),
    projectId,
  });
}

async function importThroughKernel(kernel: KernelService, projectId: string, sourcePath: string) {
  const sourceStat = await lstat(sourcePath);
  const grantId = randomUUID();
  const response = await kernel.handle(
    createInternalArtifactImportRequest(randomUUID(), {
      fileGrantId: grantId,
      grant: {
        byteSize: sourceStat.size,
        displayName: path.basename(sourcePath),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        grantId,
        modifiedAtMilliseconds: Math.trunc(sourceStat.mtimeMs),
        sourcePath,
      },
      idempotencyKey: randomUUID(),
      projectId,
    }),
  );
  if (response?.ok !== true || response.operation !== 'artifact.import') {
    throw new Error('Artifact fixture could not be imported through Kernel.');
  }
  return response.result;
}

function createManifest(
  authorArtifact: { readonly artifactId: string; readonly sha256: string },
  apiArtifact: { readonly artifactId: string; readonly sha256: string },
): WorkflowManifest {
  return {
    apiWorkflowArtifact: {
      artifactId: apiArtifact.artifactId,
      expectedSha256: apiArtifact.sha256,
    },
    authorWorkflowArtifact: {
      artifactId: authorArtifact.artifactId,
      expectedSha256: authorArtifact.sha256,
    },
    capability: {
      cancellation: 'reliable',
      controlCapabilities: ['character_reference', 'layout'],
      maximumHeightPixels: 2_160,
      maximumReferenceCount: 8,
      maximumWidthPixels: 3_840,
      privacyModes: ['local_only'],
      scopes: ['single_panel', 'single_shot'],
      targetMedia: ['storyboard_image', 'still_image'],
    },
    compatibility: {
      adapterContractVersion: 1,
      maximumRuntimeVersion: null,
      minimumRuntimeVersion: '0.3.0',
      runtimeKind: 'comfyui',
    },
    dependencies: [
      {
        dependencyId: randomUUID(),
        kind: 'core_node',
        license: 'GPL-3.0-or-later',
        nodeTypes: ['CLIPTextEncode', 'SaveImage', 'LoadImage'],
        packageName: 'comfy-core',
        registryId: null,
        sha256: 'c'.repeat(64),
        version: '0.3.50',
      },
    ],
    displayName: '本地分镜图片生成',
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
        required: true,
        runtimeSource: { kind: 'artifact' },
        valueType: 'artifact',
      },
      {
        slotId: 'layout',
        nodeId: '4',
        inputName: 'image',
        required: true,
        runtimeSource: { kind: 'artifact' },
        valueType: 'artifact',
      },
    ],
    knownLimitations: [],
    outputSlots: [
      {
        candidateEligible: true,
        mediaType: 'image/png',
        nodeId: '2',
        outputIndex: 0,
        quantityMaximum: 1,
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

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}
