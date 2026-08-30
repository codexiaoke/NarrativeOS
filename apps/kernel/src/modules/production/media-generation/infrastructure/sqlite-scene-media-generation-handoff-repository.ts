import path from 'node:path';

import {
  sceneMediaGenerationHandoffSchema,
  type SceneMediaGenerationHandoff,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../../../workspace-project/application/ports';
import { ProductionMediaGenerationError } from '../domain/scene-media-generation-handoff';

interface VersionRow {
  readonly snapshotJson: string;
}

interface CommandRow extends VersionRow {
  readonly intentHash: string;
}

export class SqliteSceneMediaGenerationHandoffRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteSceneMediaGenerationHandoffRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0048_project_scene_media_generation_handoff');
    if (ready === undefined) {
      database.close();
      throw new ProductionMediaGenerationError(
        'DEPENDENCY_ERROR',
        'Scene media generation handoff storage is unavailable.',
      );
    }
    return new SqliteSceneMediaGenerationHandoffRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public getCurrent(scriptSceneId: string): SceneMediaGenerationHandoff | null {
    const row = this.database
      .prepare(
        `SELECT version.snapshot_json AS snapshotJson
        FROM production_scene_media_generation_handoff_heads head
        JOIN production_scene_media_generation_handoff_versions version
          ON version.generation_handoff_version_id = head.current_version_id
        WHERE head.project_id = ? AND head.script_scene_id = ?`,
      )
      .get(this.projectId, scriptSceneId) as VersionRow | undefined;
    return row === undefined ? null : parseHandoff(row.snapshotJson);
  }

  public list(scriptSceneId: string, limit = 200): readonly SceneMediaGenerationHandoff[] {
    const rows = this.database
      .prepare(
        `SELECT snapshot_json AS snapshotJson
        FROM production_scene_media_generation_handoff_versions
        WHERE project_id = ? AND script_scene_id = ?
        ORDER BY version DESC LIMIT ?`,
      )
      .all(this.projectId, scriptSceneId, limit) as readonly VersionRow[];
    return rows.map((row) => parseHandoff(row.snapshotJson));
  }

  public replay(
    idempotencyKey: string,
    intentHash: string,
  ): SceneMediaGenerationHandoff | undefined {
    const row = this.database
      .prepare(
        `SELECT command.intent_hash AS intentHash, version.snapshot_json AS snapshotJson
        FROM production_scene_media_generation_handoff_commands command
        JOIN production_scene_media_generation_handoff_versions version
          ON version.generation_handoff_version_id = command.generation_handoff_version_id
        WHERE command.project_id = ? AND command.idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as CommandRow | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) {
      throw new ProductionMediaGenerationError(
        'CONFLICT',
        'Idempotency key was already used for another generation handoff request.',
      );
    }
    return parseHandoff(row.snapshotJson);
  }

  public save(input: {
    readonly auditId: string;
    readonly eventId: string;
    readonly expectedCurrentVersionId: string | null;
    readonly handoff: SceneMediaGenerationHandoff;
    readonly idempotencyKey: string;
    readonly intentHash: string;
  }): SceneMediaGenerationHandoff {
    const handoff = sceneMediaGenerationHandoffSchema.parse(input.handoff);
    if (handoff.projectId !== this.projectId) {
      throw new ProductionMediaGenerationError(
        'VALIDATION_ERROR',
        'Generation handoff belongs to another project.',
      );
    }
    return this.database.transaction(() => {
      const current = this.getCurrent(handoff.scriptSceneRef.scriptSceneId);
      if ((current?.generationHandoffVersionId ?? null) !== input.expectedCurrentVersionId) {
        throw new ProductionMediaGenerationError(
          'CONFLICT',
          'Current generation handoff changed before this request completed.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_scene_media_generation_handoff_heads (
            project_id, script_scene_id, generation_handoff_id, current_version_id, created_at
          ) VALUES (?, ?, ?, NULL, ?)
          ON CONFLICT(project_id, script_scene_id) DO NOTHING`,
        )
        .run(
          this.projectId,
          handoff.scriptSceneRef.scriptSceneId,
          handoff.generationHandoffId,
          handoff.createdAt,
        );
      const head = this.database
        .prepare(
          `SELECT generation_handoff_id AS generationHandoffId
          FROM production_scene_media_generation_handoff_heads
          WHERE project_id = ? AND script_scene_id = ?`,
        )
        .get(this.projectId, handoff.scriptSceneRef.scriptSceneId) as
        { readonly generationHandoffId: string } | undefined;
      if (head?.generationHandoffId !== handoff.generationHandoffId) {
        throw new ProductionMediaGenerationError(
          'CONFLICT',
          'Generation handoff identity does not match the current Scene.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_scene_media_generation_handoff_versions (
            generation_handoff_version_id, generation_handoff_id, project_id,
            script_scene_id, version, content_hash, readiness, snapshot_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          handoff.generationHandoffVersionId,
          handoff.generationHandoffId,
          this.projectId,
          handoff.scriptSceneRef.scriptSceneId,
          handoff.version,
          handoff.contentHash,
          handoff.readiness,
          JSON.stringify(handoff),
          handoff.createdAt,
        );
      const update = this.database
        .prepare(
          `UPDATE production_scene_media_generation_handoff_heads
          SET current_version_id = ?
          WHERE project_id = ? AND script_scene_id = ?
            AND current_version_id IS ?`,
        )
        .run(
          handoff.generationHandoffVersionId,
          this.projectId,
          handoff.scriptSceneRef.scriptSceneId,
          input.expectedCurrentVersionId,
        );
      if (update.changes !== 1) {
        throw new ProductionMediaGenerationError(
          'CONFLICT',
          'Current generation handoff changed before this request completed.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_scene_media_generation_handoff_commands (
            idempotency_key, project_id, script_scene_id, intent_hash,
            generation_handoff_version_id, occurred_at
          ) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.idempotencyKey,
          this.projectId,
          handoff.scriptSceneRef.scriptSceneId,
          input.intentHash,
          handoff.generationHandoffVersionId,
          handoff.createdAt,
        );
      const payloadJson = JSON.stringify({
        generationHandoffVersionId: handoff.generationHandoffVersionId,
        readiness: handoff.readiness,
        scriptSceneId: handoff.scriptSceneRef.scriptSceneId,
      });
      this.database
        .prepare(
          `INSERT INTO production_scene_media_generation_handoff_audit_log (
            audit_id, project_id, event_type, occurred_at, payload_json
          ) VALUES (?, ?, 'SceneMediaGenerationHandoffPrepared', ?, ?)`,
        )
        .run(input.auditId, this.projectId, handoff.createdAt, payloadJson);
      this.database
        .prepare(
          `INSERT INTO production_scene_media_generation_handoff_outbox (
            event_id, project_id, event_type, occurred_at, payload_json, published_at
          ) VALUES (?, ?, 'SceneMediaGenerationHandoffPrepared', ?, ?, NULL)`,
        )
        .run(input.eventId, this.projectId, handoff.createdAt, payloadJson);
      return handoff;
    })();
  }

  public recordReplay(input: {
    readonly handoff: SceneMediaGenerationHandoff;
    readonly idempotencyKey: string;
    readonly intentHash: string;
    readonly occurredAt: string;
  }): SceneMediaGenerationHandoff {
    this.database
      .prepare(
        `INSERT INTO production_scene_media_generation_handoff_commands (
          idempotency_key, project_id, script_scene_id, intent_hash,
          generation_handoff_version_id, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        this.projectId,
        input.handoff.scriptSceneRef.scriptSceneId,
        input.intentHash,
        input.handoff.generationHandoffVersionId,
        input.occurredAt,
      );
    return input.handoff;
  }
}

function parseHandoff(value: string): SceneMediaGenerationHandoff {
  return sceneMediaGenerationHandoffSchema.parse(JSON.parse(value) as unknown);
}
