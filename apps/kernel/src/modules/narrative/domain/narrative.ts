export const CORE_NARRATIVE_ONTOLOGY_VERSION = 'core:narrative:v1' as const;

export type NarrativeMode = 'adaptation' | 'original';
export type SourceDocumentType = 'novel' | 'reference' | 'screenplay';
export type NarrativeRealizationType = 'prose' | 'screenplay';
export type NarrativeOperation =
  'initialize' | 'registerSourceDocument' | 'registerTargetRealization';

export interface NarrativeArtifactRef {
  readonly artifactId: string;
  readonly byteSize: number;
  readonly displayName: string;
  readonly mediaType: 'application/pdf' | 'text/markdown' | 'text/plain';
  readonly sha256: string;
  readonly storeId: string;
}

export interface NarrativeCommandReceipt {
  readonly intentFingerprint: string;
  readonly operation: NarrativeOperation;
}

export interface InitializeNarrativeIntent {
  readonly logline: string;
  readonly mode: NarrativeMode;
  readonly projectId: string;
  readonly title: string;
}

export interface RegisterSourceDocumentIntent {
  readonly artifactId: string;
  readonly projectId: string;
  readonly sourceDocumentType: SourceDocumentType;
  readonly title: string;
}

export interface RegisterTargetRealizationIntent {
  readonly artifactId: string;
  readonly projectId: string;
  readonly realizationType: NarrativeRealizationType;
  readonly title: string;
}

export function normalizeNarrativeTitle(value: string): string {
  return normalizeText(value, 120, 'Narrative title is invalid.');
}

export function normalizeNarrativeLogline(value: string): string {
  return normalizeText(value, 500, 'Narrative logline is invalid.');
}

export function narrativeIntentFingerprint(intent: object): string {
  return JSON.stringify(sortJson(intent));
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortJson(entry)]),
  );
}

export function assertDocumentArtifact(artifact: {
  readonly artifactId: string;
  readonly byteSize: number;
  readonly displayName: string;
  readonly mediaType: string;
  readonly sha256: string;
  readonly storeId: string;
}): NarrativeArtifactRef {
  if (
    artifact.mediaType !== 'application/pdf' &&
    artifact.mediaType !== 'text/markdown' &&
    artifact.mediaType !== 'text/plain'
  ) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      'Narrative registration requires an active TXT, Markdown, or PDF Artifact.',
    );
  }

  return {
    artifactId: artifact.artifactId,
    byteSize: artifact.byteSize,
    displayName: artifact.displayName,
    mediaType: artifact.mediaType,
    sha256: artifact.sha256,
    storeId: artifact.storeId,
  };
}

function normalizeText(value: string, maximumLength: number, message: string): string {
  const normalized = value.trim();
  if (
    normalized.length === 0 ||
    normalized.length > maximumLength ||
    Array.from(normalized).some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (codePoint <= 31 && codePoint !== 10) || codePoint === 127;
    })
  ) {
    throw new NarrativeError('VALIDATION_ERROR', message);
  }
  return normalized;
}

export type NarrativeErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class NarrativeError extends Error {
  public constructor(
    public readonly code: NarrativeErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'NarrativeError';
  }
}
