import path from 'node:path';

import {
  animaticTimelineVersionSchema,
  continuityEvaluationReportSchema,
  intentionalContinuityDeviationVersionSchema,
  storyboardReleaseSchema,
  type AnimaticTimelineVersion,
  type ContinuityEvaluationReport,
  type IntentionalContinuityDeviationVersion,
  type StoryboardRelease,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../../directing/application/ports';
import { ProductionStoryboardError } from '../domain/storyboard-panels';
import type { StoryboardReleaseOperation } from '../domain/storyboard-release';

export type StoryboardReleaseCommandResult =
  | AnimaticTimelineVersion
  | ContinuityEvaluationReport
  | IntentionalContinuityDeviationVersion
  | StoryboardRelease;

type ResultKind = 'animatic' | 'deviation' | 'release' | 'report';

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: StoryboardReleaseOperation;
  readonly resultJson: string;
  readonly resultKind: ResultKind;
}

export interface StoryboardReleasePersistenceIds {
  readonly auditId: string;
  readonly eventId: string;
}

export class SqliteStoryboardReleaseRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteStoryboardReleaseRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0020_project_storyboard_continuity_release');
    if (migration === undefined) {
      database.close();
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Storyboard Release storage is unavailable.',
      );
    }
    return new SqliteStoryboardReleaseRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public replay(
    operation: StoryboardReleaseOperation,
    idempotencyKey: string,
    fingerprint: string,
  ): StoryboardReleaseCommandResult | undefined {
    const row = this.database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_kind AS resultKind, result_json AS resultJson
        FROM production_storyboard_release_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ReceiptRow | undefined;
    if (row === undefined) return undefined;
    if (row.operation !== operation || row.intentFingerprint !== fingerprint) {
      throw new ProductionStoryboardError(
        'CONFLICT',
        'Idempotency key was used for another Storyboard Release intent.',
      );
    }
    return parseResult(row.resultKind, row.resultJson);
  }

  public getCurrentReport(scriptSceneId: string): ContinuityEvaluationReport | null {
    const row = this.database
      .prepare(
        `SELECT version.snapshot_json AS snapshotJson
        FROM production_storyboard_continuity_reports report
        JOIN production_storyboard_continuity_report_versions version
          ON version.continuity_report_version_id = report.current_report_version_id
        WHERE report.project_id = ? AND report.script_scene_id = ?`,
      )
      .get(this.projectId, scriptSceneId) as { readonly snapshotJson: string } | undefined;
    return row === undefined
      ? null
      : continuityEvaluationReportSchema.parse(JSON.parse(row.snapshotJson));
  }

  public getReport(versionId: string): ContinuityEvaluationReport {
    return this.#readVersion(
      `SELECT project_id AS projectId, snapshot_json AS snapshotJson
      FROM production_storyboard_continuity_report_versions
      WHERE continuity_report_version_id = ?`,
      versionId,
      continuityEvaluationReportSchema,
      'Continuity Report was not found.',
    );
  }

  public listReports(scriptSceneId: string | null): readonly ContinuityEvaluationReport[] {
    return this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson
      FROM production_storyboard_continuity_report_versions
      WHERE project_id = ? AND (? IS NULL OR script_scene_id = ?)
      ORDER BY created_at DESC LIMIT 2000`,
      scriptSceneId,
      continuityEvaluationReportSchema,
    );
  }

  public getCurrentDeviation(
    continuityObligationId: string,
  ): IntentionalContinuityDeviationVersion | null {
    const row = this.database
      .prepare(
        `SELECT version.snapshot_json AS snapshotJson
        FROM production_storyboard_intentional_deviations deviation
        JOIN production_storyboard_intentional_deviation_versions version
          ON version.intentional_deviation_version_id = deviation.current_deviation_version_id
        WHERE deviation.project_id = ? AND deviation.continuity_obligation_id = ?`,
      )
      .get(this.projectId, continuityObligationId) as { readonly snapshotJson: string } | undefined;
    return row === undefined
      ? null
      : intentionalContinuityDeviationVersionSchema.parse(JSON.parse(row.snapshotJson));
  }

  public listDeviations(
    scriptSceneId: string | null,
  ): readonly IntentionalContinuityDeviationVersion[] {
    return this.#listSnapshots(
      `SELECT version.snapshot_json AS snapshotJson
      FROM production_storyboard_intentional_deviation_versions version
      JOIN production_storyboard_continuity_report_versions report
        ON report.continuity_report_version_id = version.continuity_report_version_id
      WHERE version.project_id = ? AND (? IS NULL OR report.script_scene_id = ?)
      ORDER BY version.created_at DESC LIMIT 20000`,
      scriptSceneId,
      intentionalContinuityDeviationVersionSchema,
    );
  }

  public getCurrentAnimatic(scriptSceneId: string): AnimaticTimelineVersion | null {
    const row = this.database
      .prepare(
        `SELECT version.snapshot_json AS snapshotJson
        FROM production_storyboard_animatic_timelines timeline
        JOIN production_storyboard_animatic_timeline_versions version
          ON version.animatic_timeline_version_id = timeline.current_animatic_timeline_version_id
        WHERE timeline.project_id = ? AND timeline.script_scene_id = ?`,
      )
      .get(this.projectId, scriptSceneId) as { readonly snapshotJson: string } | undefined;
    return row === undefined
      ? null
      : animaticTimelineVersionSchema.parse(JSON.parse(row.snapshotJson));
  }

  public getAnimatic(versionId: string): AnimaticTimelineVersion {
    return this.#readVersion(
      `SELECT project_id AS projectId, snapshot_json AS snapshotJson
      FROM production_storyboard_animatic_timeline_versions
      WHERE animatic_timeline_version_id = ?`,
      versionId,
      animaticTimelineVersionSchema,
      'Animatic Timeline was not found.',
    );
  }

  public listAnimatics(scriptSceneId: string | null): readonly AnimaticTimelineVersion[] {
    return this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson
      FROM production_storyboard_animatic_timeline_versions
      WHERE project_id = ? AND (? IS NULL OR script_scene_id = ?)
      ORDER BY created_at DESC LIMIT 2000`,
      scriptSceneId,
      animaticTimelineVersionSchema,
    );
  }

  public getCurrentRelease(scriptSceneId: string): StoryboardRelease | null {
    const row = this.database
      .prepare(
        `SELECT release.snapshot_json AS snapshotJson
        FROM production_storyboard_release_bindings binding
        JOIN production_storyboard_releases release
          ON release.storyboard_release_id = binding.current_storyboard_release_id
        WHERE binding.project_id = ? AND binding.script_scene_id = ?`,
      )
      .get(this.projectId, scriptSceneId) as { readonly snapshotJson: string } | undefined;
    return row === undefined ? null : storyboardReleaseSchema.parse(JSON.parse(row.snapshotJson));
  }

  public getRelease(releaseId: string): StoryboardRelease {
    return this.#readVersion(
      `SELECT project_id AS projectId, snapshot_json AS snapshotJson
      FROM production_storyboard_releases WHERE storyboard_release_id = ?`,
      releaseId,
      storyboardReleaseSchema,
      'Storyboard Release was not found.',
    );
  }

  public listReleases(scriptSceneId: string | null): readonly StoryboardRelease[] {
    return this.#listSnapshots(
      `SELECT snapshot_json AS snapshotJson FROM production_storyboard_releases
      WHERE project_id = ? AND (? IS NULL OR script_scene_id = ?)
      ORDER BY release_sequence DESC LIMIT 1000`,
      scriptSceneId,
      storyboardReleaseSchema,
    );
  }

  public saveReport(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardReleasePersistenceIds;
    readonly result: ContinuityEvaluationReport;
  }): ContinuityEvaluationReport {
    this.database.transaction(() => {
      const report = input.result;
      const current = this.getCurrentReport(report.scriptSceneRef.scriptSceneId);
      if (current?.continuityReportVersionId === report.continuityReportVersionId) {
        this.#receiptAndEvent(
          'evaluate',
          'report',
          input.idempotencyKey,
          input.fingerprint,
          current,
          current.continuityReportVersionId,
          'ContinuityEvaluated',
          input.persistenceIds,
        );
        return;
      }
      if ((current?.continuityReportVersionId ?? null) !== report.parentVersionId) {
        throw new ProductionStoryboardError('CONFLICT', 'Continuity Report current has changed.');
      }
      this.database
        .prepare(
          `INSERT INTO production_storyboard_continuity_reports (
            continuity_report_id, project_id, script_scene_id, current_report_version_id, created_at
          ) VALUES (?, ?, ?, NULL, ?) ON CONFLICT(continuity_report_id) DO NOTHING`,
        )
        .run(
          report.continuityReportId,
          this.projectId,
          report.scriptSceneRef.scriptSceneId,
          report.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO production_storyboard_continuity_report_versions (
            continuity_report_version_id, continuity_report_id, evaluation_run_id, project_id,
            script_scene_id, shot_sequence_version_id, timing_plan_version_id, version,
            parent_version_id, overall_result, rule_version, content_hash, snapshot_json,
            reason, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', ?)`,
        )
        .run(
          report.continuityReportVersionId,
          report.continuityReportId,
          report.evaluationRunId,
          this.projectId,
          report.scriptSceneRef.scriptSceneId,
          report.shotSequenceVersionId,
          report.timingPlanVersionId,
          report.version,
          report.parentVersionId,
          report.overallResult,
          report.ruleVersion,
          report.contentHash,
          JSON.stringify(report),
          report.reason,
          report.createdAt,
        );
      this.#insertChangeMetadata(report);
      this.#insertContinuityChildren(report);
      this.database
        .prepare(
          `UPDATE production_storyboard_continuity_reports SET current_report_version_id = ?
          WHERE continuity_report_id = ? AND project_id = ?`,
        )
        .run(report.continuityReportVersionId, report.continuityReportId, this.projectId);
      this.#receiptAndEvent(
        'evaluate',
        'report',
        input.idempotencyKey,
        input.fingerprint,
        report,
        report.continuityReportVersionId,
        'ContinuityEvaluated',
        input.persistenceIds,
      );
    })();
    return input.result;
  }

  public saveDeviation(input: {
    readonly continuityObligationId: string;
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardReleasePersistenceIds;
    readonly result: IntentionalContinuityDeviationVersion;
  }): IntentionalContinuityDeviationVersion {
    this.database.transaction(() => {
      const deviation = input.result;
      this.database
        .prepare(
          `INSERT INTO production_storyboard_intentional_deviations (
            intentional_deviation_id, project_id, continuity_obligation_id,
            current_deviation_version_id, created_at
          ) VALUES (?, ?, ?, NULL, ?) ON CONFLICT(intentional_deviation_id) DO NOTHING`,
        )
        .run(
          deviation.intentionalDeviationId,
          this.projectId,
          input.continuityObligationId,
          deviation.createdAt,
        );
      this.#insertChangeMetadata(deviation);
      this.database
        .prepare(
          `INSERT INTO production_storyboard_intentional_deviation_versions (
            intentional_deviation_version_id, intentional_deviation_id, project_id,
            continuity_report_version_id, continuity_obligation_version_id, continuity_edge_id,
            version, parent_version_id, dimension, creative_intent,
            evidence_panel_version_ids_json, reason, snapshot_json, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          deviation.intentionalDeviationVersionId,
          deviation.intentionalDeviationId,
          this.projectId,
          deviation.continuityReportVersionId,
          deviation.continuityObligationVersionId,
          deviation.continuityEdgeId,
          deviation.version,
          deviation.parentVersionId,
          deviation.dimension,
          deviation.creativeIntent,
          JSON.stringify(deviation.evidencePanelVersionIds),
          deviation.reason,
          JSON.stringify(deviation),
          deviation.createdAt,
        );
      this.database
        .prepare(
          `UPDATE production_storyboard_intentional_deviations
          SET current_deviation_version_id = ?
          WHERE intentional_deviation_id = ? AND project_id = ?`,
        )
        .run(
          deviation.intentionalDeviationVersionId,
          deviation.intentionalDeviationId,
          this.projectId,
        );
      this.#receiptAndEvent(
        'deviation',
        'deviation',
        input.idempotencyKey,
        input.fingerprint,
        deviation,
        deviation.intentionalDeviationVersionId,
        'ContinuityDeviationRecorded',
        input.persistenceIds,
      );
    })();
    return input.result;
  }

  public saveAnimatic(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardReleasePersistenceIds;
    readonly result: AnimaticTimelineVersion;
  }): AnimaticTimelineVersion {
    this.database.transaction(() => {
      const animatic = input.result;
      this.database
        .prepare(
          `INSERT INTO production_storyboard_animatic_timelines (
            animatic_timeline_id, project_id, script_scene_id,
            current_animatic_timeline_version_id, created_at
          ) VALUES (?, ?, ?, NULL, ?) ON CONFLICT(animatic_timeline_id) DO NOTHING`,
        )
        .run(
          animatic.animaticTimelineId,
          this.projectId,
          animatic.scriptSceneRef.scriptSceneId,
          animatic.createdAt,
        );
      this.database
        .prepare(
          `INSERT INTO production_storyboard_animatic_timeline_versions (
            animatic_timeline_version_id, animatic_timeline_id, project_id, script_scene_id,
            shot_sequence_version_id, timing_plan_version_id, version, parent_version_id,
            total_duration_frames, frame_rate_numerator, frame_rate_denominator,
            preview_artifact_id, preview_artifact_sha256, preview_artifact_media_type,
            content_hash, snapshot_json, reason, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          animatic.animaticTimelineVersionId,
          animatic.animaticTimelineId,
          this.projectId,
          animatic.scriptSceneRef.scriptSceneId,
          animatic.shotSequenceVersionId,
          animatic.timingPlanVersionId,
          animatic.version,
          animatic.parentVersionId,
          animatic.totalDurationFrames,
          animatic.frameRate.numerator,
          animatic.frameRate.denominator,
          animatic.previewArtifact?.artifactId ?? null,
          animatic.previewArtifact?.sha256 ?? null,
          animatic.previewArtifact?.mediaType ?? null,
          animatic.contentHash,
          JSON.stringify(animatic),
          animatic.reason,
          animatic.createdAt,
        );
      this.#insertChangeMetadata(animatic);
      this.#insertAnimaticChildren(animatic);
      this.database
        .prepare(
          `UPDATE production_storyboard_animatic_timelines
          SET current_animatic_timeline_version_id = ?
          WHERE animatic_timeline_id = ? AND project_id = ?`,
        )
        .run(animatic.animaticTimelineVersionId, animatic.animaticTimelineId, this.projectId);
      this.#receiptAndEvent(
        'animatic',
        'animatic',
        input.idempotencyKey,
        input.fingerprint,
        animatic,
        animatic.animaticTimelineVersionId,
        'AnimaticTimelineVersionCreated',
        input.persistenceIds,
      );
    })();
    return input.result;
  }

  public publish(input: {
    readonly current: StoryboardRelease | null;
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardReleasePersistenceIds;
    readonly result: StoryboardRelease;
  }): StoryboardRelease {
    this.database.transaction(() => {
      if (input.current !== null) {
        const superseded = storyboardReleaseSchema.parse({
          ...input.current,
          lifecycle: 'superseded',
          supersededAt: input.result.releasedAt,
          supersededByReleaseId: input.result.storyboardReleaseId,
        });
        this.database
          .prepare(
            `UPDATE production_storyboard_releases
            SET lifecycle = 'superseded', superseded_at = ?, snapshot_json = ?
            WHERE storyboard_release_id = ? AND lifecycle = 'released'`,
          )
          .run(
            input.result.releasedAt,
            JSON.stringify(superseded),
            input.current.storyboardReleaseId,
          );
      }
      this.#insertRelease(input.result);
      this.database
        .prepare(
          `INSERT INTO production_storyboard_release_bindings (
            project_id, script_scene_id, current_storyboard_release_id
          ) VALUES (?, ?, ?)
          ON CONFLICT(project_id, script_scene_id) DO UPDATE SET
            current_storyboard_release_id = excluded.current_storyboard_release_id`,
        )
        .run(
          this.projectId,
          input.result.scriptSceneRef.scriptSceneId,
          input.result.storyboardReleaseId,
        );
      this.#receiptAndEvent(
        'publish',
        'release',
        input.idempotencyKey,
        input.fingerprint,
        input.result,
        input.result.storyboardReleaseId,
        'StoryboardReleased',
        input.persistenceIds,
      );
    })();
    return input.result;
  }

  public revoke(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly persistenceIds: StoryboardReleasePersistenceIds;
    readonly result: StoryboardRelease;
  }): StoryboardRelease {
    this.database.transaction(() => {
      const changed = this.database
        .prepare(
          `UPDATE production_storyboard_releases
          SET lifecycle = 'revoked', revoked_at = ?, snapshot_json = ?
          WHERE storyboard_release_id = ? AND project_id = ? AND lifecycle = 'released'`,
        )
        .run(
          input.result.revokedAt,
          JSON.stringify(input.result),
          input.result.storyboardReleaseId,
          this.projectId,
        );
      if (changed.changes !== 1) {
        throw new ProductionStoryboardError('CONFLICT', 'Storyboard Release current has changed.');
      }
      this.database
        .prepare(
          `DELETE FROM production_storyboard_release_bindings
          WHERE project_id = ? AND current_storyboard_release_id = ?`,
        )
        .run(this.projectId, input.result.storyboardReleaseId);
      this.#receiptAndEvent(
        'revoke',
        'release',
        input.idempotencyKey,
        input.fingerprint,
        input.result,
        input.result.storyboardReleaseId,
        'StoryboardReleaseRevoked',
        input.persistenceIds,
      );
    })();
    return input.result;
  }

  #insertContinuityChildren(report: ContinuityEvaluationReport): void {
    const stateStatement = this.database.prepare(
      `INSERT INTO production_storyboard_continuity_states (
        continuity_state_snapshot_id, continuity_report_version_id, evaluation_run_id,
        sequence_item_id, shot_plan_version_id, boundary, dimension, state_value,
        source_kind, source_version_id, confidence, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    report.continuityStates.forEach((state, ordinal) =>
      stateStatement.run(
        state.continuityStateSnapshotId,
        report.continuityReportVersionId,
        state.evaluationRunId,
        state.sequenceItemId,
        state.shotPlanVersionId,
        state.boundary,
        state.dimension,
        state.value,
        state.sourceKind,
        state.sourceVersionId,
        state.confidence,
        ordinal,
      ),
    );
    const edgeStatement = this.database.prepare(
      `INSERT INTO production_storyboard_continuity_edges (
        continuity_edge_id, continuity_report_version_id, evaluation_run_id,
        from_sequence_item_id, to_sequence_item_id, cut_frame,
        from_panel_version_id, to_panel_version_id, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    report.continuityEdges.forEach((edge, ordinal) =>
      edgeStatement.run(
        edge.continuityEdgeId,
        report.continuityReportVersionId,
        edge.evaluationRunId,
        edge.fromSequenceItemId,
        edge.toSequenceItemId,
        edge.cutFrame,
        edge.fromPanelVersionId,
        edge.toPanelVersionId,
        ordinal,
      ),
    );
    const obligationStatement = this.database.prepare(
      `INSERT INTO production_storyboard_continuity_obligation_versions (
        continuity_obligation_version_id, continuity_obligation_id,
        continuity_report_version_id, continuity_edge_id, evaluation_run_id, version,
        parent_version_id, dimension, constraint_kind, allow_intentional_deviation,
        reason, source_shot_plan_a_version_id, source_shot_plan_b_version_id,
        created_by, created_at, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', ?, ?)`,
    );
    report.continuityObligations.forEach((obligation, ordinal) =>
      obligationStatement.run(
        obligation.continuityObligationVersionId,
        obligation.continuityObligationId,
        report.continuityReportVersionId,
        obligation.continuityEdgeId,
        obligation.evaluationRunId,
        obligation.version,
        obligation.parentVersionId,
        obligation.dimension,
        obligation.constraint,
        obligation.allowIntentionalDeviation ? 1 : 0,
        obligation.reason,
        obligation.sourceShotPlanVersionIds[0],
        obligation.sourceShotPlanVersionIds[1],
        obligation.createdAt,
        ordinal,
      ),
    );
    const itemStatement = this.database.prepare(
      `INSERT INTO production_storyboard_continuity_report_items (
        continuity_report_version_id, continuity_obligation_version_id,
        continuity_edge_id, outcome, deviation_version_id, dimension,
        from_value, to_value, message, suggestion, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    report.items.forEach((item, ordinal) =>
      itemStatement.run(
        report.continuityReportVersionId,
        item.continuityObligationVersionId,
        item.continuityEdgeId,
        item.outcome,
        item.deviationVersionId,
        item.dimension,
        item.fromValue,
        item.toValue,
        item.message,
        item.suggestion,
        ordinal,
      ),
    );
  }

  #insertChangeMetadata(
    target:
      AnimaticTimelineVersion | ContinuityEvaluationReport | IntentionalContinuityDeviationVersion,
  ): void {
    const change = target.changeSet;
    const impact = target.impactAssessment;
    this.database
      .prepare(
        `INSERT INTO production_storyboard_release_change_sets (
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
    const fieldStatement = this.database.prepare(
      `INSERT INTO production_storyboard_release_change_fields (
        change_set_id, field_id, ordinal
      ) VALUES (?, ?, ?)`,
    );
    change.changedFieldIds.forEach((fieldId, ordinal) =>
      fieldStatement.run(change.changeSetId, fieldId, ordinal),
    );
    this.database
      .prepare(
        `INSERT INTO production_storyboard_release_impact_assessments (
          impact_assessment_id, change_set_id, rule_version, created_at
        ) VALUES (?, ?, ?, ?)`,
      )
      .run(impact.impactAssessmentId, impact.changeSetId, impact.ruleVersion, impact.createdAt);
    const impactStatement = this.database.prepare(
      `INSERT INTO production_storyboard_release_impact_items (
        impact_item_id, impact_assessment_id, area, severity,
        requires_review, reason, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    impact.items.forEach((item, ordinal) =>
      impactStatement.run(
        `${impact.impactAssessmentId}:${ordinal}`,
        impact.impactAssessmentId,
        item.area,
        item.severity,
        item.requiresReview ? 1 : 0,
        item.reason,
        ordinal,
      ),
    );
  }

  #insertAnimaticChildren(animatic: AnimaticTimelineVersion): void {
    const transitionStatement = this.database.prepare(
      `INSERT INTO production_storyboard_animatic_occurrence_transitions (
        animatic_timeline_version_id, sequence_item_id, record_start_frame,
        record_end_frame_exclusive, transition_in_frames, transition_out_frames,
        source_kind, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    animatic.occurrenceTransitions.forEach((transition, ordinal) =>
      transitionStatement.run(
        animatic.animaticTimelineVersionId,
        transition.sequenceItemId,
        transition.recordStartFrame,
        transition.recordEndFrameExclusive,
        transition.transitionInFrames,
        transition.transitionOutFrames,
        transition.sourceKind,
        ordinal,
      ),
    );
    const clipStatement = this.database.prepare(
      `INSERT INTO production_storyboard_animatic_clips (
        animatic_timeline_version_id, panel_version_id, sequence_item_id,
        shot_plan_version_id, record_start_frame, record_end_frame_exclusive,
        source_start_frame, source_end_frame_exclusive, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    animatic.panelClips.forEach((clip, ordinal) =>
      clipStatement.run(
        animatic.animaticTimelineVersionId,
        clip.panelVersionId,
        clip.sequenceItemId,
        clip.shotPlanVersionId,
        clip.recordStartFrame,
        clip.recordEndFrameExclusive,
        clip.sourceStartFrame,
        clip.sourceEndFrameExclusive,
        ordinal,
      ),
    );
    const cueStatement = this.database.prepare(
      `INSERT INTO production_storyboard_animatic_cues (
        cue_id, animatic_timeline_version_id, sequence_item_id, cue_kind,
        record_start_frame, record_end_frame_exclusive, script_dialogue_line_id,
        sound_intent_ordinal, label, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    animatic.scratchCues.forEach((cue, ordinal) =>
      cueStatement.run(
        cue.cueId,
        animatic.animaticTimelineVersionId,
        cue.sequenceItemId,
        cue.kind,
        cue.recordStartFrame,
        cue.recordEndFrameExclusive,
        cue.scriptDialogueLineId,
        cue.soundIntentOrdinal,
        cue.label,
        ordinal,
      ),
    );
  }

  #insertRelease(release: StoryboardRelease): void {
    this.database
      .prepare(
        `INSERT INTO production_storyboard_releases (
          storyboard_release_id, project_id, script_scene_id, release_sequence,
          lifecycle, shot_sequence_version_id, timing_plan_version_id,
          continuity_report_version_id, animatic_timeline_version_id,
          manifest_hash, snapshot_json, released_at, revoked_at, superseded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        release.storyboardReleaseId,
        this.projectId,
        release.scriptSceneRef.scriptSceneId,
        release.releaseSequence,
        release.lifecycle,
        release.shotSequenceVersionId,
        release.timingPlanVersionId,
        release.continuityReportVersionId,
        release.animaticTimelineVersionId,
        release.manifestHash,
        JSON.stringify(release),
        release.releasedAt,
        release.revokedAt,
        release.supersededAt,
      );
    const statement = this.database.prepare(
      `INSERT INTO production_storyboard_release_refs (
        storyboard_release_id, ref_kind, ref_id, ordinal
      ) VALUES (?, ?, ?, ?)`,
    );
    const groups = [
      ['continuity_obligation', release.continuityObligationVersionIds],
      ['continuity_state', release.continuityStateSnapshotIds],
      ['deviation', release.intentionalDeviationVersionIds],
      ['panel', release.panelVersionIds],
      ['sequence_item', release.sequenceItemIds],
      ['shot_plan', release.shotPlanVersionIds],
    ] as const;
    for (const [kind, ids] of groups) {
      ids.forEach((id, ordinal) => statement.run(release.storyboardReleaseId, kind, id, ordinal));
    }
  }

  #receiptAndEvent(
    operation: StoryboardReleaseOperation,
    resultKind: ResultKind,
    idempotencyKey: string,
    fingerprint: string,
    result: StoryboardReleaseCommandResult,
    targetId: string,
    eventType:
      | 'AnimaticTimelineVersionCreated'
      | 'ContinuityDeviationRecorded'
      | 'ContinuityEvaluated'
      | 'StoryboardReleased'
      | 'StoryboardReleaseRevoked',
    ids: StoryboardReleasePersistenceIds,
  ): void {
    const createdAt = result.createdAt;
    const payload = JSON.stringify({ eventType, targetId });
    this.database
      .prepare(
        `INSERT INTO production_storyboard_release_commands (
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
    this.database
      .prepare(
        `INSERT INTO production_storyboard_release_audit_log (
          audit_id, project_id, target_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.projectId, targetId, eventType, createdAt, payload);
    this.database
      .prepare(
        `INSERT INTO production_storyboard_release_outbox (
          event_id, project_id, target_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(ids.eventId, this.projectId, targetId, eventType, createdAt, payload);
  }

  #readVersion<T>(
    sql: string,
    id: string,
    schema: { parse(value: unknown): T },
    message: string,
  ): T {
    const row = this.database.prepare(sql).get(id) as
      { readonly projectId: string; readonly snapshotJson: string } | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new ProductionStoryboardError('NOT_FOUND', message);
    }
    return schema.parse(JSON.parse(row.snapshotJson));
  }

  #listSnapshots<T>(
    sql: string,
    sceneId: string | null,
    schema: { parse(value: unknown): T },
  ): readonly T[] {
    const rows = this.database.prepare(sql).all(this.projectId, sceneId, sceneId) as readonly {
      readonly snapshotJson: string;
    }[];
    return rows.map((row) => schema.parse(JSON.parse(row.snapshotJson)));
  }
}

function parseResult(kind: ResultKind, json: string): StoryboardReleaseCommandResult {
  const value: unknown = JSON.parse(json);
  return {
    animatic: animaticTimelineVersionSchema,
    deviation: intentionalContinuityDeviationVersionSchema,
    release: storyboardReleaseSchema,
    report: continuityEvaluationReportSchema,
  }[kind].parse(value) as StoryboardReleaseCommandResult;
}
