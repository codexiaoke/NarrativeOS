import path from 'node:path';

import {
  completeStoryDocumentSchema,
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
  creativeVocabularyReleaseSchema,
  narrativeOntologyReleaseSchema,
  narrativeOntologySnapshotSchema,
  narrativeClassificationVersionSchema,
  narrativeOverviewSchema,
  storyCoreDocumentSchema,
  type CreativeVocabularyRelease,
  type NarrativeClassificationScopeSnapshot,
  type NarrativeClassificationVersion,
  type NarrativeOverview,
  type NarrativeOntologyRelease,
  type NarrativeOntologySnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type {
  InitializeNarrativeWrite,
  NarrativeRepository,
  NarrativeRepositoryFactory,
  ProjectScope,
  RegisterSourceDocumentWrite,
  RegisterTargetRealizationWrite,
  SetNarrativeClassificationWrite,
} from '../application/ports';
import {
  NarrativeError,
  type NarrativeCommandReceipt,
  type NarrativeMode,
  type NarrativeOperation,
} from '../domain/narrative';
import {
  assertValidTaxonomy,
  creativeVocabularyTermsContentHash,
} from '../../../platform/creative-classification/core-vocabulary';
import {
  assertValidOntologyDefinitions,
  createCoreNarrativeOntologyRelease,
  narrativeOntologyContentHash,
} from '../../../platform/narrative-ontology/core-ontology';

interface OverviewRow {
  readonly baselineCanonScopeId: string;
  readonly baselineCreatedAt: string;
  readonly baselineVersion: number;
  readonly createdAt: string;
  readonly completeStoryJson: string | null;
  readonly designCreatedAt: string;
  readonly designVersion: number;
  readonly logline: string;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly mode: string;
  readonly narrativeProjectId: string;
  readonly ontologyVersionKey: string;
  readonly projectId: string;
  readonly storyBaselineId: string;
  readonly storyDesignVersionId: string;
  readonly storyCoreJson: string | null;
  readonly targetCanonLabel: string;
  readonly targetCanonScopeId: string;
  readonly title: string;
  readonly themeDirection: string | null;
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

interface VocabularyReleaseRow {
  readonly contentHash: string;
  readonly packageId: string;
  readonly publishedAt: string;
  readonly schemaVersion: number;
  readonly status: string;
  readonly version: number;
  readonly vocabularyReleaseId: string;
}

interface OntologyReleaseRow {
  readonly contentHash: string;
  readonly ontologyReleaseId: string;
  readonly packageId: string;
  readonly publishedAt: string;
  readonly schemaVersion: number;
  readonly status: string;
  readonly version: number;
}

interface OntologyTypeRow {
  readonly baseTypeId: string | null;
  readonly canonicalKey: string;
  readonly description: string;
  readonly label: string;
  readonly status: string;
  readonly typeId: string;
}

interface OntologyFieldRow {
  readonly canonicalKey: string;
  readonly cardinality: string;
  readonly description: string;
  readonly fieldId: string;
  readonly label: string;
  readonly ownerTypeId: string;
  readonly required: number;
  readonly status: string;
  readonly valueKind: string;
}

interface OntologyRelationRow {
  readonly canonicalKey: string;
  readonly cardinality: string;
  readonly conflictStrategy: string;
  readonly description: string;
  readonly direction: string;
  readonly inverseRelationId: string | null;
  readonly label: string;
  readonly relationId: string;
  readonly status: string;
  readonly temporal: number;
}

interface OntologyBindingRow {
  readonly boundAt: string;
  readonly boundBy: string;
  readonly narrativeOntologyVersionKey: string;
  readonly narrativeProjectId: string;
  readonly ontologyBindingVersionId: string;
  readonly ontologyReleaseId: string;
  readonly projectId: string;
  readonly reason: string;
  readonly storyBaselineOntologyVersionKey: string;
  readonly version: number;
}

interface VocabularyTermRow {
  readonly aliasesJson: string;
  readonly canonicalKey: string;
  readonly description: string;
  readonly dimensionId: string;
  readonly label: string;
  readonly ownerContext: string;
  readonly status: string;
  readonly termId: string;
}

interface ClassificationScopeRow {
  readonly canonKind: 'source' | 'target';
  readonly canonScopeId: string;
  readonly currentClassificationVersionId: string | null;
  readonly label: string;
}

interface ClassificationVersionRow {
  readonly canonKind: 'source' | 'target';
  readonly canonScopeId: string;
  readonly changeCreatedAt: string;
  readonly changeReason: string;
  readonly changeSetId: string;
  readonly createdAt: string;
  readonly impactAssessmentId: string;
  readonly impactCreatedAt: string;
  readonly narrativeClassificationVersionId: string;
  readonly narrativeProjectId: string;
  readonly oldClassificationVersionId: string | null;
  readonly primaryGenreTermId: string | null;
  readonly provenance: string;
  readonly reason: string;
  readonly reviewStatus: string;
  readonly storyEraTermId: string;
  readonly version: number;
  readonly vocabularyReleaseId: string;
  readonly worldModeTermId: string;
}

interface ClassificationTermSelectionRow {
  readonly narrativeClassificationVersionId: string;
  readonly ordinal: number;
  readonly termId: string;
}

interface ClassificationChangeRow {
  readonly changeSetId: string;
  readonly dimensionId: string;
  readonly newTermIdsJson: string;
  readonly oldTermIdsJson: string;
}

interface ClassificationImpactRow {
  readonly area: string;
  readonly impactAssessmentId: string;
  readonly reason: string;
  readonly requiresReview: number;
  readonly severity: string;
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
      .get('0009_project_temporal_narrative_graph');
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

  public async findClassificationCommand(idempotencyKey: string) {
    return this.#database
      .prepare(
        `SELECT c.intent_fingerprint AS intentFingerprint,
          c.result_classification_version_id AS resultClassificationVersionId
        FROM narrative_classification_commands c
        JOIN narrative_projects n ON n.narrative_project_id = c.narrative_project_id
        WHERE c.idempotency_key = ? AND n.project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as
      | {
          readonly intentFingerprint: string;
          readonly resultClassificationVersionId: string;
        }
      | undefined;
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

  public async getOntologySnapshot(): Promise<NarrativeOntologySnapshot> {
    if (this.#readOverviewRow() === undefined) {
      return narrativeOntologySnapshotSchema.parse({
        projectId: this.#projectId,
        state: 'not_initialized',
      });
    }
    const binding = this.#database
      .prepare(
        `SELECT
          v.ontology_binding_version_id AS ontologyBindingVersionId,
          v.narrative_project_id AS narrativeProjectId, v.project_id AS projectId,
          v.version, v.ontology_release_id AS ontologyReleaseId, v.reason,
          v.bound_by AS boundBy, v.bound_at AS boundAt,
          n.ontology_version_key AS narrativeOntologyVersionKey,
          baseline.ontology_version_key AS storyBaselineOntologyVersionKey
        FROM narrative_ontology_bindings current
        JOIN narrative_ontology_binding_versions v
          ON v.ontology_binding_version_id = current.current_ontology_binding_version_id
          AND v.narrative_project_id = current.narrative_project_id
        JOIN narrative_projects n ON n.narrative_project_id = current.narrative_project_id
        JOIN story_baselines baseline ON baseline.story_baseline_id = n.current_story_baseline_id
        WHERE n.project_id = ?`,
      )
      .get(this.#projectId) as OntologyBindingRow | undefined;
    if (binding === undefined) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative Ontology binding is missing.');
    }
    if (
      binding.ontologyReleaseId !== binding.narrativeOntologyVersionKey ||
      binding.ontologyReleaseId !== binding.storyBaselineOntologyVersionKey
    ) {
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Narrative Ontology binding does not match the current Story Baseline.',
      );
    }
    return narrativeOntologySnapshotSchema.parse({
      binding: {
        boundAt: binding.boundAt,
        boundBy: binding.boundBy,
        narrativeProjectId: binding.narrativeProjectId,
        ontologyBindingVersionId: binding.ontologyBindingVersionId,
        ontologyReleaseId: binding.ontologyReleaseId,
        projectId: binding.projectId,
        reason: binding.reason,
        version: binding.version,
      },
      projectId: this.#projectId,
      release: this.#readOntologyRelease(binding.ontologyReleaseId),
      state: 'ready',
    });
  }

  public async getVocabularyRelease(): Promise<CreativeVocabularyRelease> {
    const release = this.#database
      .prepare(
        `SELECT vocabulary_release_id AS vocabularyReleaseId, package_id AS packageId,
          version, schema_version AS schemaVersion, status, content_hash AS contentHash,
          published_at AS publishedAt
        FROM creative_vocabulary_releases WHERE vocabulary_release_id = ?`,
      )
      .get(CORE_CREATIVE_VOCABULARY_RELEASE_ID) as VocabularyReleaseRow | undefined;
    if (release === undefined) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Creative Vocabulary Release is missing.');
    }
    const termRows = this.#database
      .prepare(
        `SELECT i.term_id AS termId, i.dimension_id AS dimensionId,
          i.canonical_key AS canonicalKey, i.owner_context AS ownerContext,
          v.label_zh_cn AS label, v.description_zh_cn AS description,
          v.aliases_json AS aliasesJson, v.status
        FROM creative_classification_term_versions v
        JOIN creative_classification_term_identities i ON i.term_id = v.term_id
        WHERE v.vocabulary_release_id = ? ORDER BY i.term_id ASC`,
      )
      .all(release.vocabularyReleaseId) as readonly VocabularyTermRow[];
    const broaderRows = this.#database
      .prepare(
        `SELECT term_id AS termId, broader_term_id AS relatedTermId
        FROM creative_classification_term_broader WHERE vocabulary_release_id = ?
        ORDER BY term_id, broader_term_id`,
      )
      .all(release.vocabularyReleaseId) as readonly {
      readonly relatedTermId: string;
      readonly termId: string;
    }[];
    const replacementRows = this.#database
      .prepare(
        `SELECT term_id AS termId, replacement_term_id AS relatedTermId
        FROM creative_classification_term_replacements WHERE vocabulary_release_id = ?
        ORDER BY term_id, replacement_term_id`,
      )
      .all(release.vocabularyReleaseId) as readonly {
      readonly relatedTermId: string;
      readonly termId: string;
    }[];
    const related = (
      rows: readonly { readonly relatedTermId: string; readonly termId: string }[],
      termId: string,
    ): readonly string[] =>
      rows.filter((row) => row.termId === termId).map((row) => row.relatedTermId);
    const result = creativeVocabularyReleaseSchema.parse({
      ...release,
      terms: termRows.map((term) => ({
        aliases: JSON.parse(term.aliasesJson) as unknown,
        broaderTermIds: related(broaderRows, term.termId),
        canonicalKey: term.canonicalKey,
        description: term.description,
        dimensionId: term.dimensionId,
        label: term.label,
        ownerContext: term.ownerContext,
        replacementTermIds: related(replacementRows, term.termId),
        status: term.status,
        termId: term.termId,
      })),
    });
    assertValidTaxonomy(result.terms);
    if (creativeVocabularyTermsContentHash(result.terms) !== result.contentHash) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Creative Vocabulary integrity check failed.');
    }
    return result;
  }

  public async getClassificationScopes(): Promise<readonly NarrativeClassificationScopeSnapshot[]> {
    const scopeRows = this.#database
      .prepare(
        `SELECT c.canon_scope_id AS canonScopeId, c.kind AS canonKind, c.label,
          b.current_classification_version_id AS currentClassificationVersionId
        FROM canon_scopes c
        JOIN narrative_projects n ON n.narrative_project_id = c.narrative_project_id
        LEFT JOIN narrative_classification_bindings b ON b.canon_scope_id = c.canon_scope_id
        WHERE n.project_id = ?
        ORDER BY CASE c.kind WHEN 'target' THEN 0 ELSE 1 END, c.created_at, c.canon_scope_id`,
      )
      .all(this.#projectId) as readonly ClassificationScopeRow[];
    const currentIds = scopeRows.flatMap((scope) =>
      scope.currentClassificationVersionId === null ? [] : [scope.currentClassificationVersionId],
    );
    const versions = this.#readClassificationVersions(currentIds);
    const versionById = new Map(
      versions.map((version) => [version.narrativeClassificationVersionId, version]),
    );
    return scopeRows.map((scope) => {
      const currentClassification =
        scope.currentClassificationVersionId === null
          ? null
          : versionById.get(scope.currentClassificationVersionId);
      if (currentClassification === undefined) {
        throw new NarrativeError(
          'DEPENDENCY_ERROR',
          'Narrative classification binding has no version.',
        );
      }
      return {
        canonScope: {
          canonScopeId: scope.canonScopeId,
          kind: scope.canonKind,
          label: scope.label,
        },
        currentClassification,
      };
    });
  }

  public async getClassificationVersion(
    narrativeClassificationVersionId: string,
  ): Promise<NarrativeClassificationVersion | undefined> {
    return this.#readClassificationVersions([narrativeClassificationVersionId])[0];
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
          CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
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
            story_design_version_id, version, main_branch_id, main_reality_frame_id,
            ontology_version_key, created_at
          ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        )
        .run(
          input.storyBaselineId,
          input.narrativeProjectId,
          input.targetCanonScopeId,
          input.storyDesignVersionId,
          input.mainBranchId,
          input.mainRealityFrameId,
          CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
          input.createdAt,
        );
      this.#insertInitialGraphContext(input);
      this.#insertOntologyBinding(input);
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

  public async setClassification(
    input: SetNarrativeClassificationWrite,
  ): Promise<NarrativeClassificationVersion> {
    this.#assertProject(input.projectId);
    this.#database.transaction(() => {
      const scope = this.#database
        .prepare(
          `SELECT c.narrative_project_id AS narrativeProjectId, c.kind AS canonKind
          FROM canon_scopes c
          JOIN narrative_projects n ON n.narrative_project_id = c.narrative_project_id
          WHERE c.canon_scope_id = ? AND n.project_id = ?`,
        )
        .get(input.canonScopeId, this.#projectId) as
        | { readonly canonKind: 'source' | 'target'; readonly narrativeProjectId: string }
        | undefined;
      if (scope === undefined) throw new NarrativeError('NOT_FOUND', 'Canon Scope was not found.');
      const binding = this.#database
        .prepare(
          `SELECT current_classification_version_id AS currentClassificationVersionId
          FROM narrative_classification_bindings WHERE canon_scope_id = ?`,
        )
        .get(input.canonScopeId) as { readonly currentClassificationVersionId: string } | undefined;
      const currentClassificationVersionId = binding?.currentClassificationVersionId ?? null;
      if (currentClassificationVersionId !== input.expectedCurrentVersionId) {
        throw new NarrativeError('CONFLICT', 'Narrative classification version has changed.');
      }
      const nextVersion = (
        this.#database
          .prepare(
            `SELECT COALESCE(MAX(version), 0) + 1 AS nextVersion
            FROM narrative_classification_versions WHERE canon_scope_id = ?`,
          )
          .get(input.canonScopeId) as { readonly nextVersion: number }
      ).nextVersion;

      this.#database
        .prepare(
          `INSERT INTO narrative_classification_versions (
            narrative_classification_version_id, narrative_project_id, canon_scope_id,
            version, vocabulary_release_id, story_era_term_id, world_mode_term_id,
            primary_genre_term_id, provenance, review_status, reason, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user-confirmed', 'accepted', ?, 'user', ?)`,
        )
        .run(
          input.narrativeClassificationVersionId,
          scope.narrativeProjectId,
          input.canonScopeId,
          nextVersion,
          input.vocabularyReleaseId,
          input.selection.storyEraTermId,
          input.selection.worldModeTermId,
          input.selection.primaryGenreTermId,
          input.reason,
          input.createdAt,
        );
      this.#insertTermSelections(
        'narrative_classification_secondary_genres',
        input.narrativeClassificationVersionId,
        input.vocabularyReleaseId,
        input.selection.secondaryGenreTermIds,
      );
      this.#insertTermSelections(
        'narrative_classification_settings',
        input.narrativeClassificationVersionId,
        input.vocabularyReleaseId,
        input.selection.settingTermIds,
      );
      this.#insertTermSelections(
        'narrative_classification_tones',
        input.narrativeClassificationVersionId,
        input.vocabularyReleaseId,
        input.selection.toneTermIds,
      );
      this.#database
        .prepare(
          `INSERT INTO narrative_classification_change_sets (
            change_set_id, narrative_project_id, canon_scope_id,
            old_classification_version_id, new_classification_version_id, reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.changeSetId,
          scope.narrativeProjectId,
          input.canonScopeId,
          currentClassificationVersionId,
          input.narrativeClassificationVersionId,
          input.reason,
          input.createdAt,
        );
      const insertChange = this.#database.prepare(
        `INSERT INTO narrative_classification_change_items (
          change_set_id, dimension_id, old_term_ids_json, new_term_ids_json
        ) VALUES (?, ?, ?, ?)`,
      );
      for (const change of input.changes) {
        insertChange.run(
          input.changeSetId,
          change.dimensionId,
          JSON.stringify(change.oldTermIds),
          JSON.stringify(change.newTermIds),
        );
      }
      this.#database
        .prepare(
          `INSERT INTO narrative_classification_impact_assessments (
            impact_assessment_id, change_set_id, created_at
          ) VALUES (?, ?, ?)`,
        )
        .run(input.impactAssessmentId, input.changeSetId, input.createdAt);
      const insertImpact = this.#database.prepare(
        `INSERT INTO narrative_classification_impact_items (
          impact_assessment_id, area, severity, requires_review, reason
        ) VALUES (?, ?, ?, ?, ?)`,
      );
      for (const impact of input.impacts) {
        insertImpact.run(
          input.impactAssessmentId,
          impact.area,
          impact.severity,
          impact.requiresReview ? 1 : 0,
          impact.reason,
        );
      }
      this.#database
        .prepare(
          `INSERT INTO narrative_classification_bindings (
            canon_scope_id, narrative_project_id, current_classification_version_id
          ) VALUES (?, ?, ?)
          ON CONFLICT(canon_scope_id) DO UPDATE SET
            current_classification_version_id = excluded.current_classification_version_id`,
        )
        .run(input.canonScopeId, scope.narrativeProjectId, input.narrativeClassificationVersionId);
      this.#database
        .prepare(
          `INSERT INTO narrative_classification_commands (
            idempotency_key, narrative_project_id, operation, intent_fingerprint,
            result_classification_version_id, created_at
          ) VALUES (?, ?, 'setClassification', ?, ?, ?)`,
        )
        .run(
          input.idempotencyKey,
          scope.narrativeProjectId,
          input.intentFingerprint,
          input.narrativeClassificationVersionId,
          input.createdAt,
        );
      const payloadJson = JSON.stringify({
        canonKind: scope.canonKind,
        canonScopeId: input.canonScopeId,
        changeSetId: input.changeSetId,
        impactAssessmentId: input.impactAssessmentId,
        narrativeClassificationVersionId: input.narrativeClassificationVersionId,
        previousClassificationVersionId: currentClassificationVersionId,
        vocabularyReleaseId: input.vocabularyReleaseId,
      });
      this.#database
        .prepare(
          `INSERT INTO narrative_classification_audit_log (
            audit_id, project_id, narrative_project_id, event_type, occurred_at, payload_json
          ) VALUES (?, ?, ?, 'NarrativeClassificationSet', ?, ?)`,
        )
        .run(
          input.auditId,
          this.#projectId,
          scope.narrativeProjectId,
          input.createdAt,
          payloadJson,
        );
      this.#database
        .prepare(
          `INSERT INTO narrative_classification_outbox (
            event_id, project_id, narrative_project_id, event_type, occurred_at,
            payload_json, published_at
          ) VALUES (?, ?, ?, 'NarrativeClassificationSet', ?, ?, NULL)`,
        )
        .run(
          input.eventId,
          this.#projectId,
          scope.narrativeProjectId,
          input.createdAt,
          payloadJson,
        );
    })();
    const result = await this.getClassificationVersion(input.narrativeClassificationVersionId);
    if (result === undefined) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative classification result is missing.');
    }
    return result;
  }

  #insertTermSelections(
    table:
      | 'narrative_classification_secondary_genres'
      | 'narrative_classification_settings'
      | 'narrative_classification_tones',
    narrativeClassificationVersionId: string,
    vocabularyReleaseId: string,
    termIds: readonly string[],
  ): void {
    const insert = this.#database.prepare(
      `INSERT INTO ${table} (
        narrative_classification_version_id, vocabulary_release_id, term_id, ordinal
      ) VALUES (?, ?, ?, ?)`,
    );
    termIds.forEach((termId, ordinal) =>
      insert.run(narrativeClassificationVersionId, vocabularyReleaseId, termId, ordinal),
    );
  }

  #readClassificationVersions(
    narrativeClassificationVersionIds: readonly string[],
  ): readonly NarrativeClassificationVersion[] {
    if (narrativeClassificationVersionIds.length === 0) return [];
    const placeholders = narrativeClassificationVersionIds.map(() => '?').join(', ');
    const rows = this.#database
      .prepare(
        `SELECT v.narrative_classification_version_id AS narrativeClassificationVersionId,
          v.narrative_project_id AS narrativeProjectId, v.canon_scope_id AS canonScopeId,
          c.kind AS canonKind, v.version, v.vocabulary_release_id AS vocabularyReleaseId,
          v.story_era_term_id AS storyEraTermId, v.world_mode_term_id AS worldModeTermId,
          v.primary_genre_term_id AS primaryGenreTermId, v.reason, v.created_at AS createdAt,
          v.provenance, v.review_status AS reviewStatus,
          s.change_set_id AS changeSetId,
          s.old_classification_version_id AS oldClassificationVersionId,
          s.reason AS changeReason, s.created_at AS changeCreatedAt,
          a.impact_assessment_id AS impactAssessmentId, a.created_at AS impactCreatedAt
        FROM narrative_classification_versions v
        JOIN narrative_projects n ON n.narrative_project_id = v.narrative_project_id
        JOIN canon_scopes c ON c.canon_scope_id = v.canon_scope_id
        JOIN narrative_classification_change_sets s
          ON s.new_classification_version_id = v.narrative_classification_version_id
        JOIN narrative_classification_impact_assessments a ON a.change_set_id = s.change_set_id
        WHERE v.narrative_classification_version_id IN (${placeholders}) AND n.project_id = ?`,
      )
      .all(
        ...narrativeClassificationVersionIds,
        this.#projectId,
      ) as readonly ClassificationVersionRow[];
    if (rows.length === 0) return [];
    const versionIds = rows.map((row) => row.narrativeClassificationVersionId);
    const versionPlaceholders = versionIds.map(() => '?').join(', ');
    const changeSetIds = rows.map((row) => row.changeSetId);
    const impactAssessmentIds = rows.map((row) => row.impactAssessmentId);
    const readSelections = (
      table:
        | 'narrative_classification_secondary_genres'
        | 'narrative_classification_settings'
        | 'narrative_classification_tones',
    ): readonly ClassificationTermSelectionRow[] =>
      this.#database
        .prepare(
          `SELECT narrative_classification_version_id AS narrativeClassificationVersionId,
            term_id AS termId, ordinal FROM ${table}
          WHERE narrative_classification_version_id IN (${versionPlaceholders})
          ORDER BY narrative_classification_version_id, ordinal`,
        )
        .all(...versionIds) as readonly ClassificationTermSelectionRow[];
    const secondaryGenres = readSelections('narrative_classification_secondary_genres');
    const settings = readSelections('narrative_classification_settings');
    const tones = readSelections('narrative_classification_tones');
    const changePlaceholders = changeSetIds.map(() => '?').join(', ');
    const changes = this.#database
      .prepare(
        `SELECT change_set_id AS changeSetId, dimension_id AS dimensionId,
          old_term_ids_json AS oldTermIdsJson, new_term_ids_json AS newTermIdsJson
        FROM narrative_classification_change_items
        WHERE change_set_id IN (${changePlaceholders}) ORDER BY change_set_id, dimension_id`,
      )
      .all(...changeSetIds) as readonly ClassificationChangeRow[];
    const impactPlaceholders = impactAssessmentIds.map(() => '?').join(', ');
    const impacts = this.#database
      .prepare(
        `SELECT impact_assessment_id AS impactAssessmentId, area, severity,
          requires_review AS requiresReview, reason
        FROM narrative_classification_impact_items
        WHERE impact_assessment_id IN (${impactPlaceholders})
        ORDER BY impact_assessment_id, area`,
      )
      .all(...impactAssessmentIds) as readonly ClassificationImpactRow[];
    const termIds = (
      termRows: readonly ClassificationTermSelectionRow[],
      versionId: string,
    ): readonly string[] =>
      termRows
        .filter((term) => term.narrativeClassificationVersionId === versionId)
        .map((term) => term.termId);

    return rows.map((row) =>
      narrativeClassificationVersionSchema.parse({
        canonKind: row.canonKind,
        canonScopeId: row.canonScopeId,
        changeSet: {
          canonScopeId: row.canonScopeId,
          changeItems: changes
            .filter((change) => change.changeSetId === row.changeSetId)
            .map((change) => ({
              dimensionId: change.dimensionId,
              newTermIds: JSON.parse(change.newTermIdsJson) as unknown,
              oldTermIds: JSON.parse(change.oldTermIdsJson) as unknown,
            })),
          changeSetId: row.changeSetId,
          createdAt: row.changeCreatedAt,
          newClassificationVersionId: row.narrativeClassificationVersionId,
          oldClassificationVersionId: row.oldClassificationVersionId,
          reason: row.changeReason,
        },
        createdAt: row.createdAt,
        createdBy: 'user',
        impactAssessment: {
          changeSetId: row.changeSetId,
          createdAt: row.impactCreatedAt,
          impactAssessmentId: row.impactAssessmentId,
          items: impacts
            .filter((impact) => impact.impactAssessmentId === row.impactAssessmentId)
            .map((impact) => ({
              area: impact.area,
              reason: impact.reason,
              requiresReview: impact.requiresReview === 1,
              severity: impact.severity,
            })),
        },
        narrativeClassificationVersionId: row.narrativeClassificationVersionId,
        narrativeProjectId: row.narrativeProjectId,
        provenance: row.provenance,
        reason: row.reason,
        reviewStatus: row.reviewStatus,
        selection: {
          primaryGenreTermId: row.primaryGenreTermId,
          secondaryGenreTermIds: termIds(secondaryGenres, row.narrativeClassificationVersionId),
          settingTermIds: termIds(settings, row.narrativeClassificationVersionId),
          storyEraTermId: row.storyEraTermId,
          toneTermIds: termIds(tones, row.narrativeClassificationVersionId),
          worldModeTermId: row.worldModeTermId,
        },
        version: row.version,
        vocabularyReleaseId: row.vocabularyReleaseId,
      }),
    );
  }

  #readOntologyRelease(ontologyReleaseId: string): NarrativeOntologyRelease {
    if (ontologyReleaseId !== CORE_NARRATIVE_ONTOLOGY_RELEASE_ID) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative Ontology release is unsupported.');
    }
    const release = this.#database
      .prepare(
        `SELECT ontology_release_id AS ontologyReleaseId, package_id AS packageId,
          version, schema_version AS schemaVersion, status, content_hash AS contentHash,
          published_at AS publishedAt
        FROM narrative_ontology_releases WHERE ontology_release_id = ?`,
      )
      .get(ontologyReleaseId) as OntologyReleaseRow | undefined;
    if (release === undefined) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative Ontology release is missing.');
    }
    const types = this.#database
      .prepare(
        `SELECT type_id AS typeId, base_type_id AS baseTypeId,
          canonical_key AS canonicalKey, label, description, status
        FROM narrative_ontology_type_definitions
        WHERE ontology_release_id = ? ORDER BY type_id`,
      )
      .all(ontologyReleaseId) as readonly OntologyTypeRow[];
    const fields = this.#database
      .prepare(
        `SELECT field_id AS fieldId, owner_type_id AS ownerTypeId,
          canonical_key AS canonicalKey, label, description, value_kind AS valueKind,
          cardinality, required, status
        FROM narrative_ontology_field_definitions
        WHERE ontology_release_id = ? ORDER BY field_id`,
      )
      .all(ontologyReleaseId) as readonly OntologyFieldRow[];
    const relations = this.#database
      .prepare(
        `SELECT relation_id AS relationId, canonical_key AS canonicalKey,
          label, description, direction, cardinality, temporal,
          inverse_relation_id AS inverseRelationId,
          conflict_strategy AS conflictStrategy, status
        FROM narrative_ontology_relation_definitions
        WHERE ontology_release_id = ? ORDER BY relation_id`,
      )
      .all(ontologyReleaseId) as readonly OntologyRelationRow[];
    const domains = this.#database
      .prepare(
        `SELECT relation_id AS relationId, type_id AS typeId
        FROM narrative_ontology_relation_domains
        WHERE ontology_release_id = ? ORDER BY relation_id, ordinal`,
      )
      .all(ontologyReleaseId) as readonly {
      readonly relationId: string;
      readonly typeId: string;
    }[];
    const ranges = this.#database
      .prepare(
        `SELECT relation_id AS relationId, type_id AS typeId
        FROM narrative_ontology_relation_ranges
        WHERE ontology_release_id = ? ORDER BY relation_id, ordinal`,
      )
      .all(ontologyReleaseId) as readonly {
      readonly relationId: string;
      readonly typeId: string;
    }[];
    const ontology = narrativeOntologyReleaseSchema.parse({
      ...release,
      fields: fields.map((field) => ({ ...field, required: field.required === 1 })),
      relations: relations.map((relation) => ({
        ...relation,
        domainTypeIds: domains
          .filter((domain) => domain.relationId === relation.relationId)
          .map((domain) => domain.typeId),
        rangeTypeIds: ranges
          .filter((range) => range.relationId === relation.relationId)
          .map((range) => range.typeId),
        temporal: relation.temporal === 1,
      })),
      types,
    });
    try {
      assertValidOntologyDefinitions(ontology);
    } catch (error) {
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Narrative Ontology definitions are invalid.',
        false,
        { cause: error },
      );
    }
    const actualHash = narrativeOntologyContentHash(ontology);
    const expectedHash = createCoreNarrativeOntologyRelease().contentHash;
    if (actualHash !== release.contentHash || actualHash !== expectedHash) {
      throw new NarrativeError(
        'DEPENDENCY_ERROR',
        'Narrative Ontology release integrity check failed.',
      );
    }
    return ontology;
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
        mainRealityFrameId: row.mainRealityFrameId,
        ontologyVersionKey: row.ontologyVersionKey,
        storyBaselineId: row.storyBaselineId,
        storyDesignVersionId: row.storyDesignVersionId,
        version: row.baselineVersion,
      },
      currentStoryDesign: {
        completeStory:
          row.completeStoryJson === null
            ? null
            : completeStoryDocumentSchema.parse(JSON.parse(row.completeStoryJson) as unknown),
        createdAt: row.designCreatedAt,
        createdBy: 'user',
        logline: row.logline,
        storyCore:
          row.storyCoreJson === null
            ? null
            : storyCoreDocumentSchema.parse(JSON.parse(row.storyCoreJson) as unknown),
        themeDirection: row.themeDirection,
        storyDesignVersionId: row.storyDesignVersionId,
        title: row.title,
        version: row.designVersion,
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
          d.theme_direction AS themeDirection,
          d.story_core_json AS storyCoreJson,
          d.complete_story_json AS completeStoryJson,
          d.version AS designVersion,
          d.created_at AS designCreatedAt,
          b.story_baseline_id AS storyBaselineId, b.canon_scope_id AS baselineCanonScopeId,
          b.version AS baselineVersion, b.created_at AS baselineCreatedAt,
          b.main_reality_frame_id AS mainRealityFrameId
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

  #insertOntologyBinding(input: InitializeNarrativeWrite): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_ontology_binding_versions (
          ontology_binding_version_id, narrative_project_id, project_id, version,
          ontology_release_id, reason, bound_by, bound_at
        ) VALUES (?, ?, ?, 1, ?, ?, 'system', ?)`,
      )
      .run(
        input.ontologyBindingVersionId,
        input.narrativeProjectId,
        input.projectId,
        CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
        'Initial Narrative ontology binding.',
        input.createdAt,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_ontology_bindings (
          narrative_project_id, current_ontology_binding_version_id
        ) VALUES (?, ?)`,
      )
      .run(input.narrativeProjectId, input.ontologyBindingVersionId);
    const payloadJson = JSON.stringify({
      ontologyBindingVersionId: input.ontologyBindingVersionId,
      ontologyReleaseId: CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
      version: 1,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_ontology_audit_log (
          audit_id, project_id, narrative_project_id, ontology_binding_version_id,
          event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, 'OntologyReleaseBound', ?, ?)`,
      )
      .run(
        input.ontologyAuditId,
        input.projectId,
        input.narrativeProjectId,
        input.ontologyBindingVersionId,
        input.createdAt,
        payloadJson,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_ontology_outbox (
          event_id, project_id, narrative_project_id, ontology_binding_version_id,
          event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, 'OntologyReleaseBound', ?, ?, NULL)`,
      )
      .run(
        input.ontologyEventId,
        input.projectId,
        input.narrativeProjectId,
        input.ontologyBindingVersionId,
        input.createdAt,
        payloadJson,
      );
  }

  #insertInitialGraphContext(input: InitializeNarrativeWrite): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_story_branches (
          branch_id, narrative_project_id, canon_scope_id,
          parent_branch_id, label, created_at
        ) VALUES (?, ?, ?, NULL, '主分支', ?)`,
      )
      .run(input.mainBranchId, input.narrativeProjectId, input.targetCanonScopeId, input.createdAt);
    this.#database
      .prepare(
        `INSERT INTO narrative_reality_frames (
          reality_frame_id, narrative_project_id, canon_scope_id,
          parent_reality_frame_id, kind, label, created_at
        ) VALUES (?, ?, ?, NULL, 'main', '主现实', ?)`,
      )
      .run(
        input.mainRealityFrameId,
        input.narrativeProjectId,
        input.targetCanonScopeId,
        input.createdAt,
      );
    this.#database
      .prepare(
        `INSERT INTO story_graph_baselines (
          story_baseline_id, narrative_project_id, canon_scope_id,
          parent_story_baseline_id, fact_change_set_id, main_branch_id,
          main_reality_frame_id, ontology_release_id
        ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?)`,
      )
      .run(
        input.storyBaselineId,
        input.narrativeProjectId,
        input.targetCanonScopeId,
        input.mainBranchId,
        input.mainRealityFrameId,
        CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
      );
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
