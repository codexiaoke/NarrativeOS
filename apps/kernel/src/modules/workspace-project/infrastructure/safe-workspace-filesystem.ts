import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';

export async function prepareWorkspaceRoot(requestedRoot: string): Promise<string> {
  const resolvedRoot = path.resolve(requestedRoot);

  if (await pathEntryExists(resolvedRoot)) {
    await assertRequestedRootDirectory(resolvedRoot);
  } else {
    await mkdir(resolvedRoot, { recursive: true });
  }

  await assertRequestedRootDirectory(resolvedRoot);
  const workspaceRoot = await realpath(resolvedRoot);
  await assertRequestedRootDirectory(resolvedRoot);
  await assertSafeDirectory(workspaceRoot, workspaceRoot);
  return workspaceRoot;
}

export async function ensureSafeDirectory(
  workspaceRoot: string,
  relativePath: string,
): Promise<string> {
  const directory = resolveWithinRoot(workspaceRoot, relativePath);
  const pathParts = path.relative(workspaceRoot, directory).split(path.sep).filter(Boolean);
  let currentPath = workspaceRoot;

  await assertSafeDirectoryEntry(workspaceRoot, currentPath);

  for (const pathPart of pathParts) {
    currentPath = path.join(currentPath, pathPart);

    try {
      await mkdir(currentPath);
    } catch (error) {
      if (!isAlreadyExistsError(error)) {
        throw error;
      }
    }

    await assertSafeDirectoryEntry(workspaceRoot, currentPath);
  }

  return directory;
}

export async function assertSafeDirectory(workspaceRoot: string, directory: string): Promise<void> {
  const resolvedDirectory = assertAbsolutePathWithinRoot(workspaceRoot, directory, true);
  const pathParts = path.relative(workspaceRoot, resolvedDirectory).split(path.sep).filter(Boolean);
  let currentPath = workspaceRoot;

  await assertSafeDirectoryEntry(workspaceRoot, currentPath);

  for (const pathPart of pathParts) {
    currentPath = path.join(currentPath, pathPart);
    await assertSafeDirectoryEntry(workspaceRoot, currentPath);
  }
}

export async function assertSafeRegularFile(
  workspaceRoot: string,
  filePath: string,
  options: { readonly allowMissing?: boolean } = {},
): Promise<boolean> {
  const resolvedFilePath = assertAbsolutePathWithinRoot(workspaceRoot, filePath);
  await assertSafeDirectory(workspaceRoot, path.dirname(resolvedFilePath));

  try {
    const fileStat = await lstat(resolvedFilePath);

    if (fileStat.isSymbolicLink()) {
      throw new Error('Workspace storage must not contain symbolic links.');
    }

    if (!fileStat.isFile()) {
      throw new Error('Workspace storage file has an invalid type.');
    }

    await assertRealPathWithinRoot(workspaceRoot, resolvedFilePath);
    return true;
  } catch (error) {
    if (isNotFoundError(error) && options.allowMissing === true) {
      return false;
    }

    throw error;
  }
}

export async function pathEntryExists(targetPath: string): Promise<boolean> {
  try {
    await lstat(targetPath);
    return true;
  } catch (error) {
    if (isNotFoundError(error)) {
      return false;
    }

    throw error;
  }
}

export function resolveWithinRoot(workspaceRoot: string, relativePath: string): string {
  if (path.isAbsolute(relativePath)) {
    throw new Error('Workspace storage path must be relative.');
  }

  return assertAbsolutePathWithinRoot(workspaceRoot, path.resolve(workspaceRoot, relativePath));
}

async function assertSafeDirectoryEntry(workspaceRoot: string, directory: string): Promise<void> {
  const directoryStat = await lstat(directory);

  if (directoryStat.isSymbolicLink()) {
    throw new Error('Workspace storage must not contain symbolic links.');
  }

  if (!directoryStat.isDirectory()) {
    throw new Error('Workspace storage directory has an invalid type.');
  }

  await assertRealPathWithinRoot(workspaceRoot, directory);
}

async function assertRequestedRootDirectory(requestedRoot: string): Promise<void> {
  const rootStat = await lstat(requestedRoot);

  if (rootStat.isSymbolicLink()) {
    throw new Error('Workspace root must not be a symbolic link.');
  }

  if (!rootStat.isDirectory()) {
    throw new Error('Workspace root has an invalid type.');
  }
}

async function assertRealPathWithinRoot(workspaceRoot: string, targetPath: string): Promise<void> {
  const actualPath = await realpath(targetPath);
  assertAbsolutePathWithinRoot(workspaceRoot, actualPath, true);
}

function assertAbsolutePathWithinRoot(
  workspaceRoot: string,
  targetPath: string,
  allowRoot = false,
): string {
  const resolvedRoot = path.resolve(workspaceRoot);
  const resolvedTarget = path.resolve(targetPath);

  if (
    (!allowRoot || resolvedTarget !== resolvedRoot) &&
    !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    throw new Error('Workspace storage path escapes the trusted root.');
  }

  return resolvedTarget;
}

function isAlreadyExistsError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

function isNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
