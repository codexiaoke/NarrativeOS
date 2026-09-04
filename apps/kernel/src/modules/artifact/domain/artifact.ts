export const MAX_ARTIFACT_BYTE_SIZE = 2_147_483_648;

export type ArtifactMediaType =
  | 'application/pdf'
  | 'audio/mpeg'
  | 'audio/wav'
  | 'image/gif'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'text/markdown'
  | 'text/plain'
  | 'video/mp4'
  | 'video/quicktime';
export type GeneratedArtifactMediaType = Extract<
  ArtifactMediaType,
  | 'audio/mpeg'
  | 'audio/wav'
  | 'image/gif'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'video/mp4'
  | 'video/quicktime'
>;
export type ArtifactState = 'active' | 'trashed';
export type ArtifactListState = ArtifactState | 'all';

export interface ArtifactRecord {
  readonly artifactId: string;
  readonly byteSize: number;
  readonly displayName: string;
  readonly importedAt: string;
  readonly mediaType: ArtifactMediaType;
  readonly relativePath: string;
  readonly sha256: string;
  readonly state: ArtifactState;
  readonly storeId: string;
  readonly trashedAt: string | null;
}

export type PublicArtifactRecord = Omit<ArtifactRecord, 'relativePath'>;

export interface TrustedFileGrant {
  readonly byteSize: number;
  readonly displayName: string;
  readonly expiresAt: string;
  readonly grantId: string;
  readonly modifiedAtMilliseconds: number;
  readonly sourcePath: string;
}

export interface ArtifactImportIntent {
  readonly displayName: string;
  readonly expectedByteSize: number;
  readonly expectedModifiedAtMilliseconds: number;
}

export type ArtifactImportState = 'failed' | 'pending' | 'processing' | 'succeeded';

export interface ArtifactImportOperation extends ArtifactImportIntent {
  readonly artifactId: string | null;
  readonly failureCode: string | null;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly stagingFileName: string;
  readonly state: ArtifactImportState;
}

export interface GeneratedArtifactProvenance {
  readonly modelId: string;
  readonly promptHash: string;
  readonly providerId: string;
  readonly source: 'media_generation';
  readonly sourceRef: string;
}

export interface GeneratedArtifactIntent {
  readonly displayName: string;
  readonly expectedByteSize: number;
  readonly expectedMediaType: GeneratedArtifactMediaType;
  readonly expectedSha256: string;
  readonly provenance: GeneratedArtifactProvenance;
}

export interface ArtifactGeneratedOperation extends GeneratedArtifactIntent {
  readonly artifactId: string | null;
  readonly failureCode: string | null;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly stagingFileName: string;
  readonly state: ArtifactImportState;
}

export function normalizeArtifactDisplayName(value: string): string {
  const normalized = value.trim();

  if (
    normalized.length === 0 ||
    normalized.length > 255 ||
    normalized.includes('/') ||
    normalized.includes('\\') ||
    Array.from(normalized).some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint <= 31 || codePoint === 127;
    })
  ) {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact display name is invalid.');
  }

  return normalized;
}

export function normalizeArtifactImportIntent(intent: ArtifactImportIntent): ArtifactImportIntent {
  if (
    !Number.isSafeInteger(intent.expectedByteSize) ||
    intent.expectedByteSize < 1 ||
    intent.expectedByteSize > MAX_ARTIFACT_BYTE_SIZE
  ) {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact file size is not supported.');
  }

  if (
    !Number.isSafeInteger(intent.expectedModifiedAtMilliseconds) ||
    intent.expectedModifiedAtMilliseconds < 0
  ) {
    throw new ArtifactError('VALIDATION_ERROR', 'Artifact file metadata is invalid.');
  }

  return {
    displayName: normalizeArtifactDisplayName(intent.displayName),
    expectedByteSize: intent.expectedByteSize,
    expectedModifiedAtMilliseconds: intent.expectedModifiedAtMilliseconds,
  };
}

export function artifactImportIntentFingerprint(intent: ArtifactImportIntent): string {
  return JSON.stringify(normalizeArtifactImportIntent(intent));
}

export function normalizeGeneratedArtifactIntent(
  intent: GeneratedArtifactIntent,
): GeneratedArtifactIntent {
  if (
    !Number.isSafeInteger(intent.expectedByteSize) ||
    intent.expectedByteSize < 1 ||
    intent.expectedByteSize > MAX_ARTIFACT_BYTE_SIZE
  ) {
    throw new ArtifactError('VALIDATION_ERROR', 'Generated Artifact size is not supported.');
  }
  if (
    ![
      'audio/mpeg',
      'audio/wav',
      'image/gif',
      'image/jpeg',
      'image/png',
      'image/webp',
      'video/mp4',
      'video/quicktime',
    ].includes(intent.expectedMediaType)
  ) {
    throw new ArtifactError('VALIDATION_ERROR', 'Generated Artifact media type is not supported.');
  }
  const expectedSha256 = intent.expectedSha256.toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(expectedSha256)) {
    throw new ArtifactError('VALIDATION_ERROR', 'Generated Artifact hash is invalid.');
  }
  const provenance = {
    modelId: normalizeGeneratedIdentity(intent.provenance.modelId, 240),
    promptHash: intent.provenance.promptHash.toLowerCase(),
    providerId: normalizeGeneratedIdentity(intent.provenance.providerId, 120),
    source: intent.provenance.source,
    sourceRef: normalizeGeneratedIdentity(intent.provenance.sourceRef, 180),
  } satisfies GeneratedArtifactProvenance;
  if (provenance.source !== 'media_generation' || !/^[a-f0-9]{64}$/u.test(provenance.promptHash)) {
    throw new ArtifactError('VALIDATION_ERROR', 'Generated Artifact provenance is invalid.');
  }
  return {
    displayName: normalizeArtifactDisplayName(intent.displayName),
    expectedByteSize: intent.expectedByteSize,
    expectedMediaType: intent.expectedMediaType,
    expectedSha256,
    provenance,
  };
}

export function artifactGeneratedIntentFingerprint(intent: GeneratedArtifactIntent): string {
  return JSON.stringify(normalizeGeneratedArtifactIntent(intent));
}

export function projectArtifactStoreId(projectId: string): string {
  return `project:${projectId}`;
}

export function toPublicArtifactRecord(record: ArtifactRecord): PublicArtifactRecord {
  return {
    artifactId: record.artifactId,
    byteSize: record.byteSize,
    displayName: record.displayName,
    importedAt: record.importedAt,
    mediaType: record.mediaType,
    sha256: record.sha256,
    state: record.state,
    storeId: record.storeId,
    trashedAt: record.trashedAt,
  };
}

export type ArtifactErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class ArtifactError extends Error {
  public constructor(
    public readonly code: ArtifactErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ArtifactError';
  }
}

function normalizeGeneratedIdentity(value: string, maximumLength: number): string {
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximumLength) {
    throw new ArtifactError('VALIDATION_ERROR', 'Generated Artifact provenance is invalid.');
  }
  return normalized;
}
