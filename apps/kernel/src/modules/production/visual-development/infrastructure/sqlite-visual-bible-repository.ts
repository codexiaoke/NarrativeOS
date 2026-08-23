import path from 'node:path';

import {
  visualBibleReleaseSchema,
  visualBibleVersionSchema,
  type VisualBibleRelease,
  type VisualBibleVersion,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { ProductionVisualError } from '../domain/visual-classification';

type Operation = 'publish' | 'revoke' | 'save';

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly resultId: string;
}

interface ReleaseLifecycleRow {
  readonly lifecycle: VisualBibleRelease['lifecycle'];
  readonly manifestJson: string;
  readonly revokedAt: string | null;
  readonly revokedBy: 'user' | null;
  readonly revocationReason: string | null;
  readonly supersededAt: string | null;
  readonly supersededByReleaseId: string | null;
}

export interface VisualBibleEventIds {
  readonly auditId: string;
  readonly eventId: string;
}

export class SqliteVisualBibleRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteVisualBibleRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0015_project_visual_bible') === undefined
    ) {
      database.close();
      throw new ProductionVisualError('DEPENDENCY_ERROR', 'Visual Bible storage is unavailable.');
    }
    return new SqliteVisualBibleRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public replayVersion(
    operation: Operation,
    idempotencyKey: string,
    fingerprint: string,
  ): VisualBibleVersion | undefined {
    const receipt = this.#receipt(operation, idempotencyKey, fingerprint);
    return receipt === undefined ? undefined : this.getVersion(receipt.resultId);
  }

  public replayRelease(
    operation: Operation,
    idempotencyKey: string,
    fingerprint: string,
  ): VisualBibleRelease | undefined {
    const receipt = this.#receipt(operation, idempotencyKey, fingerprint);
    return receipt === undefined ? undefined : this.getRelease(receipt.resultId);
  }

  public getCurrentVersion(): VisualBibleVersion | null {
    const row = this.#database
      .prepare(
        `SELECT current_visual_bible_version_id AS id
        FROM production_visual_bible_bindings WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly id: string } | undefined;
    return row === undefined ? null : this.getVersion(row.id);
  }

  public getCurrentRelease(): VisualBibleRelease | null {
    const row = this.#database
      .prepare(
        `SELECT current_visual_bible_release_id AS id
        FROM production_visual_bible_release_bindings WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly id: string } | undefined;
    return row === undefined ? null : this.getRelease(row.id);
  }

  public getLatestRelease(): VisualBibleRelease | null {
    const row = this.#database
      .prepare(
        `SELECT visual_bible_release_id AS id FROM production_visual_bible_releases
        WHERE project_id = ? ORDER BY release_sequence DESC LIMIT 1`,
      )
      .get(this.#projectId) as { readonly id: string } | undefined;
    return row === undefined ? null : this.getRelease(row.id);
  }

  public listVersions(versionId: string | null): readonly VisualBibleVersion[] {
    if (versionId !== null) return [this.getVersion(versionId)];
    const rows = this.#database
      .prepare(
        `SELECT visual_bible_version_id AS id FROM production_visual_bible_versions
        WHERE project_id = ? ORDER BY version DESC LIMIT 100`,
      )
      .all(this.#projectId) as readonly { readonly id: string }[];
    return rows.map((row) => this.getVersion(row.id));
  }

  public listReleases(releaseId: string | null): readonly VisualBibleRelease[] {
    if (releaseId !== null) return [this.getRelease(releaseId)];
    const rows = this.#database
      .prepare(
        `SELECT visual_bible_release_id AS id FROM production_visual_bible_releases
        WHERE project_id = ? ORDER BY release_sequence DESC LIMIT 100`,
      )
      .all(this.#projectId) as readonly { readonly id: string }[];
    return rows.map((row) => this.getRelease(row.id));
  }

  public getVersion(versionId: string): VisualBibleVersion {
    const row = this.#database
      .prepare(
        `SELECT snapshot_json AS snapshotJson FROM production_visual_bible_versions
        WHERE project_id = ? AND visual_bible_version_id = ?`,
      )
      .get(this.#projectId, versionId) as { readonly snapshotJson: string } | undefined;
    if (row === undefined)
      throw new ProductionVisualError('NOT_FOUND', 'Visual Bible was not found.');
    return parseJson(
      row.snapshotJson,
      visualBibleVersionSchema,
      'Visual Bible snapshot is invalid.',
    );
  }

  public getRelease(releaseId: string): VisualBibleRelease {
    const row = this.#database
      .prepare(
        `SELECT manifest_json AS manifestJson, lifecycle, superseded_at AS supersededAt,
          superseded_by_release_id AS supersededByReleaseId, revoked_at AS revokedAt,
          revoked_by AS revokedBy, revocation_reason AS revocationReason
        FROM production_visual_bible_releases
        WHERE project_id = ? AND visual_bible_release_id = ?`,
      )
      .get(this.#projectId, releaseId) as ReleaseLifecycleRow | undefined;
    if (row === undefined) {
      throw new ProductionVisualError('NOT_FOUND', 'Visual Bible Release was not found.');
    }
    const manifest = JSON.parse(row.manifestJson) as Readonly<Record<string, unknown>>;
    return visualBibleReleaseSchema.parse({
      ...manifest,
      lifecycle: row.lifecycle,
      revokedAt: row.revokedAt,
      revokedBy: row.revokedBy,
      revocationReason: row.revocationReason,
      supersededAt: row.supersededAt,
      supersededByReleaseId: row.supersededByReleaseId,
    });
  }

  public save(
    input: {
      readonly expectedCurrentVersionId: string | null;
      readonly idempotencyKey: string;
    },
    version: VisualBibleVersion,
    fingerprint: string,
    eventIds: VisualBibleEventIds,
  ): VisualBibleVersion {
    return this.#transaction(() => {
      const replay = this.replayVersion('save', input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const current = this.getCurrentVersion();
      if ((current?.visualBibleVersionId ?? null) !== input.expectedCurrentVersionId) {
        throw new ProductionVisualError('CONFLICT', 'Visual Bible changed concurrently.');
      }
      if (current !== null && current.visualBibleId !== version.visualBibleId) {
        throw new ProductionVisualError('CONFLICT', 'Visual Bible identity cannot be replaced.');
      }
      this.#insertIdentities(version);
      this.#insertChildVersions(version);
      this.#database
        .prepare(
          `INSERT INTO production_visual_bible_versions (
            visual_bible_version_id, visual_bible_id, project_id, version,
            delivery_brief_release_id, script_release_id, visual_classification_version_id,
            style_bible_version_id, content_hash, snapshot_json, reason, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          version.visualBibleVersionId,
          version.visualBibleId,
          this.#projectId,
          version.version,
          version.deliveryBriefReleaseId,
          version.scriptReleaseId,
          version.visualClassificationVersionId,
          version.styleBible.visualStyleBibleVersionId,
          version.contentHash,
          JSON.stringify(version),
          version.reason,
          version.createdAt,
        );
      this.#insertMembers(version);
      this.#insertChangeAndImpact(version);
      if (current === null) {
        this.#database
          .prepare(
            `INSERT INTO production_visual_bible_bindings (
              visual_bible_id, project_id, current_visual_bible_version_id
            ) VALUES (?, ?, ?)`,
          )
          .run(version.visualBibleId, this.#projectId, version.visualBibleVersionId);
      } else {
        const result = this.#database
          .prepare(
            `UPDATE production_visual_bible_bindings SET current_visual_bible_version_id = ?
            WHERE project_id = ? AND current_visual_bible_version_id = ?`,
          )
          .run(version.visualBibleVersionId, this.#projectId, current.visualBibleVersionId);
        if (result.changes !== 1) {
          throw new ProductionVisualError('CONFLICT', 'Visual Bible changed concurrently.');
        }
      }
      this.#recordCommand(
        'save',
        input.idempotencyKey,
        fingerprint,
        version.visualBibleVersionId,
        version.createdAt,
      );
      this.#recordEvent('VisualBibleVersionSaved', eventIds, version.createdAt, {
        visualBibleId: version.visualBibleId,
        visualBibleVersionId: version.visualBibleVersionId,
        version: version.version,
      });
      return this.getVersion(version.visualBibleVersionId);
    });
  }

  public publish(
    input: { readonly expectedCurrentReleaseId: string | null; readonly idempotencyKey: string },
    release: VisualBibleRelease,
    fingerprint: string,
    eventIds: VisualBibleEventIds,
    dependencyIds: readonly string[],
  ): VisualBibleRelease {
    return this.#transaction(() => {
      const replay = this.replayRelease('publish', input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const currentRelease = this.getCurrentRelease();
      if ((currentRelease?.visualBibleReleaseId ?? null) !== input.expectedCurrentReleaseId) {
        throw new ProductionVisualError('CONFLICT', 'Visual Bible Release changed concurrently.');
      }
      const currentVersion = this.getCurrentVersion();
      if (currentVersion?.visualBibleVersionId !== release.visualBibleVersionId) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Only the current Visual Bible can be released.',
        );
      }
      this.#database
        .prepare(
          `INSERT INTO production_visual_bible_releases (
            visual_bible_release_id, project_id, release_sequence, visual_bible_version_id,
            manifest_hash, manifest_json, lifecycle, released_at, superseded_at,
            superseded_by_release_id, revoked_at, revoked_by, revocation_reason, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'released', ?, NULL, NULL, NULL, NULL, NULL, ?)`,
        )
        .run(
          release.visualBibleReleaseId,
          this.#projectId,
          release.releaseSequence,
          release.visualBibleVersionId,
          release.manifestHash,
          JSON.stringify(release),
          release.releasedAt,
          release.createdAt,
        );
      if (currentRelease !== null) {
        this.#database
          .prepare(
            `UPDATE production_visual_bible_releases
            SET lifecycle = 'superseded', superseded_at = ?, superseded_by_release_id = ?
            WHERE visual_bible_release_id = ? AND lifecycle = 'released'`,
          )
          .run(
            release.createdAt,
            release.visualBibleReleaseId,
            currentRelease.visualBibleReleaseId,
          );
        this.#database
          .prepare(
            `UPDATE production_visual_bible_release_bindings
            SET current_visual_bible_release_id = ? WHERE project_id = ?`,
          )
          .run(release.visualBibleReleaseId, this.#projectId);
      } else {
        this.#database
          .prepare(
            `INSERT INTO production_visual_bible_release_bindings (
              project_id, current_visual_bible_release_id
            ) VALUES (?, ?)`,
          )
          .run(this.#projectId, release.visualBibleReleaseId);
      }
      this.#insertReleaseDependencies(release, currentVersion, dependencyIds);
      this.#recordCommand(
        'publish',
        input.idempotencyKey,
        fingerprint,
        release.visualBibleReleaseId,
        release.createdAt,
      );
      this.#recordEvent('VisualBibleReleased', eventIds, release.createdAt, {
        manifestHash: release.manifestHash,
        releaseSequence: release.releaseSequence,
        visualBibleReleaseId: release.visualBibleReleaseId,
      });
      return this.getRelease(release.visualBibleReleaseId);
    });
  }

  public revoke(
    input: {
      readonly idempotencyKey: string;
      readonly reason: string;
      readonly visualBibleReleaseId: string;
    },
    fingerprint: string,
    occurredAt: string,
    eventIds: VisualBibleEventIds,
  ): VisualBibleRelease {
    return this.#transaction(() => {
      const replay = this.replayRelease('revoke', input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const current = this.getCurrentRelease();
      if (
        current?.visualBibleReleaseId !== input.visualBibleReleaseId ||
        current.lifecycle !== 'released'
      ) {
        throw new ProductionVisualError(
          'CONFLICT',
          'Only the current Visual Bible Release can be revoked.',
        );
      }
      const result = this.#database
        .prepare(
          `UPDATE production_visual_bible_releases
          SET lifecycle = 'revoked', revoked_at = ?, revoked_by = 'user', revocation_reason = ?
          WHERE visual_bible_release_id = ? AND lifecycle = 'released'`,
        )
        .run(occurredAt, input.reason.trim(), input.visualBibleReleaseId);
      if (result.changes !== 1) {
        throw new ProductionVisualError('CONFLICT', 'Visual Bible Release changed concurrently.');
      }
      this.#database
        .prepare('DELETE FROM production_visual_bible_release_bindings WHERE project_id = ?')
        .run(this.#projectId);
      this.#recordCommand(
        'revoke',
        input.idempotencyKey,
        fingerprint,
        input.visualBibleReleaseId,
        occurredAt,
      );
      this.#recordEvent('VisualBibleReleaseRevoked', eventIds, occurredAt, {
        visualBibleReleaseId: input.visualBibleReleaseId,
      });
      return this.getRelease(input.visualBibleReleaseId);
    });
  }

  #insertIdentities(version: VisualBibleVersion): void {
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO production_visual_bibles (visual_bible_id, project_id, created_at)
        VALUES (?, ?, ?)`,
      )
      .run(version.visualBibleId, this.#projectId, version.createdAt);
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO production_visual_style_bibles (
          visual_style_bible_id, project_id, created_at
        ) VALUES (?, ?, ?)`,
      )
      .run(version.styleBible.visualStyleBibleId, this.#projectId, version.createdAt);
    for (const look of version.looks) {
      this.#database
        .prepare(
          `INSERT OR IGNORE INTO production_visual_looks (
            visual_look_id, project_id, story_entity_id, subject_kind, created_at
          ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(look.visualLookId, this.#projectId, look.storyEntityId, look.kind, version.createdAt);
    }
    for (const group of version.continuityGroups) {
      this.#database
        .prepare(
          `INSERT OR IGNORE INTO production_visual_continuity_groups (
            continuity_group_id, project_id, story_entity_id, subject_kind, created_at
          ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          group.continuityGroupId,
          this.#projectId,
          group.storyEntityId,
          group.subjectKind,
          version.createdAt,
        );
    }
    for (const binding of version.lookBindings) {
      this.#database
        .prepare(
          `INSERT OR IGNORE INTO production_visual_look_bindings (
            look_binding_id, project_id, story_entity_id, subject_kind, created_at
          ) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          binding.lookBindingId,
          this.#projectId,
          binding.storyEntityId,
          binding.subjectKind,
          version.createdAt,
        );
    }
  }

  #insertChildVersions(version: VisualBibleVersion): void {
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO production_visual_style_bible_versions (
          visual_style_bible_version_id, visual_style_bible_id, version, content_hash,
          snapshot_json, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        version.styleBible.visualStyleBibleVersionId,
        version.styleBible.visualStyleBibleId,
        version.styleBible.version,
        version.styleBible.contentHash,
        JSON.stringify(version.styleBible),
        version.styleBible.createdAt,
      );
    for (const look of version.looks) {
      this.#insertChildVersion(
        'production_visual_look_versions',
        'visual_look_version_id',
        'visual_look_id',
        look.visualLookVersionId,
        look.visualLookId,
        look.version,
        look.contentHash,
        look.createdAt,
        look,
      );
    }
    for (const group of version.continuityGroups) {
      this.#insertChildVersion(
        'production_visual_continuity_group_versions',
        'continuity_group_version_id',
        'continuity_group_id',
        group.continuityGroupVersionId,
        group.continuityGroupId,
        group.version,
        group.contentHash,
        group.createdAt,
        group,
      );
    }
    for (const binding of version.lookBindings) {
      this.#insertChildVersion(
        'production_visual_look_binding_versions',
        'look_binding_version_id',
        'look_binding_id',
        binding.lookBindingVersionId,
        binding.lookBindingId,
        binding.version,
        binding.contentHash,
        binding.createdAt,
        binding,
      );
    }
  }

  #insertChildVersion(
    table: string,
    versionColumn: string,
    identityColumn: string,
    versionId: string,
    identityId: string,
    version: number,
    contentHash: string,
    createdAt: string,
    snapshot: unknown,
  ): void {
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO ${table} (
          ${versionColumn}, ${identityColumn}, version, content_hash, snapshot_json, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(versionId, identityId, version, contentHash, JSON.stringify(snapshot), createdAt);
  }

  #insertMembers(version: VisualBibleVersion): void {
    const insert = this.#database.prepare(
      `INSERT INTO production_visual_bible_members (
        visual_bible_version_id, member_kind, member_id, member_version_id, ordinal
      ) VALUES (?, ?, ?, ?, ?)`,
    );
    insert.run(
      version.visualBibleVersionId,
      'style_bible',
      version.styleBible.visualStyleBibleId,
      version.styleBible.visualStyleBibleVersionId,
      0,
    );
    version.looks.forEach((item, ordinal) =>
      insert.run(
        version.visualBibleVersionId,
        'look',
        item.visualLookId,
        item.visualLookVersionId,
        ordinal,
      ),
    );
    version.continuityGroups.forEach((item, ordinal) =>
      insert.run(
        version.visualBibleVersionId,
        'continuity_group',
        item.continuityGroupId,
        item.continuityGroupVersionId,
        ordinal,
      ),
    );
    version.lookBindings.forEach((item, ordinal) =>
      insert.run(
        version.visualBibleVersionId,
        'look_binding',
        item.lookBindingId,
        item.lookBindingVersionId,
        ordinal,
      ),
    );
  }

  #insertChangeAndImpact(version: VisualBibleVersion): void {
    const changeSet = version.changeSet;
    this.#database
      .prepare(
        `INSERT INTO production_visual_bible_change_sets (
          visual_bible_change_set_id, from_visual_bible_version_id,
          to_visual_bible_version_id, reason, created_at
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        changeSet.visualBibleChangeSetId,
        changeSet.fromVisualBibleVersionId,
        changeSet.toVisualBibleVersionId,
        changeSet.reason,
        changeSet.createdAt,
      );
    const insertChange = this.#database.prepare(
      `INSERT INTO production_visual_bible_change_items (
        visual_bible_change_set_id, member_kind, member_id, change_type,
        from_version_id, to_version_id
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    changeSet.changeItems.forEach((item) =>
      insertChange.run(
        changeSet.visualBibleChangeSetId,
        item.memberKind,
        item.memberId,
        item.changeType,
        item.fromVersionId,
        item.toVersionId,
      ),
    );
    const impact = version.impactAssessment;
    this.#database
      .prepare(
        `INSERT INTO production_visual_bible_impact_assessments (
          impact_assessment_id, visual_bible_change_set_id, rule_version, created_at
        ) VALUES (?, ?, ?, ?)`,
      )
      .run(
        impact.impactAssessmentId,
        impact.visualBibleChangeSetId,
        impact.ruleVersion,
        impact.createdAt,
      );
    const insertImpact = this.#database.prepare(
      `INSERT INTO production_visual_bible_impact_items (
        impact_assessment_id, area, severity, requires_review, reason, member_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    impact.items.forEach((item) =>
      insertImpact.run(
        impact.impactAssessmentId,
        item.area,
        item.severity,
        item.requiresReview ? 1 : 0,
        item.reason,
        JSON.stringify(item.memberIds),
      ),
    );
  }

  #insertReleaseDependencies(
    release: VisualBibleRelease,
    version: VisualBibleVersion,
    dependencyIds: readonly string[],
  ): void {
    const dependencies = [
      ['delivery_brief', release.deliveryBriefReleaseId, null],
      ['script_release', release.scriptReleaseId, null],
      ['visual_classification', release.visualClassificationVersionId, null],
      ['visual_bible', release.visualBibleVersionId, version.version],
      ['style_bible', release.styleBibleVersionId, version.styleBible.version],
      ...version.looks.map((item) => ['visual_look', item.visualLookVersionId, item.version]),
      ...version.continuityGroups.map((item) => [
        'continuity_group',
        item.continuityGroupVersionId,
        item.version,
      ]),
      ...version.lookBindings.map((item) => [
        'look_binding',
        item.lookBindingVersionId,
        item.version,
      ]),
    ] as const;
    if (dependencyIds.length !== dependencies.length) {
      throw new ProductionVisualError('INTERNAL_ERROR', 'Visual Bible dependency IDs are invalid.');
    }
    const insert = this.#database.prepare(
      `INSERT INTO production_visual_bible_release_dependencies (
        dependency_id, visual_bible_release_id, dependency_kind,
        reference_id, reference_version, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    dependencies.forEach(([kind, referenceId, referenceVersion], index) =>
      insert.run(
        dependencyIds[index],
        release.visualBibleReleaseId,
        kind,
        referenceId,
        referenceVersion,
        release.createdAt,
      ),
    );
  }

  #receipt(
    operation: Operation,
    idempotencyKey: string,
    fingerprint: string,
  ): ReceiptRow | undefined {
    const receipt = this.#database
      .prepare(
        `SELECT intent_fingerprint AS intentFingerprint, result_id AS resultId
        FROM production_visual_bible_commands
        WHERE project_id = ? AND idempotency_key = ? AND operation = ?`,
      )
      .get(this.#projectId, idempotencyKey, operation) as ReceiptRow | undefined;
    if (receipt !== undefined && receipt.intentFingerprint !== fingerprint) {
      throw new ProductionVisualError(
        'CONFLICT',
        'Idempotency key was used for a different Visual Bible intent.',
      );
    }
    return receipt;
  }

  #recordCommand(
    operation: Operation,
    idempotencyKey: string,
    fingerprint: string,
    resultId: string,
    createdAt: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO production_visual_bible_commands (
          idempotency_key, project_id, operation, intent_fingerprint, result_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.#projectId, operation, fingerprint, resultId, createdAt);
  }

  #recordEvent(
    eventType: 'VisualBibleReleaseRevoked' | 'VisualBibleReleased' | 'VisualBibleVersionSaved',
    ids: VisualBibleEventIds,
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.#database
      .prepare(
        `INSERT INTO production_visual_bible_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.#projectId, eventType, occurredAt, payloadJson);
    this.#database
      .prepare(
        `INSERT INTO production_visual_bible_outbox (
          event_id, project_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, NULL)`,
      )
      .run(ids.eventId, this.#projectId, eventType, occurredAt, payloadJson);
  }

  #transaction<T>(action: () => T): T {
    try {
      return this.#database.transaction(action)();
    } catch (error) {
      if (error instanceof ProductionVisualError) throw error;
      if (error instanceof Error && error.message.includes('SQLITE_CONSTRAINT')) {
        throw new ProductionVisualError('CONFLICT', 'Visual Bible conflicts with existing state.');
      }
      throw new ProductionVisualError(
        'INTERNAL_ERROR',
        'Visual Bible storage request failed.',
        false,
        {
          cause: error,
        },
      );
    }
  }
}

function parseJson<T>(
  value: string,
  schema: { readonly parse: (input: unknown) => T },
  message: string,
): T {
  try {
    return schema.parse(JSON.parse(value));
  } catch (error) {
    throw new ProductionVisualError('INTERNAL_ERROR', message, false, { cause: error });
  }
}
