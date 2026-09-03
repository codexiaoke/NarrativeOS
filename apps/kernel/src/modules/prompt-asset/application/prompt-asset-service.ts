import { randomUUID } from 'node:crypto';
import path from 'node:path';

import Database from 'better-sqlite3';

import { canonicalJson, normalizeJsonObject, type JsonObject } from '../../creative-document';
import type { ProjectScopeResolver } from '../../creative-document/application/ports';
import {
  PromptAssetError,
  type CreativeAsset,
  type CreativeAssetScope,
  type CreativeAssetVersion,
  type PromptTemplate,
  type PromptTemplateBinding,
  type PromptTemplateVersion,
  type StoredPromptCompilation,
} from '../domain/prompt-asset';
import {
  compilePromptTemplate,
  validatePromptTemplate,
  type PromptIncludeAsset,
  type PromptVariableSchema,
} from '../domain/prompt-dsl';

export interface PutCreativeAssetInput {
  readonly assetId?: string;
  readonly assetKey: string;
  readonly assetType: string;
  readonly body: string;
  readonly changeSummary: string;
  readonly expectedCurrentVersionId: string | null;
  readonly metadata: unknown;
  readonly projectId?: string;
  readonly scope: CreativeAssetScope;
  readonly scopeOwnerId: string;
}

export interface PutPromptTemplateInput {
  readonly body: string;
  readonly changeSummary: string;
  readonly expectedCurrentVersionId: string | null;
  readonly maxOutputCharacters: number;
  readonly projectId?: string;
  readonly scope: CreativeAssetScope;
  readonly scopeOwnerId: string;
  readonly templateId?: string;
  readonly templateKey: string;
  readonly variableSchema: PromptVariableSchema;
}

export interface CompilePromptItemInput {
  readonly modelParameters: unknown;
  readonly variables: unknown;
}

interface AssetRow {
  readonly assetId: string;
  readonly assetKey: string;
  readonly assetType: string;
  readonly assetVersionId: string;
  readonly body: string;
  readonly changeSummary: string;
  readonly createdAt: string;
  readonly identityCreatedAt: string;
  readonly metadataJson: string;
  readonly parentVersionId: string | null;
  readonly scope: CreativeAssetScope;
  readonly scopeOwnerId: string;
  readonly updatedAt: string;
  readonly versionNumber: number;
}

interface TemplateRow {
  readonly body: string;
  readonly changeSummary: string;
  readonly createdAt: string;
  readonly identityCreatedAt: string;
  readonly maxOutputCharacters: number;
  readonly parentVersionId: string | null;
  readonly scope: CreativeAssetScope;
  readonly scopeOwnerId: string;
  readonly templateId: string;
  readonly templateKey: string;
  readonly templateVersionId: string;
  readonly updatedAt: string;
  readonly variableSchemaJson: string;
  readonly versionNumber: number;
}

const KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/u;
const TYPE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/u;
const OWNER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const WORKSPACE_MIGRATION_ID = '0007_workspace_prompt_assets';
const PROJECT_MIGRATION_ID = '0065_project_prompt_assets';

export class PromptAssetService {
  public constructor(
    private readonly options: {
      readonly projectScopes: ProjectScopeResolver;
      readonly workspaceRoot: string;
    },
  ) {}

  public async putAsset(input: PutCreativeAssetInput): Promise<CreativeAsset> {
    validateScope(input.scope, input.scopeOwnerId, input.projectId);
    assertPattern(input.assetKey, KEY_PATTERN, 'Asset key');
    assertPattern(input.assetType, TYPE_PATTERN, 'Asset type');
    const body = requiredText(input.body, 200_000, 'Asset body');
    const changeSummary = requiredText(input.changeSummary, 1_000, 'Change summary');
    const metadata = normalizeJsonObject(input.metadata, 'Asset metadata');
    const database = await this.openStore(input.scope, input.projectId);
    try {
      return database.transaction(() => {
        const existing = findAssetByKey(database, input.scope, input.scopeOwnerId, input.assetKey);
        enforceExpectedVersion(
          existing?.assetVersionId,
          input.expectedCurrentVersionId,
          input.assetId,
          existing?.assetId,
          'asset',
        );
        const now = new Date().toISOString();
        const assetId = existing?.assetId ?? randomUUID();
        const assetVersionId = randomUUID();
        if (existing === undefined) {
          database
            .prepare(
              `INSERT INTO creative_assets (
                asset_id, scope, scope_owner_id, asset_type, asset_key,
                current_asset_version_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
            )
            .run(
              assetId,
              input.scope,
              input.scopeOwnerId,
              input.assetType,
              input.assetKey,
              now,
              now,
            );
        } else if (existing.assetType !== input.assetType) {
          throw new PromptAssetError('CONFLICT', 'Asset type cannot change between versions.');
        }
        const versionNumber = (existing?.versionNumber ?? 0) + 1;
        database
          .prepare(
            `INSERT INTO creative_asset_versions (
              asset_version_id, asset_id, parent_version_id, version_number,
              body, metadata_json, change_summary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            assetVersionId,
            assetId,
            existing?.assetVersionId ?? null,
            versionNumber,
            body,
            canonicalJson(metadata),
            changeSummary,
            now,
          );
        database
          .prepare(
            `UPDATE creative_assets
            SET current_asset_version_id = ?, updated_at = ?
            WHERE asset_id = ?`,
          )
          .run(assetVersionId, now, assetId);
        return requireAsset(database, assetId);
      })();
    } finally {
      database.close();
    }
  }

  public async listAssets(input: {
    readonly assetType?: string;
    readonly projectId: string;
    readonly userId: string;
  }): Promise<readonly CreativeAsset[]> {
    assertPattern(input.userId, OWNER_PATTERN, 'User ID');
    if (input.assetType !== undefined) assertPattern(input.assetType, TYPE_PATTERN, 'Asset type');
    const projectDatabase = await this.openStore('project', input.projectId);
    const workspaceDatabase = await this.openStore('user');
    try {
      const layered = [
        ...listAssets(workspaceDatabase, 'system', 'system', input.assetType),
        ...listAssets(workspaceDatabase, 'user', input.userId, input.assetType),
        ...listAssets(projectDatabase, 'project', input.projectId, input.assetType),
      ];
      const byKey = new Map<string, CreativeAsset>();
      for (const asset of layered) byKey.set(asset.assetKey, asset);
      return [...byKey.values()].sort((left, right) => left.assetKey.localeCompare(right.assetKey));
    } finally {
      workspaceDatabase.close();
      projectDatabase.close();
    }
  }

  public async getTemplateByKey(input: {
    readonly projectId: string;
    readonly templateKey: string;
    readonly userId: string;
  }): Promise<PromptTemplate | undefined> {
    assertPattern(input.templateKey, KEY_PATTERN, 'Template key');
    assertPattern(input.userId, OWNER_PATTERN, 'User ID');
    const projectDatabase = await this.openStore('project', input.projectId);
    const workspaceDatabase = await this.openStore('user');
    try {
      const row =
        findTemplateByKey(projectDatabase, 'project', input.projectId, input.templateKey) ??
        findTemplateByKey(workspaceDatabase, 'user', input.userId, input.templateKey) ??
        findTemplateByKey(workspaceDatabase, 'system', 'system', input.templateKey);
      return row === undefined ? undefined : templateFromRow(row);
    } finally {
      workspaceDatabase.close();
      projectDatabase.close();
    }
  }

  public async putTemplate(input: PutPromptTemplateInput): Promise<PromptTemplate> {
    validateScope(input.scope, input.scopeOwnerId, input.projectId);
    assertPattern(input.templateKey, KEY_PATTERN, 'Template key');
    const body = requiredText(input.body, 200_000, 'Template body');
    const changeSummary = requiredText(input.changeSummary, 1_000, 'Change summary');
    validatePromptTemplate({
      body,
      maxOutputCharacters: input.maxOutputCharacters,
      variableSchema: input.variableSchema,
    });
    const database = await this.openStore(input.scope, input.projectId);
    try {
      return database.transaction(() => {
        const existing = findTemplateByKey(
          database,
          input.scope,
          input.scopeOwnerId,
          input.templateKey,
        );
        enforceExpectedVersion(
          existing?.templateVersionId,
          input.expectedCurrentVersionId,
          input.templateId,
          existing?.templateId,
          'template',
        );
        const now = new Date().toISOString();
        const templateId = existing?.templateId ?? randomUUID();
        const templateVersionId = randomUUID();
        if (existing === undefined) {
          database
            .prepare(
              `INSERT INTO prompt_templates (
                template_id, scope, scope_owner_id, template_key,
                current_template_version_id, created_at, updated_at
              ) VALUES (?, ?, ?, ?, NULL, ?, ?)`,
            )
            .run(templateId, input.scope, input.scopeOwnerId, input.templateKey, now, now);
        }
        const versionNumber = (existing?.versionNumber ?? 0) + 1;
        database
          .prepare(
            `INSERT INTO prompt_template_versions (
              template_version_id, template_id, parent_version_id, version_number,
              body, variable_schema_json, max_output_characters, change_summary, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            templateVersionId,
            templateId,
            existing?.templateVersionId ?? null,
            versionNumber,
            body,
            canonicalJson(variableSchemaJson(input.variableSchema)),
            input.maxOutputCharacters,
            changeSummary,
            now,
          );
        database
          .prepare(
            `UPDATE prompt_templates
            SET current_template_version_id = ?, updated_at = ?
            WHERE template_id = ?`,
          )
          .run(templateVersionId, now, templateId);
        return requireTemplate(database, templateId);
      })();
    } finally {
      database.close();
    }
  }

  public async preview(input: {
    readonly projectId: string;
    readonly templateVersionId: string;
    readonly userId: string;
    readonly variables: unknown;
  }): Promise<ReturnType<typeof compilePromptTemplate>> {
    const resources = await this.resolveCompilationResources(input);
    return compilePromptTemplate({
      includes: resources.includes,
      source: resources.template,
      variables: input.variables,
    });
  }

  public async compile(input: {
    readonly modelParameters: unknown;
    readonly projectId: string;
    readonly targetModelId: string;
    readonly templateVersionId: string;
    readonly userId: string;
    readonly variables: unknown;
  }): Promise<StoredPromptCompilation> {
    assertPattern(input.targetModelId, OWNER_PATTERN, 'Target model ID');
    const modelParameters = normalizeJsonObject(input.modelParameters, 'Model parameters');
    const result = await this.preview(input);
    if (result.finalPrompt.length === 0) {
      throw new PromptAssetError('VALIDATION_ERROR', 'Compiled prompt cannot be empty.');
    }
    const database = await this.openStore('project', input.projectId);
    try {
      const compilation: StoredPromptCompilation = {
        ...result,
        compilationId: randomUUID(),
        createdAt: new Date().toISOString(),
        modelParameters,
        outputRef: null,
        projectId: input.projectId,
        targetModelId: input.targetModelId,
        templateVersionId: input.templateVersionId,
      };
      database
        .prepare(
          `INSERT INTO prompt_compilations (
            compilation_id, project_id, template_version_id, asset_version_ids_json,
            variable_snapshot_json, final_prompt, target_model_id, model_parameters_json,
            validation_json, output_ref, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          compilation.compilationId,
          compilation.projectId,
          compilation.templateVersionId,
          canonicalJson([...compilation.assetVersionIds]),
          canonicalJson(compilation.variableSnapshot),
          compilation.finalPrompt,
          compilation.targetModelId,
          canonicalJson(compilation.modelParameters),
          canonicalJson({ status: 'valid' }),
          compilation.createdAt,
        );
      return compilation;
    } finally {
      database.close();
    }
  }

  public async compileMany(input: {
    readonly items: readonly CompilePromptItemInput[];
    readonly projectId: string;
    readonly targetModelId: string;
    readonly templateVersionId: string;
    readonly userId: string;
  }): Promise<readonly StoredPromptCompilation[]> {
    if (input.items.length === 0 || input.items.length > 3_200) {
      throw new PromptAssetError('VALIDATION_ERROR', 'Prompt compilation batch is invalid.');
    }
    assertPattern(input.targetModelId, OWNER_PATTERN, 'Target model ID');
    const resources = await this.resolveCompilationResources(input);
    const now = new Date().toISOString();
    const compilations = input.items.map((item) => {
      const modelParameters = normalizeJsonObject(item.modelParameters, 'Model parameters');
      const result = compilePromptTemplate({
        includes: resources.includes,
        source: resources.template,
        variables: item.variables,
      });
      if (result.finalPrompt.length === 0) {
        throw new PromptAssetError('VALIDATION_ERROR', 'Compiled prompt cannot be empty.');
      }
      return {
        ...result,
        compilationId: randomUUID(),
        createdAt: now,
        modelParameters,
        outputRef: null,
        projectId: input.projectId,
        targetModelId: input.targetModelId,
        templateVersionId: input.templateVersionId,
      } satisfies StoredPromptCompilation;
    });
    const database = await this.openStore('project', input.projectId);
    try {
      const insert = database.prepare(
        `INSERT INTO prompt_compilations (
          compilation_id, project_id, template_version_id, asset_version_ids_json,
          variable_snapshot_json, final_prompt, target_model_id, model_parameters_json,
          validation_json, output_ref, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      );
      database.transaction(() => {
        for (const compilation of compilations) {
          insert.run(
            compilation.compilationId,
            compilation.projectId,
            compilation.templateVersionId,
            canonicalJson([...compilation.assetVersionIds]),
            canonicalJson(compilation.variableSnapshot),
            compilation.finalPrompt,
            compilation.targetModelId,
            canonicalJson(compilation.modelParameters),
            canonicalJson({ status: 'valid' }),
            compilation.createdAt,
          );
        }
      })();
      return compilations;
    } finally {
      database.close();
    }
  }

  public async bind(input: {
    readonly projectId: string;
    readonly purpose: string;
    readonly templateId: string;
    readonly templateVersionId: string;
    readonly userId: string;
  }): Promise<PromptTemplateBinding> {
    assertPattern(input.purpose, TYPE_PATTERN, 'Template purpose');
    const template = await this.resolveTemplateVersion(
      input.projectId,
      input.userId,
      input.templateVersionId,
    );
    if (template.templateId !== input.templateId) {
      throw new PromptAssetError('CONFLICT', 'Template version does not belong to template.');
    }
    const database = await this.openStore('project', input.projectId);
    try {
      const binding: PromptTemplateBinding = {
        bindingId: randomUUID(),
        boundAt: new Date().toISOString(),
        projectId: input.projectId,
        purpose: input.purpose,
        templateId: input.templateId,
        templateVersionId: input.templateVersionId,
      };
      database
        .prepare(
          `INSERT INTO prompt_template_bindings (
            binding_id, project_id, purpose, template_id, template_version_id, bound_at
          ) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(project_id, purpose) DO UPDATE SET
            binding_id = excluded.binding_id,
            template_id = excluded.template_id,
            template_version_id = excluded.template_version_id,
            bound_at = excluded.bound_at`,
        )
        .run(
          binding.bindingId,
          binding.projectId,
          binding.purpose,
          binding.templateId,
          binding.templateVersionId,
          binding.boundAt,
        );
      return binding;
    } finally {
      database.close();
    }
  }

  public async inspectCompilation(
    projectId: string,
    compilationId: string,
  ): Promise<StoredPromptCompilation> {
    const database = await this.openStore('project', projectId);
    try {
      const row = database
        .prepare(
          `SELECT compilation_id AS compilationId, project_id AS projectId,
            template_version_id AS templateVersionId,
            asset_version_ids_json AS assetVersionIdsJson,
            variable_snapshot_json AS variableSnapshotJson, final_prompt AS finalPrompt,
            target_model_id AS targetModelId, model_parameters_json AS modelParametersJson,
            output_ref AS outputRef, created_at AS createdAt
          FROM prompt_compilations
          WHERE project_id = ? AND compilation_id = ?`,
        )
        .get(projectId, compilationId) as
        | {
            readonly assetVersionIdsJson: string;
            readonly compilationId: string;
            readonly createdAt: string;
            readonly finalPrompt: string;
            readonly modelParametersJson: string;
            readonly outputRef: string | null;
            readonly projectId: string;
            readonly targetModelId: string;
            readonly templateVersionId: string;
            readonly variableSnapshotJson: string;
          }
        | undefined;
      if (row === undefined) {
        throw new PromptAssetError('NOT_FOUND', 'Prompt compilation was not found.');
      }
      return {
        assetVersionIds: JSON.parse(row.assetVersionIdsJson) as string[],
        compilationId: row.compilationId,
        createdAt: row.createdAt,
        finalPrompt: row.finalPrompt,
        modelParameters: JSON.parse(row.modelParametersJson) as JsonObject,
        outputRef: row.outputRef,
        projectId: row.projectId,
        targetModelId: row.targetModelId,
        templateVersionId: row.templateVersionId,
        variableSnapshot: JSON.parse(row.variableSnapshotJson) as JsonObject,
      };
    } finally {
      database.close();
    }
  }

  private async resolveCompilationResources(input: {
    readonly projectId: string;
    readonly templateVersionId: string;
    readonly userId: string;
  }): Promise<{
    readonly includes: Readonly<Record<string, PromptIncludeAsset>>;
    readonly template: PromptTemplateVersion;
  }> {
    assertPattern(input.userId, OWNER_PATTERN, 'User ID');
    const [template, assets] = await Promise.all([
      this.resolveTemplateVersion(input.projectId, input.userId, input.templateVersionId),
      this.listAssets({ projectId: input.projectId, userId: input.userId }),
    ]);
    return {
      includes: Object.fromEntries(
        assets.map((asset) => [
          asset.assetKey,
          { body: asset.current.body, versionId: asset.current.assetVersionId },
        ]),
      ),
      template: template.current,
    };
  }

  private async resolveTemplateVersion(
    projectId: string,
    userId: string,
    templateVersionId: string,
  ): Promise<PromptTemplate> {
    const projectDatabase = await this.openStore('project', projectId);
    const workspaceDatabase = await this.openStore('user');
    try {
      const projectTemplate = findTemplateByVersion(projectDatabase, templateVersionId);
      if (
        projectTemplate !== undefined &&
        projectTemplate.scope === 'project' &&
        projectTemplate.scopeOwnerId === projectId
      ) {
        return projectTemplate;
      }
      const workspaceTemplate = findTemplateByVersion(workspaceDatabase, templateVersionId);
      if (
        workspaceTemplate !== undefined &&
        ((workspaceTemplate.scope === 'system' && workspaceTemplate.scopeOwnerId === 'system') ||
          (workspaceTemplate.scope === 'user' && workspaceTemplate.scopeOwnerId === userId))
      ) {
        return workspaceTemplate;
      }
      throw new PromptAssetError('NOT_FOUND', 'Prompt template version was not found.');
    } finally {
      workspaceDatabase.close();
      projectDatabase.close();
    }
  }

  private async openStore(
    scope: CreativeAssetScope,
    projectId?: string,
  ): Promise<Database.Database> {
    const isProject = scope === 'project';
    const databasePath = isProject
      ? path.join(
          (await this.options.projectScopes.resolveProjectScope(requiredProjectId(projectId)))
            .projectRoot,
          'project.sqlite',
        )
      : path.join(this.options.workspaceRoot, 'workspace.sqlite');
    const database = new Database(databasePath);
    database.pragma('journal_mode = WAL');
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');
    const migrationId = isProject ? PROJECT_MIGRATION_ID : WORKSPACE_MIGRATION_ID;
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get(migrationId) === undefined
    ) {
      database.close();
      throw new PromptAssetError('DEPENDENCY_ERROR', 'Prompt asset storage is not initialized.');
    }
    return database;
  }
}

function validateScope(
  scope: CreativeAssetScope,
  scopeOwnerId: string,
  projectId: string | undefined,
): void {
  assertPattern(scopeOwnerId, OWNER_PATTERN, 'Scope owner ID');
  if (scope === 'system' && scopeOwnerId !== 'system') {
    throw new PromptAssetError('VALIDATION_ERROR', 'System assets must use the system owner.');
  }
  if (scope === 'project' && scopeOwnerId !== requiredProjectId(projectId)) {
    throw new PromptAssetError('VALIDATION_ERROR', 'Project asset owner does not match project.');
  }
  if (scope !== 'project' && projectId !== undefined) {
    throw new PromptAssetError(
      'VALIDATION_ERROR',
      'Workspace assets cannot target a project store.',
    );
  }
}

function enforceExpectedVersion(
  actualVersionId: string | undefined,
  expectedVersionId: string | null,
  requestedIdentityId: string | undefined,
  actualIdentityId: string | undefined,
  label: string,
): void {
  if ((actualVersionId ?? null) !== expectedVersionId) {
    throw new PromptAssetError('CONFLICT', `Prompt ${label} has changed since it was read.`);
  }
  if (requestedIdentityId !== undefined && requestedIdentityId !== actualIdentityId) {
    throw new PromptAssetError('CONFLICT', `Prompt ${label} ID does not match its key.`);
  }
}

function findAssetByKey(
  database: Database.Database,
  scope: CreativeAssetScope,
  scopeOwnerId: string,
  assetKey: string,
): AssetRow | undefined {
  return database
    .prepare(
      `${assetSelectSql()}
      WHERE a.scope = ? AND a.scope_owner_id = ? AND a.asset_key = ?`,
    )
    .get(scope, scopeOwnerId, assetKey) as AssetRow | undefined;
}

function requireAsset(database: Database.Database, assetId: string): CreativeAsset {
  const row = database.prepare(`${assetSelectSql()} WHERE a.asset_id = ?`).get(assetId) as
    AssetRow | undefined;
  if (row === undefined) throw new PromptAssetError('INTERNAL_ERROR', 'Saved asset is missing.');
  return assetFromRow(row);
}

function listAssets(
  database: Database.Database,
  scope: CreativeAssetScope,
  scopeOwnerId: string,
  assetType: string | undefined,
): readonly CreativeAsset[] {
  const rows = database
    .prepare(
      `${assetSelectSql()}
      WHERE a.scope = ? AND a.scope_owner_id = ?
        AND (? IS NULL OR a.asset_type = ?)
      ORDER BY a.asset_key`,
    )
    .all(scope, scopeOwnerId, assetType ?? null, assetType ?? null) as AssetRow[];
  return rows.map(assetFromRow);
}

function assetSelectSql(): string {
  return `SELECT a.asset_id AS assetId, a.scope, a.scope_owner_id AS scopeOwnerId,
    a.asset_type AS assetType, a.asset_key AS assetKey,
    a.created_at AS identityCreatedAt, a.updated_at AS updatedAt,
    v.asset_version_id AS assetVersionId, v.parent_version_id AS parentVersionId,
    v.version_number AS versionNumber, v.body, v.metadata_json AS metadataJson,
    v.change_summary AS changeSummary, v.created_at AS createdAt
  FROM creative_assets a
  JOIN creative_asset_versions v ON v.asset_version_id = a.current_asset_version_id`;
}

function assetFromRow(row: AssetRow): CreativeAsset {
  const current: CreativeAssetVersion = {
    assetId: row.assetId,
    assetVersionId: row.assetVersionId,
    body: row.body,
    changeSummary: row.changeSummary,
    createdAt: row.createdAt,
    metadata: JSON.parse(row.metadataJson) as JsonObject,
    parentVersionId: row.parentVersionId,
    versionNumber: row.versionNumber,
  };
  return {
    assetId: row.assetId,
    assetKey: row.assetKey,
    assetType: row.assetType,
    createdAt: row.identityCreatedAt,
    current,
    scope: row.scope,
    scopeOwnerId: row.scopeOwnerId,
    updatedAt: row.updatedAt,
  };
}

function findTemplateByKey(
  database: Database.Database,
  scope: CreativeAssetScope,
  scopeOwnerId: string,
  templateKey: string,
): TemplateRow | undefined {
  return database
    .prepare(
      `${templateSelectSql()}
      WHERE t.scope = ? AND t.scope_owner_id = ? AND t.template_key = ?`,
    )
    .get(scope, scopeOwnerId, templateKey) as TemplateRow | undefined;
}

function findTemplateByVersion(
  database: Database.Database,
  templateVersionId: string,
): PromptTemplate | undefined {
  const row = database
    .prepare(`${templateVersionSelectSql()} WHERE v.template_version_id = ?`)
    .get(templateVersionId) as TemplateRow | undefined;
  return row === undefined ? undefined : templateFromRow(row);
}

function requireTemplate(database: Database.Database, templateId: string): PromptTemplate {
  const row = database.prepare(`${templateSelectSql()} WHERE t.template_id = ?`).get(templateId) as
    TemplateRow | undefined;
  if (row === undefined) throw new PromptAssetError('INTERNAL_ERROR', 'Saved template is missing.');
  return templateFromRow(row);
}

function templateSelectSql(): string {
  return `SELECT t.template_id AS templateId, t.scope, t.scope_owner_id AS scopeOwnerId,
    t.template_key AS templateKey, t.created_at AS identityCreatedAt, t.updated_at AS updatedAt,
    v.template_version_id AS templateVersionId, v.parent_version_id AS parentVersionId,
    v.version_number AS versionNumber, v.body, v.variable_schema_json AS variableSchemaJson,
    v.max_output_characters AS maxOutputCharacters,
    v.change_summary AS changeSummary, v.created_at AS createdAt
  FROM prompt_templates t
  JOIN prompt_template_versions v ON v.template_version_id = t.current_template_version_id`;
}

function templateVersionSelectSql(): string {
  return `SELECT t.template_id AS templateId, t.scope, t.scope_owner_id AS scopeOwnerId,
    t.template_key AS templateKey, t.created_at AS identityCreatedAt, t.updated_at AS updatedAt,
    v.template_version_id AS templateVersionId, v.parent_version_id AS parentVersionId,
    v.version_number AS versionNumber, v.body, v.variable_schema_json AS variableSchemaJson,
    v.max_output_characters AS maxOutputCharacters,
    v.change_summary AS changeSummary, v.created_at AS createdAt
  FROM prompt_templates t
  JOIN prompt_template_versions v ON v.template_id = t.template_id`;
}

function templateFromRow(row: TemplateRow): PromptTemplate {
  return {
    createdAt: row.identityCreatedAt,
    current: {
      body: row.body,
      changeSummary: row.changeSummary,
      createdAt: row.createdAt,
      maxOutputCharacters: row.maxOutputCharacters,
      parentVersionId: row.parentVersionId,
      templateId: row.templateId,
      templateVersionId: row.templateVersionId,
      variableSchema: JSON.parse(row.variableSchemaJson) as PromptVariableSchema,
      versionNumber: row.versionNumber,
    },
    scope: row.scope,
    scopeOwnerId: row.scopeOwnerId,
    templateId: row.templateId,
    templateKey: row.templateKey,
    updatedAt: row.updatedAt,
  };
}

function variableSchemaJson(schema: PromptVariableSchema): JsonObject {
  return normalizeJsonObject(
    { variables: schema.variables.map((definition) => ({ ...definition })) },
    'Prompt variable schema',
  );
}

function requiredText(value: string, maximumLength: number, label: string): string {
  const normalized = value.trim();
  if (normalized.length < 1 || normalized.length > maximumLength) {
    throw new PromptAssetError('VALIDATION_ERROR', `${label} is invalid.`);
  }
  return normalized;
}

function assertPattern(value: string, pattern: RegExp, label: string): void {
  if (!pattern.test(value)) throw new PromptAssetError('VALIDATION_ERROR', `${label} is invalid.`);
}

function requiredProjectId(value: string | undefined): string {
  if (value === undefined || !OWNER_PATTERN.test(value)) {
    throw new PromptAssetError('VALIDATION_ERROR', 'Project ID is required.');
  }
  return value;
}
