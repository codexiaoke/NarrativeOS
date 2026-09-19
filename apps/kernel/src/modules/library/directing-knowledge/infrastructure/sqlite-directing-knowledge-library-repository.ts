import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import {
  cinematicConceptSchema,
  directingFieldDefinitionSchema,
  directingRuleVersionSchema,
  type DirectingKnowledgeCatalog,
  type DirectingRulePackRelease,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import { createCoreDirectingKnowledgeCatalog } from '../../../../platform/directing-knowledge/core-directing-knowledge';
import { DirectingKnowledgeError } from '../domain/directing-knowledge';

export class SqliteDirectingKnowledgeLibraryRepository {
  private constructor(private readonly database: Database.Database) {}

  public static open(workspaceRoot: string): SqliteDirectingKnowledgeLibraryRepository {
    const database = new Database(path.join(workspaceRoot, 'workspace.sqlite'), { readonly: true });
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0004_workspace_directing_knowledge_library') === undefined
    ) {
      database.close();
      throw new DirectingKnowledgeError(
        'DEPENDENCY_ERROR',
        'Directing Knowledge Library storage is unavailable.',
      );
    }
    return new SqliteDirectingKnowledgeLibraryRepository(database);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public getCatalog(releaseId?: string): DirectingKnowledgeCatalog {
    if (
      releaseId !== undefined &&
      !['nos.library.cinematic-vocabulary:v1', 'nos.library.cinematic-vocabulary:v2'].includes(
        releaseId,
      )
    )
      throw new DirectingKnowledgeError('NOT_FOUND', 'Cinematic Vocabulary Release was not found.');
    const expected = createCoreDirectingKnowledgeCatalog(
      releaseId === 'nos.library.cinematic-vocabulary:v1' ? 1 : 2,
    );
    const vocabularyRow = this.database
      .prepare(
        `SELECT vocabulary_release_id AS vocabularyReleaseId, package_id AS packageId,
          version, schema_version AS schemaVersion, shape_version AS shapeVersion,
          status, content_hash AS contentHash, published_at AS publishedAt
        FROM library_cinematic_vocabulary_releases WHERE vocabulary_release_id = ?`,
      )
      .get(expected.vocabularyRelease.vocabularyReleaseId) as
      Omit<DirectingKnowledgeCatalog['vocabularyRelease'], 'concepts'> | undefined;
    if (vocabularyRow === undefined) return this.#invalid();
    const conceptRows = this.database
      .prepare(
        `SELECT version.snapshot_json AS snapshotJson
        FROM library_cinematic_concept_versions version
        JOIN library_cinematic_concepts identity ON identity.concept_id = version.concept_id
        WHERE version.vocabulary_release_id = ? ORDER BY identity.concept_id ASC`,
      )
      .all(expected.vocabularyRelease.vocabularyReleaseId) as readonly {
      readonly snapshotJson: string;
    }[];
    const fieldRows = this.database
      .prepare(
        `SELECT definition_json AS definitionJson
        FROM library_directing_field_registry ORDER BY field_id ASC`,
      )
      .all() as readonly { readonly definitionJson: string }[];
    const releaseRows = this.database
      .prepare(
        `SELECT release_id AS releaseId, package_id AS packageId, version,
          parent_release_id AS parentReleaseId, schema_version AS schemaVersion,
          status, content_hash AS contentHash, change_summary AS changeSummary,
          compatibility_declaration AS compatibilityDeclaration, published_at AS publishedAt
        FROM library_directing_rule_pack_releases ORDER BY version ASC`,
      )
      .all() as readonly Omit<DirectingRulePackRelease, 'rules'>[];
    const rulePackReleases = releaseRows.map((release) => ({
      ...release,
      rules: (
        this.database
          .prepare(
            `SELECT rule.snapshot_json AS snapshotJson
            FROM library_directing_rule_pack_members member
            JOIN library_directing_rule_versions rule
              ON rule.rule_version_id = member.rule_version_id
            WHERE member.release_id = ? ORDER BY member.ordinal ASC`,
          )
          .all(release.releaseId) as readonly { readonly snapshotJson: string }[]
      ).map((row) => parseJson(row.snapshotJson, directingRuleVersionSchema)),
    }));
    const actual: DirectingKnowledgeCatalog = {
      evaluatorVersion: expected.evaluatorVersion,
      fieldRegistry: fieldRows.map((row) =>
        parseJson(row.definitionJson, directingFieldDefinitionSchema),
      ),
      recommendedRulePackReleaseId: expected.recommendedRulePackReleaseId,
      rulePackReleases,
      vocabularyRelease: {
        ...vocabularyRow,
        concepts: conceptRows.map((row) => parseJson(row.snapshotJson, cinematicConceptSchema)),
      },
    };
    if (!isDeepStrictEqual(actual, expected)) return this.#invalid();
    return actual;
  }

  #invalid(): never {
    throw new DirectingKnowledgeError(
      'DEPENDENCY_ERROR',
      'Directing Knowledge Library content does not match its published hashes.',
    );
  }
}

function parseJson<T>(value: string, schema: { parse(input: unknown): T }): T {
  try {
    return schema.parse(JSON.parse(value) as unknown);
  } catch (error) {
    throw new DirectingKnowledgeError(
      'DEPENDENCY_ERROR',
      'Directing Knowledge Library contains invalid published content.',
      false,
      { cause: error },
    );
  }
}
