import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  coveragePlanVersionSchema,
  directingProfileVersionSchema,
  sceneDramaticAnalysisVersionSchema,
  stagingPlanVersionSchema,
  type CoveragePlanVersion,
  type DirectingProfileVersion,
  type SceneDramaticAnalysisVersion,
  type StagingPlanVersion,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { ProductionDirectingError } from '../domain/directing-plans';

export type DirectingPlanVersion =
  CoveragePlanVersion | DirectingProfileVersion | SceneDramaticAnalysisVersion | StagingPlanVersion;
export type DirectingPlanOperation =
  | 'createCoveragePlan'
  | 'createDirectingProfile'
  | 'createSceneDramaticAnalysis'
  | 'createStagingPlan';

export interface SceneDirectingAdoptionVersions {
  readonly analysis: SceneDramaticAnalysisVersion;
  readonly coverage: CoveragePlanVersion;
  readonly profile: DirectingProfileVersion;
  readonly staging: StagingPlanVersion;
}

interface SceneDirectingAdoptionPersistenceIds {
  readonly adoptionId: string;
  readonly auditId: string;
  readonly eventId: string;
  readonly planEntries: readonly [
    DirectingPlanPersistenceEntry,
    DirectingPlanPersistenceEntry,
    DirectingPlanPersistenceEntry,
    DirectingPlanPersistenceEntry,
  ];
}

interface DirectingPlanPersistenceIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly impactItemIds: readonly string[];
}

interface DirectingPlanPersistenceEntry extends DirectingPlanPersistenceIds {
  readonly idempotencyKey: string;
}

interface IdentityRow {
  readonly currentVersionId: string | null;
  readonly planId: string;
}

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: DirectingPlanOperation;
  readonly resultVersionId: string;
}

export class SqliteDirectingPlansRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static open(scope: ProjectScope): SqliteDirectingPlansRepository {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0017_project_directing_plans') === undefined
    ) {
      database.close();
      throw new ProductionDirectingError(
        'DEPENDENCY_ERROR',
        'Directing plan storage is unavailable.',
      );
    }
    return new SqliteDirectingPlansRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public replay(
    operation: DirectingPlanOperation,
    idempotencyKey: string,
    fingerprint: string,
  ): DirectingPlanVersion | undefined {
    const receipt = this.database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_version_id AS resultVersionId
        FROM production_directing_plan_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ReceiptRow | undefined;
    if (receipt === undefined) return undefined;
    if (receipt.operation !== operation || receipt.intentFingerprint !== fingerprint) {
      throw new ProductionDirectingError(
        'CONFLICT',
        'Idempotency key was used for a different directing plan intent.',
      );
    }
    return this.getVersion(receipt.resultVersionId);
  }

  public getCurrentProfile(): DirectingProfileVersion | null {
    return this.#current('directing_profile', null) as DirectingProfileVersion | null;
  }

  public getCurrentAnalysis(scriptSceneId: string): SceneDramaticAnalysisVersion | null {
    return this.#current(
      'scene_dramatic_analysis',
      scriptSceneId,
    ) as SceneDramaticAnalysisVersion | null;
  }

  public getCurrentStaging(scriptSceneId: string): StagingPlanVersion | null {
    return this.#current('staging_plan', scriptSceneId) as StagingPlanVersion | null;
  }

  public getCurrentCoverage(scriptSceneId: string): CoveragePlanVersion | null {
    return this.#current('coverage_plan', scriptSceneId) as CoveragePlanVersion | null;
  }

  public getVersion(versionId: string): DirectingPlanVersion {
    const row = this.database
      .prepare(
        `SELECT project_id AS projectId, plan_kind AS planKind, snapshot_json AS snapshotJson
        FROM production_directing_plan_versions WHERE version_id = ?`,
      )
      .get(versionId) as
      | {
          readonly planKind: DirectingPlanVersion['changeSet']['planKind'];
          readonly projectId: string;
          readonly snapshotJson: string;
        }
      | undefined;
    if (row === undefined || row.projectId !== this.projectId) {
      throw new ProductionDirectingError('NOT_FOUND', 'Directing plan version was not found.');
    }
    return parseVersion(row.planKind, row.snapshotJson);
  }

  public list<T extends DirectingPlanVersion['changeSet']['planKind']>(
    kind: T,
    scriptSceneId: string | null,
  ): readonly DirectingPlanVersion[] {
    const rows = this.database
      .prepare(
        `SELECT version_id AS versionId FROM production_directing_plan_versions
        WHERE project_id = ? AND plan_kind = ?
          AND (? IS NULL OR script_scene_id = ?)
        ORDER BY created_at DESC, version DESC LIMIT 1000`,
      )
      .all(this.projectId, kind, scriptSceneId, scriptSceneId) as readonly {
      readonly versionId: string;
    }[];
    return rows.map((row) => this.getVersion(row.versionId));
  }

  public save(
    operation: DirectingPlanOperation,
    idempotencyKey: string,
    version: DirectingPlanVersion,
    fingerprint: string,
    ids: {
      readonly auditId: string;
      readonly eventId: string;
      readonly impactItemIds: readonly string[];
    },
  ): DirectingPlanVersion {
    this.#assertProject(version.projectId);
    try {
      return this.database.transaction(() => {
        return this.#saveEntry(operation, idempotencyKey, version, fingerprint, ids);
      })();
    } catch (error) {
      if (error instanceof ProductionDirectingError) throw error;
      throw new ProductionDirectingError(
        'INTERNAL_ERROR',
        'Directing plan could not be saved.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  public adoptSceneDirectingCandidate(input: {
    readonly candidateId: string;
    readonly completedAt: string;
    readonly idempotencyKey: string;
    readonly ids: SceneDirectingAdoptionPersistenceIds;
    readonly persistProfile: boolean;
    readonly persistAnalysis: boolean;
    readonly versions: SceneDirectingAdoptionVersions;
  }): SceneDirectingAdoptionVersions {
    Object.values(input.versions).forEach((version) => this.#assertProject(version.projectId));
    try {
      return this.database.transaction(() => {
        const replay = this.replaySceneDirectingAdoption(input.candidateId, input.idempotencyKey);
        if (replay !== undefined) return replay;
        const candidate = this.database
          .prepare(
            `SELECT status FROM production_scene_directing_agent_candidates
            WHERE candidate_id = ? AND project_id = ?`,
          )
          .get(input.candidateId, this.projectId) as { readonly status: string } | undefined;
        if (candidate === undefined) {
          throw new ProductionDirectingError(
            'NOT_FOUND',
            'Scene directing candidate was not found.',
          );
        }
        if (candidate.status !== 'pending') {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Scene directing candidate is no longer pending review.',
          );
        }
        const [profileIds, analysisIds, stagingIds, coverageIds] = input.ids.planEntries;
        if (
          !input.persistAnalysis &&
          this.getCurrentAnalysis(input.versions.analysis.sceneRef.scriptSceneId)
            ?.sceneDramaticAnalysisVersionId !==
            input.versions.analysis.sceneDramaticAnalysisVersionId
        )
          throw new ProductionDirectingError(
            'CONFLICT',
            'The reused directing analysis has changed.',
          );
        if (input.persistProfile) {
          this.#saveEntry(
            'createDirectingProfile',
            profileIds.idempotencyKey,
            input.versions.profile,
            fingerprint(input.candidateId, 'createDirectingProfile'),
            profileIds,
          );
        }
        if (input.persistAnalysis)
          this.#saveEntry(
            'createSceneDramaticAnalysis',
            analysisIds.idempotencyKey,
            input.versions.analysis,
            fingerprint(input.candidateId, 'createSceneDramaticAnalysis'),
            analysisIds,
          );
        this.#saveEntry(
          'createStagingPlan',
          stagingIds.idempotencyKey,
          input.versions.staging,
          fingerprint(input.candidateId, 'createStagingPlan'),
          stagingIds,
        );
        this.#saveEntry(
          'createCoveragePlan',
          coverageIds.idempotencyKey,
          input.versions.coverage,
          fingerprint(input.candidateId, 'createCoveragePlan'),
          coverageIds,
        );
        this.database
          .prepare(
            `INSERT INTO production_scene_directing_agent_review_commands
              (idempotency_key, project_id, candidate_id, operation, created_at)
            VALUES (?, ?, ?, 'adopt', ?)`,
          )
          .run(input.idempotencyKey, this.projectId, input.candidateId, input.completedAt);
        this.database
          .prepare(
            `INSERT INTO production_scene_directing_agent_adoptions (
              adoption_id, candidate_id, project_id, idempotency_key, status,
              result_directing_profile_version_id,
              result_scene_dramatic_analysis_version_id,
              result_staging_plan_version_id, result_coverage_plan_version_id,
              created_at, completed_at
            ) VALUES (?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.ids.adoptionId,
            input.candidateId,
            this.projectId,
            input.idempotencyKey,
            input.versions.profile.directingProfileVersionId,
            input.versions.analysis.sceneDramaticAnalysisVersionId,
            input.versions.staging.stagingPlanVersionId,
            input.versions.coverage.coveragePlanVersionId,
            input.completedAt,
            input.completedAt,
          );
        const updated = this.database
          .prepare(
            `UPDATE production_scene_directing_agent_candidates
            SET status = 'adopted', reviewed_at = ?
            WHERE candidate_id = ? AND project_id = ? AND status = 'pending'`,
          )
          .run(input.completedAt, input.candidateId, this.projectId);
        if (updated.changes !== 1) {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Scene directing candidate changed concurrently.',
          );
        }
        const payloadJson = JSON.stringify({
          candidateId: input.candidateId,
          coveragePlanVersionId: input.versions.coverage.coveragePlanVersionId,
          directingProfileVersionId: input.versions.profile.directingProfileVersionId,
          sceneDramaticAnalysisVersionId: input.versions.analysis.sceneDramaticAnalysisVersionId,
          stagingPlanVersionId: input.versions.staging.stagingPlanVersionId,
        });
        this.database
          .prepare(
            `INSERT INTO production_scene_directing_agent_audit_log
              (audit_id, project_id, event_type, occurred_at, payload_json)
            VALUES (?, ?, 'SceneDirectingCandidateAdopted', ?, ?)`,
          )
          .run(input.ids.auditId, this.projectId, input.completedAt, payloadJson);
        this.database
          .prepare(
            `INSERT INTO production_scene_directing_agent_outbox
              (event_id, project_id, event_type, occurred_at, payload_json, published_at)
            VALUES (?, ?, 'SceneDirectingCandidateAdopted', ?, ?, NULL)`,
          )
          .run(input.ids.eventId, this.projectId, input.completedAt, payloadJson);
        return input.versions;
      })();
    } catch (error) {
      if (error instanceof ProductionDirectingError) throw error;
      throw new ProductionDirectingError(
        'INTERNAL_ERROR',
        'Scene directing candidate could not be adopted.',
        false,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
  }

  #saveEntry(
    operation: DirectingPlanOperation,
    idempotencyKey: string,
    version: DirectingPlanVersion,
    fingerprint: string,
    ids: DirectingPlanPersistenceIds,
  ): DirectingPlanVersion {
    const replay = this.replay(operation, idempotencyKey, fingerprint);
    if (replay !== undefined) return replay;
    const kind = version.changeSet.planKind;
    const sceneId = sceneIdOf(version);
    const identity = this.#identity(kind, sceneId);
    if (identity === undefined) {
      if (version.parentVersionId !== null || version.version !== 1) {
        throw new ProductionDirectingError(
          'CONFLICT',
          'Initial directing plan version has an invalid parent.',
        );
      }
      this.database
        .prepare(
          `INSERT INTO production_directing_plan_identities
            (plan_id, project_id, plan_kind, script_scene_id, current_version_id, created_at)
          VALUES (?, ?, ?, ?, NULL, ?)`,
        )
        .run(planIdOf(version), this.projectId, kind, sceneId, version.createdAt);
    } else if (
      identity.planId !== planIdOf(version) ||
      identity.currentVersionId !== version.parentVersionId
    ) {
      throw new ProductionDirectingError('CONFLICT', 'Directing plan changed concurrently.');
    }
    this.#insertVersion(version);
    this.#insertChangeAndImpact(version, ids.impactItemIds);
    this.database
      .prepare(
        `UPDATE production_directing_plan_identities SET current_version_id = ?
        WHERE plan_id = ?`,
      )
      .run(versionIdOf(version), planIdOf(version));
    this.database
      .prepare(
        `INSERT INTO production_directing_plan_commands
          (idempotency_key, project_id, operation, intent_fingerprint,
           result_version_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        idempotencyKey,
        this.projectId,
        operation,
        fingerprint,
        versionIdOf(version),
        version.createdAt,
      );
    const eventType = eventTypeOf(kind);
    const payloadJson = JSON.stringify({
      planId: planIdOf(version),
      planKind: kind,
      version: version.version,
      versionId: versionIdOf(version),
    });
    this.database
      .prepare(
        `INSERT INTO production_directing_plan_audit_log
          (audit_id, project_id, version_id, event_type, occurred_at, payload_json)
        VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ids.auditId,
        this.projectId,
        versionIdOf(version),
        eventType,
        version.createdAt,
        payloadJson,
      );
    this.database
      .prepare(
        `INSERT INTO production_directing_plan_outbox
          (event_id, project_id, version_id, event_type, occurred_at, payload_json, published_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.projectId,
        versionIdOf(version),
        eventType,
        version.createdAt,
        payloadJson,
      );
    return this.getVersion(versionIdOf(version));
  }

  public replaySceneDirectingAdoption(
    candidateId: string,
    idempotencyKey: string,
  ): SceneDirectingAdoptionVersions | undefined {
    const receipt = this.database
      .prepare(
        `SELECT candidate_id AS candidateId, operation
        FROM production_scene_directing_agent_review_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as
      { readonly candidateId: string; readonly operation: string } | undefined;
    if (receipt === undefined) return undefined;
    if (receipt.candidateId !== candidateId || receipt.operation !== 'adopt') {
      throw new ProductionDirectingError(
        'CONFLICT',
        'Idempotency key was used for another scene directing review.',
      );
    }
    const adoption = this.database
      .prepare(
        `SELECT result_directing_profile_version_id AS profileVersionId,
          result_scene_dramatic_analysis_version_id AS analysisVersionId,
          result_staging_plan_version_id AS stagingVersionId,
          result_coverage_plan_version_id AS coverageVersionId
        FROM production_scene_directing_agent_adoptions
        WHERE candidate_id = ? AND project_id = ? AND status = 'completed'`,
      )
      .get(candidateId, this.projectId) as
      | {
          readonly analysisVersionId: string;
          readonly coverageVersionId: string;
          readonly profileVersionId: string;
          readonly stagingVersionId: string;
        }
      | undefined;
    if (adoption === undefined) {
      throw new ProductionDirectingError(
        'CONFLICT',
        'Scene directing adoption receipt is incomplete.',
      );
    }
    return {
      analysis: requireAnalysis(this.getVersion(adoption.analysisVersionId)),
      coverage: requireCoverage(this.getVersion(adoption.coverageVersionId)),
      profile: requireProfile(this.getVersion(adoption.profileVersionId)),
      staging: requireStaging(this.getVersion(adoption.stagingVersionId)),
    };
  }

  #insertVersion(version: DirectingPlanVersion): void {
    const versionId = versionIdOf(version);
    this.database
      .prepare(
        `INSERT INTO production_directing_plan_versions (
          version_id, plan_id, project_id, plan_kind, version, parent_version_id,
          script_scene_id, content_hash, snapshot_json, reason, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        versionId,
        planIdOf(version),
        this.projectId,
        version.changeSet.planKind,
        version.version,
        version.parentVersionId,
        sceneIdOf(version),
        version.contentHash,
        JSON.stringify(version),
        version.reason,
        version.createdAt,
      );
    const insertDependency = this.database.prepare(
      `INSERT INTO production_directing_plan_dependencies
        (version_id, dependency_kind, dependency_id, ordinal) VALUES (?, ?, ?, ?)`,
    );
    version.dependencies.forEach((dependency, ordinal) =>
      insertDependency.run(versionId, dependency.dependencyKind, dependency.dependencyId, ordinal),
    );
    const insertAnchor = this.database.prepare(
      `INSERT INTO production_directing_plan_anchor_refs
        (version_id, anchor_kind, anchor_id, ordinal) VALUES (?, ?, ?, ?)`,
    );
    collectAnchors(version).forEach((anchor, ordinal) =>
      insertAnchor.run(versionId, anchor.kind, anchor.id, ordinal),
    );
  }

  #insertChangeAndImpact(version: DirectingPlanVersion, impactItemIds: readonly string[]): void {
    const change = version.changeSet;
    const impact = version.impactAssessment;
    if (impact.items.length !== impactItemIds.length) {
      throw new ProductionDirectingError('INTERNAL_ERROR', 'Impact item IDs are incomplete.');
    }
    this.database
      .prepare(
        `INSERT INTO production_directing_plan_change_sets (
          directing_plan_change_set_id, plan_id, plan_kind, from_version_id,
          to_version_id, reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        change.directingPlanChangeSetId,
        change.planId,
        change.planKind,
        change.fromVersionId,
        change.toVersionId,
        change.reason,
        change.createdAt,
      );
    const insertField = this.database.prepare(
      `INSERT INTO production_directing_plan_change_fields
        (directing_plan_change_set_id, field_id, ordinal) VALUES (?, ?, ?)`,
    );
    change.changedFieldIds.forEach((fieldId, ordinal) =>
      insertField.run(change.directingPlanChangeSetId, fieldId, ordinal),
    );
    this.database
      .prepare(
        `INSERT INTO production_directing_plan_impact_assessments
          (impact_assessment_id, directing_plan_change_set_id, rule_version, created_at)
        VALUES (?, ?, ?, ?)`,
      )
      .run(
        impact.impactAssessmentId,
        impact.directingPlanChangeSetId,
        impact.ruleVersion,
        impact.createdAt,
      );
    const insertImpact = this.database.prepare(
      `INSERT INTO production_directing_plan_impact_items (
        impact_item_id, impact_assessment_id, area, severity,
        requires_review, reason, ordinal
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    impact.items.forEach((item, ordinal) =>
      insertImpact.run(
        impactItemIds[ordinal],
        impact.impactAssessmentId,
        item.area,
        item.severity,
        item.requiresReview ? 1 : 0,
        item.reason,
        ordinal,
      ),
    );
  }

  #identity(
    kind: DirectingPlanVersion['changeSet']['planKind'],
    scriptSceneId: string | null,
  ): IdentityRow | undefined {
    return this.database
      .prepare(
        `SELECT plan_id AS planId, current_version_id AS currentVersionId
        FROM production_directing_plan_identities
        WHERE project_id = ? AND plan_kind = ? AND script_scene_id IS ?`,
      )
      .get(this.projectId, kind, scriptSceneId) as IdentityRow | undefined;
  }

  #current(
    kind: DirectingPlanVersion['changeSet']['planKind'],
    scriptSceneId: string | null,
  ): DirectingPlanVersion | null {
    const identity = this.#identity(kind, scriptSceneId);
    return identity?.currentVersionId === null || identity === undefined
      ? null
      : this.getVersion(identity.currentVersionId);
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.projectId) {
      throw new ProductionDirectingError('NOT_FOUND', 'Project scope does not match request.');
    }
  }
}

function parseVersion(
  kind: DirectingPlanVersion['changeSet']['planKind'],
  snapshotJson: string,
): DirectingPlanVersion {
  const parsed: unknown = JSON.parse(snapshotJson);
  if (kind === 'directing_profile') return directingProfileVersionSchema.parse(parsed);
  if (kind === 'scene_dramatic_analysis') return sceneDramaticAnalysisVersionSchema.parse(parsed);
  if (kind === 'staging_plan') return stagingPlanVersionSchema.parse(parsed);
  return coveragePlanVersionSchema.parse(parsed);
}

function planIdOf(version: DirectingPlanVersion): string {
  if (version.changeSet.planKind === 'directing_profile')
    return directingProfileVersionSchema.parse(version).directingProfileId;
  if (version.changeSet.planKind === 'scene_dramatic_analysis')
    return sceneDramaticAnalysisVersionSchema.parse(version).sceneDramaticAnalysisId;
  if (version.changeSet.planKind === 'staging_plan')
    return stagingPlanVersionSchema.parse(version).stagingPlanId;
  return coveragePlanVersionSchema.parse(version).coveragePlanId;
}

function versionIdOf(version: DirectingPlanVersion): string {
  if (version.changeSet.planKind === 'directing_profile')
    return directingProfileVersionSchema.parse(version).directingProfileVersionId;
  if (version.changeSet.planKind === 'scene_dramatic_analysis')
    return sceneDramaticAnalysisVersionSchema.parse(version).sceneDramaticAnalysisVersionId;
  if (version.changeSet.planKind === 'staging_plan')
    return stagingPlanVersionSchema.parse(version).stagingPlanVersionId;
  return coveragePlanVersionSchema.parse(version).coveragePlanVersionId;
}

function sceneIdOf(version: DirectingPlanVersion): string | null {
  if (version.changeSet.planKind === 'directing_profile') return null;
  if (version.changeSet.planKind === 'scene_dramatic_analysis')
    return sceneDramaticAnalysisVersionSchema.parse(version).sceneRef.scriptSceneId;
  if (version.changeSet.planKind === 'staging_plan')
    return stagingPlanVersionSchema.parse(version).scriptSceneId;
  return coveragePlanVersionSchema.parse(version).scriptSceneId;
}

function requireProfile(version: DirectingPlanVersion): DirectingProfileVersion {
  if (version.changeSet.planKind !== 'directing_profile') {
    throw new ProductionDirectingError('INTERNAL_ERROR', 'Adopted Directing Profile is invalid.');
  }
  return directingProfileVersionSchema.parse(version);
}

function requireAnalysis(version: DirectingPlanVersion): SceneDramaticAnalysisVersion {
  if (version.changeSet.planKind !== 'scene_dramatic_analysis') {
    throw new ProductionDirectingError('INTERNAL_ERROR', 'Adopted Dramatic Analysis is invalid.');
  }
  return sceneDramaticAnalysisVersionSchema.parse(version);
}

function requireStaging(version: DirectingPlanVersion): StagingPlanVersion {
  if (version.changeSet.planKind !== 'staging_plan') {
    throw new ProductionDirectingError('INTERNAL_ERROR', 'Adopted Staging Plan is invalid.');
  }
  return stagingPlanVersionSchema.parse(version);
}

function requireCoverage(version: DirectingPlanVersion): CoveragePlanVersion {
  if (version.changeSet.planKind !== 'coverage_plan') {
    throw new ProductionDirectingError('INTERNAL_ERROR', 'Adopted Coverage Plan is invalid.');
  }
  return coveragePlanVersionSchema.parse(version);
}

function fingerprint(candidateId: string, operation: DirectingPlanOperation): string {
  return createHash('sha256')
    .update(`scene-directing-adoption:${candidateId}:${operation}`)
    .digest('hex');
}

function eventTypeOf(kind: DirectingPlanVersion['changeSet']['planKind']) {
  if (kind === 'directing_profile') return 'DirectingProfileCreated';
  if (kind === 'scene_dramatic_analysis') return 'SceneDramaticAnalysisCreated';
  if (kind === 'staging_plan') return 'StagingPlanCreated';
  return 'CoveragePlanCreated';
}

function collectAnchors(
  version: DirectingPlanVersion,
): readonly { readonly id: string; readonly kind: string }[] {
  const anchors: { readonly id: string; readonly kind: string }[] = [];
  const add = (kind: string, ids: readonly (string | null)[]): void => {
    ids.forEach((id) => {
      if (id !== null) anchors.push({ id, kind });
    });
  };
  if (version.changeSet.planKind === 'directing_profile') {
    const profile = directingProfileVersionSchema.parse(version);
    add('story_entity', profile.pointOfViewCharacterIds);
    add('cinematic_concept', [
      ...profile.allowedTechniqueConceptIds,
      ...profile.forbiddenTechniqueConceptIds,
    ]);
  } else if (version.changeSet.planKind === 'scene_dramatic_analysis') {
    const analysis = sceneDramaticAnalysisVersionSchema.parse(version);
    add('script_scene', [analysis.sceneRef.scriptSceneId]);
    add(
      'script_beat',
      analysis.beatAnalyses.map((item) => item.scriptBeatId),
    );
    add('dialogue_line', analysis.requiredDialogueLineIds);
    add('proposition', [
      ...analysis.prohibitedEarlyDisclosurePropositionIds,
      ...analysis.audienceInformation.map((item) => item.propositionId),
    ]);
    add('story_entity', analysis.pointOfViewCharacterIds);
  } else if (version.changeSet.planKind === 'staging_plan') {
    const staging = stagingPlanVersionSchema.parse(version);
    add('dramatic_analysis', [staging.sceneDramaticAnalysisVersionId]);
    add(
      'spatial_anchor',
      staging.spatialAnchors.map((item) => item.spatialAnchorId),
    );
    add('story_entity', [
      ...staging.participants.map((item) => item.storyEntityId),
      ...staging.movements.flatMap((item) => [item.storyEntityId, item.interactionEntityId]),
    ]);
    add(
      'script_beat',
      staging.movements.map((item) => item.scriptBeatId),
    );
    add(
      'action_block',
      staging.movements.map((item) => item.scriptActionBlockId),
    );
  } else {
    const coverage = coveragePlanVersionSchema.parse(version);
    add('dramatic_analysis', [coverage.sceneDramaticAnalysisVersionId]);
    add('staging_plan', [coverage.stagingPlanVersionId]);
    add(
      'script_beat',
      coverage.coverageUnits.flatMap((item) => item.coveredScriptBeatIds),
    );
    add(
      'dialogue_line',
      coverage.coverageUnits.flatMap((item) => item.coveredDialogueLineIds),
    );
    add(
      'action_block',
      coverage.coverageUnits.flatMap((item) => item.coveredActionBlockIds),
    );
  }
  const unique = new Map(anchors.map((anchor) => [`${anchor.kind}:${anchor.id}`, anchor]));
  return [...unique.values()].sort((left, right) =>
    `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`),
  );
}
