export const PROJECT_FORMAT_VERSION = 1 as const;

export type ProjectLifecycleState = 'active' | 'creating' | 'failed';
export type ProjectCreationSource = 'blank';
export type ProjectContentType =
  | 'advertisement'
  | 'dynamic-comic'
  | 'film-previsualization'
  | 'interactive-story'
  | 'short-drama'
  | 'story-video'
  | 'unspecified';
export type DeliveryContentFormTermId =
  | 'nos.delivery.form.advertisement'
  | 'nos.delivery.form.dynamic_comic'
  | 'nos.delivery.form.film_previsualization'
  | 'nos.delivery.form.interactive_story'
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

export interface ProjectBaseline {
  readonly aspectRatio: ProjectAspectRatio;
  readonly contentType: ProjectContentType;
  readonly language: ProjectLanguage;
  readonly primaryPlatform: ProjectPlatform;
  readonly privacy: ProjectPrivacy;
  readonly quality: ProjectQuality;
  readonly rights: ProjectRights;
  readonly structure: ProjectStructure;
}

export interface ProjectPackageSnapshot {
  readonly baseline: ProjectBaseline;
  readonly creationSource: ProjectCreationSource;
  readonly settingsVersion: number;
}

export interface ProjectRecord {
  readonly baseline: ProjectBaseline;
  readonly createdAt: string;
  readonly creationSource: ProjectCreationSource;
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
}

export interface ProjectDetails extends ProjectSummary, ProjectPackageSnapshot {}

export interface ProjectCreationIntent {
  readonly baseline: ProjectBaseline;
  readonly creationSource: ProjectCreationSource;
  readonly name: string;
}

const PROJECT_CONTENT_TYPES: readonly ProjectContentType[] = [
  'advertisement',
  'dynamic-comic',
  'film-previsualization',
  'interactive-story',
  'short-drama',
  'story-video',
  'unspecified',
];
const PROJECT_CONTENT_FORM_TERM_IDS: Readonly<
  Record<ProjectContentType, DeliveryContentFormTermId>
> = {
  advertisement: 'nos.delivery.form.advertisement',
  'dynamic-comic': 'nos.delivery.form.dynamic_comic',
  'film-previsualization': 'nos.delivery.form.film_previsualization',
  'interactive-story': 'nos.delivery.form.interactive_story',
  'short-drama': 'nos.delivery.form.short_drama',
  'story-video': 'nos.delivery.form.story_video',
  unspecified: 'nos.delivery.form.unspecified',
};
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

export const LEGACY_PROJECT_BASELINE: ProjectBaseline = {
  aspectRatio: '16:9',
  contentType: 'unspecified',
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

export function projectContentTypeToTermId(
  contentType: ProjectContentType,
): DeliveryContentFormTermId {
  return PROJECT_CONTENT_FORM_TERM_IDS[contentType];
}

export function normalizeProjectCreationIntent(
  input: ProjectCreationIntent,
): ProjectCreationIntent {
  if (input.creationSource !== 'blank') {
    throw new WorkspaceProjectError('VALIDATION_ERROR', 'Project creation source is invalid.');
  }

  return {
    baseline: normalizeProjectBaseline(input.baseline),
    creationSource: input.creationSource,
    name: normalizeProjectName(input.name),
  };
}

export function projectCreationIntentFingerprint(intent: ProjectCreationIntent): string {
  const structure =
    intent.baseline.structure.kind === 'single'
      ? {
          kind: intent.baseline.structure.kind,
          targetDurationSeconds: intent.baseline.structure.targetDurationSeconds,
        }
      : {
          kind: intent.baseline.structure.kind,
          targetEpisodeCount: intent.baseline.structure.targetEpisodeCount,
          targetEpisodeDurationSeconds: intent.baseline.structure.targetEpisodeDurationSeconds,
        };

  return JSON.stringify({
    aspectRatio: intent.baseline.aspectRatio,
    contentType: intent.baseline.contentType,
    creationSource: intent.creationSource,
    language: intent.baseline.language,
    name: intent.name,
    primaryPlatform: intent.baseline.primaryPlatform,
    privacy: intent.baseline.privacy,
    quality: intent.baseline.quality,
    rights: intent.baseline.rights,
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
  };
}

export function toProjectDetails(
  record: ProjectRecord,
  snapshot: ProjectPackageSnapshot,
): ProjectDetails {
  return {
    ...toProjectSummary(record),
    ...snapshot,
  };
}

function normalizeProjectBaseline(baseline: ProjectBaseline): ProjectBaseline {
  assertIncluded(PROJECT_ASPECT_RATIOS, baseline.aspectRatio, 'Project aspect ratio is invalid.');
  assertIncluded(PROJECT_CONTENT_TYPES, baseline.contentType, 'Project content type is invalid.');
  assertIncluded(PROJECT_LANGUAGES, baseline.language, 'Project language is invalid.');
  assertIncluded(PROJECT_PLATFORMS, baseline.primaryPlatform, 'Project platform is invalid.');
  assertIncluded(PROJECT_PRIVACY_VALUES, baseline.privacy, 'Project privacy is invalid.');
  assertIncluded(PROJECT_QUALITIES, baseline.quality, 'Project quality is invalid.');
  assertIncluded(PROJECT_RIGHTS_VALUES, baseline.rights, 'Project rights are invalid.');

  if (baseline.structure.kind === 'single') {
    assertIntegerRange(
      baseline.structure.targetDurationSeconds,
      15,
      14_400,
      'Project duration is invalid.',
    );
    return {
      ...baseline,
      structure: {
        kind: 'single',
        targetDurationSeconds: baseline.structure.targetDurationSeconds,
      },
    };
  }

  if (baseline.structure.kind === 'series') {
    assertIntegerRange(
      baseline.structure.targetEpisodeCount,
      1,
      1_000,
      'Project episode count is invalid.',
    );
    assertIntegerRange(
      baseline.structure.targetEpisodeDurationSeconds,
      15,
      3_600,
      'Project episode duration is invalid.',
    );
    return {
      ...baseline,
      structure: {
        kind: 'series',
        targetEpisodeCount: baseline.structure.targetEpisodeCount,
        targetEpisodeDurationSeconds: baseline.structure.targetEpisodeDurationSeconds,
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
