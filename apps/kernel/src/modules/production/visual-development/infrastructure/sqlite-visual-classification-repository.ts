import path from 'node:path';

import {
  visualClassificationCollectionSchema,
  visualClassificationVersionSchema,
  visualVocabularyReleaseSchema,
  type ProductionGetVisualClassificationRequest,
  type ProductionSetVisualClassificationRequest,
  type VisualClassificationCollection,
  type VisualClassificationSelection,
  type VisualClassificationVersion,
  type VisualVocabularyRelease,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import { createVisualCreativeVocabularyRelease } from '../../../../platform/creative-classification/visual-vocabulary';
import type { ProjectScope } from '../application/ports';
import {
  ProductionVisualError,
  visualClassificationIntentFingerprint,
} from '../domain/visual-classification';

export interface VisualClassificationMutation {
  readonly auditId: string;
  readonly changeSetId: string;
  readonly changes: readonly VisualClassificationVersion['changeSet']['changeItems'][number][];
  readonly createdAt: string;
  readonly deliveryBriefReleaseSequence: number;
  readonly dependencyIds: readonly [string, string];
  readonly eventId: string;
  readonly impactAssessmentId: string;
  readonly impacts: readonly VisualClassificationVersion['impactAssessment']['items'][number][];
  readonly intentFingerprint: string;
  readonly scriptReleaseSequence: number;
  readonly selection: VisualClassificationSelection;
  readonly visualClassificationId: string;
  readonly visualClassificationVersionId: string;
}

interface VersionRow {
  readonly createdAt: string;
  readonly createdBy: 'user';
  readonly deliveryBriefReleaseId: string;
  readonly deliveryBriefReleaseSequence: number;
  readonly projectId: string;
  readonly provenance: 'user-confirmed';
  readonly realismLevelTermId: string;
  readonly reason: string;
  readonly reviewStatus: 'accepted';
  readonly scriptReleaseId: string;
  readonly scriptReleaseSequence: number;
  readonly version: number;
  readonly visualClassificationId: string;
  readonly visualClassificationVersionId: string;
  readonly visualMediumTermId: string;
  readonly vocabularyReleaseId: string;
}

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly resultVersionId: string;
}

export class SqliteVisualClassificationRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteVisualClassificationRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0014_project_visual_classification') === undefined
    ) {
      database.close();
      throw new ProductionVisualError(
        'DEPENDENCY_ERROR',
        'Visual Classification storage is unavailable.',
      );
    }
    return new SqliteVisualClassificationRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public replay(
    input: ProductionSetVisualClassificationRequest['payload'],
  ): VisualClassificationVersion | undefined {
    const receipt = this.#findReceipt(input.idempotencyKey);
    if (receipt === undefined) return undefined;
    if (receipt.intentFingerprint !== visualClassificationIntentFingerprint(input)) {
      throw new ProductionVisualError(
        'CONFLICT',
        'Idempotency key was used for a different Visual Classification intent.',
      );
    }
    return this.#readVersion(receipt.resultVersionId);
  }

  public getCurrentVersion(): VisualClassificationVersion | null {
    const versionId = this.#currentVersionId();
    return versionId === null ? null : this.#readVersion(versionId);
  }

  public get(
    input: ProductionGetVisualClassificationRequest['payload'],
  ): VisualClassificationCollection {
    this.#assertProject(input.projectId);
    const currentVersionId = this.#currentVersionId();
    const items =
      input.visualClassificationVersionId === null
        ? (
            this.#database
              .prepare(
                `SELECT visual_classification_version_id AS versionId
                FROM production_visual_classification_versions
                WHERE project_id = ? ORDER BY version DESC LIMIT 100`,
              )
              .all(this.#projectId) as readonly { readonly versionId: string }[]
          ).map((row) => this.#readVersion(row.versionId))
        : [this.#readVersion(input.visualClassificationVersionId)];
    return visualClassificationCollectionSchema.parse({
      currentVersionId,
      items,
      projectId: this.#projectId,
      state: items.length === 0 ? 'empty' : 'ready',
      vocabularyRelease: this.getVocabularyRelease(),
    });
  }

  public getVocabularyRelease(): VisualVocabularyRelease {
    const expected = createVisualCreativeVocabularyRelease();
    const release = this.#database
      .prepare(
        `SELECT vocabulary_release_id AS vocabularyReleaseId, package_id AS packageId,
          version, schema_version AS schemaVersion, status, content_hash AS contentHash,
          published_at AS publishedAt FROM production_visual_vocabulary_releases
        WHERE vocabulary_release_id = ?`,
      )
      .get(expected.vocabularyReleaseId) as Omit<VisualVocabularyRelease, 'terms'> | undefined;
    if (release === undefined || release.contentHash !== expected.contentHash) {
      throw new ProductionVisualError(
        'DEPENDENCY_ERROR',
        'Visual Vocabulary Release is unavailable or invalid.',
      );
    }
    const rows = this.#database
      .prepare(
        `SELECT identity.term_id AS termId, identity.dimension_id AS dimensionId,
          identity.canonical_key AS canonicalKey, identity.owner_context AS ownerContext,
          term.label_zh_cn AS label, term.description_zh_cn AS description,
          term.aliases_json AS aliasesJson, term.status
        FROM production_visual_term_versions term
        JOIN production_visual_term_identities identity ON identity.term_id = term.term_id
        WHERE term.vocabulary_release_id = ? ORDER BY identity.term_id ASC`,
      )
      .all(expected.vocabularyReleaseId) as readonly {
      readonly aliasesJson: string;
      readonly canonicalKey: string;
      readonly description: string;
      readonly dimensionId: string;
      readonly label: string;
      readonly ownerContext: string;
      readonly status: string;
      readonly termId: string;
    }[];
    const result = visualVocabularyReleaseSchema.parse({
      ...release,
      terms: rows.map(({ aliasesJson, ...row }) => ({
        ...row,
        aliases: parseStringArray(aliasesJson),
        broaderTermIds: [],
        replacementTermIds: [],
      })),
    });
    if (JSON.stringify(result) !== JSON.stringify(expected)) {
      throw new ProductionVisualError(
        'DEPENDENCY_ERROR',
        'Visual Vocabulary Release content does not match its published hash.',
      );
    }
    return result;
  }

  public set(
    input: ProductionSetVisualClassificationRequest['payload'],
    mutation: VisualClassificationMutation,
  ): VisualClassificationVersion {
    this.#assertProject(input.projectId);
    try {
      return this.#database.transaction(() => {
        const replay = this.replay(input);
        if (replay !== undefined) return replay;
        const identity = this.#identity();
        const currentVersionId = this.#currentVersionId();
        if (currentVersionId !== input.expectedCurrentVersionId) {
          throw new ProductionVisualError(
            'CONFLICT',
            'Visual Classification changed concurrently.',
          );
        }
        const visualClassificationId =
          identity?.visualClassificationId ?? mutation.visualClassificationId;
        if (identity === undefined) {
          this.#database
            .prepare(
              `INSERT INTO production_visual_classifications (
                visual_classification_id, project_id, created_at
              ) VALUES (?, ?, ?)`,
            )
            .run(visualClassificationId, this.#projectId, mutation.createdAt);
        }
        const version = this.#nextVersion(visualClassificationId);
        this.#database
          .prepare(
            `INSERT INTO production_visual_classification_versions (
              visual_classification_version_id, visual_classification_id, project_id,
              version, vocabulary_release_id, visual_medium_term_id,
              realism_level_term_id, delivery_brief_release_id,
              delivery_brief_release_sequence, script_release_id, script_release_sequence,
              provenance, review_status, reason, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user-confirmed', 'accepted', ?, 'user', ?)`,
          )
          .run(
            mutation.visualClassificationVersionId,
            visualClassificationId,
            this.#projectId,
            version,
            input.vocabularyReleaseId,
            mutation.selection.visualMediumTermId,
            mutation.selection.realismLevelTermId,
            input.deliveryBriefReleaseId,
            mutation.deliveryBriefReleaseSequence,
            input.scriptReleaseId,
            mutation.scriptReleaseSequence,
            input.reason,
            mutation.createdAt,
          );
        this.#insertSelections(
          mutation.visualClassificationVersionId,
          input.vocabularyReleaseId,
          mutation.selection,
        );
        this.#insertDependencies(input, mutation);
        this.#insertChangeAndImpact(visualClassificationId, input, mutation);
        if (currentVersionId === null) {
          this.#database
            .prepare(
              `INSERT INTO production_visual_classification_bindings (
                visual_classification_id, project_id, current_visual_classification_version_id
              ) VALUES (?, ?, ?)`,
            )
            .run(visualClassificationId, this.#projectId, mutation.visualClassificationVersionId);
        } else {
          const result = this.#database
            .prepare(
              `UPDATE production_visual_classification_bindings
              SET current_visual_classification_version_id = ?
              WHERE visual_classification_id = ? AND project_id = ?
                AND current_visual_classification_version_id = ?`,
            )
            .run(
              mutation.visualClassificationVersionId,
              visualClassificationId,
              this.#projectId,
              currentVersionId,
            );
          if (result.changes !== 1) {
            throw new ProductionVisualError(
              'CONFLICT',
              'Visual Classification changed concurrently.',
            );
          }
        }
        this.#recordCommandAndEvent(input, mutation, visualClassificationId);
        return this.#readVersion(mutation.visualClassificationVersionId);
      })();
    } catch (error) {
      if (error instanceof ProductionVisualError) throw error;
      if (error instanceof Error && error.message.includes('SQLITE_CONSTRAINT')) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Visual Classification conflicts with existing state.',
        );
      }
      throw new ProductionVisualError(
        'INTERNAL_ERROR',
        'Visual Classification storage request failed.',
        false,
        { cause: error },
      );
    }
  }

  #readVersion(versionId: string): VisualClassificationVersion {
    const row = this.#database
      .prepare(
        `SELECT visual_classification_version_id AS visualClassificationVersionId,
          visual_classification_id AS visualClassificationId, project_id AS projectId,
          version, vocabulary_release_id AS vocabularyReleaseId,
          visual_medium_term_id AS visualMediumTermId,
          realism_level_term_id AS realismLevelTermId,
          delivery_brief_release_id AS deliveryBriefReleaseId,
          delivery_brief_release_sequence AS deliveryBriefReleaseSequence,
          script_release_id AS scriptReleaseId,
          script_release_sequence AS scriptReleaseSequence,
          provenance, review_status AS reviewStatus, reason,
          created_by AS createdBy, created_at AS createdAt
        FROM production_visual_classification_versions
        WHERE visual_classification_version_id = ? AND project_id = ?`,
      )
      .get(versionId, this.#projectId) as VersionRow | undefined;
    if (row === undefined) {
      throw new ProductionVisualError('NOT_FOUND', 'Visual Classification Version was not found.');
    }
    const { realismLevelTermId, visualMediumTermId, ...versionRow } = row;
    const changeSet = this.#readChangeSet(versionId);
    return visualClassificationVersionSchema.parse({
      ...versionRow,
      changeSet,
      dependencies: this.#database
        .prepare(
          `SELECT version_dependency_id AS versionDependencyId,
            dependency_kind AS dependencyKind, release_id AS releaseId,
            release_sequence AS releaseSequence, created_at AS createdAt
          FROM production_visual_classification_dependencies
          WHERE visual_classification_version_id = ? ORDER BY dependency_kind ASC`,
        )
        .all(versionId),
      impactAssessment: this.#readImpact(changeSet.changeSetId),
      selection: {
        motionStyleTermIds: this.#selectionTerms(
          'production_visual_classification_motion_styles',
          versionId,
        ),
        paletteMoodTermIds: this.#selectionTerms(
          'production_visual_classification_palette_moods',
          versionId,
        ),
        realismLevelTermId,
        renderTechniqueTermIds: this.#selectionTerms(
          'production_visual_classification_render_techniques',
          versionId,
        ),
        styleFamilyTermIds: this.#selectionTerms(
          'production_visual_classification_style_families',
          versionId,
        ),
        visualMediumTermId,
      },
    });
  }

  #readChangeSet(versionId: string): VisualClassificationVersion['changeSet'] {
    const row = this.#database
      .prepare(
        `SELECT change_set_id AS changeSetId,
          visual_classification_id AS visualClassificationId,
          old_visual_classification_version_id AS oldVisualClassificationVersionId,
          new_visual_classification_version_id AS newVisualClassificationVersionId,
          reason, created_at AS createdAt
        FROM production_visual_classification_change_sets
        WHERE new_visual_classification_version_id = ?`,
      )
      .get(versionId) as Omit<VisualClassificationVersion['changeSet'], 'changeItems'> | undefined;
    if (row === undefined) {
      throw new ProductionVisualError(
        'INTERNAL_ERROR',
        'Visual Classification ChangeSet is missing.',
      );
    }
    const items = this.#database
      .prepare(
        `SELECT dimension_id AS dimensionId, old_term_ids_json AS oldTermIdsJson,
          new_term_ids_json AS newTermIdsJson
        FROM production_visual_classification_change_items
        WHERE change_set_id = ? ORDER BY dimension_id ASC`,
      )
      .all(row.changeSetId) as readonly {
      readonly dimensionId: string;
      readonly newTermIdsJson: string;
      readonly oldTermIdsJson: string;
    }[];
    return {
      ...row,
      changeItems: items.map((item) => ({
        dimensionId: item.dimensionId,
        newTermIds: parseStringArray(item.newTermIdsJson),
        oldTermIds: parseStringArray(item.oldTermIdsJson),
      })) as VisualClassificationVersion['changeSet']['changeItems'],
    };
  }

  #readImpact(changeSetId: string): VisualClassificationVersion['impactAssessment'] {
    const row = this.#database
      .prepare(
        `SELECT impact_assessment_id AS impactAssessmentId, change_set_id AS changeSetId,
          rule_version AS ruleVersion, created_at AS createdAt
        FROM production_visual_classification_impact_assessments WHERE change_set_id = ?`,
      )
      .get(changeSetId) as
      Omit<VisualClassificationVersion['impactAssessment'], 'items'> | undefined;
    if (row === undefined) {
      throw new ProductionVisualError(
        'INTERNAL_ERROR',
        'Visual Classification ImpactAssessment is missing.',
      );
    }
    return {
      ...row,
      items: this.#database
        .prepare(
          `SELECT area, reason, severity, requires_review AS requiresReview
          FROM production_visual_classification_impact_items
          WHERE impact_assessment_id = ? ORDER BY area ASC`,
        )
        .all(row.impactAssessmentId)
        .map((item) => {
          const value = item as {
            readonly area: string;
            readonly reason: string;
            readonly requiresReview: number;
            readonly severity: string;
          };
          return { ...value, requiresReview: value.requiresReview === 1 };
        }) as VisualClassificationVersion['impactAssessment']['items'],
    };
  }

  #insertSelections(
    versionId: string,
    vocabularyReleaseId: string,
    selection: VisualClassificationSelection,
  ): void {
    const insert = (table: string, terms: readonly string[]): void => {
      const statement = this.#database.prepare(
        `INSERT INTO ${table} (
          visual_classification_version_id, vocabulary_release_id, term_id, ordinal
        ) VALUES (?, ?, ?, ?)`,
      );
      terms.forEach((termId, ordinal) =>
        statement.run(versionId, vocabularyReleaseId, termId, ordinal),
      );
    };
    insert('production_visual_classification_style_families', selection.styleFamilyTermIds);
    insert('production_visual_classification_render_techniques', selection.renderTechniqueTermIds);
    insert('production_visual_classification_motion_styles', selection.motionStyleTermIds);
    insert('production_visual_classification_palette_moods', selection.paletteMoodTermIds);
  }

  #insertDependencies(
    input: ProductionSetVisualClassificationRequest['payload'],
    mutation: VisualClassificationMutation,
  ): void {
    const insert = this.#database.prepare(
      `INSERT INTO production_visual_classification_dependencies (
        version_dependency_id, visual_classification_version_id, dependency_kind,
        release_id, release_sequence, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insert.run(
      mutation.dependencyIds[0],
      mutation.visualClassificationVersionId,
      'delivery_brief',
      input.deliveryBriefReleaseId,
      mutation.deliveryBriefReleaseSequence,
      mutation.createdAt,
    );
    insert.run(
      mutation.dependencyIds[1],
      mutation.visualClassificationVersionId,
      'script_release',
      input.scriptReleaseId,
      mutation.scriptReleaseSequence,
      mutation.createdAt,
    );
  }

  #insertChangeAndImpact(
    visualClassificationId: string,
    input: ProductionSetVisualClassificationRequest['payload'],
    mutation: VisualClassificationMutation,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO production_visual_classification_change_sets (
          change_set_id, visual_classification_id,
          old_visual_classification_version_id, new_visual_classification_version_id,
          reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        mutation.changeSetId,
        visualClassificationId,
        input.expectedCurrentVersionId,
        mutation.visualClassificationVersionId,
        input.reason,
        mutation.createdAt,
      );
    const changeInsert = this.#database.prepare(
      `INSERT INTO production_visual_classification_change_items (
        change_set_id, dimension_id, old_term_ids_json, new_term_ids_json
      ) VALUES (?, ?, ?, ?)`,
    );
    mutation.changes.forEach((item) =>
      changeInsert.run(
        mutation.changeSetId,
        item.dimensionId,
        JSON.stringify(item.oldTermIds),
        JSON.stringify(item.newTermIds),
      ),
    );
    this.#database
      .prepare(
        `INSERT INTO production_visual_classification_impact_assessments (
          impact_assessment_id, change_set_id, rule_version, created_at
        ) VALUES (?, ?, 'nos.visual-classification.impact:v1', ?)`,
      )
      .run(mutation.impactAssessmentId, mutation.changeSetId, mutation.createdAt);
    const impactInsert = this.#database.prepare(
      `INSERT INTO production_visual_classification_impact_items (
        impact_assessment_id, area, severity, requires_review, reason
      ) VALUES (?, ?, ?, ?, ?)`,
    );
    mutation.impacts.forEach((item) =>
      impactInsert.run(
        mutation.impactAssessmentId,
        item.area,
        item.severity,
        item.requiresReview ? 1 : 0,
        item.reason,
      ),
    );
  }

  #recordCommandAndEvent(
    input: ProductionSetVisualClassificationRequest['payload'],
    mutation: VisualClassificationMutation,
    visualClassificationId: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO production_visual_classification_commands (
          idempotency_key, project_id, operation, intent_fingerprint,
          result_visual_classification_version_id, created_at
        ) VALUES (?, ?, 'setVisualClassification', ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        this.#projectId,
        mutation.intentFingerprint,
        mutation.visualClassificationVersionId,
        mutation.createdAt,
      );
    const payloadJson = JSON.stringify({
      changeSetId: mutation.changeSetId,
      impactAssessmentId: mutation.impactAssessmentId,
      visualClassificationId,
      visualClassificationVersionId: mutation.visualClassificationVersionId,
    });
    this.#database
      .prepare(
        `INSERT INTO production_visual_classification_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, 'VisualClassificationSet', ?, ?)`,
      )
      .run(mutation.auditId, this.#projectId, mutation.createdAt, payloadJson);
    this.#database
      .prepare(
        `INSERT INTO production_visual_classification_outbox (
          event_id, project_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, 'VisualClassificationSet', ?, ?, NULL)`,
      )
      .run(mutation.eventId, this.#projectId, mutation.createdAt, payloadJson);
  }

  #identity(): { readonly visualClassificationId: string } | undefined {
    return this.#database
      .prepare(
        `SELECT visual_classification_id AS visualClassificationId
        FROM production_visual_classifications WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly visualClassificationId: string } | undefined;
  }

  #currentVersionId(): string | null {
    const row = this.#database
      .prepare(
        `SELECT current_visual_classification_version_id AS versionId
        FROM production_visual_classification_bindings WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly versionId: string } | undefined;
    return row?.versionId ?? null;
  }

  #nextVersion(visualClassificationId: string): number {
    return (
      this.#database
        .prepare(
          `SELECT coalesce(max(version), 0) + 1 AS version
          FROM production_visual_classification_versions WHERE visual_classification_id = ?`,
        )
        .get(visualClassificationId) as { readonly version: number }
    ).version;
  }

  #selectionTerms(table: string, versionId: string): string[] {
    return (
      this.#database
        .prepare(
          `SELECT term_id AS termId FROM ${table}
          WHERE visual_classification_version_id = ? ORDER BY ordinal ASC`,
        )
        .all(versionId) as readonly { readonly termId: string }[]
    ).map((row) => row.termId);
  }

  #findReceipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT intent_fingerprint AS intentFingerprint,
          result_visual_classification_version_id AS resultVersionId
        FROM production_visual_classification_commands
        WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as ReceiptRow | undefined;
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId) {
      throw new ProductionVisualError('VALIDATION_ERROR', 'Project scope does not match.');
    }
  }
}

function parseStringArray(value: string): string[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) {
    throw new ProductionVisualError(
      'INTERNAL_ERROR',
      'Stored Visual Classification list is invalid.',
    );
  }
  return parsed;
}
