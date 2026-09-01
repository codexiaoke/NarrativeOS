import { constants as fileConstants } from 'node:fs';
import { link, lstat, mkdir, open, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

import {
  ArtifactError,
  type ArtifactGeneratedOperation,
  type ArtifactRecord,
  type ArtifactImportOperation,
  type ArtifactMediaType,
  type TrustedFileGrant,
} from '../domain/artifact';
import type { ArtifactObjectStore, IngestedArtifactObject } from '../application/ports';

const TEXT_EXTENSIONS = new Map([
  ['.json', 'text/plain'],
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
  ['.txt', 'text/plain'],
] as const);

export class FilesystemArtifactObjectStore implements ArtifactObjectStore {
  public async finalize(
    projectRoot: string,
    operation: ArtifactGeneratedOperation | ArtifactImportOperation,
  ): Promise<void> {
    const stagingPath = await resolveStagingPath(projectRoot, operation.stagingFileName);
    await safeRemoveStaging(projectRoot, stagingPath);
  }

  public async ingestGenerated(
    projectRoot: string,
    operation: ArtifactGeneratedOperation,
    bytes: Uint8Array,
  ): Promise<IngestedArtifactObject> {
    if (bytes.byteLength !== operation.expectedByteSize) {
      throw new ArtifactError('CONFLICT', 'Generated media does not match the reserved size.');
    }
    const stagingPath = await resolveStagingPath(projectRoot, operation.stagingFileName);
    try {
      const existing = await describeExistingStaging(stagingPath, operation);
      if (existing !== undefined) {
        assertGeneratedMediaType(operation, existing);
        return acceptStaging(projectRoot, stagingPath, existing);
      }
      await safeRemoveStaging(projectRoot, stagingPath);
      const generated = await writeGeneratedStaging(stagingPath, operation, bytes);
      return acceptStaging(projectRoot, stagingPath, generated);
    } catch (error) {
      if (!(error instanceof ArtifactError && error.code === 'DEPENDENCY_ERROR')) {
        await safeRemoveStaging(projectRoot, stagingPath);
      }
      throw error;
    }
  }

  public async ingest(
    projectRoot: string,
    operation: ArtifactImportOperation,
    grant: TrustedFileGrant,
  ): Promise<IngestedArtifactObject> {
    assertGrantMatchesOperation(operation, grant);

    if (!path.isAbsolute(grant.sourcePath)) {
      throw new ArtifactError('VALIDATION_ERROR', 'File grant is invalid.');
    }

    const sourceStat = await lstat(grant.sourcePath);

    if (sourceStat.isSymbolicLink() || !sourceStat.isFile()) {
      throw new ArtifactError('VALIDATION_ERROR', 'Selected input must be a regular file.');
    }

    if (
      sourceStat.size !== grant.byteSize ||
      Math.trunc(sourceStat.mtimeMs) !== grant.modifiedAtMilliseconds
    ) {
      throw new ArtifactError('CONFLICT', 'Selected file changed after permission was granted.');
    }

    const stagingPath = await resolveStagingPath(projectRoot, operation.stagingFileName);

    try {
      const existing = await describeExistingStaging(stagingPath, operation);

      if (existing !== undefined) {
        return acceptStaging(projectRoot, stagingPath, existing);
      }

      await safeRemoveStaging(projectRoot, stagingPath);
      return await copyValidateAndAccept(projectRoot, stagingPath, operation, grant);
    } catch (error) {
      if (!(error instanceof ArtifactError && error.code === 'DEPENDENCY_ERROR')) {
        await safeRemoveStaging(projectRoot, stagingPath);
      }

      throw error;
    }
  }

  public async reconcile(
    projectRoot: string,
    operation: ArtifactImportOperation,
  ): Promise<IngestedArtifactObject | undefined> {
    const stagingPath = await resolveStagingPath(projectRoot, operation.stagingFileName);
    const existing = await describeExistingStaging(stagingPath, operation);

    if (existing === undefined) {
      await safeRemoveStaging(projectRoot, stagingPath);
      return undefined;
    }

    try {
      return await acceptStaging(projectRoot, stagingPath, existing);
    } catch {
      await safeRemoveStaging(projectRoot, stagingPath);
      return undefined;
    }
  }

  public async reconcileGenerated(
    projectRoot: string,
    operation: ArtifactGeneratedOperation,
  ): Promise<IngestedArtifactObject | undefined> {
    const stagingPath = await resolveStagingPath(projectRoot, operation.stagingFileName);
    const existing = await describeExistingStaging(stagingPath, operation);
    if (existing === undefined) {
      await safeRemoveStaging(projectRoot, stagingPath);
      return undefined;
    }
    try {
      assertGeneratedMediaType(operation, existing);
      return await acceptStaging(projectRoot, stagingPath, existing);
    } catch {
      await safeRemoveStaging(projectRoot, stagingPath);
      return undefined;
    }
  }

  public async readVerifiedText(
    projectRoot: string,
    artifact: ArtifactRecord,
    maximumByteSize: number,
  ): Promise<string> {
    if (
      artifact.mediaType !== 'text/plain' ||
      artifact.byteSize > maximumByteSize ||
      artifact.state !== 'active'
    ) {
      throw new ArtifactError('VALIDATION_ERROR', 'Artifact is not an eligible text document.');
    }
    const bytes = await readVerifiedArtifactBytes(projectRoot, artifact, maximumByteSize);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (error) {
      throw new ArtifactError('VALIDATION_ERROR', 'Artifact text is not valid UTF-8.', false, {
        cause: error,
      });
    }
  }

  public readVerifiedBytes(
    projectRoot: string,
    artifact: ArtifactRecord,
    maximumByteSize: number,
  ): Promise<Uint8Array> {
    return readVerifiedArtifactBytes(projectRoot, artifact, maximumByteSize);
  }
}

async function readVerifiedArtifactBytes(
  projectRoot: string,
  artifact: ArtifactRecord,
  maximumByteSize: number,
): Promise<Uint8Array> {
  if (artifact.byteSize > maximumByteSize || artifact.state !== 'active') {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact is not eligible for reading.');
  }
  try {
    const objectPath = resolveWithinProject(projectRoot, artifact.relativePath);
    const stat = await lstat(objectPath);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size !== artifact.byteSize) {
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact object integrity check failed.');
    }
    const file = await open(objectPath, fileConstants.O_RDONLY | (fileConstants.O_NOFOLLOW ?? 0));
    try {
      const bytes = await file.readFile();
      if (createHash('sha256').update(bytes).digest('hex') !== artifact.sha256) {
        throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact object integrity check failed.');
      }
      return bytes;
    } finally {
      await file.close();
    }
  } catch (error) {
    throw error instanceof ArtifactError
      ? error
      : new ArtifactError('DEPENDENCY_ERROR', 'Artifact object integrity check failed.', false, {
          cause: error,
        });
  }
}

async function writeGeneratedStaging(
  stagingPath: string,
  operation: ArtifactGeneratedOperation,
  bytes: Uint8Array,
): Promise<IngestedArtifactObject> {
  let destination: Awaited<ReturnType<typeof open>> | undefined;
  try {
    destination = await open(
      stagingPath,
      fileConstants.O_CREAT | fileConstants.O_EXCL | fileConstants.O_WRONLY,
      0o600,
    );
    let offset = 0;
    while (offset < bytes.byteLength) {
      const result = await destination.write(bytes, offset, bytes.byteLength - offset, offset);
      if (result.bytesWritten === 0) {
        throw new ArtifactError('DEPENDENCY_ERROR', 'Generated media staging is incomplete.', true);
      }
      offset += result.bytesWritten;
    }
    await destination.sync();
    await destination.close();
    destination = undefined;
    const generated = await describeFile(stagingPath, operation.displayName, bytes.byteLength);
    assertGeneratedMediaType(operation, generated);
    return generated;
  } catch (error) {
    throw error instanceof ArtifactError
      ? error
      : new ArtifactError('DEPENDENCY_ERROR', 'Generated media could not be staged.', true, {
          cause: error,
        });
  } finally {
    await destination?.close();
  }
}

function assertGeneratedMediaType(
  operation: ArtifactGeneratedOperation,
  generated: IngestedArtifactObject,
): void {
  if (generated.mediaType !== operation.expectedMediaType) {
    throw new ArtifactError(
      'VALIDATION_ERROR',
      'Generated media content does not match its declared type.',
    );
  }
  if (generated.sha256 !== operation.expectedSha256) {
    throw new ArtifactError('CONFLICT', 'Generated media does not match the reserved content.');
  }
}

async function copyValidateAndAccept(
  projectRoot: string,
  stagingPath: string,
  operation: ArtifactImportOperation,
  grant: TrustedFileGrant,
): Promise<IngestedArtifactObject> {
  const source = await open(
    grant.sourcePath,
    fileConstants.O_RDONLY | (fileConstants.O_NOFOLLOW ?? 0),
  );
  let destination: Awaited<ReturnType<typeof open>> | undefined;

  try {
    const sourceBefore = await source.stat();

    if (
      !sourceBefore.isFile() ||
      sourceBefore.size !== operation.expectedByteSize ||
      Math.trunc(sourceBefore.mtimeMs) !== operation.expectedModifiedAtMilliseconds
    ) {
      throw new ArtifactError('CONFLICT', 'Selected file changed before import.');
    }

    destination = await open(
      stagingPath,
      fileConstants.O_CREAT | fileConstants.O_EXCL | fileConstants.O_WRONLY,
      0o600,
    );
    const hash = createHash('sha256');
    const header = Buffer.alloc(Math.min(512, operation.expectedByteSize));
    const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, operation.expectedByteSize));
    const textValidator = createTextValidator(grant.displayName);
    let offset = 0;

    while (offset < operation.expectedByteSize) {
      const readLength = Math.min(buffer.length, operation.expectedByteSize - offset);
      const { bytesRead } = await source.read(buffer, 0, readLength, offset);

      if (bytesRead === 0) {
        throw new ArtifactError('CONFLICT', 'Selected file changed during import.');
      }

      hash.update(buffer.subarray(0, bytesRead));
      validateTextChunk(textValidator, buffer.subarray(0, bytesRead));
      if (offset < header.length) {
        buffer.copy(header, offset, 0, Math.min(bytesRead, header.length - offset));
      }
      let written = 0;

      while (written < bytesRead) {
        const result = await destination.write(
          buffer,
          written,
          bytesRead - written,
          offset + written,
        );
        written += result.bytesWritten;
      }

      offset += bytesRead;
    }

    finishTextValidation(textValidator);

    const sourceAfter = await source.stat();

    if (
      sourceAfter.size !== sourceBefore.size ||
      Math.trunc(sourceAfter.mtimeMs) !== Math.trunc(sourceBefore.mtimeMs)
    ) {
      throw new ArtifactError('CONFLICT', 'Selected file changed during import.');
    }

    await destination.sync();
    const mediaType = detectMediaType(header, grant.displayName);
    const ingested = {
      byteSize: offset,
      mediaType,
      relativePath: '',
      sha256: hash.digest('hex'),
    } satisfies IngestedArtifactObject;
    await destination.close();
    destination = undefined;
    return acceptStaging(projectRoot, stagingPath, ingested);
  } catch (error) {
    throw error instanceof ArtifactError
      ? error
      : new ArtifactError('DEPENDENCY_ERROR', 'Artifact file could not be imported.', true, {
          cause: error,
        });
  } finally {
    await destination?.close();
    await source.close();
  }
}

async function describeExistingStaging(
  stagingPath: string,
  operation: ArtifactGeneratedOperation | ArtifactImportOperation,
): Promise<IngestedArtifactObject | undefined> {
  let stagingStat;

  try {
    stagingStat = await lstat(stagingPath);
  } catch (error) {
    if (isNotFoundError(error)) {
      return undefined;
    }

    throw error;
  }

  if (stagingStat.isSymbolicLink() || !stagingStat.isFile()) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact staging entry is invalid.');
  }

  if (stagingStat.size !== operation.expectedByteSize) {
    return undefined;
  }

  return describeFile(stagingPath, operation.displayName, stagingStat.size);
}

async function acceptStaging(
  projectRoot: string,
  stagingPath: string,
  artifact: IngestedArtifactObject,
): Promise<IngestedArtifactObject> {
  const prefix = artifact.sha256.slice(0, 2);
  const objectDirectory = resolveWithinProject(projectRoot, `artifacts/objects/sha256/${prefix}`);
  await ensureDirectory(projectRoot, objectDirectory);
  const relativePath = `artifacts/objects/sha256/${prefix}/${artifact.sha256}`;
  const objectPath = resolveWithinProject(projectRoot, relativePath);

  try {
    await link(stagingPath, objectPath);
  } catch (error) {
    if (!isAlreadyExistsError(error)) {
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact object could not be accepted.', true, {
        cause: error,
      });
    }

    const existing = await lstat(objectPath);

    if (existing.isSymbolicLink() || !existing.isFile() || existing.size !== artifact.byteSize) {
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact object integrity check failed.');
    }

    const existingHash = (await describeFile(objectPath, artifact.mediaType, existing.size)).sha256;

    if (existingHash !== artifact.sha256) {
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact object integrity check failed.');
    }
  }

  return { ...artifact, relativePath };
}

async function describeFile(
  filePath: string,
  displayNameOrMediaType: string,
  byteSize: number,
): Promise<IngestedArtifactObject> {
  const file = await open(filePath, fileConstants.O_RDONLY | (fileConstants.O_NOFOLLOW ?? 0));
  try {
    const hash = createHash('sha256');
    const header = Buffer.alloc(Math.min(512, byteSize));
    const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, byteSize));
    const textValidator = createTextValidator(displayNameOrMediaType);
    let offset = 0;

    while (offset < byteSize) {
      const { bytesRead } = await file.read(
        buffer,
        0,
        Math.min(buffer.length, byteSize - offset),
        offset,
      );
      if (bytesRead === 0) {
        throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact file is incomplete.');
      }
      hash.update(buffer.subarray(0, bytesRead));
      validateTextChunk(textValidator, buffer.subarray(0, bytesRead));
      if (offset < header.length) {
        buffer.copy(header, offset, 0, Math.min(bytesRead, header.length - offset));
      }
      offset += bytesRead;
    }

    finishTextValidation(textValidator);

    const mediaType = displayNameOrMediaType.includes('/')
      ? (displayNameOrMediaType as ArtifactMediaType)
      : detectMediaType(header, displayNameOrMediaType);
    return { byteSize: offset, mediaType, relativePath: '', sha256: hash.digest('hex') };
  } finally {
    await file.close();
  }
}

function detectMediaType(header: Uint8Array, displayName: string): ArtifactMediaType {
  const extension = path.extname(displayName).toLowerCase();

  if (startsWith(header, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(header, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (ascii(header, 0, 6) === 'GIF87a' || ascii(header, 0, 6) === 'GIF89a') return 'image/gif';
  if (ascii(header, 0, 4) === 'RIFF' && ascii(header, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(header, 0, 4) === 'RIFF' && ascii(header, 8, 4) === 'WAVE') return 'audio/wav';
  if (ascii(header, 0, 3) === 'ID3' || (header[0] === 0xff && ((header[1] ?? 0) & 0xe0) === 0xe0)) {
    return 'audio/mpeg';
  }
  if (ascii(header, 0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(header, 4, 4) === 'ftyp') return extension === '.mov' ? 'video/quicktime' : 'video/mp4';

  const textType = TEXT_EXTENSIONS.get(extension as '.markdown' | '.md' | '.txt');

  if (textType !== undefined) return textType;

  throw new ArtifactError('VALIDATION_ERROR', 'Artifact media type is not supported.');
}

function createTextValidator(displayNameOrMediaType: string): TextDecoder | undefined {
  const isTextMediaType =
    displayNameOrMediaType === 'text/markdown' || displayNameOrMediaType === 'text/plain';
  const hasTextExtension = TEXT_EXTENSIONS.has(
    path.extname(displayNameOrMediaType).toLowerCase() as '.markdown' | '.md' | '.txt',
  );
  return isTextMediaType || hasTextExtension
    ? new TextDecoder('utf-8', { fatal: true })
    : undefined;
}

function validateTextChunk(decoder: TextDecoder | undefined, chunk: Uint8Array): void {
  if (decoder === undefined) return;

  if (chunk.includes(0)) {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact text content is invalid.');
  }

  try {
    decoder.decode(chunk, { stream: true });
  } catch {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact text content is not valid UTF-8.');
  }
}

function finishTextValidation(decoder: TextDecoder | undefined): void {
  if (decoder === undefined) return;

  try {
    decoder.decode();
  } catch {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact text content is not valid UTF-8.');
  }
}

async function resolveStagingPath(projectRoot: string, stagingFileName: string): Promise<string> {
  if (
    stagingFileName.length === 0 ||
    stagingFileName === '.' ||
    stagingFileName === '..' ||
    path.basename(stagingFileName) !== stagingFileName ||
    stagingFileName.includes('/') ||
    stagingFileName.includes('\\')
  ) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact staging reference is invalid.');
  }

  const stagingDirectory = resolveWithinProject(projectRoot, 'artifacts/staging');
  await ensureDirectory(projectRoot, stagingDirectory);
  const stagingPath = resolveWithinProject(projectRoot, `artifacts/staging/${stagingFileName}`);
  return stagingPath;
}

async function ensureDirectory(projectRoot: string, directory: string): Promise<void> {
  const relative = path.relative(projectRoot, directory);
  let current = projectRoot;

  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      await mkdir(current);
    } catch (error) {
      if (!isAlreadyExistsError(error)) throw error;
    }
    const entry = await lstat(current);
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact Store directory is invalid.');
    }
    const actual = await realpath(current);
    if (!isWithin(projectRoot, actual)) {
      throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact Store escaped the project root.');
    }
  }
}

function resolveWithinProject(projectRoot: string, relativePath: string): string {
  if (path.isAbsolute(relativePath)) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact path must be project-relative.');
  }

  const resolved = path.resolve(projectRoot, relativePath);
  if (!isWithin(projectRoot, resolved)) {
    throw new ArtifactError('DEPENDENCY_ERROR', 'Artifact path escaped the project root.');
  }
  return resolved;
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
  );
}

async function safeRemoveStaging(projectRoot: string, stagingPath: string): Promise<void> {
  if (!isWithin(projectRoot, stagingPath)) return;
  await rm(stagingPath, { force: true });
}

function assertGrantMatchesOperation(
  operation: ArtifactImportOperation,
  grant: TrustedFileGrant,
): void {
  if (
    grant.grantId.length === 0 ||
    grant.displayName !== operation.displayName ||
    grant.byteSize !== operation.expectedByteSize ||
    grant.modifiedAtMilliseconds !== operation.expectedModifiedAtMilliseconds
  ) {
    throw new ArtifactError('CONFLICT', 'File grant does not match the import request.');
  }
}

function startsWith(buffer: Uint8Array, bytes: readonly number[]): boolean {
  return bytes.every((byte, index) => buffer[index] === byte);
}

function ascii(buffer: Uint8Array, offset: number, length: number): string {
  return Buffer.from(buffer.subarray(offset, offset + length)).toString('ascii');
}

function isAlreadyExistsError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

function isNotFoundError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
