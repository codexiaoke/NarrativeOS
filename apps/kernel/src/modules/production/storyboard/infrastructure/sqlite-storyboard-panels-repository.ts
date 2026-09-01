import path from 'node:path';

import {
  storyboardDraftCheckpointSchema,
  storyboardDraftSessionSchema,
  storyboardPanelVersionSchema,
  storyboardSubmitResultSchema,
  storyboardTimingPlanVersionSchema,
  type StoryboardDraftCheckpoint,
  type StoryboardDraftSession,
  type StoryboardPanelVersion,
  type StoryboardSubmitResult,
  type StoryboardTimingPlanVersion,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../../directing/application/ports';
import {
  ProductionStoryboardError,
  type StoryboardOperation,
  type StoryboardPanelAdoptionVersions,
} from '../domain/storyboard-panels';

export type StoryboardCommandResult = StoryboardDraftSession | StoryboardSubmitResult;

export interface StoryboardVersionPersistenceIds {
  readonly impactItemIds: readonly string[];
  readonly versionId: string;
}

export interface StoryboardCommandPersistenceIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly versions: readonly StoryboardVersionPersistenceIds[];
}

export interface StoryboardPanelAgentAdoptionPersistenceIds {
  readonly adoptionId: string;
  readonly auditId: string;
  readonly eventId: string;
  readonly versions: readonly StoryboardVersionPersistenceIds[];
}

export type GeneratedPanelAdoptionPersistenceIds = StoryboardPanelAgentAdoptionPersistenceIds;

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: StoryboardOperation;
  readonly resultJson: string;
  readonly resultKind: 'draft' | 'submit';
}

interface DraftRow {
  readonly baseShotSequenceVersionId: string;
  readonly checkpointJson: string;
  readonly createdAt: string;
  readonly draftRevision: number;
  readonly draftSessionId: string;
  readonly frameRateDenominator: number;
  readonly frameRateNumerator: number;
  readonly projectId: string;
  readonly reason: string;
  readonly scriptSceneId: string;
  readonly scriptSceneVersion: number;
  readonly state: 'open' | 'submitted';
  readonly submittedAt: string | null;
  readonly updatedAt: string;
}

export class SqliteStoryboardPanelsRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteStoryboardPanelsRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0019_project_storyboard_panels_timing');
    if (migration === undefined) {
      database.close();
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Storyboard Panel storage is unavailable.',
      );
    }
    return new SqliteStoryboardPanelsRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public replay(
    operation: StoryboardOperation,
    idempotencyKey: string,
    fingerprint: string,
  ): StoryboardCommandResult | undefined {
    const row = this.database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_kind AS resultKind, result_json AS resultJson
        FROM production_storyboard_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ReceiptRow | undefined;
    if (row === undefined) return undefined;
    if (row.operation !== operation || row.intentFingerprint !== fingerprint) {
      throw new ProductionStoryboardError(
        'CONFLICT',
        'Idempotency key was used for another Storyboard intent.',
      );
    }
    const result: unknown = JSON.parse(row.resultJson);
    return row.resultKind === 'draft'
      ? storyboardDraftSessionSchema.parse(result)
      : storyboardSubmitResultSchema.parse(result);
  }

  public getDraft(draftSessionId: string): StoryboardDraftSession {
    const row = this.#draftRow(
      `session.draft_session_id = ? AND session.project_id = ?`,
      draftSessionId,
      this.projectId,
    );
    if (row === undefined) {
      throw new ProductionStoryboardError('NOT_FOUND', 'Storyboard Draft was not found.');
    }
    return mapDraft(row);
  }

  public getOpenDraft(scriptSceneId: string): StoryboardDraftSession | null {
    const row = this.#draftRow(
      `session.project_id = ? AND session.script_scene_id = ? AND session.state = 'open'`,
      this.projectId,
      scriptSceneId,
    );
    return row === undefined ? null : mapDraft(row);
  }

  public listDrafts(scriptSceneId: string | null): readonly StoryboardDraftSession[] {
    const rows = this.database
      .prepare(
        `${DRAFT_SELECT}
        WHERE session.project_id = ? AND (? IS NULL OR session.script_scene_id = ?)
        ORDER BY session.created_at DESC LIMIT 2000`,
      )
      .all(this.projectId, scriptSceneId, scriptSceneId) as readonly DraftRow[];
    return rows.map(mapDraft);
  }

  public listCheckpoints(scriptSceneId: string | null): readonly StoryboardDraftCheckpoint[] {
    const rows = this.database
      .prepare(
        `SELECT checkpoint.snapshot_json AS snapshotJson
        FROM production_storyboard_draft_checkpoints checkpoint
        JOIN production_storyboard_draft_sessions session
          ON session.draft_session_id = checkpoint.draft_session_id
        WHERE session.project_id = ? AND (? IS NULL OR session.script_scene_id = ?)
        ORDER BY checkpoint.created_at DESC, checkpoint.draft_revision DESC LIMIT 10000`,
      )
      .all(this.projectId, scriptSceneId, scriptSceneId) as readonly {
      readonly snapshotJson: string;
    }[];
    return rows.map((row) => storyboardDraftCheckpointSchema.parse(JSON.parse(row.snapshotJson)));
  }

  public getCurrentPanel(panelId: string): StoryboardPanelVersion | null {
    const row = this.database
      .prepare(
        `SELECT current_panel_version_id AS versionId
        FROM production_storyboard_panels WHERE project_id = ? AND panel_id = ?`,
      )
      .get(this.projectId, panelId) as { readonly versionId: string | null } | undefined;
    return row?.versionId === null || row === undefined
      ? null
      : this.getPanelVersion(row.versionId);
  }

  public getPanelVersion(panelVersionId: string): StoryboardPanelVersion {
    const row = this.database
      .prepare(
        `SELECT project_id AS projectId, snapshot_json AS snapshotJson
        FROM production_storyboard_panel_versions WHERE panel_version_id = ?`,
      )
      .get(panelVersionId) as
      { readonly projectId: string; readonly snapshotJson: string } | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new ProductionStoryboardError('NOT_FOUND', 'Storyboard Panel version was not found.');
    }
    return storyboardPanelVersionSchema.parse(JSON.parse(row.snapshotJson));
  }

  public listPanels(scriptSceneId: string | null): readonly StoryboardPanelVersion[] {
    const rows = this.database
      .prepare(
        `SELECT panel.panel_version_id AS versionId
        FROM production_storyboard_panel_versions panel
        JOIN production_shot_plan_versions plan
          ON plan.shot_plan_version_id = panel.shot_plan_version_id
        WHERE panel.project_id = ? AND (? IS NULL OR plan.script_scene_id = ?)
        ORDER BY panel.created_at DESC, panel.version DESC LIMIT 50000`,
      )
      .all(this.projectId, scriptSceneId, scriptSceneId) as readonly {
      readonly versionId: string;
    }[];
    return rows.map((row) => this.getPanelVersion(row.versionId));
  }

  public listCurrentPanels(scriptSceneId: string): readonly StoryboardPanelVersion[] {
    const rows = this.database
      .prepare(
        `SELECT panel_ref.panel_version_id AS versionId
        FROM production_storyboard_timing_plans timing
        JOIN production_storyboard_timing_items timing_item
          ON timing_item.timing_plan_version_id = timing.current_timing_plan_version_id
        JOIN production_storyboard_timing_panel_refs panel_ref
          ON panel_ref.timing_plan_version_id = timing_item.timing_plan_version_id
          AND panel_ref.sequence_item_id = timing_item.sequence_item_id
        WHERE timing.project_id = ? AND timing.script_scene_id = ?
        ORDER BY timing_item.ordinal, panel_ref.ordinal`,
      )
      .all(this.projectId, scriptSceneId) as readonly { readonly versionId: string }[];
    return rows.map((row) => this.getPanelVersion(row.versionId));
  }

  public getCurrentTiming(scriptSceneId: string): StoryboardTimingPlanVersion | null {
    const row = this.database
      .prepare(
        `SELECT current_timing_plan_version_id AS versionId
        FROM production_storyboard_timing_plans WHERE project_id = ? AND script_scene_id = ?`,
      )
      .get(this.projectId, scriptSceneId) as { readonly versionId: string | null } | undefined;
    return row?.versionId === null || row === undefined
      ? null
      : this.getTimingVersion(row.versionId);
  }

  public getTimingVersion(timingPlanVersionId: string): StoryboardTimingPlanVersion {
    const row = this.database
      .prepare(
        `SELECT project_id AS projectId, snapshot_json AS snapshotJson
        FROM production_storyboard_timing_plan_versions WHERE timing_plan_version_id = ?`,
      )
      .get(timingPlanVersionId) as
      { readonly projectId: string; readonly snapshotJson: string } | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new ProductionStoryboardError('NOT_FOUND', 'Storyboard Timing version was not found.');
    }
    return storyboardTimingPlanVersionSchema.parse(JSON.parse(row.snapshotJson));
  }

  public listTimings(scriptSceneId: string | null): readonly StoryboardTimingPlanVersion[] {
    const rows = this.database
      .prepare(
        `SELECT timing_plan_version_id AS versionId
        FROM production_storyboard_timing_plan_versions
        WHERE project_id = ? AND (? IS NULL OR script_scene_id = ?)
        ORDER BY created_at DESC, version DESC LIMIT 2000`,
      )
      .all(this.projectId, scriptSceneId, scriptSceneId) as readonly {
      readonly versionId: string;
    }[];
    return rows.map((row) => this.getTimingVersion(row.versionId));
  }

  public createDraft(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardCommandPersistenceIds;
    readonly result: StoryboardDraftSession;
  }): StoryboardDraftSession {
    this.#assertProject(input.result.projectId);
    return this.#write(() => {
      const replay = this.replay('createDraft', input.idempotencyKey, input.fingerprint);
      if (replay !== undefined) return requireDraft(replay);
      if (this.getOpenDraft(input.result.scriptSceneRef.scriptSceneId) !== null) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'An open Storyboard Draft already exists for this Scene.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_storyboard_draft_sessions (
            draft_session_id, project_id, script_scene_id, script_scene_version,
            base_shot_sequence_version_id,
            frame_rate_numerator, frame_rate_denominator, draft_revision, state,
            current_checkpoint_id, reason, created_at, updated_at, submitted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'open', NULL, ?, ?, ?, NULL)`,
        )
        .run(
          input.result.draftSessionId,
          this.projectId,
          input.result.scriptSceneRef.scriptSceneId,
          input.result.scriptSceneRef.version,
          input.result.baseShotSequenceVersionId,
          input.result.frameRate.numerator,
          input.result.frameRate.denominator,
          input.result.reason,
          input.result.createdAt,
          input.result.updatedAt,
        );
      this.#insertCheckpoint(input.result.currentCheckpoint);
      this.database
        .prepare(
          `UPDATE production_storyboard_draft_sessions SET current_checkpoint_id = ?
          WHERE draft_session_id = ?`,
        )
        .run(input.result.currentCheckpoint.checkpointId, input.result.draftSessionId);
      this.#recordCommand(
        'createDraft',
        input.idempotencyKey,
        input.fingerprint,
        'draft',
        input.result,
        input.result.createdAt,
      );
      this.#recordEvent(
        input.persistenceIds,
        input.result.draftSessionId,
        'StoryboardDraftCreated',
        input.result.createdAt,
        { baseShotSequenceVersionId: input.result.baseShotSequenceVersionId, revision: 0 },
      );
      return input.result;
    });
  }

  public saveDraft(input: {
    readonly expectedRevision: number;
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardCommandPersistenceIds;
    readonly result: StoryboardDraftSession;
  }): StoryboardDraftSession {
    this.#assertProject(input.result.projectId);
    return this.#write(() => {
      const replay = this.replay('saveDraft', input.idempotencyKey, input.fingerprint);
      if (replay !== undefined) return requireDraft(replay);
      this.#insertCheckpoint(input.result.currentCheckpoint);
      const updated = this.database
        .prepare(
          `UPDATE production_storyboard_draft_sessions
          SET draft_revision = ?, current_checkpoint_id = ?, updated_at = ?
          WHERE draft_session_id = ? AND project_id = ? AND state = 'open'
            AND draft_revision = ?`,
        )
        .run(
          input.result.draftRevision,
          input.result.currentCheckpoint.checkpointId,
          input.result.updatedAt,
          input.result.draftSessionId,
          this.projectId,
          input.expectedRevision,
        );
      if (Number(updated.changes) !== 1) {
        throw new ProductionStoryboardError('CONFLICT', 'Storyboard Draft changed concurrently.');
      }
      this.#recordCommand(
        'saveDraft',
        input.idempotencyKey,
        input.fingerprint,
        'draft',
        input.result,
        input.result.updatedAt,
      );
      this.#recordEvent(
        input.persistenceIds,
        input.result.draftSessionId,
        'StoryboardDraftSaved',
        input.result.updatedAt,
        { revision: input.result.draftRevision },
      );
      return input.result;
    });
  }

  public submitDraft(input: {
    readonly expectedRevision: number;
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardCommandPersistenceIds;
    readonly result: StoryboardSubmitResult;
  }): StoryboardSubmitResult {
    this.#assertProject(input.result.draft.projectId);
    return this.#write(() => {
      const replay = this.replay('submitDraft', input.idempotencyKey, input.fingerprint);
      if (replay !== undefined) return requireSubmit(replay);
      const newPanels = input.result.panelVersions.filter(
        (panel) =>
          this.database
            .prepare(
              'SELECT 1 FROM production_storyboard_panel_versions WHERE panel_version_id = ?',
            )
            .get(panel.panelVersionId) === undefined,
      );
      for (const panel of newPanels) this.#insertPanel(panel);
      this.#insertTiming(input.result.timingPlanVersion);
      const changedVersions = [...newPanels, input.result.timingPlanVersion];
      if (changedVersions.length !== input.persistenceIds.versions.length) {
        throw new ProductionStoryboardError(
          'INTERNAL_ERROR',
          'Storyboard persistence IDs are incomplete.',
        );
      }
      changedVersions.forEach((version, index) => {
        const ids = input.persistenceIds.versions[index];
        if (ids === undefined) {
          throw new ProductionStoryboardError(
            'INTERNAL_ERROR',
            'Storyboard persistence IDs are incomplete.',
          );
        }
        this.#insertChangeImpact(version, ids);
      });
      const updated = this.database
        .prepare(
          `UPDATE production_storyboard_draft_sessions
          SET state = 'submitted', submitted_at = ?, updated_at = ?
          WHERE draft_session_id = ? AND project_id = ? AND state = 'open'
            AND draft_revision = ?`,
        )
        .run(
          input.result.draft.submittedAt,
          input.result.draft.updatedAt,
          input.result.draft.draftSessionId,
          this.projectId,
          input.expectedRevision,
        );
      if (Number(updated.changes) !== 1) {
        throw new ProductionStoryboardError('CONFLICT', 'Storyboard Draft changed concurrently.');
      }
      this.#recordCommand(
        'submitDraft',
        input.idempotencyKey,
        input.fingerprint,
        'submit',
        input.result,
        input.result.draft.updatedAt,
      );
      this.#recordEvent(
        input.persistenceIds,
        input.result.draft.draftSessionId,
        'StoryboardDraftSubmitted',
        input.result.draft.updatedAt,
        {
          panelVersionIds: input.result.panelVersions.map((panel) => panel.panelVersionId),
          revision: input.result.draft.draftRevision,
          timingPlanVersionId: input.result.timingPlanVersion.timingPlanVersionId,
        },
      );
      return input.result;
    });
  }

  public adoptStoryboardPanelAgentCandidate(input: {
    readonly candidateId: string;
    readonly completedAt: string;
    readonly idempotencyKey: string;
    readonly ids: StoryboardPanelAgentAdoptionPersistenceIds;
    readonly versions: StoryboardPanelAdoptionVersions;
  }): StoryboardPanelAdoptionVersions {
    input.versions.panelVersions.forEach((panel) => this.#assertProject(panel.projectId));
    this.#assertProject(input.versions.timingPlanVersion.projectId);
    return this.#write(() => {
      const replay = this.replayStoryboardPanelAgentAdoption(
        input.candidateId,
        input.idempotencyKey,
      );
      if (replay !== undefined) return replay;
      const candidate = this.database
        .prepare(
          `SELECT candidate.status, run.script_scene_id AS scriptSceneId
          FROM production_storyboard_panel_agent_candidates candidate
          JOIN production_storyboard_panel_agent_runs run ON run.run_id = candidate.run_id
          WHERE candidate.project_id = ? AND candidate.candidate_id = ?`,
        )
        .get(this.projectId, input.candidateId) as
        { readonly scriptSceneId: string; readonly status: string } | undefined;
      if (candidate === undefined) {
        throw new ProductionStoryboardError(
          'NOT_FOUND',
          'Storyboard Panel candidate was not found.',
        );
      }
      if (
        candidate.status !== 'pending' ||
        candidate.scriptSceneId !== input.versions.timingPlanVersion.scriptSceneRef.scriptSceneId
      ) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Panel candidate is stale or no longer pending review.',
        );
      }
      const currentSequence = this.database
        .prepare(
          `SELECT current_sequence_version_id AS versionId
          FROM production_shot_sequences WHERE project_id = ? AND script_scene_id = ?`,
        )
        .get(this.projectId, candidate.scriptSceneId) as
        { readonly versionId: string | null } | undefined;
      if (currentSequence?.versionId !== input.versions.timingPlanVersion.shotSequenceVersionId) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Shot Sequence changed after the Storyboard Panel candidate was generated.',
        );
      }

      const newPanels = input.versions.panelVersions.filter(
        (panel) =>
          this.database
            .prepare(
              'SELECT 1 FROM production_storyboard_panel_versions WHERE panel_version_id = ?',
            )
            .get(panel.panelVersionId) === undefined,
      );
      for (const panel of newPanels) this.#insertPanel(panel);
      this.#insertTiming(input.versions.timingPlanVersion);
      const changedVersions = [...newPanels, input.versions.timingPlanVersion];
      if (changedVersions.length !== input.ids.versions.length) {
        throw new ProductionStoryboardError(
          'INTERNAL_ERROR',
          'Storyboard Panel adoption persistence IDs are incomplete.',
        );
      }
      changedVersions.forEach((version, index) => {
        const ids = input.ids.versions[index];
        if (ids === undefined) {
          throw new ProductionStoryboardError(
            'INTERNAL_ERROR',
            'Storyboard Panel adoption persistence IDs are incomplete.',
          );
        }
        this.#insertChangeImpact(version, ids);
      });
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_review_commands (
            idempotency_key, project_id, candidate_id, operation, created_at
          ) VALUES (?, ?, ?, 'adopt', ?)`,
        )
        .run(input.idempotencyKey, this.projectId, input.candidateId, input.completedAt);
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_adoptions (
            adoption_id, candidate_id, project_id, idempotency_key,
            result_timing_plan_version_id, created_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.ids.adoptionId,
          input.candidateId,
          this.projectId,
          input.idempotencyKey,
          input.versions.timingPlanVersion.timingPlanVersionId,
          input.completedAt,
          input.completedAt,
        );
      const insertPanelReceipt = this.database.prepare(
        `INSERT INTO production_storyboard_panel_agent_adoption_panels
          (adoption_id, panel_version_id, ordinal) VALUES (?, ?, ?)`,
      );
      input.versions.panelVersions.forEach((panel, ordinal) =>
        insertPanelReceipt.run(input.ids.adoptionId, panel.panelVersionId, ordinal),
      );
      const updated = this.database
        .prepare(
          `UPDATE production_storyboard_panel_agent_candidates
          SET status = 'adopted', reviewed_at = ?
          WHERE project_id = ? AND candidate_id = ? AND status = 'pending'`,
        )
        .run(input.completedAt, this.projectId, input.candidateId);
      if (updated.changes !== 1) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Panel candidate changed concurrently.',
        );
      }
      const payloadJson = JSON.stringify({
        candidateId: input.candidateId,
        panelVersionIds: input.versions.panelVersions.map((panel) => panel.panelVersionId),
        timingPlanVersionId: input.versions.timingPlanVersion.timingPlanVersionId,
      });
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_audit_log
            (audit_id, project_id, event_type, occurred_at, payload_json)
          VALUES (?, ?, 'StoryboardPanelCandidateAdopted', ?, ?)`,
        )
        .run(input.ids.auditId, this.projectId, input.completedAt, payloadJson);
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panel_agent_outbox
            (event_id, project_id, event_type, occurred_at, payload_json, published_at)
          VALUES (?, ?, 'StoryboardPanelCandidateAdopted', ?, ?, NULL)`,
        )
        .run(input.ids.eventId, this.projectId, input.completedAt, payloadJson);
      return input.versions;
    });
  }

  public adoptGeneratedPanelArtifact(input: {
    readonly artifactId: string;
    readonly createdAt: string;
    readonly expectedCurrentPanelVersionId: string;
    readonly expectedCurrentTimingPlanVersionId: string;
    readonly generationRunId: string | null;
    readonly idempotencyKey: string;
    readonly ids: GeneratedPanelAdoptionPersistenceIds;
    readonly intentHash: string;
    readonly unitId: string;
    readonly versions: StoryboardPanelAdoptionVersions;
  }): StoryboardPanelAdoptionVersions {
    input.versions.panelVersions.forEach((panel) => this.#assertProject(panel.projectId));
    this.#assertProject(input.versions.timingPlanVersion.projectId);
    return this.#write(() => {
      const replay = this.replayGeneratedPanelArtifact(input.idempotencyKey, input.intentHash);
      if (replay !== undefined) return replay;
      if (input.generationRunId !== null) {
        const generationRun = this.database
          .prepare(
            `SELECT cancel_requested AS cancelRequested, status
            FROM production_scene_panel_image_runs
            WHERE project_id = ? AND run_id = ?`,
          )
          .get(this.projectId, input.generationRunId) as
          { readonly cancelRequested: 0 | 1; readonly status: string } | undefined;
        if (
          generationRun === undefined ||
          generationRun.cancelRequested === 1 ||
          generationRun.status !== 'running'
        ) {
          throw new ProductionStoryboardError(
            'CONFLICT',
            'Image generation was cancelled before the generated Panel could be applied.',
          );
        }
      }
      const sourcePanel = this.getPanelVersion(input.expectedCurrentPanelVersionId);
      const currentPanel = this.getCurrentPanel(sourcePanel.panelId);
      const currentTiming = this.getCurrentTiming(
        input.versions.timingPlanVersion.scriptSceneRef.scriptSceneId,
      );
      if (
        currentPanel?.panelVersionId !== input.expectedCurrentPanelVersionId ||
        currentTiming?.timingPlanVersionId !== input.expectedCurrentTimingPlanVersionId
      ) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard changed before the generated image could be applied.',
        );
      }
      const newPanels = input.versions.panelVersions.filter(
        (panel) =>
          this.database
            .prepare(
              'SELECT 1 FROM production_storyboard_panel_versions WHERE panel_version_id = ?',
            )
            .get(panel.panelVersionId) === undefined,
      );
      if (newPanels.length !== 1) {
        throw new ProductionStoryboardError(
          'INTERNAL_ERROR',
          `Generated Panel adoption produced ${newPanels.length} new image versions instead of one.`,
        );
      }
      const generatedPanel = newPanels[0]!;
      if (generatedPanel.parentVersionId !== input.expectedCurrentPanelVersionId) {
        throw new ProductionStoryboardError(
          'INTERNAL_ERROR',
          'Generated Panel adoption has an unexpected parent version.',
        );
      }
      if (
        generatedPanel.artifact?.artifactId !== input.artifactId ||
        generatedPanel.artifact.source !== 'ai_generated'
      ) {
        throw new ProductionStoryboardError(
          'INTERNAL_ERROR',
          'Generated Panel adoption has an unexpected Artifact binding.',
        );
      }
      for (const panel of newPanels) this.#insertPanel(panel);
      this.#insertTiming(input.versions.timingPlanVersion);
      const changedVersions = [...newPanels, input.versions.timingPlanVersion];
      if (changedVersions.length !== input.ids.versions.length) {
        throw new ProductionStoryboardError(
          'INTERNAL_ERROR',
          'Generated Panel persistence IDs are incomplete.',
        );
      }
      changedVersions.forEach((version, index) => {
        const ids = input.ids.versions[index];
        if (ids === undefined) {
          throw new ProductionStoryboardError(
            'INTERNAL_ERROR',
            'Generated Panel persistence IDs are incomplete.',
          );
        }
        this.#insertChangeImpact(version, ids);
      });
      this.database
        .prepare(
          `INSERT INTO production_generated_panel_adoptions (
            idempotency_key, project_id, generation_run_id, unit_id, intent_hash,
            source_panel_version_id, artifact_id, result_panel_version_id,
            result_timing_plan_version_id, result_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.idempotencyKey,
          this.projectId,
          input.generationRunId,
          input.unitId,
          input.intentHash,
          input.expectedCurrentPanelVersionId,
          input.artifactId,
          generatedPanel.panelVersionId,
          input.versions.timingPlanVersion.timingPlanVersionId,
          JSON.stringify(input.versions),
          input.createdAt,
        );
      return input.versions;
    });
  }

  public replayGeneratedPanelArtifact(
    idempotencyKey: string,
    intentHash: string,
  ): StoryboardPanelAdoptionVersions | undefined {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash, result_json AS resultJson
        FROM production_generated_panel_adoptions
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as
      { readonly intentHash: string; readonly resultJson: string } | undefined;
    if (row === undefined) return undefined;
    if (row.intentHash !== intentHash) {
      throw new ProductionStoryboardError(
        'CONFLICT',
        'Generated Panel idempotency key was reused.',
      );
    }
    return parsePanelAdoptionVersions(JSON.parse(row.resultJson));
  }

  public replayStoryboardPanelAgentAdoption(
    candidateId: string,
    idempotencyKey: string,
  ): StoryboardPanelAdoptionVersions | undefined {
    const command = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM production_storyboard_panel_agent_review_commands
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as
      { readonly candidateId: string; readonly operation: string } | undefined;
    if (command === undefined) return undefined;
    if (command.candidateId !== candidateId || command.operation !== 'adopt') {
      throw new ProductionStoryboardError(
        'CONFLICT',
        'Idempotency key was reused for another Storyboard Panel review.',
      );
    }
    const adoption = this.database
      .prepare(
        `SELECT adoption_id AS adoptionId,
          result_timing_plan_version_id AS timingPlanVersionId
        FROM production_storyboard_panel_agent_adoptions
        WHERE project_id = ? AND candidate_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, candidateId, idempotencyKey) as
      { readonly adoptionId: string; readonly timingPlanVersionId: string } | undefined;
    if (adoption === undefined) {
      throw new ProductionStoryboardError(
        'INTERNAL_ERROR',
        'Storyboard Panel adoption receipt is incomplete.',
      );
    }
    const panels = this.database
      .prepare(
        `SELECT panel_version_id AS versionId
        FROM production_storyboard_panel_agent_adoption_panels
        WHERE adoption_id = ? ORDER BY ordinal ASC`,
      )
      .all(adoption.adoptionId) as readonly { readonly versionId: string }[];
    return {
      panelVersions: panels.map((panel) => this.getPanelVersion(panel.versionId)),
      timingPlanVersion: this.getTimingVersion(adoption.timingPlanVersionId),
    };
  }

  #draftRow(where: string, ...parameters: readonly unknown[]): DraftRow | undefined {
    return this.database.prepare(`${DRAFT_SELECT} WHERE ${where}`).get(...parameters) as
      DraftRow | undefined;
  }

  #insertCheckpoint(checkpoint: StoryboardDraftCheckpoint): void {
    this.database
      .prepare(
        `INSERT INTO production_storyboard_draft_checkpoints (
          checkpoint_id, draft_session_id, draft_revision, content_hash,
          snapshot_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        checkpoint.checkpointId,
        checkpoint.draftSessionId,
        checkpoint.draftRevision,
        checkpoint.contentHash,
        JSON.stringify(checkpoint),
        checkpoint.createdAt,
      );
  }

  #insertPanel(panel: StoryboardPanelVersion): void {
    const current = this.database
      .prepare(
        `SELECT current_panel_version_id AS currentVersionId, shot_id AS shotId
        FROM production_storyboard_panels WHERE project_id = ? AND panel_id = ?`,
      )
      .get(this.projectId, panel.panelId) as
      { readonly currentVersionId: string | null; readonly shotId: string } | undefined;
    if (current === undefined) {
      if (panel.parentVersionId !== null || panel.version !== 1) {
        throw new ProductionStoryboardError('CONFLICT', 'Initial Panel has an invalid parent.');
      }
      this.database
        .prepare(
          `INSERT INTO production_storyboard_panels
            (panel_id, project_id, shot_id, current_panel_version_id, created_at)
          VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(panel.panelId, this.projectId, panel.shotId, panel.createdAt);
    } else if (
      current.currentVersionId !== panel.parentVersionId ||
      current.shotId !== panel.shotId
    ) {
      throw new ProductionStoryboardError('CONFLICT', 'Storyboard Panel changed concurrently.');
    }
    this.database
      .prepare(
        `INSERT INTO production_storyboard_panel_versions (
          panel_version_id, panel_id, project_id, shot_id, shot_plan_version_id,
          version, parent_version_id, panel_kind, relative_frame, artifact_id,
          artifact_sha256, artifact_media_type, artifact_source, content_hash,
          snapshot_json, reason, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        panel.panelVersionId,
        panel.panelId,
        this.projectId,
        panel.shotId,
        panel.shotPlanVersionId,
        panel.version,
        panel.parentVersionId,
        panel.kind,
        panel.relativeFrame,
        panel.artifact?.artifactId ?? null,
        panel.artifact?.sha256 ?? null,
        panel.artifact?.mediaType ?? null,
        panel.artifact?.source ?? null,
        panel.contentHash,
        JSON.stringify(panel),
        panel.reason,
        panel.createdAt,
      );
    const anchors = [
      ...panel.anchors.scriptActionBlockIds.map((value) => ['action_block', value] as const),
      ...panel.anchors.scriptBeatIds.map((value) => ['beat', value] as const),
      ...panel.anchors.scriptDialogueLineIds.map((value) => ['dialogue_line', value] as const),
      ...panel.anchors.soundIntentOrdinals.map(
        (value) => ['sound_intent', value.toString()] as const,
      ),
    ];
    const insertAnchor = this.database.prepare(
      `INSERT INTO production_storyboard_panel_anchor_refs
        (panel_version_id, anchor_kind, anchor_value, ordinal) VALUES (?, ?, ?, ?)`,
    );
    anchors.forEach(([kind, value], ordinal) =>
      insertAnchor.run(panel.panelVersionId, kind, value, ordinal),
    );
    this.database
      .prepare(
        `UPDATE production_storyboard_panels SET current_panel_version_id = ?
        WHERE panel_id = ?`,
      )
      .run(panel.panelVersionId, panel.panelId);
  }

  #insertTiming(timing: StoryboardTimingPlanVersion): void {
    const current = this.database
      .prepare(
        `SELECT timing_plan_id AS timingPlanId,
          current_timing_plan_version_id AS currentVersionId
        FROM production_storyboard_timing_plans
        WHERE project_id = ? AND script_scene_id = ?`,
      )
      .get(this.projectId, timing.scriptSceneRef.scriptSceneId) as
      { readonly currentVersionId: string | null; readonly timingPlanId: string } | undefined;
    if (current === undefined) {
      if (timing.parentVersionId !== null || timing.version !== 1) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Initial Timing Plan has an invalid parent.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_storyboard_timing_plans
            (timing_plan_id, project_id, script_scene_id,
             current_timing_plan_version_id, created_at)
          VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(
          timing.timingPlanId,
          this.projectId,
          timing.scriptSceneRef.scriptSceneId,
          timing.createdAt,
        );
    } else if (
      current.timingPlanId !== timing.timingPlanId ||
      current.currentVersionId !== timing.parentVersionId
    ) {
      throw new ProductionStoryboardError('CONFLICT', 'Storyboard Timing changed concurrently.');
    }
    this.database
      .prepare(
        `INSERT INTO production_storyboard_timing_plan_versions (
          timing_plan_version_id, timing_plan_id, project_id, script_scene_id,
          shot_sequence_version_id, version, parent_version_id, total_duration_frames,
          frame_rate_numerator, frame_rate_denominator, content_hash, snapshot_json,
          reason, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        timing.timingPlanVersionId,
        timing.timingPlanId,
        this.projectId,
        timing.scriptSceneRef.scriptSceneId,
        timing.shotSequenceVersionId,
        timing.version,
        timing.parentVersionId,
        timing.totalDurationFrames,
        timing.frameRate.numerator,
        timing.frameRate.denominator,
        timing.contentHash,
        JSON.stringify(timing),
        timing.reason,
        timing.createdAt,
      );
    const insertItem = this.database.prepare(
      `INSERT INTO production_storyboard_timing_items (
        timing_plan_version_id, shot_sequence_version_id, sequence_item_id,
        shot_plan_version_id, ordinal, record_start_frame, record_end_frame_exclusive,
        duration_frames, transition_in_frames, transition_out_frames
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertPanel = this.database.prepare(
      `INSERT INTO production_storyboard_timing_panel_refs
        (timing_plan_version_id, sequence_item_id, panel_version_id, ordinal)
      VALUES (?, ?, ?, ?)`,
    );
    timing.items.forEach((item, ordinal) => {
      insertItem.run(
        timing.timingPlanVersionId,
        timing.shotSequenceVersionId,
        item.sequenceItemId,
        item.shotPlanVersionId,
        ordinal,
        item.recordStartFrame,
        item.recordEndFrameExclusive,
        item.durationFrames,
        item.transitionInFrames,
        item.transitionOutFrames,
      );
      item.panelVersionIds.forEach((panelVersionId, panelOrdinal) =>
        insertPanel.run(
          timing.timingPlanVersionId,
          item.sequenceItemId,
          panelVersionId,
          panelOrdinal,
        ),
      );
    });
    this.database
      .prepare(
        `UPDATE production_storyboard_timing_plans SET current_timing_plan_version_id = ?
        WHERE timing_plan_id = ?`,
      )
      .run(timing.timingPlanVersionId, timing.timingPlanId);
  }

  #insertChangeImpact(
    target: StoryboardPanelVersion | StoryboardTimingPlanVersion,
    ids: StoryboardVersionPersistenceIds,
  ): void {
    const versionId = isPanel(target) ? target.panelVersionId : target.timingPlanVersionId;
    if (
      ids.versionId !== versionId ||
      target.impactAssessment.items.length !== ids.impactItemIds.length
    ) {
      throw new ProductionStoryboardError('INTERNAL_ERROR', 'Persistence target does not match.');
    }
    const change = target.changeSet;
    const impact = target.impactAssessment;
    this.database
      .prepare(
        `INSERT INTO production_storyboard_change_sets (
          change_set_id, project_id, target_kind, target_id, from_version_id,
          to_version_id, reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        change.changeSetId,
        this.projectId,
        change.targetKind,
        change.targetId,
        change.fromVersionId,
        change.toVersionId,
        change.reason,
        change.createdAt,
      );
    const insertField = this.database.prepare(
      `INSERT INTO production_storyboard_change_fields
        (change_set_id, field_id, ordinal) VALUES (?, ?, ?)`,
    );
    change.changedFieldIds.forEach((field, ordinal) =>
      insertField.run(change.changeSetId, field, ordinal),
    );
    this.database
      .prepare(
        `INSERT INTO production_storyboard_impact_assessments
          (impact_assessment_id, change_set_id, rule_version, created_at)
        VALUES (?, ?, ?, ?)`,
      )
      .run(impact.impactAssessmentId, impact.changeSetId, impact.ruleVersion, impact.createdAt);
    const insertImpact = this.database.prepare(
      `INSERT INTO production_storyboard_impact_items (
        impact_item_id, impact_assessment_id, area, severity,
        requires_review, reason, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    impact.items.forEach((item, ordinal) =>
      insertImpact.run(
        ids.impactItemIds[ordinal],
        impact.impactAssessmentId,
        item.area,
        item.severity,
        item.requiresReview ? 1 : 0,
        item.reason,
        ordinal,
      ),
    );
  }

  #recordCommand(
    operation: StoryboardOperation,
    idempotencyKey: string,
    fingerprint: string,
    resultKind: 'draft' | 'submit',
    result: StoryboardCommandResult,
    createdAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO production_storyboard_commands (
          idempotency_key, project_id, operation, intent_fingerprint,
          result_kind, result_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        idempotencyKey,
        this.projectId,
        operation,
        fingerprint,
        resultKind,
        JSON.stringify(result),
        createdAt,
      );
  }

  #recordEvent(
    ids: StoryboardCommandPersistenceIds,
    draftSessionId: string,
    eventType: 'StoryboardDraftCreated' | 'StoryboardDraftSaved' | 'StoryboardDraftSubmitted',
    occurredAt: string,
    payload: Readonly<Record<string, unknown>>,
  ): void {
    const payloadJson = JSON.stringify(payload);
    this.database
      .prepare(
        `INSERT INTO production_storyboard_audit_log (
          audit_id, project_id, draft_session_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.projectId, draftSessionId, eventType, occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO production_storyboard_outbox (
          event_id, project_id, draft_session_id, event_type,
          occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(ids.eventId, this.projectId, draftSessionId, eventType, occurredAt, payloadJson);
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.projectId) {
      throw new ProductionStoryboardError('NOT_FOUND', 'Project scope does not match request.');
    }
  }

  #write<T>(write: () => T): T {
    try {
      return this.database.transaction(write)();
    } catch (error) {
      if (error instanceof ProductionStoryboardError) throw error;
      throw new ProductionStoryboardError(
        'INTERNAL_ERROR',
        'Storyboard data could not be saved.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }
}

const DRAFT_SELECT = `SELECT
  session.draft_session_id AS draftSessionId,
  session.project_id AS projectId,
  session.script_scene_id AS scriptSceneId,
  session.script_scene_version AS scriptSceneVersion,
  session.base_shot_sequence_version_id AS baseShotSequenceVersionId,
  session.frame_rate_numerator AS frameRateNumerator,
  session.frame_rate_denominator AS frameRateDenominator,
  session.draft_revision AS draftRevision,
  session.state AS state,
  session.reason AS reason,
  session.created_at AS createdAt,
  session.updated_at AS updatedAt,
  session.submitted_at AS submittedAt,
  checkpoint.snapshot_json AS checkpointJson
FROM production_storyboard_draft_sessions session
JOIN production_storyboard_draft_checkpoints checkpoint
  ON checkpoint.checkpoint_id = session.current_checkpoint_id`;

function mapDraft(row: DraftRow): StoryboardDraftSession {
  return storyboardDraftSessionSchema.parse({
    baseShotSequenceVersionId: row.baseShotSequenceVersionId,
    createdAt: row.createdAt,
    currentCheckpoint: JSON.parse(row.checkpointJson),
    draftRevision: row.draftRevision,
    draftSessionId: row.draftSessionId,
    frameRate: {
      denominator: row.frameRateDenominator,
      numerator: row.frameRateNumerator,
    },
    projectId: row.projectId,
    reason: row.reason,
    scriptSceneRef: { scriptSceneId: row.scriptSceneId, version: row.scriptSceneVersion },
    state: row.state,
    submittedAt: row.submittedAt,
    updatedAt: row.updatedAt,
  });
}

function isPanel(
  value: StoryboardPanelVersion | StoryboardTimingPlanVersion,
): value is StoryboardPanelVersion {
  return 'panelVersionId' in value;
}

function requireDraft(result: StoryboardCommandResult): StoryboardDraftSession {
  if ('draftSessionId' in result) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored Storyboard result is invalid.');
}

function requireSubmit(result: StoryboardCommandResult): StoryboardSubmitResult {
  if ('timingPlanVersion' in result) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored Storyboard result is invalid.');
}

function parsePanelAdoptionVersions(value: unknown): StoryboardPanelAdoptionVersions {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ProductionStoryboardError(
      'INTERNAL_ERROR',
      'Stored generated Panel adoption is invalid.',
    );
  }
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.panelVersions)) {
    throw new ProductionStoryboardError(
      'INTERNAL_ERROR',
      'Stored generated Panel adoption is invalid.',
    );
  }
  return {
    panelVersions: record.panelVersions.map((panel) => storyboardPanelVersionSchema.parse(panel)),
    timingPlanVersion: storyboardTimingPlanVersionSchema.parse(record.timingPlanVersion),
  };
}
