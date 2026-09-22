import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  comfyUiImageBindingsSchema,
  comfyUiWorkflowInputIssue,
  characterReferenceInputIssue,
  characterReferenceFramingIssue,
  characterReferenceSnapshotSchema,
  characterVisualDocumentContentSchema,
  type ComfyUiWorkflowValues,
  type WorkflowManifest,
  type WorkflowProfileVersion,
  mediaAssetBindingSchema,
  mediaAssetSchema,
  mediaGenerationAttemptSchema,
  mediaGenerationCandidateSchema,
  mediaGenerationConnectionSchema,
  mediaGenerationJobSchema,
  mediaGenerationPresetSchema,
  mediaGenerationWorkspaceSchema,
  mediaPromptTemplateSchema,
  type MediaAsset,
  type MediaAssetVersion,
  type MediaGenerationAttempt,
  type MediaGenerationCandidate,
  type MediaGenerationConnection,
  type MediaGenerationDeploymentMode,
  type MediaGenerationJob,
  type MediaGenerationJobStatus,
  type MediaGenerationMediaKind,
  type MediaGenerationPreset,
  type MediaGenerationTargetType,
  type MediaGenerationWorkspace,
  type MediaPromptTemplate,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import { canonicalJson, normalizeJsonObject, type JsonObject } from '../../creative-document';
import type { ProjectScopeResolver } from '../../creative-document/application/ports';
import { MediaGenerationError } from '../domain/media-generation-error';

const WORKSPACE_MIGRATION_ID = '0009_workspace_media_generation_connection_proxy';
const PROJECT_MIGRATION_ID = '0066_project_media_generation';

interface ConnectionRow {
  readonly baseUrl: string;
  readonly capabilitySnapshotJson: string;
  readonly connectorType: 'comfyui';
  readonly createdAt: string;
  readonly credentialRef: string | null;
  readonly deploymentMode: MediaGenerationDeploymentMode;
  readonly id: string;
  readonly isDefault: 0 | 1;
  readonly lastCheckedAt: string | null;
  readonly name: string;
  readonly proxyUrl: string;
  readonly status: MediaGenerationConnection['status'];
  readonly updatedAt: string;
}

interface PromptTemplateRow {
  readonly changeSummary: string;
  readonly createdAt: string;
  readonly currentCreatedAt: string;
  readonly id: string;
  readonly locale: MediaPromptTemplate['locale'];
  readonly mediaKind: MediaGenerationMediaKind;
  readonly name: string;
  readonly negativeTemplate: string;
  readonly parentVersionId: string | null;
  readonly positiveTemplate: string;
  readonly projectId: string;
  readonly projectTypeConstraintsJson: string;
  readonly scope: MediaPromptTemplate['scope'];
  readonly sourceType: MediaPromptTemplate['sourceType'];
  readonly updatedAt: string;
  readonly variableSchemaJson: string;
  readonly version: number;
  readonly versionId: string;
}

interface PresetRow {
  readonly changeSummary: string;
  readonly connectionId: string | null;
  readonly createdAt: string;
  readonly currentCreatedAt: string;
  readonly defaultParametersJson: string;
  readonly id: string;
  readonly mediaKind: MediaGenerationMediaKind;
  readonly name: string;
  readonly parentVersionId: string | null;
  readonly projectId: string;
  readonly promptTemplateVersionId: string;
  readonly supportedTargetTypesJson: string;
  readonly updatedAt: string;
  readonly version: number;
  readonly versionId: string;
  readonly workflowProfileVersionId: string | null;
}

interface JobRow {
  readonly connectorType: 'comfyui';
  readonly contextSnapshotJson: string;
  readonly createdAt: string;
  readonly effectiveNegativePrompt: string;
  readonly effectivePositivePrompt: string;
  readonly finishedAt: string | null;
  readonly id: string;
  readonly parametersSnapshotJson: string;
  readonly presetVersionId: string;
  readonly projectId: string;
  readonly role: string;
  readonly status: MediaGenerationJobStatus;
  readonly targetId: string;
  readonly targetType: MediaGenerationTargetType;
  readonly updatedAt: string;
  readonly workflowProfileVersionId: string;
}

interface AttemptRow {
  readonly attemptNumber: number;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly externalJobId: string | null;
  readonly externalMetadataJson: string;
  readonly finishedAt: string | null;
  readonly id: string;
  readonly jobId: string;
  readonly progress: number;
  readonly startedAt: string;
  readonly status: MediaGenerationJobStatus;
}

interface CandidateRow {
  readonly artifactId: string;
  readonly createdAt: string;
  readonly height: number | null;
  readonly id: string;
  readonly jobId: string;
  readonly mediaKind: MediaGenerationMediaKind;
  readonly mediaType: MediaGenerationCandidate['mediaType'];
  readonly ordinal: number;
  readonly sha256: string;
  readonly status: MediaGenerationCandidate['status'];
  readonly width: number | null;
}

interface AssetRow {
  readonly artifactId: string;
  readonly candidateId: string;
  readonly createdAt: string;
  readonly currentCreatedAt: string;
  readonly generationSnapshotJson: string;
  readonly id: string;
  readonly mediaKind: MediaGenerationMediaKind;
  readonly name: string;
  readonly parentVersionId: string | null;
  readonly projectId: string;
  readonly state: MediaAsset['state'];
  readonly updatedAt: string;
  readonly version: number;
  readonly versionId: string;
}

interface AssetVersionRow {
  readonly artifactId: string;
  readonly assetId: string;
  readonly candidateId: string;
  readonly createdAt: string;
  readonly generationSnapshotJson: string;
  readonly parentVersionId: string | null;
  readonly version: number;
  readonly versionId: string;
}

interface BindingRow {
  readonly assetId: string;
  readonly boundAt: string;
  readonly id: string;
  readonly isPrimary: 0 | 1;
  readonly projectId: string;
  readonly role: string;
  readonly targetId: string;
  readonly targetType: MediaGenerationTargetType;
}

export interface SaveMediaGenerationConnectionInput {
  readonly baseUrl: string;
  readonly credentialRef: string | null;
  readonly deploymentMode: MediaGenerationDeploymentMode;
  readonly expectedUpdatedAt: string | null;
  readonly id?: string | undefined;
  readonly isDefault: boolean;
  readonly name: string;
  readonly proxyUrl: string;
}

export interface SaveMediaPromptTemplateInput {
  readonly changeSummary: string;
  readonly expectedCurrentVersionId: string | null;
  readonly id?: string | undefined;
  readonly locale: MediaPromptTemplate['locale'];
  readonly mediaKind: MediaGenerationMediaKind;
  readonly name: string;
  readonly negativeTemplate: string;
  readonly positiveTemplate: string;
  readonly projectId: string;
  readonly projectTypeConstraints: unknown;
  readonly scope: MediaPromptTemplate['scope'];
  readonly variableSchema: unknown;
}

export interface SaveMediaGenerationPresetInput {
  readonly changeSummary: string;
  readonly connectionId: string | null;
  readonly defaultParameters: unknown;
  readonly expectedCurrentVersionId: string | null;
  readonly id?: string | undefined;
  readonly mediaKind: MediaGenerationMediaKind;
  readonly name: string;
  readonly projectId: string;
  readonly promptTemplateVersionId: string;
  readonly supportedTargetTypes: readonly MediaGenerationTargetType[];
  readonly workflowProfileVersionId: string | null;
}

export interface CreateMediaGenerationJobInput {
  readonly contextSnapshot: unknown;
  readonly effectiveNegativePrompt: string;
  readonly effectivePositivePrompt: string;
  readonly idempotencyKey: string;
  readonly parametersSnapshot: unknown;
  readonly presetVersionId: string;
  readonly projectId: string;
  readonly role: string;
  readonly targetId: string;
  readonly targetType: MediaGenerationTargetType;
}

export class MediaGenerationService {
  public constructor(
    private readonly options: {
      readonly now?: () => string;
      readonly assertVideo?: (
        projectId: string,
        manifest: Pick<WorkflowManifest, 'inputSlots'>,
        input: ComfyUiWorkflowValues & { targetType?: string; targetId?: string },
        workflowProfileVersionId?: string,
      ) => Promise<void>;
      readonly projectScopes: ProjectScopeResolver;
      readonly workspaceRoot: string;
      readonly readWorkflowProfile: (
        projectId: string,
        profileVersionId: string,
      ) => Promise<{
        readonly manifest: Pick<WorkflowManifest, 'inputSlots'> &
          Partial<Pick<WorkflowManifest, 'capability'>>;
        readonly status: WorkflowProfileVersion['status'];
      }>;
    },
  ) {}

  public async getWorkspace(projectId: string): Promise<MediaGenerationWorkspace> {
    const workspace = this.#openWorkspace();
    const project = await this.#openProject(projectId);
    try {
      this.#ensureBuiltInTemplates(project, projectId);
      const connections = (workspace.prepare(CONNECTION_SELECT).all() as ConnectionRow[]).map(
        connectionFromRow,
      );
      const promptTemplates = (
        project
          .prepare(
            `${PROMPT_TEMPLATE_SELECT}
            WHERE t.project_id = ? ORDER BY t.updated_at DESC, t.template_id ASC`,
          )
          .all(projectId) as PromptTemplateRow[]
      ).map(promptTemplateFromRow);
      const presets = (
        project
          .prepare(`${PRESET_SELECT} WHERE p.project_id = ? ORDER BY p.updated_at DESC`)
          .all(projectId) as PresetRow[]
      ).map(presetFromRow);
      const jobs = (
        project
          .prepare(`${JOB_SELECT} WHERE project_id = ? ORDER BY created_at DESC LIMIT 1000`)
          .all(projectId) as JobRow[]
      ).map((row) => this.#jobFromRow(project, row));
      const assetRows = project
        .prepare(`${ASSET_SELECT} WHERE a.project_id = ? ORDER BY a.updated_at DESC`)
        .all(projectId) as AssetRow[];
      const versionRows = project
        .prepare(
          `${ASSET_VERSION_SELECT}
          JOIN media_assets a ON a.asset_id = v.asset_id
          WHERE a.project_id = ? ORDER BY v.asset_id, v.version_number DESC`,
        )
        .all(projectId) as AssetVersionRow[];
      const versionsByAsset = new Map<string, MediaAssetVersion[]>();
      for (const row of versionRows) {
        const versions = versionsByAsset.get(row.assetId) ?? [];
        versions.push(assetVersionFromRow(row));
        versionsByAsset.set(row.assetId, versions);
      }
      const assets = assetRows.map((row) => assetFromRow(row, versionsByAsset.get(row.id)));
      const bindings = (
        project
          .prepare(
            `SELECT binding_id AS id, project_id AS projectId, asset_id AS assetId,
              target_type AS targetType, target_id AS targetId, role,
              is_primary AS isPrimary, bound_at AS boundAt
            FROM media_asset_bindings WHERE project_id = ? ORDER BY bound_at DESC`,
          )
          .all(projectId) as BindingRow[]
      ).map(bindingFromRow);
      return mediaGenerationWorkspaceSchema.parse({
        assets,
        bindings,
        connections,
        jobs,
        presets,
        projectId,
        promptTemplates,
      });
    } finally {
      project.close();
      workspace.close();
    }
  }

  public saveConnection(input: SaveMediaGenerationConnectionInput): MediaGenerationConnection {
    const database = this.#openWorkspace();
    try {
      return database.transaction(() => {
        const id = input.id ?? randomUUID();
        const existing = database
          .prepare(`${CONNECTION_SELECT} WHERE connection_id = ?`)
          .get(id) as ConnectionRow | undefined;
        if ((existing?.updatedAt ?? null) !== input.expectedUpdatedAt) {
          conflict('生成服务连接已经变化，请刷新后重试。');
        }
        const baseUrl = normalizeBaseUrl(input.baseUrl);
        const proxyUrl = normalizeBaseUrl(input.proxyUrl);
        const name = requiredText(input.name, 120, '连接名称');
        const credentialRef = nullableText(input.credentialRef, 240, '凭据引用');
        const now = this.#now();
        if (input.isDefault) {
          database.prepare('UPDATE media_generation_connections SET is_default = 0').run();
        }
        if (existing === undefined) {
          database
            .prepare(
              `INSERT INTO media_generation_connections (
                connection_id, connector_type, name, deployment_mode, base_url, proxy_url,
                credential_ref, capability_snapshot_json, status, is_default,
                last_checked_at, created_at, updated_at
              ) VALUES (?, 'comfyui', ?, ?, ?, ?, ?, '{}', 'unverified', ?, NULL, ?, ?)`,
            )
            .run(
              id,
              name,
              input.deploymentMode,
              baseUrl,
              proxyUrl,
              credentialRef,
              input.isDefault ? 1 : 0,
              now,
              now,
            );
        } else {
          database
            .prepare(
              `UPDATE media_generation_connections
              SET name = ?, deployment_mode = ?, base_url = ?, proxy_url = ?, credential_ref = ?,
                status = 'unverified', capability_snapshot_json = '{}',
                is_default = ?, last_checked_at = NULL, updated_at = ?
              WHERE connection_id = ?`,
            )
            .run(
              name,
              input.deploymentMode,
              baseUrl,
              proxyUrl,
              credentialRef,
              input.isDefault ? 1 : 0,
              now,
              id,
            );
        }
        return connectionFromRow(requireRow<ConnectionRow>(database, CONNECTION_SELECT, id));
      })();
    } catch (error) {
      throw translateDatabaseError(error, '连接名称已经存在。');
    } finally {
      database.close();
    }
  }

  public markConnectionChecked(input: {
    readonly capabilitySnapshot: unknown;
    readonly connectionId: string;
    readonly status: 'available' | 'unavailable';
  }): MediaGenerationConnection {
    const capabilitySnapshot = normalizeJsonObject(input.capabilitySnapshot, '能力快照');
    const database = this.#openWorkspace();
    try {
      const now = this.#now();
      const result = database
        .prepare(
          `UPDATE media_generation_connections
          SET capability_snapshot_json = ?, status = ?, last_checked_at = ?, updated_at = ?
          WHERE connection_id = ?`,
        )
        .run(canonicalJson(capabilitySnapshot), input.status, now, now, input.connectionId);
      if (result.changes !== 1) notFound('生成服务连接不存在。');
      return connectionFromRow(
        requireRow<ConnectionRow>(database, CONNECTION_SELECT, input.connectionId),
      );
    } finally {
      database.close();
    }
  }

  public async savePromptTemplate(
    input: SaveMediaPromptTemplateInput,
  ): Promise<MediaPromptTemplate> {
    const variableSchema = normalizeJsonObject(input.variableSchema, '变量定义');
    const constraints = normalizeJsonObject(input.projectTypeConstraints, '项目类型约束');
    const project = await this.#openProject(input.projectId);
    try {
      return project.transaction(() => {
        const existing = input.id === undefined ? undefined : this.#findTemplate(project, input.id);
        if ((existing?.versionId ?? null) !== input.expectedCurrentVersionId) {
          conflict('提示词模板已经变化，请刷新后重试。');
        }
        if (existing?.sourceType === 'builtin') {
          conflict('系统内置模板不可直接覆盖，请复制后再修改。');
        }
        const id = input.id ?? randomUUID();
        const versionId = randomUUID();
        const now = this.#now();
        const name = requiredText(input.name, 120, '模板名称');
        const positive = requiredText(input.positiveTemplate, 100_000, '正向提示词');
        const negative = optionalText(input.negativeTemplate, 100_000, '负向提示词');
        if (containsUnquotedHan(positive)) {
          validation(
            '正向提示词模板必须使用英文；只有画面中需要准确呈现的中文文字可以放在英文引号内。',
          );
        }
        if (containsUnquotedHan(negative)) validation('负向提示词模板必须使用英文。');
        const changeSummary = requiredText(input.changeSummary, 1_000, '修改说明');
        if (existing === undefined) {
          project
            .prepare(
              `INSERT INTO media_prompt_templates (
                template_id, project_id, name, scope, media_kind, locale,
                source_type, current_version_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'user', NULL, ?, ?)`,
            )
            .run(id, input.projectId, name, input.scope, input.mediaKind, input.locale, now, now);
        } else {
          project
            .prepare(
              `UPDATE media_prompt_templates
              SET name = ?, scope = ?, media_kind = ?, locale = ?, updated_at = ?
              WHERE template_id = ? AND project_id = ?`,
            )
            .run(name, input.scope, input.mediaKind, input.locale, now, id, input.projectId);
        }
        project
          .prepare(
            `INSERT INTO media_prompt_template_versions (
              version_id, template_id, parent_version_id, version_number,
              positive_template, negative_template, variable_schema_json,
              project_type_constraints_json, change_summary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            versionId,
            id,
            existing?.versionId ?? null,
            (existing?.version ?? 0) + 1,
            positive,
            negative,
            canonicalJson(variableSchema),
            canonicalJson(constraints),
            changeSummary,
            now,
          );
        project
          .prepare(
            `UPDATE media_prompt_templates SET current_version_id = ?, updated_at = ?
            WHERE template_id = ?`,
          )
          .run(versionId, now, id);
        return promptTemplateFromRow(this.#requireTemplate(project, id));
      })();
    } catch (error) {
      throw translateDatabaseError(error, '提示词模板名称已经存在。');
    } finally {
      project.close();
    }
  }

  public async savePreset(input: SaveMediaGenerationPresetInput): Promise<MediaGenerationPreset> {
    const parameters = normalizeGenerationParameters(input.defaultParameters, '默认参数');
    if (input.supportedTargetTypes.length === 0) validation('生成预设至少支持一种对象。');
    const targetTypes = [...new Set(input.supportedTargetTypes)];
    const project = await this.#openProject(input.projectId);
    try {
      return project.transaction(() => {
        const prompt = project
          .prepare(
            `SELECT t.project_id AS projectId FROM media_prompt_template_versions v
            JOIN media_prompt_templates t ON t.template_id = v.template_id
            WHERE v.version_id = ?`,
          )
          .get(input.promptTemplateVersionId) as { readonly projectId: string } | undefined;
        if (prompt?.projectId !== input.projectId) notFound('提示词模板版本不存在。');
        const existing = input.id === undefined ? undefined : this.#findPreset(project, input.id);
        if ((existing?.versionId ?? null) !== input.expectedCurrentVersionId) {
          conflict('生成预设已经变化，请刷新后重试。');
        }
        const id = input.id ?? randomUUID();
        const versionId = randomUUID();
        const now = this.#now();
        const name = requiredText(input.name, 120, '预设名称');
        const changeSummary = requiredText(input.changeSummary, 1_000, '修改说明');
        if (existing === undefined) {
          project
            .prepare(
              `INSERT INTO media_generation_presets (
                preset_id, project_id, name, media_kind, current_version_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, NULL, ?, ?)`,
            )
            .run(id, input.projectId, name, input.mediaKind, now, now);
        } else {
          project
            .prepare(
              `UPDATE media_generation_presets
              SET name = ?, media_kind = ?, updated_at = ?
              WHERE preset_id = ? AND project_id = ?`,
            )
            .run(name, input.mediaKind, now, id, input.projectId);
        }
        project
          .prepare(
            `INSERT INTO media_generation_preset_versions (
              version_id, preset_id, parent_version_id, version_number,
              prompt_template_version_id, workflow_profile_version_id, connection_id,
              default_parameters_json, supported_target_types_json, change_summary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            versionId,
            id,
            existing?.versionId ?? null,
            (existing?.version ?? 0) + 1,
            input.promptTemplateVersionId,
            input.workflowProfileVersionId,
            input.connectionId,
            canonicalJson(parameters),
            canonicalJson(targetTypes),
            changeSummary,
            now,
          );
        project
          .prepare(
            `UPDATE media_generation_presets SET current_version_id = ?, updated_at = ?
            WHERE preset_id = ?`,
          )
          .run(versionId, now, id);
        return presetFromRow(this.#requirePreset(project, id));
      })();
    } catch (error) {
      throw translateDatabaseError(error, '生成预设名称已经存在。');
    } finally {
      project.close();
    }
  }

  public async createJob(input: CreateMediaGenerationJobInput): Promise<MediaGenerationJob> {
    const context = normalizeJsonObject(input.contextSnapshot, '生成上下文');
    const parameters = normalizeGenerationParameters(input.parametersSnapshot, '生成参数');
    const positive = requiredText(input.effectivePositivePrompt, 100_000, '正向提示词');
    const negative = optionalText(input.effectiveNegativePrompt, 100_000, '负向提示词');
    if (containsUnquotedHan(positive)) {
      validation('正向提示词必须使用英文；只有画面中需要准确呈现的中文文字可以放在英文引号内。');
    }
    if (containsUnquotedHan(negative)) validation('负向提示词必须使用英文。');
    const project = await this.#openProject(input.projectId);
    try {
      const preset = project
        .prepare(
          `SELECT pv.version_id AS versionId, pv.workflow_profile_version_id AS workflowVersionId,
            pv.supported_target_types_json AS targetTypesJson, p.project_id AS projectId
          FROM media_generation_preset_versions pv
          JOIN media_generation_presets p ON p.preset_id = pv.preset_id
          WHERE pv.version_id = ?`,
        )
        .get(input.presetVersionId) as
        | {
            readonly projectId: string;
            readonly targetTypesJson: string;
            readonly versionId: string;
            readonly workflowVersionId: string | null;
          }
        | undefined;
      if (preset?.projectId !== input.projectId) notFound('生成预设版本不存在。');
      if (preset.workflowVersionId === null) {
        throw new MediaGenerationError(
          'DEPENDENCY_ERROR',
          '生成预设尚未绑定可执行的 ComfyUI 工作流。',
        );
      }
      const targetTypes = parseJson<readonly string[]>(preset.targetTypesJson);
      if (!targetTypes.includes(input.targetType)) validation('生成预设不支持当前对象类型。');
      const intent = {
        context,
        negative,
        parameters,
        positive,
        presetVersionId: input.presetVersionId,
        projectId: input.projectId,
        role: input.role,
        targetId: input.targetId,
        targetType: input.targetType,
      };
      const fingerprint = createHash('sha256').update(canonicalJson(intent)).digest('hex');
      const existingJob = project
        .prepare(
          'SELECT job_id AS id, intent_fingerprint AS fingerprint FROM media_generation_jobs WHERE idempotency_key = ?',
        )
        .get(input.idempotencyKey) as
        { readonly id: string; readonly fingerprint: string } | undefined;
      if (existingJob !== undefined) {
        if (existingJob.fingerprint !== fingerprint) conflict('生成任务幂等键已被其他请求使用。');
        return this.#requireJob(project, existingJob.id);
      }
      await this.#assertExecutableWorkflow(project, input.projectId, preset.workflowVersionId, {
        effectivePositivePrompt: positive,
        effectiveNegativePrompt: negative,
        parametersSnapshot: parameters,
        contextSnapshot: context,
        targetType: input.targetType,
        targetId: input.targetId,
        role: input.role,
      });
      return project.transaction(() => {
        const replay = project
          .prepare(
            `SELECT job_id AS id, intent_fingerprint AS fingerprint
            FROM media_generation_jobs WHERE idempotency_key = ?`,
          )
          .get(input.idempotencyKey) as
          { readonly fingerprint: string; readonly id: string } | undefined;
        if (replay !== undefined) {
          if (replay.fingerprint !== fingerprint) conflict('生成任务幂等键已被其他请求使用。');
          return this.#requireJob(project, replay.id);
        }
        this.#assertCharacterReference(project, { ...input, contextSnapshot: context });
        const id = randomUUID();
        const now = this.#now();
        project
          .prepare(
            `INSERT INTO media_generation_jobs (
              job_id, project_id, idempotency_key, intent_fingerprint, connector_type,
              preset_version_id, workflow_profile_version_id, target_type, target_id, role,
              context_snapshot_json, effective_positive_prompt, effective_negative_prompt,
              parameters_snapshot_json, status, created_at, updated_at, finished_at
            ) VALUES (?, ?, ?, ?, 'comfyui', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'preparing', ?, ?, NULL)`,
          )
          .run(
            id,
            input.projectId,
            input.idempotencyKey,
            fingerprint,
            input.presetVersionId,
            preset.workflowVersionId,
            input.targetType,
            requiredText(input.targetId, 240, '目标 ID'),
            requiredText(input.role, 120, '素材用途'),
            canonicalJson(context),
            positive,
            negative,
            canonicalJson(parameters),
            now,
            now,
          );
        this.#event(project, input.projectId, id, 'JobCreated', now, { target: input.targetType });
        return this.#requireJob(project, id);
      })();
    } finally {
      project.close();
    }
  }

  public async startAttempt(input: {
    readonly jobId: string;
    readonly projectId: string;
  }): Promise<MediaGenerationAttempt> {
    const project = await this.#openProject(input.projectId);
    try {
      const existingJob = this.#requireJob(project, input.jobId);
      this.#assertCharacterReference(project, existingJob);
      await this.#assertExecutableWorkflow(
        project,
        input.projectId,
        existingJob.workflowProfileVersionId,
        existingJob,
      );
      return project.transaction(() => {
        const job = this.#findJob(project, input.jobId);
        if (job === undefined || job.projectId !== input.projectId) notFound('生成任务不存在。');
        if (
          !['preparing', 'queued', 'failed', 'reconnect_required', 'unknown'].includes(job.status)
        ) {
          conflict('当前生成任务不能再次提交。');
        }
        const next = (
          project
            .prepare(
              `SELECT coalesce(max(attempt_number), 0) + 1 AS value
              FROM media_generation_attempts WHERE job_id = ?`,
            )
            .get(input.jobId) as { readonly value: number }
        ).value;
        const id = randomUUID();
        const now = this.#now();
        project
          .prepare(
            `INSERT INTO media_generation_attempts (
              attempt_id, job_id, attempt_number, external_job_id, status, progress,
              error_code, error_message, external_metadata_json, started_at, finished_at
            ) VALUES (?, ?, ?, NULL, 'submitted', 0, NULL, NULL, '{}', ?, NULL)`,
          )
          .run(id, input.jobId, next, now);
        this.#setJobStatus(project, input.projectId, input.jobId, 'submitted', now, null);
        this.#event(project, input.projectId, input.jobId, 'AttemptStarted', now, {
          attemptNumber: next,
        });
        return attemptFromRow(this.#requireAttempt(project, id));
      })();
    } finally {
      project.close();
    }
  }

  public async updateAttempt(input: {
    readonly attemptId: string;
    readonly errorCode?: string | null;
    readonly errorMessage?: string | null;
    readonly externalJobId?: string | null;
    readonly externalMetadata?: unknown;
    readonly progress: number;
    readonly projectId: string;
    readonly status: MediaGenerationJobStatus;
  }): Promise<MediaGenerationAttempt> {
    if (input.progress < 0 || input.progress > 1) validation('任务进度无效。');
    const metadata = normalizeJsonObject(input.externalMetadata ?? {}, '外部任务元数据');
    const project = await this.#openProject(input.projectId);
    try {
      return project.transaction(() => {
        const current = project
          .prepare(
            `SELECT a.attempt_id AS id, a.job_id AS jobId, a.status, a.external_metadata_json AS externalMetadataJson,
              j.project_id AS projectId, j.status AS jobStatus
            FROM media_generation_attempts a
            JOIN media_generation_jobs j ON j.job_id = a.job_id
            WHERE a.attempt_id = ?`,
          )
          .get(input.attemptId) as
          | {
              readonly id: string;
              readonly jobId: string;
              readonly projectId: string;
              readonly status: MediaGenerationJobStatus;
              readonly jobStatus: MediaGenerationJobStatus;
              readonly externalMetadataJson: string;
            }
          | undefined;
        if (current?.projectId !== input.projectId) notFound('生成尝试不存在。');
        if (
          current.jobStatus === 'canceling' &&
          !['canceling', 'canceled', 'failed'].includes(input.status)
        )
          conflict('任务已请求取消，不能恢复为执行或完成状态。');
        assertAttemptTransition(current.status, input.status);
        const now = this.#now();
        const finishedAt = isTerminal(input.status) ? now : null;
        project
          .prepare(
            `UPDATE media_generation_attempts SET
              external_job_id = ?, status = ?, progress = ?, error_code = ?,
              error_message = ?, external_metadata_json = ?, finished_at = ?
            WHERE attempt_id = ?`,
          )
          .run(
            nullableText(input.externalJobId ?? null, 240, '外部任务 ID'),
            input.status,
            input.progress,
            nullableText(input.errorCode ?? null, 120, '错误代码'),
            nullableText(input.errorMessage ?? null, 2_000, '错误信息'),
            canonicalJson({ ...parseJson<JsonObject>(current.externalMetadataJson), ...metadata }),
            finishedAt,
            input.attemptId,
          );
        this.#setJobStatus(project, input.projectId, current.jobId, input.status, now, finishedAt);
        this.#event(project, input.projectId, current.jobId, 'AttemptUpdated', now, {
          progress: input.progress,
          status: input.status,
        });
        return attemptFromRow(this.#requireAttempt(project, input.attemptId));
      })();
    } finally {
      project.close();
    }
  }

  public async addCandidate(input: {
    readonly artifactId: string;
    readonly height: number | null;
    readonly jobId: string;
    readonly mediaKind: MediaGenerationMediaKind;
    readonly mediaType: MediaGenerationCandidate['mediaType'];
    readonly ordinal: number;
    readonly projectId: string;
    readonly sha256: string;
    readonly width: number | null;
  }): Promise<MediaGenerationCandidate> {
    const project = await this.#openProject(input.projectId);
    try {
      const job = this.#findJob(project, input.jobId);
      if (job?.projectId !== input.projectId) notFound('生成任务不存在。');
      const id = randomUUID();
      const now = this.#now();
      try {
        project
          .prepare(
            `INSERT INTO media_generation_candidates (
              candidate_id, job_id, ordinal, artifact_id, media_kind, media_type,
              sha256, width, height, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
          )
          .run(
            id,
            input.jobId,
            input.ordinal,
            input.artifactId,
            input.mediaKind,
            input.mediaType,
            input.sha256,
            input.width,
            input.height,
            now,
          );
      } catch (error) {
        throw translateDatabaseError(error, '同一任务的候选序号不能重复。');
      }
      return candidateFromRow(this.#requireCandidate(project, id));
    } finally {
      project.close();
    }
  }

  public async adoptCandidate(input: {
    readonly assetId: string | null;
    readonly assetName: string;
    readonly candidateId: string;
    readonly isPrimary: boolean;
    readonly projectId: string;
    readonly role: string;
    readonly targetId: string;
    readonly targetType: MediaGenerationTargetType;
  }): Promise<{ readonly asset: MediaAsset; readonly bindingId: string }> {
    const project = await this.#openProject(input.projectId);
    try {
      const pendingCandidate = this.#findCandidate(project, input.candidateId);
      if (pendingCandidate?.mediaKind === 'video') {
        const videoJob = this.#requireJob(project, pendingCandidate.jobId);
        if (
          videoJob.targetId !== input.targetId ||
          videoJob.targetType !== input.targetType ||
          videoJob.role !== input.role
        )
          conflict('视频只能采用到生成时的镜头。');
        await this.#assertExecutableWorkflow(
          project,
          input.projectId,
          videoJob.workflowProfileVersionId,
          videoJob,
          true,
        );
      }
      return project.transaction(() => {
        const candidate = this.#findCandidate(project, input.candidateId);
        if (candidate === undefined) notFound('生成候选不存在。');
        const job = this.#findJob(project, candidate.jobId);
        if (job?.projectId !== input.projectId) notFound('生成任务不存在。');
        if (candidate.status !== 'pending') conflict('这个候选结果已经处理。');
        const targetId = requiredText(input.targetId, 240, '目标 ID');
        const role = requiredText(input.role, 120, '素材用途');
        const existing =
          input.assetId === null
            ? input.isPrimary
              ? this.#findPrimaryAssetForBinding(
                  project,
                  input.projectId,
                  input.targetType,
                  targetId,
                  role,
                )
              : undefined
            : this.#findAsset(project, input.assetId);
        if (existing !== undefined && existing.projectId !== input.projectId) {
          notFound('正式素材不存在。');
        }
        if (existing !== undefined && existing.mediaKind !== candidate.mediaKind) {
          conflict('不能把不同媒体类型的候选写入同一素材。');
        }
        const now = this.#now();
        const assetId = existing?.id ?? randomUUID();
        const versionId = randomUUID();
        if (existing === undefined) {
          project
            .prepare(
              `INSERT INTO media_assets (
                asset_id, project_id, name, media_kind, state,
                current_version_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, 'active', NULL, ?, ?)`,
            )
            .run(
              assetId,
              input.projectId,
              requiredText(input.assetName, 255, '素材名称'),
              candidate.mediaKind,
              now,
              now,
            );
        }
        const generationSnapshot: JsonObject = {
          context: parseJson<JsonObject>(job.contextSnapshotJson),
          effectiveNegativePrompt: job.effectiveNegativePrompt,
          effectivePositivePrompt: job.effectivePositivePrompt,
          jobId: job.id,
          parameters: parseJson<JsonObject>(job.parametersSnapshotJson),
          presetVersionId: job.presetVersionId,
          workflowProfileVersionId: job.workflowProfileVersionId,
        };
        project
          .prepare(
            `INSERT INTO media_asset_versions (
              version_id, asset_id, parent_version_id, version_number,
              candidate_id, artifact_id, generation_snapshot_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            versionId,
            assetId,
            existing?.versionId ?? null,
            (existing?.version ?? 0) + 1,
            candidate.id,
            candidate.artifactId,
            canonicalJson(generationSnapshot),
            now,
          );
        project
          .prepare(
            `UPDATE media_assets SET name = ?, current_version_id = ?, updated_at = ?
            WHERE asset_id = ?`,
          )
          .run(requiredText(input.assetName, 255, '素材名称'), versionId, now, assetId);
        if (input.isPrimary) {
          project
            .prepare(
              `UPDATE media_asset_bindings SET is_primary = 0
              WHERE project_id = ? AND target_type = ? AND target_id = ? AND role = ?`,
            )
            .run(input.projectId, input.targetType, input.targetId, input.role);
        }
        const bindingId = randomUUID();
        project
          .prepare(
            `INSERT INTO media_asset_bindings (
              binding_id, project_id, asset_id, target_type, target_id, role,
              is_primary, bound_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(project_id, asset_id, target_type, target_id, role) DO UPDATE SET
              is_primary = excluded.is_primary,
              bound_at = excluded.bound_at`,
          )
          .run(
            bindingId,
            input.projectId,
            assetId,
            input.targetType,
            targetId,
            role,
            input.isPrimary ? 1 : 0,
            now,
          );
        project
          .prepare(
            `UPDATE media_generation_candidates SET status = 'adopted'
            WHERE candidate_id = ? AND status = 'pending'`,
          )
          .run(candidate.id);
        this.#event(project, input.projectId, job.id, 'CandidateAdopted', now, {
          assetId,
          candidateId: candidate.id,
          versionId,
        });
        return { asset: assetFromRow(this.#requireAsset(project, assetId)), bindingId };
      })();
    } finally {
      project.close();
    }
  }

  public async requestCancel(projectId: string, jobId: string): Promise<MediaGenerationJob> {
    const project = await this.#openProject(projectId);
    try {
      return project.transaction(() => {
        const job = this.#findJob(project, jobId);
        if (job?.projectId !== projectId) notFound('生成任务不存在。');
        if (isTerminal(job.status)) return this.#jobFromRow(project, job);
        const now = this.#now();
        const status = job.status === 'preparing' ? 'canceled' : 'canceling';
        this.#setJobStatus(
          project,
          projectId,
          jobId,
          status,
          now,
          status === 'canceled' ? now : null,
        );
        this.#event(project, projectId, jobId, 'CancellationRequested', now, {});
        return this.#requireJob(project, jobId);
      })();
    } finally {
      project.close();
    }
  }

  public async requestRetry(projectId: string, jobId: string): Promise<MediaGenerationJob> {
    const project = await this.#openProject(projectId);
    try {
      const job = this.#findJob(project, jobId);
      if (job?.projectId !== projectId) notFound('生成任务不存在。');
      if (!['failed', 'reconnect_required', 'unknown'].includes(job.status)) {
        conflict('当前生成任务不能重试。');
      }
      const result = this.#jobFromRow(project, job);
      this.#assertCharacterReference(project, result);
      await this.#assertExecutableWorkflow(
        project,
        projectId,
        result.workflowProfileVersionId,
        result,
      );
      return result;
    } finally {
      project.close();
    }
  }

  async #assertExecutableWorkflow(
    project: Database.Database,
    projectId: string,
    profileVersionId: string,
    input: ComfyUiWorkflowValues & {
      readonly targetType?: string;
      readonly targetId?: string;
      readonly role?: string;
    },
    forceVideo = false,
  ): Promise<void> {
    const profile = await this.options.readWorkflowProfile(projectId, profileVersionId);
    if (profile.status !== 'published')
      throw new MediaGenerationError(
        'DEPENDENCY_ERROR',
        '工作流已撤销，请选择仍在发布状态的工作流。',
      );
    const videoPreset = project
      .prepare(
        `SELECT 1 FROM media_generation_presets p
      JOIN media_generation_preset_versions pv ON p.preset_id = pv.preset_id
      WHERE pv.workflow_profile_version_id = ? AND p.media_kind = 'video' LIMIT 1`,
      )
      .get(profileVersionId);
    if (
      input.targetType === 'scene' &&
      (forceVideo || videoPreset || profile.manifest.capability?.targetMedia.includes('video'))
    ) {
      if (!this.options.assertVideo)
        throw new MediaGenerationError(
          'DEPENDENCY_ERROR',
          '镜头视频生成需要用户确认当前参考与动作方案。',
        );
      await this.options.assertVideo(projectId, profile.manifest, input, profileVersionId);
    }
    const issue = comfyUiWorkflowInputIssue(profile.manifest, input);
    if (issue !== null) throw new MediaGenerationError('DEPENDENCY_ERROR', issue);
    const referenceIssue = characterReferenceInputIssue(profile.manifest, input);
    if (referenceIssue !== null) throw new MediaGenerationError('DEPENDENCY_ERROR', referenceIssue);
    if (input.targetType === 'character') {
      const ref = characterReferenceSnapshotSchema.safeParse(
        input.contextSnapshot?.characterReference,
      );
      if (ref.success) {
        const sourceJob = this.#findJob(project, ref.data.sourceJobId);
        const framingIssue = characterReferenceFramingIssue(
          profile.manifest,
          sourceJob?.role ?? '',
          input.role ?? '',
          ref.data.crop !== undefined,
        );
        if (framingIssue !== null) throw new MediaGenerationError('DEPENDENCY_ERROR', framingIssue);
      }
    }
  }

  #assertCharacterReference(
    project: Database.Database,
    input: {
      readonly id?: string;
      readonly targetType: string;
      readonly targetId: string;
      readonly role: string;
      readonly contextSnapshot: Readonly<Record<string, unknown>>;
    },
  ): void {
    if (input.targetType !== 'character') return;
    const current = project
      .prepare(
        `SELECT d.current_version_id AS versionId, v.content_json AS contentJson
       FROM creative_documents d JOIN creative_document_versions v ON v.version_id=d.current_version_id
       WHERE d.document_type='character_visual' AND d.document_key='main'`,
      )
      .get() as { versionId: string; contentJson: string } | undefined;
    let targetIds = [input.targetId];
    if (current !== undefined) {
      const visual = characterVisualDocumentContentSchema.parse(parseJson(current.contentJson));
      const character = visual.characters.find((entry) => entry.characterKey === input.targetId);
      if (
        character === undefined ||
        current.versionId !== input.contextSnapshot.visualVersionId ||
        character.look.lookId !== input.contextSnapshot.lookId
      )
        conflict('人物视觉版本已变化或目标装造不匹配，请重新核对参考图。');
      targetIds = [character.characterKey, character.characterId];
      if (visual.characters.filter((entry) => entry.name === character.name).length === 1)
        targetIds.push(character.name);
    }
    if (input.contextSnapshot.characterGenerationMode === 'initial_design') {
      const existing = project
        .prepare(
          `SELECT 1 FROM media_generation_candidates c JOIN media_generation_jobs j ON j.job_id=c.job_id
           WHERE j.target_type='character' AND j.target_id IN (${targetIds.map(() => '?').join(',')})
           AND c.media_kind='image' AND j.job_id<>? LIMIT 1`,
        )
        .get(...targetIds, input.id ?? '');
      if (input.role !== '人物三视图合图' || existing !== undefined)
        conflict('首次设计只允许尚无图片的人物三视图；已有图片必须绑定人物参考。');
      return;
    }
    const parsed = characterReferenceSnapshotSchema.safeParse(
      input.contextSnapshot.characterReference,
    );
    if (!parsed.success) conflict('缺少可追溯的人物参考图片。');
    const source = parsed.data;
    const candidate = this.#findCandidate(project, source.candidateId);
    const sourceJob = candidate === undefined ? undefined : this.#findJob(project, candidate.jobId);
    if (
      candidate === undefined ||
      sourceJob === undefined ||
      candidate.status === 'rejected' ||
      candidate.mediaKind !== 'image' ||
      sourceJob.targetType !== 'character' ||
      !targetIds.includes(sourceJob.targetId) ||
      sourceJob.id !== source.sourceJobId ||
      candidate.artifactId !== source.artifactId ||
      candidate.sha256 !== source.sha256
    )
      conflict('参考图来源与当前人物不匹配，不能使用其他人物或伪造的参考记录。');
    const sourceContext = parseJson<JsonObject>(sourceJob.contextSnapshotJson);
    if (
      sourceContext.lookId !== source.lookId ||
      sourceContext.visualVersionId !== source.visualVersionId ||
      input.contextSnapshot.lookId !== source.lookId
    )
      conflict('人物参考图的装造或视觉版本不匹配。');
    const artifact = project
      .prepare(`SELECT sha256, state FROM artifacts WHERE artifact_id=?`)
      .get(source.artifactId) as { sha256: string; state: string } | undefined;
    if (artifact?.state !== 'active' || artifact.sha256 !== source.sha256)
      conflict('人物参考图片已不可用或文件校验不匹配。');
    if (source.crop !== undefined) {
      const crop = project
        .prepare(`SELECT sha256, state FROM artifacts WHERE artifact_id=?`)
        .get(source.crop.artifactId) as { sha256: string; state: string } | undefined;
      if (crop?.state !== 'active' || crop.sha256 !== source.crop.sha256)
        conflict('人物裁切参考图已不可用或校验不匹配。');
    }
    if (input.contextSnapshot.characterGenerationMode === 'reference_video') {
      const bindings = comfyUiImageBindingsSchema.parse(
        input.contextSnapshot.workflowInputArtifacts ?? [],
      );
      if (bindings.length < 2) conflict('人物视频至少需要两张可追溯参考图，当前参考集不完整。');
      for (const binding of bindings) {
        if (binding.artifactId !== source.artifactId || binding.expectedSha256 !== source.sha256)
          conflict('人物视频参考集只能来自当前人物的已核对图片。');
        if (binding.crop !== undefined) {
          const crop = project
            .prepare(`SELECT sha256, state FROM artifacts WHERE artifact_id=?`)
            .get(binding.crop.artifactId) as { sha256: string; state: string } | undefined;
          if (crop?.state !== 'active' || crop.sha256 !== binding.crop.sha256)
            conflict('人物视频参考裁切已不可用或校验不匹配。');
        }
      }
    }
  }

  #findTemplate(database: Database.Database, id: string): PromptTemplateRow | undefined {
    return database.prepare(`${PROMPT_TEMPLATE_SELECT} WHERE t.template_id = ?`).get(id) as
      PromptTemplateRow | undefined;
  }

  #requireTemplate(database: Database.Database, id: string): PromptTemplateRow {
    const row = this.#findTemplate(database, id);
    if (row === undefined) notFound('提示词模板不存在。');
    return row;
  }

  #findPreset(database: Database.Database, id: string): PresetRow | undefined {
    return database.prepare(`${PRESET_SELECT} WHERE p.preset_id = ?`).get(id) as
      PresetRow | undefined;
  }

  #requirePreset(database: Database.Database, id: string): PresetRow {
    const row = this.#findPreset(database, id);
    if (row === undefined) notFound('生成预设不存在。');
    return row;
  }

  #findJob(database: Database.Database, id: string): JobRow | undefined {
    return database.prepare(`${JOB_SELECT} WHERE job_id = ?`).get(id) as JobRow | undefined;
  }

  #requireJob(database: Database.Database, id: string): MediaGenerationJob {
    const row = this.#findJob(database, id);
    if (row === undefined) notFound('生成任务不存在。');
    return this.#jobFromRow(database, row);
  }

  #jobFromRow(database: Database.Database, row: JobRow): MediaGenerationJob {
    const attempts = (
      database
        .prepare(`${ATTEMPT_SELECT} WHERE job_id = ? ORDER BY attempt_number ASC`)
        .all(row.id) as AttemptRow[]
    ).map(attemptFromRow);
    const candidates = (
      database
        .prepare(`${CANDIDATE_SELECT} WHERE job_id = ? ORDER BY ordinal ASC`)
        .all(row.id) as CandidateRow[]
    ).map(candidateFromRow);
    return mediaGenerationJobSchema.parse({
      attempts,
      candidates,
      connectorType: row.connectorType,
      contextSnapshot: parseJson(row.contextSnapshotJson),
      createdAt: row.createdAt,
      effectiveNegativePrompt: row.effectiveNegativePrompt,
      effectivePositivePrompt: row.effectivePositivePrompt,
      finishedAt: row.finishedAt,
      id: row.id,
      parametersSnapshot: parseJson(row.parametersSnapshotJson),
      presetVersionId: row.presetVersionId,
      projectId: row.projectId,
      role: row.role,
      status: row.status,
      targetId: row.targetId,
      targetType: row.targetType,
      updatedAt: row.updatedAt,
      workflowProfileVersionId: row.workflowProfileVersionId,
    });
  }

  #requireAttempt(database: Database.Database, id: string): AttemptRow {
    const row = database.prepare(`${ATTEMPT_SELECT} WHERE attempt_id = ?`).get(id) as
      AttemptRow | undefined;
    if (row === undefined) notFound('生成尝试不存在。');
    return row;
  }

  #findCandidate(database: Database.Database, id: string): CandidateRow | undefined {
    return database.prepare(`${CANDIDATE_SELECT} WHERE candidate_id = ?`).get(id) as
      CandidateRow | undefined;
  }

  #requireCandidate(database: Database.Database, id: string): CandidateRow {
    const row = this.#findCandidate(database, id);
    if (row === undefined) notFound('生成候选不存在。');
    return row;
  }

  #findAsset(database: Database.Database, id: string): AssetRow | undefined {
    return database.prepare(`${ASSET_SELECT} WHERE a.asset_id = ?`).get(id) as AssetRow | undefined;
  }

  #findPrimaryAssetForBinding(
    database: Database.Database,
    projectId: string,
    targetType: MediaGenerationTargetType,
    targetId: string,
    role: string,
  ): AssetRow | undefined {
    return database
      .prepare(
        `${ASSET_SELECT}
        JOIN media_asset_bindings b ON b.asset_id = a.asset_id
        WHERE b.project_id = ? AND b.target_type = ? AND b.target_id = ?
          AND b.role = ? AND b.is_primary = 1`,
      )
      .get(projectId, targetType, targetId, role) as AssetRow | undefined;
  }

  #requireAsset(database: Database.Database, id: string): AssetRow {
    const row = this.#findAsset(database, id);
    if (row === undefined) notFound('正式素材不存在。');
    return row;
  }

  #setJobStatus(
    database: Database.Database,
    projectId: string,
    jobId: string,
    status: MediaGenerationJobStatus,
    updatedAt: string,
    finishedAt: string | null,
  ): void {
    const result = database
      .prepare(
        `UPDATE media_generation_jobs SET status = ?, updated_at = ?, finished_at = ?
        WHERE project_id = ? AND job_id = ?`,
      )
      .run(status, updatedAt, finishedAt, projectId, jobId);
    if (result.changes !== 1) notFound('生成任务不存在。');
  }

  #ensureBuiltInTemplates(database: Database.Database, projectId: string): void {
    const now = '2026-09-04T00:00:00.000Z';
    database.transaction(() => {
      const insertTemplate = database.prepare(
        `INSERT INTO media_prompt_templates (
          template_id, project_id, name, scope, media_kind, locale, source_type,
          current_version_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'image', 'zh-CN', 'builtin', ?, ?, ?)
        ON CONFLICT(template_id) DO NOTHING`,
      );
      const insertVersion = database.prepare(
        `INSERT INTO media_prompt_template_versions (
          version_id, template_id, parent_version_id, version_number,
          positive_template, negative_template, variable_schema_json,
          project_type_constraints_json, change_summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(version_id) DO NOTHING`,
      );
      for (const template of BUILT_IN_TEMPLATES) {
        const existing = database
          .prepare(
            `SELECT t.current_version_id AS currentVersionId,
              v.version_number AS versionNumber
            FROM media_prompt_templates t
            JOIN media_prompt_template_versions v ON v.version_id = t.current_version_id
            WHERE t.template_id = ?`,
          )
          .get(template.id) as
          { readonly currentVersionId: string; readonly versionNumber: number } | undefined;
        insertTemplate.run(
          template.id,
          projectId,
          template.name,
          template.scope,
          template.versionId,
          now,
          now,
        );
        if (existing?.currentVersionId === template.versionId) continue;
        insertVersion.run(
          template.versionId,
          template.id,
          existing?.currentVersionId ?? null,
          (existing?.versionNumber ?? 0) + 1,
          template.positive,
          template.negative,
          canonicalJson({ required: template.required }),
          canonicalJson({ targetTypes: template.targetTypes }),
          template.changeSummary,
          now,
        );
        if (existing !== undefined) {
          database
            .prepare(
              `UPDATE media_prompt_templates
              SET current_version_id = ?, updated_at = ?
              WHERE template_id = ?`,
            )
            .run(template.versionId, now, template.id);
        }
      }
    })();
  }

  #event(
    database: Database.Database,
    projectId: string,
    jobId: string | null,
    eventType: string,
    occurredAt: string,
    payload: JsonObject,
  ): void {
    database
      .prepare(
        `INSERT INTO media_generation_events (
          event_id, project_id, job_id, event_type, payload_json, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(randomUUID(), projectId, jobId, eventType, canonicalJson(payload), occurredAt);
  }

  #openWorkspace(): Database.Database {
    const database = openDatabase(path.join(this.options.workspaceRoot, 'workspace.sqlite'));
    assertMigration(database, WORKSPACE_MIGRATION_ID);
    return database;
  }

  async #openProject(projectId: string): Promise<Database.Database> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = openDatabase(path.join(scope.projectRoot, 'project.sqlite'));
    assertMigration(database, PROJECT_MIGRATION_ID);
    return database;
  }

  #now(): string {
    return this.options.now?.() ?? new Date().toISOString();
  }
}

const BUILT_IN_TEMPLATES = [
  {
    changeSummary: '升级为英文人物设计执行模板。',
    id: '10000000-0000-4000-8000-000000000001',
    name: '人物标准三视图',
    negative:
      'different facial identity, altered age, altered hairstyle, altered garment construction, misplaced accessories, inconsistent proportions, perspective distortion, cropped head, cropped feet, occlusion, extra limbs, malformed hands, text, watermark, logo, complex background',
    positive:
      'Production character turnaround reference using the project-approved visual medium, cultural setting, period, fixed identity, and locked costume design. Strict front, left-side, and back orthographic full-body views; identical proportions and garment construction; neutral standing pose; plain studio background; soft even lighting.',
    required: [
      'project.visualMedium',
      'project.country',
      'project.era',
      'character.identity',
      'character.look',
    ],
    scope: 'character',
    targetTypes: ['character'],
    versionId: '10000000-0000-4000-8000-000000000021',
  },
  {
    changeSummary: '升级为英文场景设计执行模板。',
    id: '10000000-0000-4000-8000-000000000002',
    name: '场景设定图',
    negative:
      'incoherent architecture, incorrect period, incorrect location, conflicting weather, missing structural landmarks, missing story props, dominant foreground character, text, watermark, logo',
    positive:
      'Production environment design reference using the project-approved visual medium, country, period, location, and current story state. Clearly establish the floor plan, entrances, exits, orientation landmarks, time of day, weather, practical lighting, materials, and locked story props.',
    required: [
      'project.visualMedium',
      'project.country',
      'project.era',
      'scene.identity',
      'scene.state',
    ],
    scope: 'scene',
    targetTypes: ['scene'],
    versionId: '10000000-0000-4000-8000-000000000022',
  },
  {
    changeSummary: '升级为英文分镜关键帧执行模板。',
    id: '10000000-0000-4000-8000-000000000003',
    name: '分镜关键帧',
    negative:
      'different character identity, altered costume, incorrect screen direction, broken eyelines, wrong action phase, inconsistent environment, changed framing intent, text, watermark, logo',
    positive:
      'Storyboard keyframe using the approved screenplay scene, shot design, character references, costumes, environment reference, and continuity state. Preserve screen direction, eyelines, action phase, framing, camera position, lighting, and all locked story props.',
    required: ['project.visualMedium', 'scene.continuity', 'shot.composition', 'characters'],
    scope: 'storyboard',
    targetTypes: ['storyboard_panel'],
    versionId: '10000000-0000-4000-8000-000000000023',
  },
] as const;

const CONNECTION_SELECT = `SELECT
  connection_id AS id, connector_type AS connectorType, name,
  deployment_mode AS deploymentMode, base_url AS baseUrl, proxy_url AS proxyUrl,
  credential_ref AS credentialRef, capability_snapshot_json AS capabilitySnapshotJson,
  status, is_default AS isDefault, last_checked_at AS lastCheckedAt,
  created_at AS createdAt, updated_at AS updatedAt
FROM media_generation_connections`;

const PROMPT_TEMPLATE_SELECT = `SELECT
  t.template_id AS id, t.project_id AS projectId, t.name, t.scope,
  t.media_kind AS mediaKind, t.locale, t.source_type AS sourceType,
  t.created_at AS createdAt, t.updated_at AS updatedAt,
  v.version_id AS versionId, v.parent_version_id AS parentVersionId,
  v.version_number AS version, v.positive_template AS positiveTemplate,
  v.negative_template AS negativeTemplate, v.variable_schema_json AS variableSchemaJson,
  v.project_type_constraints_json AS projectTypeConstraintsJson,
  v.change_summary AS changeSummary, v.created_at AS currentCreatedAt
FROM media_prompt_templates t
JOIN media_prompt_template_versions v ON v.version_id = t.current_version_id`;

const PRESET_SELECT = `SELECT
  p.preset_id AS id, p.project_id AS projectId, p.name, p.media_kind AS mediaKind,
  p.created_at AS createdAt, p.updated_at AS updatedAt,
  v.version_id AS versionId, v.parent_version_id AS parentVersionId,
  v.version_number AS version, v.prompt_template_version_id AS promptTemplateVersionId,
  v.workflow_profile_version_id AS workflowProfileVersionId,
  v.connection_id AS connectionId, v.default_parameters_json AS defaultParametersJson,
  v.supported_target_types_json AS supportedTargetTypesJson,
  v.change_summary AS changeSummary, v.created_at AS currentCreatedAt
FROM media_generation_presets p
JOIN media_generation_preset_versions v ON v.version_id = p.current_version_id`;

const JOB_SELECT = `SELECT
  job_id AS id, project_id AS projectId, connector_type AS connectorType,
  preset_version_id AS presetVersionId,
  workflow_profile_version_id AS workflowProfileVersionId,
  target_type AS targetType, target_id AS targetId, role,
  context_snapshot_json AS contextSnapshotJson,
  effective_positive_prompt AS effectivePositivePrompt,
  effective_negative_prompt AS effectiveNegativePrompt,
  parameters_snapshot_json AS parametersSnapshotJson,
  status, created_at AS createdAt, updated_at AS updatedAt, finished_at AS finishedAt
FROM media_generation_jobs`;

const ATTEMPT_SELECT = `SELECT
  attempt_id AS id, job_id AS jobId, attempt_number AS attemptNumber,
  external_job_id AS externalJobId, status, progress, error_code AS errorCode,
  error_message AS errorMessage, external_metadata_json AS externalMetadataJson,
  started_at AS startedAt, finished_at AS finishedAt
FROM media_generation_attempts`;

const CANDIDATE_SELECT = `SELECT
  candidate_id AS id, job_id AS jobId, ordinal, artifact_id AS artifactId,
  media_kind AS mediaKind, media_type AS mediaType, sha256, width, height,
  status, created_at AS createdAt
FROM media_generation_candidates`;

const ASSET_SELECT = `SELECT
  a.asset_id AS id, a.project_id AS projectId, a.name, a.media_kind AS mediaKind,
  a.state, a.created_at AS createdAt, a.updated_at AS updatedAt,
  v.version_id AS versionId, v.parent_version_id AS parentVersionId,
  v.version_number AS version, v.candidate_id AS candidateId,
  v.artifact_id AS artifactId, v.generation_snapshot_json AS generationSnapshotJson,
  v.created_at AS currentCreatedAt
FROM media_assets a
JOIN media_asset_versions v ON v.version_id = a.current_version_id`;

const ASSET_VERSION_SELECT = `SELECT
  v.asset_id AS assetId, v.version_id AS versionId,
  v.parent_version_id AS parentVersionId, v.version_number AS version,
  v.candidate_id AS candidateId, v.artifact_id AS artifactId,
  v.generation_snapshot_json AS generationSnapshotJson, v.created_at AS createdAt
FROM media_asset_versions v`;

function connectionFromRow(row: ConnectionRow): MediaGenerationConnection {
  return mediaGenerationConnectionSchema.parse({
    baseUrl: row.baseUrl,
    capabilitySnapshot: parseJson(row.capabilitySnapshotJson),
    connectorType: row.connectorType,
    createdAt: row.createdAt,
    credentialConfigured: row.credentialRef !== null,
    deploymentMode: row.deploymentMode,
    id: row.id,
    isDefault: row.isDefault === 1,
    lastCheckedAt: row.lastCheckedAt,
    name: row.name,
    proxyUrl: row.proxyUrl,
    status: row.status,
    updatedAt: row.updatedAt,
  });
}

function promptTemplateFromRow(row: PromptTemplateRow): MediaPromptTemplate {
  return mediaPromptTemplateSchema.parse({
    createdAt: row.createdAt,
    current: {
      changeSummary: row.changeSummary,
      createdAt: row.currentCreatedAt,
      negativeTemplate: row.negativeTemplate,
      parentVersionId: row.parentVersionId,
      positiveTemplate: row.positiveTemplate,
      projectTypeConstraints: parseJson(row.projectTypeConstraintsJson),
      variableSchema: parseJson(row.variableSchemaJson),
      version: row.version,
      versionId: row.versionId,
    },
    id: row.id,
    locale: row.locale,
    mediaKind: row.mediaKind,
    name: row.name,
    projectId: row.projectId,
    scope: row.scope,
    sourceType: row.sourceType,
    updatedAt: row.updatedAt,
  });
}

function presetFromRow(row: PresetRow): MediaGenerationPreset {
  return mediaGenerationPresetSchema.parse({
    createdAt: row.createdAt,
    current: {
      changeSummary: row.changeSummary,
      connectionId: row.connectionId,
      createdAt: row.currentCreatedAt,
      defaultParameters: parseJson(row.defaultParametersJson),
      parentVersionId: row.parentVersionId,
      promptTemplateVersionId: row.promptTemplateVersionId,
      supportedTargetTypes: parseJson(row.supportedTargetTypesJson),
      version: row.version,
      versionId: row.versionId,
      workflowProfileVersionId: row.workflowProfileVersionId,
    },
    id: row.id,
    mediaKind: row.mediaKind,
    name: row.name,
    projectId: row.projectId,
    updatedAt: row.updatedAt,
  });
}

function attemptFromRow(row: AttemptRow): MediaGenerationAttempt {
  return mediaGenerationAttemptSchema.parse({
    attemptNumber: row.attemptNumber,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    externalJobId: row.externalJobId,
    externalMetadata: parseJson(row.externalMetadataJson),
    finishedAt: row.finishedAt,
    id: row.id,
    jobId: row.jobId,
    progress: row.progress,
    startedAt: row.startedAt,
    status: row.status,
  });
}

function candidateFromRow(row: CandidateRow): MediaGenerationCandidate {
  return mediaGenerationCandidateSchema.parse(row);
}

function assetFromRow(row: AssetRow, versions?: readonly MediaAssetVersion[]): MediaAsset {
  const current = assetVersionFromRow({
    artifactId: row.artifactId,
    assetId: row.id,
    candidateId: row.candidateId,
    createdAt: row.currentCreatedAt,
    generationSnapshotJson: row.generationSnapshotJson,
    parentVersionId: row.parentVersionId,
    version: row.version,
    versionId: row.versionId,
  });
  return mediaAssetSchema.parse({
    createdAt: row.createdAt,
    current,
    id: row.id,
    mediaKind: row.mediaKind,
    name: row.name,
    projectId: row.projectId,
    state: row.state,
    updatedAt: row.updatedAt,
    versions: versions ?? [current],
  });
}

function assetVersionFromRow(row: AssetVersionRow): MediaAssetVersion {
  return {
    artifactId: row.artifactId,
    candidateId: row.candidateId,
    createdAt: row.createdAt,
    generationSnapshot: parseJson(row.generationSnapshotJson),
    id: row.versionId,
    parentVersionId: row.parentVersionId,
    version: row.version,
  };
}

function bindingFromRow(row: BindingRow) {
  return mediaAssetBindingSchema.parse({ ...row, isPrimary: row.isPrimary === 1 });
}

function normalizeBaseUrl(value: string): string {
  const text = requiredText(value, 2_048, '服务地址');
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    validation('服务地址必须是有效的 HTTP 或 HTTPS 地址。');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '') {
    validation('服务地址必须是无内嵌凭据的 HTTP 或 HTTPS 地址。');
  }
  url.hash = '';
  url.search = '';
  return url.toString().replace(/\/$/u, '');
}

function requiredText(value: string, maximum: number, label: string): string {
  const result = value.trim();
  if (result.length === 0 || result.length > maximum) validation(`${label}无效。`);
  return result;
}

function optionalText(value: string, maximum: number, label: string): string {
  const result = value.trim();
  if (result.length > maximum) validation(`${label}无效。`);
  return result;
}

function containsUnquotedHan(value: string): boolean {
  const withoutQuotedText = value.replace(/(["'])(?:\\.|(?!\1).)*\1/gu, '');
  return /\p{Script=Han}/u.test(withoutQuotedText);
}

function nullableText(value: string | null, maximum: number, label: string): string | null {
  return value === null ? null : requiredText(value, maximum, label);
}

function normalizeGenerationParameters(value: unknown, label: string): JsonObject {
  const parameters = normalizeJsonObject(value, label);
  const candidateCount = parameters.candidateCount;
  if (
    candidateCount !== undefined &&
    (typeof candidateCount !== 'number' ||
      !Number.isInteger(candidateCount) ||
      candidateCount < 1 ||
      candidateCount > 8)
  ) {
    validation(`${label}中的候选数量必须是 1 至 8 的整数。`);
  }
  return parameters;
}

function parseJson<T = JsonObject>(value: string): T {
  return JSON.parse(value) as T;
}

function openDatabase(databasePath: string): Database.Database {
  const database = new Database(databasePath);
  database.pragma('foreign_keys = ON');
  database.pragma('journal_mode = WAL');
  database.pragma('busy_timeout = 5000');
  return database;
}

function assertMigration(database: Database.Database, migrationId: string): void {
  if (
    database.prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?').get(migrationId) ===
    undefined
  ) {
    database.close();
    throw new MediaGenerationError('DEPENDENCY_ERROR', '媒体生成存储尚未初始化。');
  }
}

function requireRow<T>(database: Database.Database, sql: string, id: string): T {
  const row = database.prepare(`${sql} WHERE connection_id = ?`).get(id) as T | undefined;
  if (row === undefined) notFound('记录不存在。');
  return row;
}

function isTerminal(status: MediaGenerationJobStatus): boolean {
  return ['canceled', 'completed', 'failed'].includes(status);
}

function assertAttemptTransition(
  from: MediaGenerationJobStatus,
  to: MediaGenerationJobStatus,
): void {
  if (from === to) return;
  const allowed: Readonly<Record<MediaGenerationJobStatus, readonly MediaGenerationJobStatus[]>> = {
    canceled: [],
    canceling: ['canceled', 'failed', 'unknown'],
    collecting: ['completed', 'canceling', 'failed', 'unknown'],
    completed: [],
    failed: [],
    preparing: ['queued', 'submitted', 'failed'],
    queued: ['running', 'canceling', 'failed', 'unknown'],
    reconnect_required: ['submitted', 'running', 'failed', 'unknown'],
    running: ['queued', 'collecting', 'canceling', 'failed', 'reconnect_required', 'unknown'],
    submitted: ['queued', 'running', 'canceling', 'failed', 'reconnect_required', 'unknown'],
    unknown: ['submitted', 'running', 'failed', 'reconnect_required'],
  };
  if (!allowed[from].includes(to)) conflict(`生成任务不能从 ${from} 变更为 ${to}。`);
}

function translateDatabaseError(error: unknown, conflictMessage: string): Error {
  if (error instanceof MediaGenerationError) return error;
  if (error instanceof Error && /UNIQUE constraint failed/iu.test(error.message)) {
    return new MediaGenerationError('CONFLICT', conflictMessage, { cause: error });
  }
  return error instanceof Error
    ? error
    : new MediaGenerationError('INTERNAL_ERROR', '媒体生成数据写入失败。');
}

function validation(message: string): never {
  throw new MediaGenerationError('VALIDATION_ERROR', message);
}

function conflict(message: string): never {
  throw new MediaGenerationError('CONFLICT', message);
}

function notFound(message: string): never {
  throw new MediaGenerationError('NOT_FOUND', message);
}
