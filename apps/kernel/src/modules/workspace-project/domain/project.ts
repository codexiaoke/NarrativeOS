import {
  normalizeProjectCreativeBrief,
  type ProjectCreativeBrief,
  type ProjectCreativeBriefVersion,
} from '@narrativeos/contracts';

export const PROJECT_FORMAT_VERSION = 1 as const;
export const CORE_DELIVERY_VOCABULARY_RELEASE_ID = 'nos.core.creative:v1' as const;

export type ProjectLifecycleState = 'active' | 'creating' | 'failed';
export type ProjectCreationSource = 'blank';
export type DeliveryContentFormTermId =
  | 'nos.delivery.form.advertisement'
  | 'nos.delivery.form.animation'
  | 'nos.delivery.form.dynamic_comic'
  | 'nos.delivery.form.film'
  | 'nos.delivery.form.film_previsualization'
  | 'nos.delivery.form.interactive_story'
  | 'nos.delivery.form.series'
  | 'nos.delivery.form.short_drama'
  | 'nos.delivery.form.story_video'
  | 'nos.delivery.form.unspecified';
export type ProjectPlatform =
  | 'bilibili'
  | 'douyin'
  | 'kuaishou'
  | 'other'
  | 'tiktok'
  | 'undecided'
  | 'wechat-channels'
  | 'xiaohongshu'
  | 'youtube';
export type ProjectLanguage = 'en' | 'ja' | 'ko' | 'other' | 'zh-CN' | 'zh-TW';
export type ProjectAspectRatio = '1:1' | '4:3' | '9:16' | '16:9' | 'other';
export type ProjectQuality = 'draft' | 'premium' | 'standard';
export type ProjectPrivacy = 'cloud-allowed' | 'hybrid' | 'local-only';
export type ProjectRights = 'authorized' | 'original' | 'pending' | 'unknown';
export type ProjectStructure =
  | { readonly kind: 'single'; readonly targetDurationSeconds: number }
  | {
      readonly kind: 'series';
      readonly targetEpisodeCount: number;
      readonly targetEpisodeDurationSeconds: number;
    };

export interface DeliveryClassificationSelection {
  readonly aspectRatio: ProjectAspectRatio;
  readonly contentFormTermId: DeliveryContentFormTermId;
  readonly language: ProjectLanguage;
  readonly primaryPlatform: ProjectPlatform;
  readonly privacy: ProjectPrivacy;
  readonly quality: ProjectQuality;
  readonly rights: ProjectRights;
  readonly structure: ProjectStructure;
}

export interface DeliveryClassificationVersion extends DeliveryClassificationSelection {
  readonly createdAt: string;
  readonly createdBy: 'user';
  readonly deliveryClassificationVersionId: string;
  readonly projectId: string;
  readonly provenance: 'user-confirmed';
  readonly reason: string;
  readonly reviewStatus: 'accepted';
  readonly version: number;
  readonly vocabularyReleaseId: typeof CORE_DELIVERY_VOCABULARY_RELEASE_ID;
}

export interface ProjectPackageSnapshot {
  readonly name?: string;
  readonly creativeBrief?: ProjectCreativeBriefVersion | undefined;
  readonly creationSource: ProjectCreationSource;
  readonly deliveryClassification: DeliveryClassificationVersion;
}

export interface ProjectRecord {
  readonly creativeBrief?: ProjectCreativeBrief | undefined;
  readonly createdAt: string;
  readonly creationSource: ProjectCreationSource;
  readonly deliveryClassification: DeliveryClassificationSelection;
  readonly deliveryClassificationVersionId: string;
  readonly failureCode: string | null;
  readonly formatVersion: typeof PROJECT_FORMAT_VERSION;
  readonly idempotencyKey: string;
  readonly intentFingerprint: string;
  readonly name: string;
  readonly projectId: string;
  readonly relativePath: string;
  readonly state: ProjectLifecycleState;
  readonly updatedAt: string;
  readonly workspaceId: string;
}

export interface ProjectSummary {
  readonly createdAt: string;
  readonly formatVersion: typeof PROJECT_FORMAT_VERSION;
  readonly name: string;
  readonly projectId: string;
  readonly status: 'active';
  readonly structure?: ProjectStructure;
}

export interface ProjectDetails extends ProjectSummary, Omit<ProjectPackageSnapshot, 'name'> {}

export interface ProjectCreationIntent {
  readonly creativeBrief?: ProjectCreativeBrief | undefined;
  readonly creationSource: ProjectCreationSource;
  readonly deliveryClassification: DeliveryClassificationSelection;
  readonly name: string;
}

const DELIVERY_CONTENT_FORM_TERM_IDS: readonly DeliveryContentFormTermId[] = [
  'nos.delivery.form.advertisement',
  'nos.delivery.form.animation',
  'nos.delivery.form.dynamic_comic',
  'nos.delivery.form.film',
  'nos.delivery.form.film_previsualization',
  'nos.delivery.form.interactive_story',
  'nos.delivery.form.series',
  'nos.delivery.form.short_drama',
  'nos.delivery.form.story_video',
  'nos.delivery.form.unspecified',
];
const PROJECT_PLATFORMS: readonly ProjectPlatform[] = [
  'bilibili',
  'douyin',
  'kuaishou',
  'other',
  'tiktok',
  'undecided',
  'wechat-channels',
  'xiaohongshu',
  'youtube',
];
const PROJECT_LANGUAGES: readonly ProjectLanguage[] = ['en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW'];
const PROJECT_ASPECT_RATIOS: readonly ProjectAspectRatio[] = [
  '1:1',
  '4:3',
  '9:16',
  '16:9',
  'other',
];
const PROJECT_QUALITIES: readonly ProjectQuality[] = ['draft', 'premium', 'standard'];
const PROJECT_PRIVACY_VALUES: readonly ProjectPrivacy[] = ['cloud-allowed', 'hybrid', 'local-only'];
const PROJECT_RIGHTS_VALUES: readonly ProjectRights[] = [
  'authorized',
  'original',
  'pending',
  'unknown',
];

export const LEGACY_DELIVERY_CLASSIFICATION: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.unspecified',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'unknown',
  structure: { kind: 'single', targetDurationSeconds: 60 },
};

export function normalizeProjectName(value: string): string {
  const normalized = value.trim();

  if (normalized.length === 0 || normalized.length > 80) {
    throw new WorkspaceProjectError('VALIDATION_ERROR', 'Project name is invalid.');
  }

  return normalized;
}

export function normalizeProjectCreationIntent(
  input: ProjectCreationIntent,
): ProjectCreationIntent {
  if (input.creationSource !== 'blank') {
    throw new WorkspaceProjectError('VALIDATION_ERROR', 'Project creation source is invalid.');
  }

  return {
    creativeBrief: normalizeProjectCreativeBrief(input.creativeBrief),
    creationSource: input.creationSource,
    deliveryClassification: normalizeDeliveryClassification(input.deliveryClassification),
    name: normalizeProjectName(input.name),
  };
}

export function projectCreationIntentFingerprint(intent: ProjectCreationIntent): string {
  const structure =
    intent.deliveryClassification.structure.kind === 'single'
      ? {
          kind: intent.deliveryClassification.structure.kind,
          targetDurationSeconds: intent.deliveryClassification.structure.targetDurationSeconds,
        }
      : {
          kind: intent.deliveryClassification.structure.kind,
          targetEpisodeCount: intent.deliveryClassification.structure.targetEpisodeCount,
          targetEpisodeDurationSeconds:
            intent.deliveryClassification.structure.targetEpisodeDurationSeconds,
        };

  return JSON.stringify({
    creativeBrief: normalizeProjectCreativeBrief(intent.creativeBrief),
    aspectRatio: intent.deliveryClassification.aspectRatio,
    contentFormTermId: intent.deliveryClassification.contentFormTermId,
    creationSource: intent.creationSource,
    language: intent.deliveryClassification.language,
    name: intent.name,
    primaryPlatform: intent.deliveryClassification.primaryPlatform,
    privacy: intent.deliveryClassification.privacy,
    quality: intent.deliveryClassification.quality,
    rights: intent.deliveryClassification.rights,
    structure,
  });
}

export function projectRelativePath(projectId: string): string {
  return `projects/${projectId}.nosproj`;
}

export function toProjectSummary(record: ProjectRecord): ProjectSummary {
  if (record.state !== 'active') {
    throw new WorkspaceProjectError('INTERNAL_ERROR', 'Project is not active.');
  }

  return {
    createdAt: record.createdAt,
    formatVersion: record.formatVersion,
    name: record.name,
    projectId: record.projectId,
    status: 'active',
    structure: record.deliveryClassification.structure,
  };
}

export function toProjectDetails(
  record: ProjectRecord,
  snapshot: ProjectPackageSnapshot,
): ProjectDetails {
  return {
    ...toProjectSummary(record),
    ...snapshot,
    structure: snapshot.deliveryClassification.structure,
  };
}

function normalizeDeliveryClassification(
  classification: DeliveryClassificationSelection,
): DeliveryClassificationSelection {
  assertIncluded(
    PROJECT_ASPECT_RATIOS,
    classification.aspectRatio,
    'Project aspect ratio is invalid.',
  );
  assertIncluded(
    DELIVERY_CONTENT_FORM_TERM_IDS,
    classification.contentFormTermId,
    'Delivery Content Form is invalid.',
  );
  assertIncluded(PROJECT_LANGUAGES, classification.language, 'Project language is invalid.');
  assertIncluded(PROJECT_PLATFORMS, classification.primaryPlatform, 'Project platform is invalid.');
  assertIncluded(PROJECT_PRIVACY_VALUES, classification.privacy, 'Project privacy is invalid.');
  assertIncluded(PROJECT_QUALITIES, classification.quality, 'Project quality is invalid.');
  assertIncluded(PROJECT_RIGHTS_VALUES, classification.rights, 'Project rights are invalid.');

  if (classification.structure.kind === 'single') {
    assertIntegerRange(
      classification.structure.targetDurationSeconds,
      15,
      14_400,
      'Project duration is invalid.',
    );
    return {
      ...classification,
      structure: {
        kind: 'single',
        targetDurationSeconds: classification.structure.targetDurationSeconds,
      },
    };
  }

  if (classification.structure.kind === 'series') {
    assertIntegerRange(
      classification.structure.targetEpisodeCount,
      1,
      1_000,
      'Project episode count is invalid.',
    );
    assertIntegerRange(
      classification.structure.targetEpisodeDurationSeconds,
      15,
      3_600,
      'Project episode duration is invalid.',
    );
    return {
      ...classification,
      structure: {
        kind: 'series',
        targetEpisodeCount: classification.structure.targetEpisodeCount,
        targetEpisodeDurationSeconds: classification.structure.targetEpisodeDurationSeconds,
      },
    };
  }

  throw new WorkspaceProjectError('VALIDATION_ERROR', 'Project structure is invalid.');
}

function assertIncluded<T extends string>(values: readonly T[], value: T, message: string): void {
  if (!values.includes(value)) {
    throw new WorkspaceProjectError('VALIDATION_ERROR', message);
  }
}

function assertIntegerRange(
  value: number,
  minimum: number,
  maximum: number,
  message: string,
): void {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new WorkspaceProjectError('VALIDATION_ERROR', message);
  }
}

export type WorkspaceProjectErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class WorkspaceProjectError extends Error {
  public constructor(
    public readonly code: WorkspaceProjectErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkspaceProjectError';
  }
}
