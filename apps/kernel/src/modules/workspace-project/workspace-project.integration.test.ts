import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkspaceProjectService } from '.';
import type { ProjectRecord, WorkspaceProjectError } from './domain/project';
import { FilesystemProjectPackageStore } from './infrastructure/filesystem-project-package-store';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Workspace/Project persistence', () => {
  it('creates a complete package and preserves it across service restarts', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const idempotencyKey = randomUUID();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(stat(path.join(workspaceRoot, 'projects', '.staging'))).resolves.toBeDefined();

    const created = await service.createProject({ idempotencyKey, name: '  星海计划  ' });
    const duplicate = await service.createProject({ idempotencyKey, name: '星海计划' });

    expect(duplicate).toEqual(created);
    expect(created.name).toBe('星海计划');
    const packagePath = path.join(workspaceRoot, 'projects', `${created.projectId}.nosproj`);
    await expect(stat(path.join(packagePath, 'project.sqlite'))).resolves.toBeDefined();
    await expect(
      stat(path.join(packagePath, 'artifacts', 'objects', 'sha256')),
    ).resolves.toBeDefined();
    await expect(stat(path.join(packagePath, 'artifacts', 'staging'))).resolves.toBeDefined();
    await expect(stat(path.join(packagePath, 'indexes'))).resolves.toBeDefined();
    const manifest = JSON.parse(
      await readFile(path.join(packagePath, 'manifest.json'), 'utf8'),
    ) as {
      readonly projectId: string;
    };
    expect(manifest.projectId).toBe(created.projectId);

    await service.close();
    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.listProjects(50)).resolves.toEqual([created]);
    await expect(restarted.openProject(created.projectId)).resolves.toEqual(created);
    await restarted.close();

    const database = new Database(path.join(workspaceRoot, 'workspace.sqlite'), { readonly: true });
    try {
      const workspaceCount = database.prepare('SELECT count(*) AS count FROM workspaces').get() as {
        readonly count: number;
      };
      const project = database
        .prepare('SELECT state, relative_path AS relativePath FROM projects WHERE project_id = ?')
        .get(created.projectId) as { readonly relativePath: string; readonly state: string };
      expect(workspaceCount.count).toBe(1);
      expect(project).toEqual({
        relativePath: `projects/${created.projectId}.nosproj`,
        state: 'active',
      });
    } finally {
      database.close();
    }
  });

  it('rejects a reused idempotency key when the normalized intent differs', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const idempotencyKey = randomUUID();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    await service.createProject({ idempotencyKey, name: '项目甲' });

    await expect(service.createProject({ idempotencyKey, name: '项目乙' })).rejects.toMatchObject({
      code: 'CONFLICT',
    } satisfies Partial<WorkspaceProjectError>);
    await service.close();
  });

  it('hides a failed package and recovers it with the same request', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const projectsPath = path.join(workspaceRoot, 'projects');
    await rm(projectsPath, { recursive: true });
    await writeFile(projectsPath, 'blocks the projects directory', 'utf8');
    const idempotencyKey = randomUUID();

    await expect(service.createProject({ idempotencyKey, name: '恢复测试' })).rejects.toMatchObject(
      {
        code: 'DEPENDENCY_ERROR',
      } satisfies Partial<WorkspaceProjectError>,
    );
    await expect(service.listProjects(50)).resolves.toEqual([]);

    const failedDatabase = new Database(path.join(workspaceRoot, 'workspace.sqlite'), {
      readonly: true,
    });
    try {
      const failedOutboxEvents = failedDatabase
        .prepare("SELECT count(*) AS count FROM outbox WHERE event_type = 'ProjectCreationFailed'")
        .get() as { readonly count: number };
      expect(failedOutboxEvents.count).toBe(1);
    } finally {
      failedDatabase.close();
    }

    await unlink(projectsPath);
    const recovered = await service.createProject({ idempotencyKey, name: '恢复测试' });
    await expect(service.listProjects(50)).resolves.toEqual([recovered]);
    await service.close();
  });

  it('reconciles a creating registry record when the completed package already exists', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const created = await service.createProject({
      idempotencyKey: randomUUID(),
      name: '启动恢复',
    });
    await service.close();

    const database = new Database(path.join(workspaceRoot, 'workspace.sqlite'));
    try {
      database
        .prepare("UPDATE projects SET state = 'creating' WHERE project_id = ?")
        .run(created.projectId);
    } finally {
      database.close();
    }

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.listProjects(50)).resolves.toEqual([created]);
    await restarted.close();
  });

  it('rejects a project registry path that escapes the trusted workspace root', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const projectId = randomUUID();
    const store = new FilesystemProjectPackageStore(workspaceRoot);
    const forged: ProjectRecord = {
      createdAt: new Date().toISOString(),
      failureCode: null,
      formatVersion: 1,
      idempotencyKey: randomUUID(),
      intentName: '伪造项目',
      name: '伪造项目',
      projectId,
      relativePath: '../../outside.nosproj',
      state: 'creating',
      updatedAt: new Date().toISOString(),
      workspaceId: randomUUID(),
    };

    await expect(store.ensurePackage(forged)).rejects.toThrow('invalid relative path');
  });

  it('rejects a projects directory symbolic link before writing outside the workspace', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    await createDirectoryLink(outsideRoot, path.join(workspaceRoot, 'projects'));

    await expect(createWorkspaceProjectService({ logger, workspaceRoot })).rejects.toThrow(
      'symbolic links',
    );
    await expect(stat(path.join(outsideRoot, '.staging'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(stat(path.join(workspaceRoot, 'workspace.sqlite'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('rejects a workspace root symbolic link before writing outside the requested root', async () => {
    const requestedParent = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    const requestedRoot = path.join(requestedParent, 'workspace');
    await createDirectoryLink(outsideRoot, requestedRoot);

    await expect(
      createWorkspaceProjectService({ logger, workspaceRoot: requestedRoot }),
    ).rejects.toThrow('Workspace root must not be a symbolic link');
    await expect(readdir(outsideRoot)).resolves.toEqual([]);
  });

  it('rejects a staging directory symbolic link before creating a package', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    await mkdir(path.join(workspaceRoot, 'projects'));
    await createDirectoryLink(outsideRoot, path.join(workspaceRoot, 'projects', '.staging'));

    await expect(createWorkspaceProjectService({ logger, workspaceRoot })).rejects.toThrow(
      'symbolic links',
    );
    await expect(readdir(outsideRoot)).resolves.toEqual([]);
  });

  it('rejects a symbolic link used for the workspace database', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    const outsideWorkspaceDatabase = path.join(outsideRoot, 'outside-workspace.sqlite');
    await writeFile(outsideWorkspaceDatabase, 'must remain untouched', 'utf8');
    await symlink(outsideWorkspaceDatabase, path.join(workspaceRoot, 'workspace.sqlite'), 'file');

    await expect(createWorkspaceProjectService({ logger, workspaceRoot })).rejects.toThrow(
      'symbolic links',
    );
    await expect(readFile(outsideWorkspaceDatabase, 'utf8')).resolves.toBe('must remain untouched');
  });

  it('rejects a symbolic link used for a project database', async () => {
    const workspaceRoot = await createTemporaryWorkspace();
    const outsideRoot = await createTemporaryWorkspace();
    const service = await createWorkspaceProjectService({ logger, workspaceRoot });
    const project = await service.createProject({
      idempotencyKey: randomUUID(),
      name: '链接防护',
    });
    await service.close();
    const projectDatabase = path.join(
      workspaceRoot,
      'projects',
      `${project.projectId}.nosproj`,
      'project.sqlite',
    );
    const outsideProjectDatabase = path.join(outsideRoot, 'outside-project.sqlite');
    await rename(projectDatabase, outsideProjectDatabase);
    await symlink(outsideProjectDatabase, projectDatabase, 'file');

    const restarted = await createWorkspaceProjectService({ logger, workspaceRoot });
    await expect(restarted.openProject(project.projectId)).rejects.toMatchObject({
      code: 'DEPENDENCY_ERROR',
    } satisfies Partial<WorkspaceProjectError>);
    await restarted.close();
  });
});

async function createTemporaryWorkspace(): Promise<string> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-workspace-'));
  cleanupPaths.push(workspaceRoot);
  return workspaceRoot;
}

function createDirectoryLink(targetPath: string, linkPath: string): Promise<void> {
  return symlink(targetPath, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}
