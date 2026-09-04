import { createHash, randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import {
  createArtifactListRequest,
  createArtifactReadImagePreviewRequest,
  createArtifactReadMediaPreviewRequest,
  createArtifactRestoreRequest,
  createArtifactTrashRequest,
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService, type KernelService } from '../../kernel-service';
import { createArtifactService } from './index';
import { FilesystemArtifactObjectStore } from './infrastructure/artifact-object-store';
import {
  dropCreativeClassificationSchema,
  dropNarrativeOntologySchema,
  dropScreenplayAgentSchema,
  restoreLegacyProjectSettingsSchema,
} from '../../test-support/legacy-project-schema';
import {
  artifactGeneratedIntentFingerprint,
  artifactImportIntentFingerprint,
} from './domain/artifact';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.story_video',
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

describe('Artifact platform persistence', () => {
  it('persists generated image bytes with provenance, replay and content deduplication', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    const projectRoot = await realpath(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`),
    );
    const generatedArtifacts = await createArtifactService({
      logger,
      projectScopes: {
        listProjectScopesForMaintenance: () => Promise.resolve([{ projectId, projectRoot }]),
        resolveProjectScope: (requestedProjectId) => {
          if (requestedProjectId !== projectId) throw new Error('Project was not found.');
          return Promise.resolve({ projectId, projectRoot });
        },
      },
    });
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const idempotencyKey = randomUUID();
    const promptHash = createHash('sha256').update('storyboard prompt').digest('hex');
    const input = {
      bytes,
      displayName: '第1场-关键画面-01.png',
      idempotencyKey,
      mediaType: 'image/png' as const,
      projectId,
      provenance: {
        modelId: 'gpt-image-2',
        promptHash,
        providerId: 'openai',
        source: 'media_generation' as const,
        sourceRef: randomUUID(),
      },
    };
    const generated = await generatedArtifacts.persistGeneratedArtifact(input);
    const replay = await generatedArtifacts.persistGeneratedArtifact(input);
    const changedBytes = Buffer.from(bytes);
    changedBytes[changedBytes.length - 1] = (changedBytes.at(-1) ?? 0) ^ 1;
    await expect(
      generatedArtifacts.persistGeneratedArtifact({ ...input, bytes: changedBytes }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const deduplicated = await generatedArtifacts.persistGeneratedArtifact({
      ...input,
      idempotencyKey: randomUUID(),
    });

    expect(replay).toEqual(generated);
    expect(deduplicated.artifactId).toBe(generated.artifactId);
    expect(generated).toMatchObject({
      byteSize: bytes.byteLength,
      displayName: input.displayName,
      mediaType: 'image/png',
      sha256: createHash('sha256').update(bytes).digest('hex'),
      state: 'active',
    });

    await expect(
      generatedArtifacts.persistGeneratedArtifact({
        ...input,
        idempotencyKey: randomUUID(),
        mediaType: 'image/jpeg',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });

    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM artifacts) AS artifacts,
              (SELECT count(*) FROM artifact_generated_operations) AS generatedOperations,
              (SELECT count(*) FROM artifact_generated_operations WHERE state = 'failed') AS failed,
              (SELECT count(*) FROM artifact_audit_log WHERE event_type = 'ArtifactGenerated') AS generatedEvents`,
          )
          .get(),
      ).toEqual({ artifacts: 1, failed: 1, generatedEvents: 2, generatedOperations: 3 });
      const event = database
        .prepare(
          `SELECT payload_json AS payloadJson FROM artifact_audit_log
          WHERE event_type = 'ArtifactGenerated' ORDER BY occurred_at LIMIT 1`,
        )
        .get() as { readonly payloadJson: string };
      expect(JSON.parse(event.payloadJson)).toMatchObject({
        modelId: 'gpt-image-2',
        promptHash,
        providerId: 'openai',
        source: 'media_generation',
      });
      expect(() =>
        database
          .prepare(
            `UPDATE artifact_generated_operations SET staging_file_name = '..'
            WHERE idempotency_key = ?`,
          )
          .run(idempotencyKey),
      ).toThrow();
    } finally {
      database.close();
    }
    await expect(
      new FilesystemArtifactObjectStore().finalize(projectRoot, {
        artifactId: null,
        displayName: input.displayName,
        expectedByteSize: bytes.byteLength,
        expectedMediaType: 'image/png',
        expectedSha256: generated.sha256,
        failureCode: null,
        idempotencyKey: randomUUID(),
        intentFingerprint: 'unsafe-staging-test',
        operationId: randomUUID(),
        projectId,
        provenance: input.provenance,
        stagingFileName: '..',
        state: 'pending',
      }),
    ).rejects.toMatchObject({ code: 'DEPENDENCY_ERROR' });
    await service.close();
  });

  it('returns only verified active image bytes for renderer previews', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    const projectRoot = await realpath(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`),
    );
    const artifacts = await createArtifactService({
      logger,
      projectScopes: {
        listProjectScopesForMaintenance: () => Promise.resolve([{ projectId, projectRoot }]),
        resolveProjectScope: (requestedProjectId) => {
          if (requestedProjectId !== projectId) throw new Error('Project was not found.');
          return Promise.resolve({ projectId, projectRoot });
        },
      },
    });
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const generated = await artifacts.persistGeneratedArtifact({
      bytes,
      displayName: '分镜预览.png',
      idempotencyKey: randomUUID(),
      mediaType: 'image/png',
      projectId,
      provenance: {
        modelId: 'gpt-image-2',
        promptHash: createHash('sha256').update('preview prompt').digest('hex'),
        providerId: 'openai',
        source: 'media_generation',
        sourceRef: randomUUID(),
      },
    });

    await expect(artifacts.readImagePreview(projectId, generated.artifactId)).resolves.toEqual({
      bytes,
      mediaType: 'image/png',
      sha256: generated.sha256,
    });
    const response = await service.handle(
      createArtifactReadImagePreviewRequest(randomUUID(), {
        artifactId: generated.artifactId,
        projectId,
      }),
    );
    expect(response).toMatchObject({
      ok: true,
      operation: 'artifact.readImagePreview',
      result: { mediaType: 'image/png', sha256: generated.sha256 },
    });
    expect(JSON.stringify(response)).not.toContain(projectRoot);
    expect(JSON.stringify(response)).not.toContain('relativePath');

    await artifacts.trashArtifact({
      artifactId: generated.artifactId,
      idempotencyKey: randomUUID(),
      projectId,
    });
    await expect(artifacts.readImagePreview(projectId, generated.artifactId)).rejects.toMatchObject(
      {
        code: 'CONFLICT',
      },
    );
    await artifacts.restoreArtifact({
      artifactId: generated.artifactId,
      idempotencyKey: randomUUID(),
      projectId,
    });

    const objectPath = path.join(
      projectRoot,
      'artifacts',
      'objects',
      'sha256',
      generated.sha256.slice(0, 2),
      generated.sha256,
    );
    const corrupted = Buffer.from(bytes);
    corrupted[corrupted.length - 1] = (corrupted.at(-1) ?? 0) ^ 1;
    await writeFile(objectPath, corrupted);
    await expect(artifacts.readImagePreview(projectId, generated.artifactId)).rejects.toMatchObject(
      {
        code: 'DEPENDENCY_ERROR',
      },
    );
    await service.close();
  });

  it('returns only verified active video bytes for renderer playback', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    const projectRoot = await realpath(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`),
    );
    const artifacts = await createArtifactService({
      logger,
      projectScopes: {
        listProjectScopesForMaintenance: () => Promise.resolve([{ projectId, projectRoot }]),
        resolveProjectScope: () => Promise.resolve({ projectId, projectRoot }),
      },
    });
    const bytes = Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]);
    const generated = await artifacts.persistGeneratedArtifact({
      bytes,
      displayName: '第1场-动态预览.mp4',
      idempotencyKey: randomUUID(),
      mediaType: 'video/mp4',
      projectId,
      provenance: {
        modelId: 'wan-video',
        promptHash: createHash('sha256').update('video preview prompt').digest('hex'),
        providerId: 'comfyui',
        source: 'media_generation',
        sourceRef: randomUUID(),
      },
    });

    await expect(artifacts.readMediaPreview(projectId, generated.artifactId)).resolves.toEqual({
      bytes,
      mediaType: 'video/mp4',
      sha256: generated.sha256,
    });
    const response = await service.handle(
      createArtifactReadMediaPreviewRequest(randomUUID(), {
        artifactId: generated.artifactId,
        projectId,
      }),
    );
    expect(response).toMatchObject({
      ok: true,
      operation: 'artifact.readMediaPreview',
      result: { mediaType: 'video/mp4', sha256: generated.sha256 },
    });
    expect(JSON.stringify(response)).not.toContain(projectRoot);

    await artifacts.trashArtifact({
      artifactId: generated.artifactId,
      idempotencyKey: randomUUID(),
      projectId,
    });
    await expect(artifacts.readMediaPreview(projectId, generated.artifactId)).rejects.toMatchObject(
      {
        code: 'CONFLICT',
      },
    );
    await service.close();
  });

  it('imports, deduplicates, lists, trashes and restores a project Artifact', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    const sourcePath = path.join(workspaceRoot, 'source.md');
    await writeFile(sourcePath, '# 第一章\n夜色降临。\n', 'utf8');
    const idempotencyKey = randomUUID();
    const imported = await importFile(service, projectId, sourcePath, idempotencyKey);
    const duplicate = await importFile(service, projectId, sourcePath, idempotencyKey);

    expect(duplicate).toMatchObject({ ok: true, operation: 'artifact.import' });
    if (
      duplicate?.ok !== true ||
      duplicate.operation !== 'artifact.import' ||
      imported?.ok !== true ||
      imported.operation !== 'artifact.import'
    ) {
      throw new Error('Artifact import did not succeed.');
    }
    expect(duplicate.result).toEqual(imported.result);
    expect(imported).toMatchObject({
      ok: true,
      operation: 'artifact.import',
      result: {
        displayName: 'source.md',
        mediaType: 'text/markdown',
        state: 'active',
        storeId: `project:${projectId}`,
        trashedAt: null,
      },
    });
    expect(JSON.stringify(imported)).not.toContain(sourcePath);

    const objectPath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'artifacts',
      'objects',
      'sha256',
      imported.result.sha256.slice(0, 2),
      imported.result.sha256,
    );
    await expect(readFile(objectPath, 'utf8')).resolves.toContain('夜色降临');

    const list = await service.handle(createArtifactListRequest(randomUUID(), projectId));
    expect(list).toMatchObject({ result: { items: [imported.result] } });

    const trashed = await service.handle(
      createArtifactTrashRequest(randomUUID(), {
        artifactId: imported.result.artifactId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    expect(trashed).toMatchObject({ ok: true, result: { state: 'trashed' } });
    await expect(stat(objectPath)).resolves.toBeDefined();

    const restored = await service.handle(
      createArtifactRestoreRequest(randomUUID(), {
        artifactId: imported.result.artifactId,
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    expect(restored).toMatchObject({ ok: true, result: { state: 'active', trashedAt: null } });

    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      const counts = database
        .prepare(
          `SELECT
            (SELECT count(*) FROM artifacts) AS artifacts,
            (SELECT count(*) FROM artifact_import_operations) AS imports,
            (SELECT count(*) FROM artifact_audit_log WHERE event_type = 'ArtifactImported') AS importEvents`,
        )
        .get();
      expect(counts).toEqual({ artifacts: 1, importEvents: 1, imports: 1 });
    } finally {
      database.close();
    }
    await service.close();
  });

  it('streams an Artifact larger than the copy buffer without losing content', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    const sourcePath = path.join(workspaceRoot, 'large.txt');
    const content = Buffer.alloc(1024 * 1024 + 17, 'a');
    await writeFile(sourcePath, content);

    const imported = await importFile(service, projectId, sourcePath, randomUUID());

    expect(imported).toMatchObject({
      ok: true,
      operation: 'artifact.import',
      result: {
        byteSize: content.length,
        mediaType: 'text/plain',
        sha256: createHash('sha256').update(content).digest('hex'),
      },
    });
    await service.close();
  });

  it('rejects changed, unsupported, expired and symbolic-link inputs without a formal record', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    const sourcePath = path.join(workspaceRoot, 'unsupported.bin');
    await writeFile(sourcePath, Buffer.from([0, 1, 2, 3]));
    const unsupported = await importFile(service, projectId, sourcePath, randomUUID());
    expect(unsupported).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const invalidTextPath = path.join(workspaceRoot, 'invalid.txt');
    await writeFile(
      invalidTextPath,
      Buffer.concat([Buffer.alloc(1024, 'a'), Buffer.from([0xc3, 0x28])]),
    );
    const invalidText = await importFile(service, projectId, invalidTextPath, randomUUID());
    expect(invalidText).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const textPath = path.join(workspaceRoot, 'changed.txt');
    await writeFile(textPath, 'original', 'utf8');
    const textStat = await lstat(textPath);
    await writeFile(textPath, 'changed content is longer', 'utf8');
    const changedGrantId = randomUUID();
    const changed = await service.handle(
      createInternalArtifactImportRequest(randomUUID(), {
        fileGrantId: changedGrantId,
        grant: {
          byteSize: textStat.size,
          displayName: 'changed.txt',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          grantId: changedGrantId,
          modifiedAtMilliseconds: Math.trunc(textStat.mtimeMs),
          sourcePath: textPath,
        },
        idempotencyKey: randomUUID(),
        projectId,
      }),
    );
    expect(changed).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const validPath = path.join(workspaceRoot, 'valid.txt');
    await writeFile(validPath, 'valid', 'utf8');
    const expired = await importFile(
      service,
      projectId,
      validPath,
      randomUUID(),
      new Date(Date.now() - 1_000).toISOString(),
    );
    expect(expired).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const linkPath = path.join(workspaceRoot, 'linked.txt');
    await symlink(validPath, linkPath);
    const linked = await importFile(service, projectId, linkPath, randomUUID());
    expect(linked).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });

    const database = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      const artifacts = database.prepare('SELECT count(*) AS count FROM artifacts').get() as {
        readonly count: number;
      };
      expect(artifacts.count).toBe(0);
    } finally {
      database.close();
    }
    await service.close();
  });

  it('reconciles a complete staging file after restart', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    await service.close();
    const operationId = randomUUID();
    const incompleteOperationId = randomUUID();
    const failedOperationId = randomUUID();
    const content = '可恢复的暂存内容';
    const failedContent = '数据库失败后保留的完整暂存内容';
    const stagingName = `${operationId}.part`;
    const stagingPath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'artifacts',
      'staging',
      stagingName,
    );
    await writeFile(stagingPath, content, 'utf8');
    const incompleteStagingPath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'artifacts',
      'staging',
      `${incompleteOperationId}.part`,
    );
    await writeFile(incompleteStagingPath, 'partial', 'utf8');
    const failedStagingPath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'artifacts',
      'staging',
      `${failedOperationId}.part`,
    );
    await writeFile(failedStagingPath, failedContent, 'utf8');
    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      const intent = {
        displayName: '恢复.txt',
        expectedByteSize: Buffer.byteLength(content),
        expectedModifiedAtMilliseconds: 0,
      };
      database
        .prepare(
          `INSERT INTO artifact_import_operations (
            operation_id, project_id, idempotency_key, intent_fingerprint, grant_id,
            display_name, expected_byte_size, expected_modified_at_ms, staging_file_name,
            state, artifact_id, failure_code, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'processing', NULL, NULL, ?, ?)`,
        )
        .run(
          operationId,
          projectId,
          randomUUID(),
          artifactImportIntentFingerprint(intent),
          randomUUID(),
          intent.displayName,
          intent.expectedByteSize,
          stagingName,
          new Date().toISOString(),
          new Date().toISOString(),
        );
      const failedIntent = {
        displayName: '失败恢复.txt',
        expectedByteSize: Buffer.byteLength(failedContent),
        expectedModifiedAtMilliseconds: 0,
      };
      database
        .prepare(
          `INSERT INTO artifact_import_operations (
            operation_id, project_id, idempotency_key, intent_fingerprint, grant_id,
            display_name, expected_byte_size, expected_modified_at_ms, staging_file_name,
            state, artifact_id, failure_code, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'failed', NULL, 'ARTIFACT_IMPORT_FAILED', ?, ?)`,
        )
        .run(
          failedOperationId,
          projectId,
          randomUUID(),
          artifactImportIntentFingerprint(failedIntent),
          randomUUID(),
          failedIntent.displayName,
          failedIntent.expectedByteSize,
          `${failedOperationId}.part`,
          new Date().toISOString(),
          new Date().toISOString(),
        );
      const incompleteIntent = {
        displayName: '不完整.txt',
        expectedByteSize: 100,
        expectedModifiedAtMilliseconds: 0,
      };
      database
        .prepare(
          `INSERT INTO artifact_import_operations (
            operation_id, project_id, idempotency_key, intent_fingerprint, grant_id,
            display_name, expected_byte_size, expected_modified_at_ms, staging_file_name,
            state, artifact_id, failure_code, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 100, 0, ?, 'processing', NULL, NULL, ?, ?)`,
        )
        .run(
          incompleteOperationId,
          projectId,
          randomUUID(),
          artifactImportIntentFingerprint(incompleteIntent),
          randomUUID(),
          incompleteIntent.displayName,
          `${incompleteOperationId}.part`,
          new Date().toISOString(),
          new Date().toISOString(),
        );
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    const list = await restarted.handle(createArtifactListRequest(randomUUID(), projectId));
    expect(list).toMatchObject({ ok: true });
    if (list?.ok !== true || list.operation !== 'artifact.list') {
      throw new Error('Artifact reconciliation did not succeed.');
    }
    expect(list.result.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayName: '恢复.txt',
          mediaType: 'text/plain',
          state: 'active',
        }),
        expect.objectContaining({
          displayName: '失败恢复.txt',
          mediaType: 'text/plain',
          state: 'active',
        }),
      ]),
    );
    await expect(stat(stagingPath)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(incompleteStagingPath)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(failedStagingPath)).rejects.toMatchObject({ code: 'ENOENT' });
    await restarted.close();
    const reconciledDatabase = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        reconciledDatabase
          .prepare(
            `SELECT state, failure_code AS failureCode
            FROM artifact_import_operations WHERE operation_id = ?`,
          )
          .get(incompleteOperationId),
      ).toEqual({ failureCode: 'ARTIFACT_STAGING_INCOMPLETE', state: 'failed' });
    } finally {
      reconciledDatabase.close();
    }
  });

  it('recovers a complete generated image staging file after restart', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    await service.close();
    const operationId = randomUUID();
    const sourceRef = randomUUID();
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const expectedSha256 = createHash('sha256').update(bytes).digest('hex');
    const promptHash = createHash('sha256').update('recover prompt').digest('hex');
    const stagingFileName = `generated-${operationId}.part`;
    const stagingPath = path.join(
      workspaceRoot,
      'projects',
      `${projectId}.nosproj`,
      'artifacts',
      'staging',
      stagingFileName,
    );
    await writeFile(stagingPath, bytes);
    const intent = {
      displayName: '恢复的关键画面.png',
      expectedByteSize: bytes.byteLength,
      expectedMediaType: 'image/png' as const,
      expectedSha256,
      provenance: {
        modelId: 'gpt-image-2',
        promptHash,
        providerId: 'openai',
        source: 'media_generation' as const,
        sourceRef,
      },
    };
    const database = new Database(projectDatabasePath(workspaceRoot, projectId));
    try {
      database
        .prepare(
          `INSERT INTO artifact_generated_operations (
            operation_id, project_id, idempotency_key, intent_fingerprint,
            source_kind, source_ref, provider_id, model_id, prompt_hash,
            display_name, expected_byte_size, expected_media_type, expected_sha256,
            staging_file_name, state, artifact_id, failure_code, created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, 'media_generation', ?, 'openai', 'gpt-image-2', ?,
            ?, ?, 'image/png', ?, ?, 'processing', NULL, NULL, ?, ?
          )`,
        )
        .run(
          operationId,
          projectId,
          randomUUID(),
          artifactGeneratedIntentFingerprint(intent),
          sourceRef,
          promptHash,
          intent.displayName,
          bytes.byteLength,
          expectedSha256,
          stagingFileName,
          new Date().toISOString(),
          new Date().toISOString(),
        );
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    const list = await restarted.handle(createArtifactListRequest(randomUUID(), projectId));
    expect(list).toMatchObject({
      ok: true,
      result: {
        items: [
          {
            displayName: intent.displayName,
            mediaType: 'image/png',
            sha256: expectedSha256,
            state: 'active',
          },
        ],
      },
    });
    await expect(stat(stagingPath)).rejects.toMatchObject({ code: 'ENOENT' });
    await restarted.close();

    const recoveredDatabase = new Database(projectDatabasePath(workspaceRoot, projectId), {
      readonly: true,
    });
    try {
      expect(
        recoveredDatabase
          .prepare(
            `SELECT state, artifact_id AS artifactId, failure_code AS failureCode
            FROM artifact_generated_operations WHERE operation_id = ?`,
          )
          .get(operationId),
      ).toMatchObject({ artifactId: expect.any(String), failureCode: null, state: 'succeeded' });
    } finally {
      recoveredDatabase.close();
    }
  });

  it('migrates a version 3 project with an external Artifact inventory backup', async () => {
    const { projectId, service, workspaceRoot } = await createProjectService();
    await service.close();
    const projectRoot = path.join(workspaceRoot, 'projects', `${projectId}.nosproj`);
    const content = Buffer.from('pre-migration-object');
    const sha256 = createHash('sha256').update(content).digest('hex');
    const relativeObjectPath = path.join(sha256.slice(0, 2), sha256);
    const objectPath = path.join(projectRoot, 'artifacts', 'objects', 'sha256', relativeObjectPath);
    await mkdir(path.dirname(objectPath), { recursive: true });
    await writeFile(objectPath, content);

    const database = new Database(path.join(projectRoot, 'project.sqlite'));
    try {
      dropScreenplayAgentSchema(database);
      dropNarrativeOntologySchema(database);
      restoreLegacyProjectSettingsSchema(database, projectId, 'story-video');
      dropCreativeClassificationSchema(database);
      database.exec(`
        DROP TABLE narrative_outbox;
        DROP TABLE narrative_audit_log;
        DROP TABLE narrative_commands;
        DROP TABLE narrative_realization_versions;
        DROP TABLE narrative_realizations;
        DROP TABLE source_document_versions;
        DROP TABLE source_works;
        DROP TABLE story_baselines;
        DROP TABLE story_design_versions;
        DROP TABLE canon_scopes;
        DROP TABLE narrative_projects;
        DROP TABLE artifact_outbox;
        DROP TABLE artifact_audit_log;
        DROP TABLE artifact_mutations;
        DROP TABLE artifact_import_operations;
        DROP TABLE artifacts;
        DELETE FROM schema_migrations WHERE migration_id IN (
          '0004_project_artifact_store',
          '0005_project_format_neutral_narrative',
          '0006_project_creative_classification',
          '0007_project_delivery_classification',
          '0055_project_generated_artifacts',
          '0067_project_media_artifact_capacity'
        );
      `);
    } finally {
      database.close();
    }

    const restarted = await createKernelService({ logger, workspaceRoot });
    const list = await restarted.handle(createArtifactListRequest(randomUUID(), projectId));
    expect(list).toMatchObject({ ok: true, result: { items: [] } });
    await restarted.close();

    const backupManifest = JSON.parse(
      await readFile(
        path.join(
          workspaceRoot,
          'backups',
          'migrations',
          'projects',
          projectId,
          'before-0004_project_artifact_store',
          'backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly artifacts: readonly {
        readonly relativePath: string;
        readonly sha256: string;
        readonly size: number;
      }[];
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(backupManifest).toMatchObject({
      artifacts: [
        {
          relativePath: relativeObjectPath.split(path.sep).join('/'),
          sha256,
          size: content.length,
        },
      ],
      beforeMigrationId: '0004_project_artifact_store',
      sourceDatabaseMigrations: [
        '0001_project_metadata',
        '0002_project_setting_snapshots',
        '0003_project_setting_snapshot_ownership',
      ],
    });
  });
});

async function createProjectService(): Promise<{
  readonly projectId: string;
  readonly service: KernelService;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-artifact-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ logger, workspaceRoot });
  const created = await service.handle(
    createProjectCreateRequest(randomUUID(), {
      creationSource: 'blank',
      deliveryClassification,
      idempotencyKey: randomUUID(),
      name: '素材测试',
    }),
  );
  if (created?.ok !== true || created.operation !== 'project.create') {
    throw new Error('Project could not be created.');
  }
  return { projectId: created.result.projectId, service, workspaceRoot };
}

async function importFile(
  service: KernelService,
  projectId: string,
  sourcePath: string,
  idempotencyKey: string,
  expiresAt = new Date(Date.now() + 60_000).toISOString(),
) {
  const sourceStat = await lstat(sourcePath);
  const grantId = randomUUID();
  return service.handle(
    createInternalArtifactImportRequest(randomUUID(), {
      fileGrantId: grantId,
      grant: {
        byteSize: sourceStat.size,
        displayName: path.basename(sourcePath),
        expiresAt,
        grantId,
        modifiedAtMilliseconds: Math.trunc(sourceStat.mtimeMs),
        sourcePath,
      },
      idempotencyKey,
      projectId,
    }),
  );
}

function projectDatabasePath(workspaceRoot: string, projectId: string): string {
  return path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite');
}
