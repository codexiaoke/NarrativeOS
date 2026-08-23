import path from 'node:path';

import { narrativeOverviewSchema, type NarrativeOverview } from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type {
  InitializeNarrativeWrite,
  NarrativeRepository,
  NarrativeRepositoryFactory,
  ProjectScope,
  RegisterSourceDocumentWrite,
  RegisterTargetRealizationWrite,
} from '../application/ports';
import {
  CORE_NARRATIVE_ONTOLOGY_VERSION,
  NarrativeError,
  type NarrativeCommandReceipt,
  type NarrativeMode,
  type NarrativeOperation,
} from '../domain/narrative';

interface OverviewRow {
  readonly baselineCanonScopeId: string;
  readonly baselineCreatedAt: string;
  readonly baselineVersion: number;
  readonly createdAt: string;
  readonly designCreatedAt: string;
  readonly logline: string;
  readonly mainBranchId: string;
  readonly mode: string;
  readonly narrativeProjectId: string;
  readonly ontologyVersionKey: string;
  readonly projectId: string;
  readonly storyBaselineId: string;
  readonly storyDesignVersionId: string;
  readonly targetCanonLabel: string;
  readonly targetCanonScopeId: string;
  readonly title: string;
}

interface SourceRow {
  readonly artifactByteSize: number;
  readonly artifactDisplayName: string;
  readonly artifactId: string;
  readonly artifactMediaType: string;
  readonly artifactSha256: string;
  readonly artifactStoreId: string;
  readonly canonLabel: string;
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly parentVersionId: string | null;
  readonly sourceDocumentType: string;
  readonly sourceDocumentVersionId: string;
  readonly sourceWorkId: string;
  readonly title: string;
  readonly version: number;
}

interface RealizationRow {
  readonly artifactByteSize: number;
  readonly artifactDisplayName: string;
  readonly artifactId: string;
  readonly artifactMediaType: string;
  readonly artifactSha256: string;
  readonly artifactStoreId: string;
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly narrativeRealizationId: string;
  readonly narrativeRealizationVersionId: string;
  readonly parentVersionId: string | null;
  readonly realizationType: string;
  readonly storyBaselineId: string;
  readonly title: string;
  readonly version: number;
}

export class SqliteNarrativeRepositoryFactory implements NarrativeRepositoryFactory {
  public async open(scope: ProjectScope): Promise<NarrativeRepository> {
    return SqliteNarrativeRepository.open(scope);
  }
}

class SqliteNarrativeRepository implements NarrativeRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteNarrativeRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('journal_mode = WAL');
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');
    database.pragma('synchronous = NORMAL');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get('0005_project_format_neutral_narrative');
    if (migration === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative storage is not initialized.');
    }
    return new SqliteNarrativeRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public async findCommand(idempotencyKey: string): Promise<NarrativeCommandReceipt | undefined> {
    const row = this.#database
      .prepare(
        `SELECT c.operation, c.intent_fingerprint AS intentFingerprint
        FROM narrative_commands c
        JOIN narrative_projects n ON n.narrative_project_id = c.narrative_project_id
        WHERE c.idempotency_key = ? AND n.project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as
      { readonly intentFingerprint: string; readonly operation: string } | undefined;
    if (row === undefined) return undefined;
    return { ...row, operation: row.operation as NarrativeOperation };
  }

  public async getOverview(): Promise<NarrativeOverview | null> {
    return this.#readOverview();
  }

  public async initialize(input: InitializeNarrativeWrite): Promise<NarrativeOverview> {
    this.#assertProject(input.projectId);
    this.#database.transaction(() => {
      if (this.#readOverviewRow() !== undefined) {
        throw new NarrativeError('CONFLICT', 'Narrative is already initialized.');
      }
      this.#database
        .prepare(
          `INSERT INTO narrative_projects (
            narrative_project_id, project_id, mode, target_canon_scope_id,
            current_story_design_version_id, current_story_baseline_id, main_branch_id,
            ontology_version_key, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.narrativeProjectId,
          input.projectId,
          input.mode,
          input.targetCanonScopeId,
          input.storyDesignVersionId,
          input.storyBaselineId,
          input.mainBranchId,
          CORE_NARRATIVE_ONTOLOGY_VERSION,
          input.createdAt,
        );
      this.#database
        .prepare(
          `INSERT INTO canon_scopes
            (canon_scope_id, narrative_project_id, kind, label, created_at)
          VALUES (?, ?, 'target', ?, ?)`,
        )
        .run(input.targetCanonScopeId, input.narrativeProjectId, '目标正典', input.createdAt);
      this.#database
        .prepare(
          `INSERT INTO story_design_versions (
            story_design_version_id, narrative_project_id, version, title, logline,
            created_by, created_at
          ) VALUES (?, ?, 1, ?, ?, 'user', ?)`,
        )
        .run(
          input.storyDesignVersionId,
          input.narrativeProjectId,
          input.title,
          input.logline,
          input.createdAt,
        );
      this.#database
        .prepare(
          `INSERT INTO story_baselines (
            story_baseline_id, narrative_project_id, canon_scope_id,
            story_design_version_id, version, main_branch_id, ontology_version_key, created_at
          ) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
        )
        .run(
          input.storyBaselineId,
          input.narrativeProjectId,
          input.targetCanonScopeId,
          input.storyDesignVersionId,
          input.mainBranchId,
          CORE_NARRATIVE_ONTOLOGY_VERSION,
          input.createdAt,
        );
      this.#insertReceipt(
        input.idempotencyKey,
        input.narrativeProjectId,
        'initialize',
        input.intentFingerprint,
        input.createdAt,
      );
      this.#insertEvent(input, input.narrativeProjectId, 'NarrativeInitialized', {
        mode: input.mode,
        storyBaselineId: input.storyBaselineId,
        targetCanonScopeId: input.targetCanonScopeId,
      });
    })();
    return this.#requireOverview();
  }

  public async registerSourceDocument(
    input: RegisterSourceDocumentWrite,
  ): Promise<NarrativeOverview> {
    this.#assertProject(input.projectId);
    const project = this.#requireProject();
    if (project.mode !== 'adaptation') {
      throw new NarrativeError('CONFLICT', 'Source documents require an adaptation Narrative.');
    }
    this.#database.transaction(() => {
      this.#database
        .prepare(
          `INSERT INTO canon_scopes
            (canon_scope_id, narrative_project_id, kind, label, created_at)
          VALUES (?, ?, 'source', ?, ?)`,
        )
        .run(
          input.canonScopeId,
          project.narrativeProjectId,
          `来源：${input.title}`,
          input.createdAt,
        );
      this.#database
        .prepare(
          `INSERT INTO source_works
            (source_work_id, narrative_project_id, canon_scope_id, title, created_at)
          VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          input.sourceWorkId,
          project.narrativeProjectId,
          input.canonScopeId,
          input.title,
          input.createdAt,
        );
      this.#database
        .prepare(
          `INSERT INTO source_document_versions (
            source_document_version_id, source_work_id, canon_scope_id, version,
            parent_version_id, source_document_type, title, artifact_id, artifact_store_id,
            artifact_sha256, artifact_byte_size, artifact_media_type, artifact_display_name,
            created_by, created_at
          ) VALUES (?, ?, ?, 1, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          input.sourceDocumentVersionId,
          input.sourceWorkId,
          input.canonScopeId,
          input.sourceDocumentType,
          input.title,
          input.artifact.artifactId,
          input.artifact.storeId,
          input.artifact.sha256,
          input.artifact.byteSize,
          input.artifact.mediaType,
          input.artifact.displayName,
          input.createdAt,
        );
      this.#insertReceipt(
        input.idempotencyKey,
        project.narrativeProjectId,
        'registerSourceDocument',
        input.intentFingerprint,
        input.createdAt,
      );
      this.#insertEvent(input, project.narrativeProjectId, 'SourceDocumentRegistered', {
        artifactId: input.artifact.artifactId,
        canonScopeId: input.canonScopeId,
        sourceDocumentVersionId: input.sourceDocumentVersionId,
        sourceWorkId: input.sourceWorkId,
      });
    })();
    return this.#requireOverview();
  }

  public async registerTargetRealization(
    input: RegisterTargetRealizationWrite,
  ): Promise<NarrativeOverview> {
    this.#assertProject(input.projectId);
    const project = this.#requireProject();
    if (project.mode !== 'original') {
      throw new NarrativeError(
        'CONFLICT',
        'Adaptation target realization requires an Adaptation Plan.',
      );
    }
    this.#database.transaction(() => {
      this.#database
        .prepare(
          `INSERT INTO narrative_realizations (
            narrative_realization_id, narrative_project_id, canon_scope_id,
            realization_type, title, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.narrativeRealizationId,
          project.narrativeProjectId,
          project.targetCanonScopeId,
          input.realizationType,
          input.title,
          input.createdAt,
        );
      this.#database
        .prepare(
          `INSERT INTO narrative_realization_versions (
            narrative_realization_version_id, narrative_realization_id, canon_scope_id,
            story_baseline_id, version, parent_version_id, artifact_id, artifact_store_id,
            artifact_sha256, artifact_byte_size, artifact_media_type, artifact_display_name,
            created_by, created_at
          ) VALUES (?, ?, ?, ?, 1, NULL, ?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          input.narrativeRealizationVersionId,
          input.narrativeRealizationId,
          project.targetCanonScopeId,
          project.currentStoryBaselineId,
          input.artifact.artifactId,
          input.artifact.storeId,
          input.artifact.sha256,
          input.artifact.byteSize,
          input.artifact.mediaType,
          input.artifact.displayName,
          input.createdAt,
        );
      this.#insertReceipt(
        input.idempotencyKey,
        project.narrativeProjectId,
        'registerTargetRealization',
        input.intentFingerprint,
        input.createdAt,
      );
      this.#insertEvent(input, project.narrativeProjectId, 'TargetRealizationRegistered', {
        artifactId: input.artifact.artifactId,
        narrativeRealizationId: input.narrativeRealizationId,
        narrativeRealizationVersionId: input.narrativeRealizationVersionId,
        storyBaselineId: project.currentStoryBaselineId,
      });
    })();
    return this.#requireOverview();
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId)
      throw new NarrativeError('NOT_FOUND', 'Project was not found.');
  }

  #requireProject(): {
    readonly currentStoryBaselineId: string;
    readonly mode: NarrativeMode;
    readonly narrativeProjectId: string;
    readonly targetCanonScopeId: string;
  } {
    const row = this.#database
      .prepare(
        `SELECT narrative_project_id AS narrativeProjectId, mode,
          target_canon_scope_id AS targetCanonScopeId,
          current_story_baseline_id AS currentStoryBaselineId
        FROM narrative_projects WHERE project_id = ?`,
      )
      .get(this.#projectId) as
      | {
          readonly currentStoryBaselineId: string;
          readonly mode: NarrativeMode;
          readonly narrativeProjectId: string;
          readonly targetCanonScopeId: string;
        }
      | undefined;
    if (row === undefined) throw new NarrativeError('CONFLICT', 'Narrative is not initialized.');
    return row;
  }

  #readOverview(): NarrativeOverview | null {
    const row = this.#readOverviewRow();
    if (row === undefined) return null;
    const sources = this.#database
      .prepare(
        `SELECT
          v.source_document_version_id AS sourceDocumentVersionId,
          v.source_work_id AS sourceWorkId, v.canon_scope_id AS canonScopeId,
          v.version, v.parent_version_id AS parentVersionId,
          v.source_document_type AS sourceDocumentType, v.title,
          v.artifact_id AS artifactId, v.artifact_store_id AS artifactStoreId,
          v.artifact_sha256 AS artifactSha256, v.artifact_byte_size AS artifactByteSize,
          v.artifact_media_type AS artifactMediaType,
          v.artifact_display_name AS artifactDisplayName, v.created_at AS createdAt,
          c.label AS canonLabel
        FROM source_document_versions v
        JOIN source_works w ON w.source_work_id = v.source_work_id
        JOIN canon_scopes c ON c.canon_scope_id = v.canon_scope_id
        WHERE w.narrative_project_id = ?
        ORDER BY v.created_at DESC, v.source_document_version_id ASC LIMIT 100`,
      )
      .all(row.narrativeProjectId) as readonly SourceRow[];
    const realizations = this.#database
      .prepare(
        `SELECT
          v.narrative_realization_version_id AS narrativeRealizationVersionId,
          v.narrative_realization_id AS narrativeRealizationId,
          v.canon_scope_id AS canonScopeId, v.story_baseline_id AS storyBaselineId,
          v.version, v.parent_version_id AS parentVersionId,
          r.realization_type AS realizationType, r.title,
          v.artifact_id AS artifactId, v.artifact_store_id AS artifactStoreId,
          v.artifact_sha256 AS artifactSha256, v.artifact_byte_size AS artifactByteSize,
          v.artifact_media_type AS artifactMediaType,
          v.artifact_display_name AS artifactDisplayName, v.created_at AS createdAt
        FROM narrative_realization_versions v
        JOIN narrative_realizations r
          ON r.narrative_realization_id = v.narrative_realization_id
        WHERE r.narrative_project_id = ?
        ORDER BY v.created_at DESC, v.narrative_realization_version_id ASC LIMIT 100`,
      )
      .all(row.narrativeProjectId) as readonly RealizationRow[];

    const sourceCanons = Array.from(
      new Map(
        sources.map((source) => [
          source.canonScopeId,
          { canonScopeId: source.canonScopeId, kind: 'source' as const, label: source.canonLabel },
        ]),
      ).values(),
    );
    return narrativeOverviewSchema.parse({
      currentStoryBaseline: {
        canonScopeId: row.baselineCanonScopeId,
        createdAt: row.baselineCreatedAt,
        mainBranchId: row.mainBranchId,
        ontologyVersionKey: row.ontologyVersionKey,
        storyBaselineId: row.storyBaselineId,
        storyDesignVersionId: row.storyDesignVersionId,
        version: row.baselineVersion,
      },
      currentStoryDesign: {
        createdAt: row.designCreatedAt,
        createdBy: 'user',
        logline: row.logline,
        storyDesignVersionId: row.storyDesignVersionId,
        title: row.title,
        version: 1,
      },
      initializedAt: row.createdAt,
      mode: row.mode,
      narrativeProjectId: row.narrativeProjectId,
      projectId: row.projectId,
      realizations: realizations.map(mapRealization),
      sourceCanons,
      sources: sources.map(mapSource),
      targetCanon: {
        canonScopeId: row.targetCanonScopeId,
        kind: 'target',
        label: row.targetCanonLabel,
      },
    });
  }

  #requireOverview(): NarrativeOverview {
    const overview = this.#readOverview();
    if (overview === null)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative result is missing.');
    return overview;
  }

  #readOverviewRow(): OverviewRow | undefined {
    return this.#database
      .prepare(
        `SELECT
          n.narrative_project_id AS narrativeProjectId, n.project_id AS projectId,
          n.mode, n.created_at AS createdAt, n.main_branch_id AS mainBranchId,
          n.ontology_version_key AS ontologyVersionKey,
          n.target_canon_scope_id AS targetCanonScopeId, c.label AS targetCanonLabel,
          d.story_design_version_id AS storyDesignVersionId, d.title, d.logline,
          d.created_at AS designCreatedAt,
          b.story_baseline_id AS storyBaselineId, b.canon_scope_id AS baselineCanonScopeId,
          b.version AS baselineVersion, b.created_at AS baselineCreatedAt
        FROM narrative_projects n
        JOIN canon_scopes c ON c.canon_scope_id = n.target_canon_scope_id
        JOIN story_design_versions d
          ON d.story_design_version_id = n.current_story_design_version_id
        JOIN story_baselines b ON b.story_baseline_id = n.current_story_baseline_id
        WHERE n.project_id = ?`,
      )
      .get(this.#projectId) as OverviewRow | undefined;
  }

  #insertReceipt(
    idempotencyKey: string,
    narrativeProjectId: string,
    operation: NarrativeOperation,
    intentFingerprint: string,
    createdAt: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_commands
          (idempotency_key, narrative_project_id, operation, intent_fingerprint, created_at)
        VALUES (?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, narrativeProjectId, operation, intentFingerprint, createdAt);
  }

  #insertEvent(
    input: { readonly auditId: string; readonly createdAt: string; readonly eventId: string },
    narrativeProjectId: string,
    eventType: 'NarrativeInitialized' | 'SourceDocumentRegistered' | 'TargetRealizationRegistered',
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.#database
      .prepare(
        `INSERT INTO narrative_audit_log
          (audit_id, project_id, narrative_project_id, event_type, occurred_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.auditId,
        this.#projectId,
        narrativeProjectId,
        eventType,
        input.createdAt,
        payloadJson,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_outbox
          (event_id, project_id, narrative_project_id, event_type, occurred_at, payload_json, published_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        input.eventId,
        this.#projectId,
        narrativeProjectId,
        eventType,
        input.createdAt,
        payloadJson,
      );
  }
}

function mapArtifact(row: SourceRow | RealizationRow) {
  return {
    artifactId: row.artifactId,
    byteSize: row.artifactByteSize,
    displayName: row.artifactDisplayName,
    mediaType: row.artifactMediaType,
    sha256: row.artifactSha256,
    storeId: row.artifactStoreId,
  };
}

function mapSource(row: SourceRow) {
  return {
    artifact: mapArtifact(row),
    canonScopeId: row.canonScopeId,
    createdAt: row.createdAt,
    createdBy: 'user' as const,
    parentVersionId: row.parentVersionId,
    sourceDocumentType: row.sourceDocumentType,
    sourceDocumentVersionId: row.sourceDocumentVersionId,
    sourceWorkId: row.sourceWorkId,
    title: row.title,
    version: row.version,
  };
}

function mapRealization(row: RealizationRow) {
  return {
    artifact: mapArtifact(row),
    canonScopeId: row.canonScopeId,
    createdAt: row.createdAt,
    createdBy: 'user' as const,
    narrativeRealizationId: row.narrativeRealizationId,
    narrativeRealizationVersionId: row.narrativeRealizationVersionId,
    parentVersionId: row.parentVersionId,
    realizationType: row.realizationType,
    storyBaselineId: row.storyBaselineId,
    title: row.title,
    version: row.version,
  };
}
