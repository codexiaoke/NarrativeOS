export const CREATIVE_DOCUMENT_TYPES = [
  'project_brief',
  'story_design',
  'character_design',
  'character_relationships',
  'episode_storyline',
  'episode_screenplay',
  'character_visual',
  'directing_plan',
  'storyboard_plan',
  'production_prompt',
  'production_design',
] as const;

export type CreativeDocumentType = (typeof CREATIVE_DOCUMENT_TYPES)[number];
export type CreativeDocumentAuthorType = 'agent' | 'system' | 'user';
export type JsonPrimitive = boolean | null | number | string;
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[];
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

export interface CreativeDocumentDependency {
  readonly dependencyKind: string;
  readonly targetDocumentId: string;
  readonly targetVersionId: string;
}

export interface CreativeDocumentVersion {
  readonly authorType: CreativeDocumentAuthorType;
  readonly changeSet: JsonObject;
  readonly changeSummary: string;
  readonly content: JsonObject;
  readonly createdAt: string;
  readonly dependencies: readonly CreativeDocumentDependency[];
  readonly documentId: string;
  readonly modelId: string | null;
  readonly parentVersionId: string | null;
  readonly providerId: string | null;
  readonly skillName: string | null;
  readonly skillVersion: string | null;
  readonly versionId: string;
  readonly versionNumber: number;
}

export interface CreativeDocument {
  readonly createdAt: string;
  readonly current: CreativeDocumentVersion;
  readonly documentId: string;
  readonly documentKey: string;
  readonly documentType: CreativeDocumentType;
  readonly projectId: string;
  readonly updatedAt: string;
}

export interface CreativeDocumentCommittedEvent {
  readonly documentId: string;
  readonly documentKey: string;
  readonly documentType: CreativeDocumentType;
  readonly eventId: string;
  readonly eventType: 'creative-document.committed';
  readonly occurredAt: string;
  readonly projectId: string;
  readonly versionId: string;
  readonly versionNumber: number;
}

export interface CreativeDocumentCommit {
  readonly document: CreativeDocument;
  /** Null when the command reused unchanged content and dependencies. */
  readonly event: CreativeDocumentCommittedEvent | null;
  readonly replayed: boolean;
}

export type CreativeDocumentErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class CreativeDocumentError extends Error {
  public readonly retryable = false;

  public constructor(
    public readonly code: CreativeDocumentErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'CreativeDocumentError';
  }
}

const DOCUMENT_KEY_PATTERN = /^(?:main|episode:[0-9]{4})$/u;
const IDENTIFIER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const MAX_JSON_BYTES = 2_097_152;

export function episodeDocumentKey(episodeNumber: number): string {
  if (!Number.isSafeInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 9_999) {
    throw new CreativeDocumentError('VALIDATION_ERROR', 'Episode number must be from 1 to 9999.');
  }
  return `episode:${episodeNumber.toString().padStart(4, '0')}`;
}

export function assertDocumentKey(documentKey: string): void {
  if (!DOCUMENT_KEY_PATTERN.test(documentKey)) {
    throw new CreativeDocumentError('VALIDATION_ERROR', 'Creative document key is invalid.');
  }
}

export function assertIdentifier(value: string, label: string): void {
  if (!IDENTIFIER_PATTERN.test(value)) {
    throw new CreativeDocumentError('VALIDATION_ERROR', `${label} is invalid.`);
  }
}

export function assertCreativeDocumentType(value: string): asserts value is CreativeDocumentType {
  if (!(CREATIVE_DOCUMENT_TYPES as readonly string[]).includes(value)) {
    throw new CreativeDocumentError('VALIDATION_ERROR', 'Creative document type is invalid.');
  }
}

export function normalizeJsonObject(value: unknown, label: string): JsonObject {
  if (!isJsonObject(value)) {
    throw new CreativeDocumentError('VALIDATION_ERROR', `${label} must be a JSON object.`);
  }
  const serialized = canonicalJson(value);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_JSON_BYTES) {
    throw new CreativeDocumentError('VALIDATION_ERROR', `${label} is too large.`);
  }
  return JSON.parse(serialized) as JsonObject;
}

export function canonicalJson(value: JsonValue): string {
  return JSON.stringify(sortJson(value));
}

function isJsonObject(value: unknown): value is JsonObject {
  return isJsonValue(value) && !Array.isArray(value) && value !== null;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return true;
  }
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value !== 'object') return false;
  return Object.entries(value).every(([, entry]) => isJsonValue(entry));
}

function sortJson(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortJson(entry)]),
  );
}
