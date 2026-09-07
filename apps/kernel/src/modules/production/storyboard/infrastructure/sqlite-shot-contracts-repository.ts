import path from 'node:path';

import {
  shotPlanVersionSchema,
  shotSequenceVersionSchema,
  shotStructureMutationResultSchema,
  type ShotPlanVersion,
  type ShotSequenceVersion,
  type ShotStructureMutationResult,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../../directing/application/ports';
import { ProductionShotError, type ShotOperation } from '../domain/shot-contracts';

export type ShotCommandResult = ShotPlanVersion | ShotSequenceVersion | ShotStructureMutationResult;

export interface ShotPersistenceIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly impactItemIds: readonly string[];
  readonly targetVersionId: string;
}

export interface SceneShotAdoptionVersions {
  readonly plans: readonly ShotPlanVersion[];
  readonly sequence: ShotSequenceVersion;
}

export interface SceneShotAdoptionPersistenceIds {
  readonly adoptionId: string;
  readonly auditId: string;
  readonly eventId: string;
  readonly planEntries: readonly ShotPersistenceIds[];
  readonly sequenceEntry: ShotPersistenceIds;
}

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: ShotOperation;
  readonly resultJson: string;
  readonly resultKind: 'plan' | 'sequence' | 'structure';
}

export class SqliteShotContractsRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteShotContractsRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0018_project_shot_contracts');
    if (migration === undefined) {
      database.close();
      throw new ProductionShotError('DEPENDENCY_ERROR', 'Shot contract storage is unavailable.');
    }
    return new SqliteShotContractsRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public replay(
    operation: ShotOperation,
    idempotencyKey: string,
    fingerprint: string,
  ): ShotCommandResult | undefined {
    const row = this.database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_kind AS resultKind, result_json AS resultJson
        FROM production_shot_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ReceiptRow | undefined;
    if (row === undefined) return undefined;
    if (row.operation !== operation || row.intentFingerprint !== fingerprint) {
      throw new ProductionShotError(
        'CONFLICT',
        'Idempotency key was used for another Shot contract intent.',
      );
    }
    const result: unknown = JSON.parse(row.resultJson);
    if (row.resultKind === 'plan') return shotPlanVersionSchema.parse(result);
    if (row.resultKind === 'sequence') return shotSequenceVersionSchema.parse(result);
    return shotStructureMutationResultSchema.parse(result);
  }

  public getCurrentPlan(shotId: string): ShotPlanVersion | null {
    const row = this.database
      .prepare(
        `SELECT current_shot_plan_version_id AS versionId
        FROM production_shots WHERE project_id = ? AND shot_id = ?`,
      )
      .get(this.projectId, shotId) as { readonly versionId: string | null } | undefined;
    return row?.versionId === null || row === undefined ? null : this.getPlanVersion(row.versionId);
  }

  public getPlanVersion(versionId: string): ShotPlanVersion {
    const row = this.database
      .prepare(
        `SELECT project_id AS projectId, snapshot_json AS snapshotJson
        FROM production_shot_plan_versions WHERE shot_plan_version_id = ?`,
      )
      .get(versionId) as { readonly projectId: string; readonly snapshotJson: string } | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new ProductionShotError('NOT_FOUND', 'Shot Plan version was not found.');
    }
    return shotPlanVersionSchema.parse(JSON.parse(row.snapshotJson));
  }

  public listPlans(scriptSceneId: string | null): readonly ShotPlanVersion[] {
    const rows = this.database
      .prepare(
        `SELECT shot_plan_version_id AS versionId FROM production_shot_plan_versions
        WHERE project_id = ? AND (? IS NULL OR script_scene_id = ?)
        ORDER BY created_at DESC, version DESC LIMIT 10000`,
      )
      .all(this.projectId, scriptSceneId, scriptSceneId) as readonly {
      readonly versionId: string;
    }[];
    return rows.map((row) => this.getPlanVersion(row.versionId));
  }

  public getCurrentSequence(scriptSceneId: string): ShotSequenceVersion | null {
    const row = this.database
      .prepare(
        `SELECT current_sequence_version_id AS versionId
        FROM production_shot_sequences WHERE project_id = ? AND script_scene_id = ?`,
      )
      .get(this.projectId, scriptSceneId) as { readonly versionId: string | null } | undefined;
    return row?.versionId === null || row === undefined
      ? null
      : this.getSequenceVersion(row.versionId);
  }

  public listCurrentSequences(): readonly ShotSequenceVersion[] {
    const rows = this.database
      .prepare(
        `SELECT current_sequence_version_id AS versionId FROM production_shot_sequences
       WHERE project_id = ? AND current_sequence_version_id IS NOT NULL ORDER BY script_scene_id`,
      )
      .all(this.projectId) as { versionId: string }[];
    return rows.map((row) => this.getSequenceVersion(row.versionId));
  }

  public getSequenceVersion(versionId: string): ShotSequenceVersion {
    const row = this.database
      .prepare(
        `SELECT project_id AS projectId, snapshot_json AS snapshotJson
        FROM production_shot_sequence_versions WHERE shot_sequence_version_id = ?`,
      )
      .get(versionId) as { readonly projectId: string; readonly snapshotJson: string } | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new ProductionShotError('NOT_FOUND', 'Shot Sequence version was not found.');
    }
    return shotSequenceVersionSchema.parse(JSON.parse(row.snapshotJson));
  }

  public listSequences(scriptSceneId: string | null): readonly ShotSequenceVersion[] {
    const rows = this.database
      .prepare(
        `SELECT shot_sequence_version_id AS versionId FROM production_shot_sequence_versions
        WHERE project_id = ? AND (? IS NULL OR script_scene_id = ?)
        ORDER BY created_at DESC, version DESC LIMIT 2000`,
      )
      .all(this.projectId, scriptSceneId, scriptSceneId) as readonly {
      readonly versionId: string;
    }[];
    return rows.map((row) => this.getSequenceVersion(row.versionId));
  }

  public save(input: {
    readonly fingerprint: string;
    readonly idempotencyKey: string;
    readonly operation: ShotOperation;
    readonly persistenceIds: readonly ShotPersistenceIds[];
    readonly result: ShotCommandResult;
  }): ShotCommandResult {
    assertProject(this.projectId, input.result);
    try {
      return this.database.transaction(() => {
        const replay = this.replay(input.operation, input.idempotencyKey, input.fingerprint);
        if (replay !== undefined) return replay;
        const plans = isStructure(input.result)
          ? input.result.createdPlans
          : isPlan(input.result)
            ? [input.result]
            : [];
        const sequence = isStructure(input.result)
          ? input.result.sequence
          : isSequence(input.result)
            ? input.result
            : null;
        for (const plan of plans) this.#insertPlan(plan);
        if (sequence !== null) this.#insertSequence(sequence);
        const targets = [...plans, ...(sequence === null ? [] : [sequence])];
        if (targets.length !== input.persistenceIds.length) {
          throw new ProductionShotError('INTERNAL_ERROR', 'Shot persistence IDs are incomplete.');
        }
        targets.forEach((target, index) => {
          const ids = input.persistenceIds[index];
          if (ids === undefined) {
            throw new ProductionShotError('INTERNAL_ERROR', 'Shot persistence IDs are incomplete.');
          }
          this.#insertChangeImpactAndEvents(target, ids, input.operation);
        });
        const resultKind = isStructure(input.result)
          ? 'structure'
          : isPlan(input.result)
            ? 'plan'
            : 'sequence';
        const createdAt = targets[0]?.createdAt;
        if (createdAt === undefined) {
          throw new ProductionShotError('INTERNAL_ERROR', 'Shot command has no result.');
        }
        this.database
          .prepare(
            `INSERT INTO production_shot_commands
              (idempotency_key, project_id, operation, intent_fingerprint,
               result_kind, result_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.idempotencyKey,
            this.projectId,
            input.operation,
            input.fingerprint,
            resultKind,
            JSON.stringify(input.result),
            createdAt,
          );
        return input.result;
      })();
    } catch (error) {
      if (error instanceof ProductionShotError) throw error;
      throw new ProductionShotError(
        'INTERNAL_ERROR',
        'Shot contract could not be saved.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  public adoptSceneShotCandidate(input: {
    readonly candidateId: string;
    readonly completedAt: string;
    readonly idempotencyKey: string;
    readonly ids: SceneShotAdoptionPersistenceIds;
    readonly versions: SceneShotAdoptionVersions;
  }): SceneShotAdoptionVersions {
    input.versions.plans.forEach((plan) => assertProject(this.projectId, plan));
    assertProject(this.projectId, input.versions.sequence);
    try {
      return this.database.transaction(() => {
        const replay = this.replaySceneShotAdoption(input.candidateId, input.idempotencyKey);
        if (replay !== undefined) return replay;
        const candidate = this.database
          .prepare(
            `SELECT status FROM production_scene_shot_agent_candidates
            WHERE candidate_id = ? AND project_id = ?`,
          )
          .get(input.candidateId, this.projectId) as { readonly status: string } | undefined;
        if (candidate === undefined) {
          throw new ProductionShotError('NOT_FOUND', 'Scene Shot candidate was not found.');
        }
        if (candidate.status !== 'pending') {
          throw new ProductionShotError(
            'CONFLICT',
            'Scene Shot candidate is no longer pending review.',
          );
        }
        if (input.ids.planEntries.length !== input.versions.plans.length) {
          throw new ProductionShotError(
            'INTERNAL_ERROR',
            'Scene Shot adoption persistence IDs are incomplete.',
          );
        }
        input.versions.plans.forEach((plan, position) => {
          const ids = input.ids.planEntries[position];
          if (ids === undefined) {
            throw new ProductionShotError(
              'INTERNAL_ERROR',
              'Scene Shot adoption persistence IDs are incomplete.',
            );
          }
          this.#insertPlan(plan);
          this.#insertChangeImpactAndEvents(plan, ids, 'createShotPlan');
        });
        this.#insertSequence(input.versions.sequence);
        this.#insertChangeImpactAndEvents(
          input.versions.sequence,
          input.ids.sequenceEntry,
          'createShotSequence',
        );
        this.database
          .prepare(
            `INSERT INTO production_scene_shot_agent_review_commands
              (idempotency_key, project_id, candidate_id, operation, created_at)
            VALUES (?, ?, ?, 'adopt', ?)`,
          )
          .run(input.idempotencyKey, this.projectId, input.candidateId, input.completedAt);
        this.database
          .prepare(
            `INSERT INTO production_scene_shot_agent_adoptions (
              adoption_id, candidate_id, project_id, idempotency_key,
              result_shot_sequence_version_id, created_at, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.ids.adoptionId,
            input.candidateId,
            this.projectId,
            input.idempotencyKey,
            input.versions.sequence.shotSequenceVersionId,
            input.completedAt,
            input.completedAt,
          );
        const insertPlan = this.database.prepare(
          `INSERT INTO production_scene_shot_agent_adoption_plans
            (adoption_id, shot_plan_version_id, ordinal) VALUES (?, ?, ?)`,
        );
        input.versions.plans.forEach((plan, ordinal) =>
          insertPlan.run(input.ids.adoptionId, plan.shotPlanVersionId, ordinal),
        );
        const updated = this.database
          .prepare(
            `UPDATE production_scene_shot_agent_candidates
            SET status = 'adopted', reviewed_at = ?
            WHERE candidate_id = ? AND project_id = ? AND status = 'pending'`,
          )
          .run(input.completedAt, input.candidateId, this.projectId);
        if (updated.changes !== 1) {
          throw new ProductionShotError('CONFLICT', 'Scene Shot candidate changed concurrently.');
        }
        const payloadJson = JSON.stringify({
          candidateId: input.candidateId,
          shotPlanVersionIds: input.versions.plans.map((plan) => plan.shotPlanVersionId),
          shotSequenceVersionId: input.versions.sequence.shotSequenceVersionId,
        });
        this.database
          .prepare(
            `INSERT INTO production_scene_shot_agent_audit_log
              (audit_id, project_id, event_type, occurred_at, payload_json)
            VALUES (?, ?, 'SceneShotCandidateAdopted', ?, ?)`,
          )
          .run(input.ids.auditId, this.projectId, input.completedAt, payloadJson);
        this.database
          .prepare(
            `INSERT INTO production_scene_shot_agent_outbox
              (event_id, project_id, event_type, occurred_at, payload_json, published_at)
            VALUES (?, ?, 'SceneShotCandidateAdopted', ?, ?, NULL)`,
          )
          .run(input.ids.eventId, this.projectId, input.completedAt, payloadJson);
        return input.versions;
      })();
    } catch (error) {
      if (error instanceof ProductionShotError) throw error;
      throw new ProductionShotError(
        'INTERNAL_ERROR',
        'Scene Shot candidate could not be adopted.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  public replaySceneShotAdoption(
    candidateId: string,
    idempotencyKey: string,
  ): SceneShotAdoptionVersions | undefined {
    const command = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM production_scene_shot_agent_review_commands
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as
      { readonly candidateId: string; readonly operation: string } | undefined;
    if (command === undefined) return undefined;
    if (command.candidateId !== candidateId || command.operation !== 'adopt') {
      throw new ProductionShotError(
        'CONFLICT',
        'Idempotency key was reused for another Scene Shot review.',
      );
    }
    const adoption = this.database
      .prepare(
        `SELECT result_shot_sequence_version_id AS sequenceVersionId
        FROM production_scene_shot_agent_adoptions
        WHERE project_id = ? AND candidate_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, candidateId, idempotencyKey) as
      { readonly sequenceVersionId: string } | undefined;
    if (adoption === undefined) {
      throw new ProductionShotError('INTERNAL_ERROR', 'Scene Shot adoption receipt is incomplete.');
    }
    const rows = this.database
      .prepare(
        `SELECT plan.shot_plan_version_id AS versionId
        FROM production_scene_shot_agent_adoption_plans plan
        JOIN production_scene_shot_agent_adoptions adoption
          ON adoption.adoption_id = plan.adoption_id
        WHERE adoption.project_id = ? AND adoption.candidate_id = ?
        ORDER BY plan.ordinal ASC`,
      )
      .all(this.projectId, candidateId) as readonly { readonly versionId: string }[];
    return {
      plans: rows.map((row) => this.getPlanVersion(row.versionId)),
      sequence: this.getSequenceVersion(adoption.sequenceVersionId),
    };
  }

  #insertPlan(plan: ShotPlanVersion): void {
    const current = this.database
      .prepare(
        `SELECT current_shot_plan_version_id AS currentVersionId,
          script_scene_id AS scriptSceneId
        FROM production_shots WHERE shot_id = ? AND project_id = ?`,
      )
      .get(plan.shotId, this.projectId) as
      { readonly currentVersionId: string | null; readonly scriptSceneId: string } | undefined;
    if (current === undefined) {
      if (plan.parentVersionId !== null || plan.version !== 1) {
        throw new ProductionShotError('CONFLICT', 'Initial Shot Plan has an invalid parent.');
      }
      this.database
        .prepare(
          `INSERT INTO production_shots
            (shot_id, project_id, script_scene_id, current_shot_plan_version_id, created_at)
          VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(plan.shotId, this.projectId, plan.scriptSceneRef.scriptSceneId, plan.createdAt);
      const insertLineage = this.database.prepare(
        `INSERT INTO production_shot_lineage
          (shot_id, lineage_kind, source_shot_id, ordinal) VALUES (?, ?, ?, ?)`,
      );
      if (plan.lineage.kind === 'original') {
        insertLineage.run(plan.shotId, 'original', null, 0);
      } else {
        plan.lineage.sourceShotIds.forEach((sourceShotId, ordinal) =>
          insertLineage.run(plan.shotId, plan.lineage.kind, sourceShotId, ordinal),
        );
      }
    } else if (
      current.currentVersionId !== plan.parentVersionId ||
      current.scriptSceneId !== plan.scriptSceneRef.scriptSceneId
    ) {
      throw new ProductionShotError('CONFLICT', 'Shot Plan changed concurrently.');
    }
    this.database
      .prepare(
        `INSERT INTO production_shot_plan_versions (
          shot_plan_version_id, shot_id, project_id, script_scene_id, version,
          parent_version_id, base_sequence_version_id, review_state, readiness,
          target_duration_frames, frame_rate_numerator, frame_rate_denominator,
          content_hash, snapshot_json, reason, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        plan.shotPlanVersionId,
        plan.shotId,
        this.projectId,
        plan.scriptSceneRef.scriptSceneId,
        plan.version,
        plan.parentVersionId,
        plan.baseSequenceVersionId,
        plan.reviewState,
        plan.validationReport.readiness,
        plan.timing.targetDurationFrames,
        plan.timing.frameRate.numerator,
        plan.timing.frameRate.denominator,
        plan.contentHash,
        JSON.stringify(plan),
        plan.reason,
        plan.createdAt,
      );
    this.#insertPlanIndexes(plan);
    this.database
      .prepare('UPDATE production_shots SET current_shot_plan_version_id = ? WHERE shot_id = ?')
      .run(plan.shotPlanVersionId, plan.shotId);
  }

  #insertPlanIndexes(plan: ShotPlanVersion): void {
    const dependencies = Object.entries(plan.upstream)
      .flatMap(([key, value]): [string, string][] =>
        value == null ? [] : [[key, typeof value === 'string' ? value : value.fingerprint]],
      )
      .sort(([left], [right]) => left.localeCompare(right));
    const insertDependency = this.database.prepare(
      `INSERT INTO production_shot_plan_dependencies
        (shot_plan_version_id, dependency_kind, dependency_id, ordinal) VALUES (?, ?, ?, ?)`,
    );
    dependencies.forEach(([kind, id], ordinal) =>
      insertDependency.run(plan.shotPlanVersionId, kind, id, ordinal),
    );
    const anchors = [
      ...plan.anchors.coverageUnitIds.map((id) => ['coverage_unit', id] as const),
      ...plan.anchors.scriptBeatIds.map((id) => ['beat', id] as const),
      ...plan.anchors.scriptActionBlockIds.map((id) => ['action_block', id] as const),
      ...plan.anchors.scriptDialogueLineIds.map((id) => ['dialogue_line', id] as const),
      ...plan.mustCommunicatePropositionIds.map((id) => ['proposition', id] as const),
      ...plan.spatialAnchorIds.map((id) => ['spatial_anchor', id] as const),
    ];
    const insertAnchor = this.database.prepare(
      `INSERT INTO production_shot_plan_anchor_refs
        (shot_plan_version_id, anchor_kind, anchor_id, ordinal) VALUES (?, ?, ?, ?)`,
    );
    anchors.forEach(([kind, id], ordinal) =>
      insertAnchor.run(plan.shotPlanVersionId, kind, id, ordinal),
    );
    const insertSubject = this.database.prepare(
      `INSERT INTO production_shot_plan_subject_refs
        (shot_plan_version_id, story_entity_id, visual_look_version_id,
         look_binding_version_id, role, ordinal) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    plan.subjectBindings.forEach((subject, ordinal) =>
      insertSubject.run(
        plan.shotPlanVersionId,
        subject.storyEntityId,
        subject.visualLookVersionId,
        subject.lookBindingVersionId,
        subject.role,
        ordinal,
      ),
    );
    const concepts = [
      ['scale', plan.camera.scaleConceptId] as const,
      ...(plan.camera.angleConceptId === null
        ? []
        : ([['angle', plan.camera.angleConceptId]] as const)),
      ...plan.camera.compositionConceptIds.map((id) => ['composition', id] as const),
      ...plan.camera.movementConceptIds.map((id) => ['movement', id] as const),
    ];
    const insertConcept = this.database.prepare(
      `INSERT INTO production_shot_plan_concept_refs
        (shot_plan_version_id, concept_kind, concept_id, ordinal) VALUES (?, ?, ?, ?)`,
    );
    concepts.forEach(([kind, id], ordinal) =>
      insertConcept.run(plan.shotPlanVersionId, kind, id, ordinal),
    );
  }

  #insertSequence(sequence: ShotSequenceVersion): void {
    const current = this.database
      .prepare(
        `SELECT shot_sequence_id AS sequenceId,
          current_sequence_version_id AS currentVersionId
        FROM production_shot_sequences WHERE project_id = ? AND script_scene_id = ?`,
      )
      .get(this.projectId, sequence.scriptSceneRef.scriptSceneId) as
      { readonly currentVersionId: string | null; readonly sequenceId: string } | undefined;
    if (current === undefined) {
      if (sequence.parentVersionId !== null || sequence.version !== 1) {
        throw new ProductionShotError('CONFLICT', 'Initial Shot Sequence has an invalid parent.');
      }
      this.database
        .prepare(
          `INSERT INTO production_shot_sequences
            (shot_sequence_id, project_id, script_scene_id, current_sequence_version_id, created_at)
          VALUES (?, ?, ?, NULL, ?)`,
        )
        .run(
          sequence.shotSequenceId,
          this.projectId,
          sequence.scriptSceneRef.scriptSceneId,
          sequence.createdAt,
        );
    } else if (
      current.sequenceId !== sequence.shotSequenceId ||
      current.currentVersionId !== sequence.parentVersionId
    ) {
      throw new ProductionShotError('CONFLICT', 'Shot Sequence changed concurrently.');
    }
    this.database
      .prepare(
        `INSERT INTO production_shot_sequence_versions (
          shot_sequence_version_id, shot_sequence_id, project_id, script_scene_id,
          version, parent_version_id, total_duration_frames, frame_rate_numerator,
          frame_rate_denominator, readiness, content_hash, snapshot_json, reason,
          created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        sequence.shotSequenceVersionId,
        sequence.shotSequenceId,
        this.projectId,
        sequence.scriptSceneRef.scriptSceneId,
        sequence.version,
        sequence.parentVersionId,
        sequence.totalDurationFrames,
        sequence.frameRate.numerator,
        sequence.frameRate.denominator,
        sequence.validationReport.readiness,
        sequence.contentHash,
        JSON.stringify(sequence),
        sequence.reason,
        sequence.createdAt,
      );
    const insertItem = this.database.prepare(
      `INSERT INTO production_shot_sequence_items (
        sequence_item_id, shot_sequence_version_id, shot_plan_version_id, ordinal,
        production_code, target_duration_frames, transition_in, transition_out
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    sequence.items.forEach((item) =>
      insertItem.run(
        item.sequenceItemId,
        sequence.shotSequenceVersionId,
        item.shotPlanVersionId,
        item.ordinal,
        item.productionCode,
        item.targetDurationFrames,
        item.transitionIn,
        item.transitionOut,
      ),
    );
    this.database
      .prepare(
        `UPDATE production_shot_sequences SET current_sequence_version_id = ?
        WHERE shot_sequence_id = ?`,
      )
      .run(sequence.shotSequenceVersionId, sequence.shotSequenceId);
  }

  #insertChangeImpactAndEvents(
    target: ShotPlanVersion | ShotSequenceVersion,
    ids: ShotPersistenceIds,
    operation: ShotOperation,
  ): void {
    const targetVersionId = isPlan(target)
      ? target.shotPlanVersionId
      : target.shotSequenceVersionId;
    if (ids.targetVersionId !== targetVersionId) {
      throw new ProductionShotError('INTERNAL_ERROR', 'Persistence target does not match.');
    }
    const change = target.changeSet;
    const impact = target.impactAssessment;
    if (impact.items.length !== ids.impactItemIds.length) {
      throw new ProductionShotError('INTERNAL_ERROR', 'Impact item IDs are incomplete.');
    }
    this.database
      .prepare(
        `INSERT INTO production_shot_change_sets (
          shot_change_set_id, project_id, target_kind, target_id, from_version_id,
          to_version_id, reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        change.shotChangeSetId,
        this.projectId,
        change.targetKind,
        change.targetId,
        change.fromVersionId,
        change.toVersionId,
        change.reason,
        change.createdAt,
      );
    const insertField = this.database.prepare(
      `INSERT INTO production_shot_change_fields
        (shot_change_set_id, field_id, ordinal) VALUES (?, ?, ?)`,
    );
    change.changedFieldIds.forEach((field, ordinal) =>
      insertField.run(change.shotChangeSetId, field, ordinal),
    );
    this.database
      .prepare(
        `INSERT INTO production_shot_impact_assessments
          (impact_assessment_id, shot_change_set_id, rule_version, created_at)
        VALUES (?, ?, ?, ?)`,
      )
      .run(impact.impactAssessmentId, impact.shotChangeSetId, impact.ruleVersion, impact.createdAt);
    const insertImpact = this.database.prepare(
      `INSERT INTO production_shot_impact_items (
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
    const targetKind = isPlan(target) ? 'shot_plan' : 'shot_sequence';
    const eventType = eventTypeOf(operation);
    const payload = JSON.stringify({
      operation,
      targetKind,
      targetVersionId,
      version: target.version,
    });
    this.database
      .prepare(
        `INSERT INTO production_shot_audit_log
          (audit_id, project_id, target_kind, target_version_id,
           event_type, occurred_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ids.auditId,
        this.projectId,
        targetKind,
        targetVersionId,
        eventType,
        target.createdAt,
        payload,
      );
    this.database
      .prepare(
        `INSERT INTO production_shot_outbox
          (event_id, project_id, target_kind, target_version_id,
           event_type, occurred_at, payload_json, published_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.projectId,
        targetKind,
        targetVersionId,
        eventType,
        target.createdAt,
        payload,
      );
  }
}

function isPlan(value: ShotCommandResult): value is ShotPlanVersion {
  return 'shotPlanVersionId' in value;
}

function isSequence(value: ShotCommandResult): value is ShotSequenceVersion {
  return 'shotSequenceVersionId' in value;
}

function isStructure(value: ShotCommandResult): value is ShotStructureMutationResult {
  return 'createdPlans' in value;
}

function assertProject(projectId: string, result: ShotCommandResult): void {
  const targets = isStructure(result) ? [...result.createdPlans, result.sequence] : [result];
  if (targets.some((target) => target.projectId !== projectId)) {
    throw new ProductionShotError('NOT_FOUND', 'Project scope does not match request.');
  }
}

function eventTypeOf(operation: ShotOperation) {
  if (operation === 'createShotPlan') return 'ShotPlanCreated' as const;
  if (operation === 'createShotSequence') return 'ShotSequenceCreated' as const;
  if (operation === 'reorderShotSequence') return 'ShotSequenceReordered' as const;
  if (operation === 'splitShot') return 'ShotSplit' as const;
  return 'ShotMerged' as const;
}
