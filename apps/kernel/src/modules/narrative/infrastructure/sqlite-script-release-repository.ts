import path from 'node:path';

import {
  scriptReleaseCollectionSchema,
  scriptReleaseImpactAssessmentSchema,
  scriptReleaseSchema,
  type NarrativeAssessScriptReleaseImpactRequest,
  type NarrativeGetScriptReleasesRequest,
  type NarrativePublishScriptReleaseRequest,
  type NarrativeRevokeScriptReleaseRequest,
  type ScriptRelease,
  type ScriptReleaseChangeSet,
  type ScriptReleaseCollection,
  type ScriptReleaseImpactAssessment,
  type VersionDependency,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';
import {
  scriptReleaseIntentFingerprint,
  scriptReleaseManifestHash,
} from '../domain/script-release';

export interface ScriptReleaseMutationIds {
  readonly auditId: string;
  readonly changeItemIds: readonly string[];
  readonly eventId: string;
  readonly impactItemIds: readonly string[];
  readonly occurredAt: string;
  readonly scriptReleaseId: string;
}

export interface ScriptReleasePublication {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly changeSet: ScriptReleaseChangeSet;
  readonly deliveryBriefReleaseId: string;
  readonly deliveryBriefReleaseSequence: number;
  readonly dependencies: readonly VersionDependency[];
  readonly dialogueFlowLock: NonNullable<ScriptRelease['dialogueFlowLock']>;
  readonly memberVersionRefs: ScriptRelease['memberVersionRefs'];
  readonly narrativeClassificationVersionId: string;
  readonly narrativeRealizationId: string;
  readonly ontologyReleaseId: string;
  readonly plotPlanVersionId: string;
  readonly realityFrameId: string;
  readonly storyBaselineId: string;
  readonly structuredScriptVersionId: string;
}

interface ReleaseRow {
  readonly approvedAt: string;
  readonly approvedBy: 'user';
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly changeSummary: string;
  readonly compatibilityDeclaration: string;
  readonly createdAt: string;
  readonly createdBy: 'user';
  readonly deliveryBriefReleaseId: string;
  readonly deliveryBriefReleaseSequence: number;
  readonly lifecycle: 'released' | 'revoked' | 'superseded';
  readonly manifestHash: string;
  readonly narrativeClassificationVersionId: string;
  readonly narrativeRealizationId: string;
  readonly ontologyReleaseId: string;
  readonly plotPlanVersionId: string;
  readonly projectId: string;
  readonly realityFrameId: string;
  readonly releaseSequence: number;
  readonly releasedAt: string;
  readonly releasedBy: 'user';
  readonly revocationReason: string | null;
  readonly revokedAt: string | null;
  readonly revokedBy: 'user' | null;
  readonly scriptReleaseId: string;
  readonly storyBaselineId: string;
  readonly structuredScriptVersionId: string;
  readonly supersededAt: string | null;
  readonly supersededByReleaseId: string | null;
}

interface DependencyRow {
  readonly compatibilityPolicyVersion: 'nos.release.compatibility:v1';
  readonly createdAt: string;
  readonly createdFrom: 'release_compilation' | 'user_binding';
  readonly dependencyKind: VersionDependency['dependencyKind'];
  readonly selectorScope: VersionDependency['selector']['scope'];
  readonly upstreamId: string;
  readonly upstreamKind: VersionDependency['upstreamVersionRef']['kind'];
  readonly upstreamVersion: number;
  readonly versionDependencyId: string;
}

interface ChangeSetRow {
  readonly actor: 'user';
  readonly createdAt: string;
  readonly fromScriptReleaseId: string | null;
  readonly reason: string;
  readonly scriptReleaseChangeSetId: string;
  readonly toScriptReleaseId: string;
}

interface AssessmentRow {
  readonly assessedAt: string;
  readonly assessedBy: 'user';
  readonly candidateDeliveryBriefReleaseId: string;
  readonly freshness: ScriptReleaseImpactAssessment['freshness'];
  readonly impactAssessmentId: string;
  readonly lockedDeliveryBriefReleaseId: string;
  readonly overallResult: ScriptReleaseImpactAssessment['overallResult'];
  readonly projectId: string;
  readonly ruleVersion: 'nos.release.compatibility:v1';
  readonly scriptReleaseId: string;
}

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: 'assess' | 'publish' | 'revoke';
  readonly resultId: string;
}

export class SqliteScriptReleaseRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteScriptReleaseRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    if (
      database
        .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
        .get('0021_project_continuous_dialogue') === undefined
    ) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Script Release storage is unavailable.');
    }
    return new SqliteScriptReleaseRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public replay(
    operation: ReceiptRow['operation'],
    idempotencyKey: string,
    payload: unknown,
  ): string | undefined {
    const receipt = this.#findReceipt(idempotencyKey);
    if (receipt === undefined) return undefined;
    const fingerprint = scriptReleaseIntentFingerprint(operation, payload);
    if (receipt.operation !== operation || receipt.intentFingerprint !== fingerprint) {
      throw new NarrativeError(
        'CONFLICT',
        'Idempotency key was used for a different Script Release intent.',
      );
    }
    return receipt.resultId;
  }

  public getCurrentRelease(): Promise<ScriptRelease | null> {
    this.#ensureBinding();
    const current = this.#currentReleaseId();
    return Promise.resolve(current === null ? null : this.#readRelease(current));
  }

  public publish(
    input: NarrativePublishScriptReleaseRequest['payload'],
    publication: ScriptReleasePublication,
    ids: ScriptReleaseMutationIds,
  ): Promise<ScriptRelease> {
    this.#assertProject(input.projectId);
    const fingerprint = scriptReleaseIntentFingerprint('publish', input);
    try {
      const result = this.#database.transaction(() => {
        const replay = this.replay('publish', input.idempotencyKey, input);
        if (replay !== undefined) return this.#readRelease(replay);
        this.#ensureBinding();
        const narrativeProjectId = this.#narrativeProjectId();
        const current = this.#currentReleaseId();
        if (current !== input.expectedCurrentScriptReleaseId) {
          throw new NarrativeError('CONFLICT', 'Script Release changed concurrently.');
        }
        const releaseSequence = this.#nextSequence();
        const manifestHash = scriptReleaseManifestHash({
          ...publication,
          changeSet: {
            ...publication.changeSet,
            changeItems: publication.changeSet.changeItems,
          },
          changeSummary: input.changeSummary,
          compatibilityDeclaration: input.compatibilityDeclaration,
          createdAt: ids.occurredAt,
          ownerModule: 'narrative',
          policyDecisionSnapshotRefs: [],
          projectId: this.#projectId,
          provenance: 'user-approved',
          releaseSequence,
          schemaVersion: 2,
          scriptReleaseId: ids.scriptReleaseId,
          upstreamReleaseRefs: [
            {
              releaseId: publication.deliveryBriefReleaseId,
              releaseKind: 'delivery_brief',
              releaseSequence: publication.deliveryBriefReleaseSequence,
            },
          ],
        });
        this.#database
          .prepare(
            `INSERT INTO narrative_script_releases (
              script_release_id, narrative_project_id, project_id, release_sequence,
              schema_version, lifecycle, delivery_brief_release_id,
              delivery_brief_release_sequence, narrative_classification_version_id,
              ontology_release_id, story_baseline_id, canon_scope_id, branch_id,
              reality_frame_id, plot_plan_version_id, structured_script_version_id,
              narrative_realization_id, manifest_hash, change_summary,
              compatibility_declaration, provenance, created_by, approved_by,
              released_by, created_at, approved_at, released_at, superseded_at,
              superseded_by_release_id, revoked_at, revoked_by, revocation_reason
            ) VALUES (
              ?, ?, ?, ?, 1, 'released', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              'user-approved', 'user', 'user', 'user', ?, ?, ?, NULL, NULL, NULL, NULL, NULL
            )`,
          )
          .run(
            ids.scriptReleaseId,
            narrativeProjectId,
            this.#projectId,
            releaseSequence,
            publication.deliveryBriefReleaseId,
            publication.deliveryBriefReleaseSequence,
            publication.narrativeClassificationVersionId,
            publication.ontologyReleaseId,
            publication.storyBaselineId,
            publication.canonScopeId,
            publication.branchId,
            publication.realityFrameId,
            publication.plotPlanVersionId,
            publication.structuredScriptVersionId,
            publication.narrativeRealizationId,
            manifestHash,
            input.changeSummary,
            input.compatibilityDeclaration,
            ids.occurredAt,
            ids.occurredAt,
            ids.occurredAt,
          );
        this.#insertMembers(ids.scriptReleaseId, publication.memberVersionRefs);
        this.#insertDialogueFlowLock(ids.scriptReleaseId, publication.dialogueFlowLock);
        this.#insertDependencies(ids.scriptReleaseId, publication.dependencies);
        this.#insertChangeSet(publication.changeSet, ids.changeItemIds);
        if (current !== null) {
          const superseded = this.#database
            .prepare(
              `UPDATE narrative_script_releases
              SET lifecycle = 'superseded', superseded_at = ?, superseded_by_release_id = ?
              WHERE script_release_id = ? AND project_id = ? AND lifecycle = 'released'`,
            )
            .run(ids.occurredAt, ids.scriptReleaseId, current, this.#projectId);
          if (superseded.changes !== 1) {
            throw new NarrativeError('CONFLICT', 'Current Script Release is not releasable.');
          }
        }
        const binding = this.#database
          .prepare(
            `UPDATE narrative_script_release_bindings
            SET current_script_release_id = ?
            WHERE narrative_project_id = ? AND current_script_release_id IS ?`,
          )
          .run(ids.scriptReleaseId, narrativeProjectId, current);
        if (binding.changes !== 1) {
          throw new NarrativeError('CONFLICT', 'Script Release changed concurrently.');
        }
        this.#recordCommand(
          input.idempotencyKey,
          'publish',
          fingerprint,
          ids.scriptReleaseId,
          ids.occurredAt,
        );
        this.#recordEvent(
          ids,
          'ScriptReleased',
          JSON.stringify({ manifestHash, releaseSequence, scriptReleaseId: ids.scriptReleaseId }),
        );
        return this.#readRelease(ids.scriptReleaseId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Script Release publish failed.', false, {
        cause: error,
      });
    }
  }

  public get(
    input: NarrativeGetScriptReleasesRequest['payload'],
  ): Promise<ScriptReleaseCollection> {
    this.#assertProject(input.projectId);
    this.#ensureBinding();
    const currentReleaseId = this.#currentReleaseId();
    const items =
      input.scriptReleaseId === null
        ? (
            this.#database
              .prepare(
                `SELECT script_release_id AS releaseId FROM narrative_script_releases
                WHERE project_id = ? ORDER BY release_sequence DESC LIMIT 100`,
              )
              .all(this.#projectId) as readonly { readonly releaseId: string }[]
          ).map((row) => this.#readRelease(row.releaseId))
        : [this.#readRelease(input.scriptReleaseId)];
    const impactAssessments = (
      this.#database
        .prepare(
          `SELECT impact_assessment_id AS impactAssessmentId
          FROM narrative_script_release_impact_assessments
          WHERE project_id = ? ORDER BY assessed_at DESC, impact_assessment_id ASC LIMIT 100`,
        )
        .all(this.#projectId) as readonly { readonly impactAssessmentId: string }[]
    ).map((row) => this.#readAssessment(row.impactAssessmentId));
    return Promise.resolve(
      scriptReleaseCollectionSchema.parse({
        currentReleaseId,
        impactAssessments,
        items,
        projectId: this.#projectId,
        state: items.length === 0 ? 'empty' : 'ready',
      }),
    );
  }

  public getRelease(releaseId: string): Promise<ScriptRelease> {
    return Promise.resolve(this.#readRelease(releaseId));
  }

  public getAssessment(assessmentId: string): Promise<ScriptReleaseImpactAssessment> {
    return Promise.resolve(this.#readAssessment(assessmentId));
  }

  public revoke(
    input: NarrativeRevokeScriptReleaseRequest['payload'],
    ids: Omit<ScriptReleaseMutationIds, 'scriptReleaseId'>,
  ): Promise<ScriptRelease> {
    this.#assertProject(input.projectId);
    const fingerprint = scriptReleaseIntentFingerprint('revoke', input);
    try {
      const result = this.#database.transaction(() => {
        const replay = this.replay('revoke', input.idempotencyKey, input);
        if (replay !== undefined) return this.#readRelease(replay);
        this.#ensureBinding();
        const current = this.#currentReleaseId();
        if (current !== input.scriptReleaseId) {
          throw new NarrativeError(
            'CONFLICT',
            'Only the current released Script Release can be revoked.',
          );
        }
        const revoked = this.#database
          .prepare(
            `UPDATE narrative_script_releases
            SET lifecycle = 'revoked', revoked_at = ?, revoked_by = 'user', revocation_reason = ?
            WHERE script_release_id = ? AND project_id = ? AND lifecycle = 'released'`,
          )
          .run(ids.occurredAt, input.reason, input.scriptReleaseId, this.#projectId);
        if (revoked.changes !== 1) {
          throw new NarrativeError('CONFLICT', 'Script Release cannot be revoked.');
        }
        this.#database
          .prepare(
            `UPDATE narrative_script_release_bindings SET current_script_release_id = NULL
            WHERE narrative_project_id = ? AND current_script_release_id = ?`,
          )
          .run(this.#narrativeProjectId(), input.scriptReleaseId);
        this.#recordCommand(
          input.idempotencyKey,
          'revoke',
          fingerprint,
          input.scriptReleaseId,
          ids.occurredAt,
        );
        this.#recordEvent(
          { ...ids, scriptReleaseId: input.scriptReleaseId },
          'ScriptReleaseRevoked',
          JSON.stringify({ scriptReleaseId: input.scriptReleaseId }),
        );
        return this.#readRelease(input.scriptReleaseId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Script Release revoke failed.', false, {
        cause: error,
      });
    }
  }

  public saveAssessment(
    input: NarrativeAssessScriptReleaseImpactRequest['payload'],
    assessment: ScriptReleaseImpactAssessment,
    ids: Omit<ScriptReleaseMutationIds, 'scriptReleaseId'>,
  ): Promise<ScriptReleaseImpactAssessment> {
    this.#assertProject(input.projectId);
    const fingerprint = scriptReleaseIntentFingerprint('assess', input);
    try {
      const result = this.#database.transaction(() => {
        const replay = this.replay('assess', input.idempotencyKey, input);
        if (replay !== undefined) return this.#readAssessment(replay);
        this.#readRelease(input.scriptReleaseId);
        this.#database
          .prepare(
            `INSERT INTO narrative_script_release_impact_assessments (
              impact_assessment_id, script_release_id, project_id,
              locked_delivery_brief_release_id, candidate_delivery_brief_release_id,
              overall_result, freshness, rule_version, assessed_by, assessed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'nos.release.compatibility:v1', 'user', ?)`,
          )
          .run(
            assessment.impactAssessmentId,
            assessment.scriptReleaseId,
            this.#projectId,
            assessment.lockedDeliveryBriefReleaseId,
            assessment.candidateDeliveryBriefReleaseId,
            assessment.overallResult,
            assessment.freshness,
            assessment.assessedAt,
          );
        const itemInsert = this.#database.prepare(
          `INSERT INTO narrative_script_release_impact_items (
            impact_item_id, impact_assessment_id, dependency_kind,
            field_path, result, reason
          ) VALUES (?, ?, ?, ?, ?, ?)`,
        );
        assessment.items.forEach((item, index) =>
          itemInsert.run(
            requireInternalId(ids.impactItemIds, index, 'Impact item'),
            assessment.impactAssessmentId,
            item.dependencyKind,
            item.fieldPath,
            item.result,
            item.reason,
          ),
        );
        const evidenceInsert = this.#database.prepare(
          `INSERT INTO narrative_script_release_impact_evidence (
            impact_assessment_id, version_dependency_id
          ) VALUES (?, ?)`,
        );
        assessment.evidenceDependencyIds.forEach((dependencyId) =>
          evidenceInsert.run(assessment.impactAssessmentId, dependencyId),
        );
        this.#recordCommand(
          input.idempotencyKey,
          'assess',
          fingerprint,
          assessment.impactAssessmentId,
          ids.occurredAt,
        );
        this.#recordEvent(
          { ...ids, scriptReleaseId: assessment.scriptReleaseId },
          'ScriptReleaseImpactAssessed',
          JSON.stringify({
            freshness: assessment.freshness,
            impactAssessmentId: assessment.impactAssessmentId,
            overallResult: assessment.overallResult,
            scriptReleaseId: assessment.scriptReleaseId,
          }),
        );
        return this.#readAssessment(assessment.impactAssessmentId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Script Release assessment failed.', false, {
        cause: error,
      });
    }
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId) {
      throw new NarrativeError('VALIDATION_ERROR', 'Project scope does not match.');
    }
  }

  #narrativeProjectId(): string {
    const row = this.#database
      .prepare(
        'SELECT narrative_project_id AS narrativeProjectId FROM narrative_projects WHERE project_id = ?',
      )
      .get(this.#projectId) as { readonly narrativeProjectId: string } | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Narrative was not initialized.');
    return row.narrativeProjectId;
  }

  #ensureBinding(): void {
    this.#database
      .prepare(
        `INSERT OR IGNORE INTO narrative_script_release_bindings (
          narrative_project_id, current_script_release_id
        ) VALUES (?, NULL)`,
      )
      .run(this.#narrativeProjectId());
  }

  #currentReleaseId(): string | null {
    const row = this.#database
      .prepare(
        `SELECT binding.current_script_release_id AS releaseId
        FROM narrative_script_release_bindings binding
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = binding.narrative_project_id
        WHERE narrative.project_id = ?`,
      )
      .get(this.#projectId) as { readonly releaseId: string | null } | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Script Release binding was not found.');
    return row.releaseId;
  }

  #nextSequence(): number {
    const row = this.#database
      .prepare(
        `SELECT coalesce(max(release_sequence), 0) + 1 AS nextSequence
        FROM narrative_script_releases WHERE project_id = ?`,
      )
      .get(this.#projectId) as { readonly nextSequence: number };
    return row.nextSequence;
  }

  #readRelease(releaseId: string): ScriptRelease {
    const row = this.#database
      .prepare(
        `SELECT script_release_id AS scriptReleaseId, project_id AS projectId,
          release_sequence AS releaseSequence, lifecycle,
          delivery_brief_release_id AS deliveryBriefReleaseId,
          delivery_brief_release_sequence AS deliveryBriefReleaseSequence,
          narrative_classification_version_id AS narrativeClassificationVersionId,
          ontology_release_id AS ontologyReleaseId, story_baseline_id AS storyBaselineId,
          canon_scope_id AS canonScopeId, branch_id AS branchId,
          reality_frame_id AS realityFrameId, plot_plan_version_id AS plotPlanVersionId,
          structured_script_version_id AS structuredScriptVersionId,
          narrative_realization_id AS narrativeRealizationId,
          manifest_hash AS manifestHash, change_summary AS changeSummary,
          compatibility_declaration AS compatibilityDeclaration,
          created_by AS createdBy, approved_by AS approvedBy, released_by AS releasedBy,
          created_at AS createdAt, approved_at AS approvedAt, released_at AS releasedAt,
          superseded_at AS supersededAt,
          superseded_by_release_id AS supersededByReleaseId,
          revoked_at AS revokedAt, revoked_by AS revokedBy,
          revocation_reason AS revocationReason
        FROM narrative_script_releases WHERE script_release_id = ? AND project_id = ?`,
      )
      .get(releaseId, this.#projectId) as ReleaseRow | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Script Release was not found.');
    const { deliveryBriefReleaseSequence, ...releaseRow } = row;
    const dialogueFlowLock = this.#readDialogueFlowLock(releaseId);
    return scriptReleaseSchema.parse({
      ...releaseRow,
      dependencies: this.#readDependencies(releaseId),
      dialogueFlowLock,
      memberVersionRefs: this.#database
        .prepare(
          `SELECT member_kind AS memberKind, member_id AS memberId,
              member_version AS version
            FROM narrative_script_release_members WHERE script_release_id = ?
            ORDER BY member_kind ASC, member_id ASC`,
        )
        .all(releaseId) as ScriptRelease['memberVersionRefs'],
      ownerModule: 'narrative',
      policyDecisionSnapshotRefs: [],
      provenance: 'user-approved',
      schemaVersion: dialogueFlowLock === null ? 1 : 2,
      scriptReleaseChangeSet: this.#readChangeSet(releaseId),
      upstreamReleaseRefs: [
        {
          releaseId: row.deliveryBriefReleaseId,
          releaseKind: 'delivery_brief',
          releaseSequence: deliveryBriefReleaseSequence,
        },
      ],
    });
  }

  #readDependencies(releaseId: string): readonly VersionDependency[] {
    const rows = this.#database
      .prepare(
        `SELECT version_dependency_id AS versionDependencyId,
          upstream_kind AS upstreamKind, upstream_id AS upstreamId,
          upstream_version AS upstreamVersion, dependency_kind AS dependencyKind,
          selector_scope AS selectorScope,
          compatibility_policy_version AS compatibilityPolicyVersion,
          created_from AS createdFrom, created_at AS createdAt
        FROM narrative_script_release_dependencies WHERE script_release_id = ?
        ORDER BY upstream_kind ASC, upstream_id ASC, dependency_kind ASC`,
      )
      .all(releaseId) as readonly DependencyRow[];
    return rows.map((row) => ({
      compatibilityPolicyVersion: row.compatibilityPolicyVersion,
      createdAt: row.createdAt,
      createdFrom: row.createdFrom,
      dependencyKind: row.dependencyKind,
      selector: {
        fieldPaths: this.#strings(
          'narrative_script_release_dependency_fields',
          'field_path',
          'version_dependency_id',
          row.versionDependencyId,
        ),
        memberIds: this.#strings(
          'narrative_script_release_dependency_members',
          'member_id',
          'version_dependency_id',
          row.versionDependencyId,
        ),
        scope: row.selectorScope,
      },
      upstreamVersionRef: {
        id: row.upstreamId,
        kind: row.upstreamKind,
        version: row.upstreamVersion,
      },
      versionDependencyId: row.versionDependencyId,
    }));
  }

  #readChangeSet(releaseId: string): ScriptReleaseChangeSet {
    const row = this.#database
      .prepare(
        `SELECT script_release_change_set_id AS scriptReleaseChangeSetId,
          from_script_release_id AS fromScriptReleaseId,
          to_script_release_id AS toScriptReleaseId, reason, actor,
          created_at AS createdAt
        FROM narrative_script_release_change_sets WHERE to_script_release_id = ?`,
      )
      .get(releaseId) as ChangeSetRow | undefined;
    if (row === undefined)
      throw new NarrativeError('INTERNAL_ERROR', 'Script Release ChangeSet is missing.');
    const legacyItemRows = this.#database
      .prepare(
        `SELECT change_item_id AS changeItemId, member_kind AS memberKind,
          member_id AS memberId, change_type AS changeType
        FROM narrative_script_release_change_items
        WHERE script_release_change_set_id = ? ORDER BY member_kind ASC, member_id ASC`,
      )
      .all(row.scriptReleaseChangeSetId) as readonly {
      readonly changeItemId: string;
      readonly changeType: 'added' | 'modified' | 'removed';
      readonly memberId: string;
      readonly memberKind: 'action' | 'beat' | 'dialogue' | 'scene' | 'script';
    }[];
    const flowItemRows = this.#database
      .prepare(
        `SELECT change_item_id AS changeItemId, member_kind AS memberKind,
          member_id AS memberId, change_type AS changeType
        FROM narrative_script_release_flow_change_items
        WHERE script_release_change_set_id = ? ORDER BY member_kind ASC, member_id ASC`,
      )
      .all(row.scriptReleaseChangeSetId) as readonly {
      readonly changeItemId: string;
      readonly changeType: 'added' | 'modified' | 'removed';
      readonly memberId: string;
      readonly memberKind: 'dialogue_interaction' | 'performance_beat';
    }[];
    const itemRows = [...legacyItemRows, ...flowItemRows].sort((left, right) =>
      `${left.memberKind}:${left.memberId}`.localeCompare(`${right.memberKind}:${right.memberId}`),
    );
    return {
      ...row,
      changeItems: itemRows.map((item) => ({
        changeType: item.changeType,
        dependencyKinds: this.#strings(
          isFlowChangeKind(item.memberKind)
            ? 'narrative_script_release_flow_change_item_kinds'
            : 'narrative_script_release_change_item_kinds',
          'dependency_kind',
          'change_item_id',
          item.changeItemId,
        ) as ScriptReleaseChangeSet['changeItems'][number]['dependencyKinds'],
        fieldPaths: this.#strings(
          isFlowChangeKind(item.memberKind)
            ? 'narrative_script_release_flow_change_item_fields'
            : 'narrative_script_release_change_item_fields',
          'field_path',
          'change_item_id',
          item.changeItemId,
        ),
        memberId: item.memberId,
        memberKind: item.memberKind,
      })),
    };
  }

  #readAssessment(assessmentId: string): ScriptReleaseImpactAssessment {
    const row = this.#database
      .prepare(
        `SELECT impact_assessment_id AS impactAssessmentId,
          script_release_id AS scriptReleaseId, project_id AS projectId,
          locked_delivery_brief_release_id AS lockedDeliveryBriefReleaseId,
          candidate_delivery_brief_release_id AS candidateDeliveryBriefReleaseId,
          overall_result AS overallResult, freshness, rule_version AS ruleVersion,
          assessed_by AS assessedBy, assessed_at AS assessedAt
        FROM narrative_script_release_impact_assessments
        WHERE impact_assessment_id = ? AND project_id = ?`,
      )
      .get(assessmentId, this.#projectId) as AssessmentRow | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Impact Assessment was not found.');
    const items = this.#database
      .prepare(
        `SELECT dependency_kind AS dependencyKind, field_path AS fieldPath,
          result, reason FROM narrative_script_release_impact_items
        WHERE impact_assessment_id = ? ORDER BY field_path ASC, impact_item_id ASC`,
      )
      .all(assessmentId);
    return scriptReleaseImpactAssessmentSchema.parse({
      ...row,
      evidenceDependencyIds: this.#strings(
        'narrative_script_release_impact_evidence',
        'version_dependency_id',
        'impact_assessment_id',
        assessmentId,
      ),
      items,
    });
  }

  #insertMembers(releaseId: string, members: ScriptRelease['memberVersionRefs']): void {
    const insert = this.#database.prepare(
      `INSERT INTO narrative_script_release_members (
        script_release_id, member_kind, member_id, member_version
      ) VALUES (?, ?, ?, ?)`,
    );
    members.forEach((member) =>
      insert.run(releaseId, member.memberKind, member.memberId, member.version),
    );
  }

  #insertDialogueFlowLock(
    releaseId: string,
    lock: NonNullable<ScriptRelease['dialogueFlowLock']>,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_script_release_dialogue_flow_locks (
          script_release_id, structured_script_version_id, rule_version, content_hash
        ) VALUES (?, ?, ?, ?)`,
      )
      .run(releaseId, lock.structuredScriptVersionId, lock.ruleVersion, lock.contentHash);
    const insert = this.#database.prepare(
      `INSERT INTO narrative_script_release_flow_members (
        script_release_id, member_kind, member_id, member_version
      ) VALUES (?, ?, ?, ?)`,
    );
    lock.memberVersionRefs.forEach((member) =>
      insert.run(releaseId, member.memberKind, member.memberId, member.version),
    );
  }

  #readDialogueFlowLock(
    releaseId: string,
  ): NonNullable<ScriptRelease['dialogueFlowLock']> | null {
    const row = this.#database
      .prepare(
        `SELECT structured_script_version_id AS structuredScriptVersionId,
          rule_version AS ruleVersion, content_hash AS contentHash
        FROM narrative_script_release_dialogue_flow_locks WHERE script_release_id = ?`,
      )
      .get(releaseId) as
      | {
          readonly contentHash: string;
          readonly ruleVersion: 'nos.dialogue-flow:v1';
          readonly structuredScriptVersionId: string;
        }
      | undefined;
    if (row === undefined) return null;
    return {
      ...row,
      memberVersionRefs: this.#database
        .prepare(
          `SELECT member_kind AS memberKind, member_id AS memberId,
            member_version AS version
          FROM narrative_script_release_flow_members WHERE script_release_id = ?
          ORDER BY member_kind ASC, member_id ASC`,
        )
        .all(releaseId) as NonNullable<
        ScriptRelease['dialogueFlowLock']
      >['memberVersionRefs'],
    };
  }

  #insertDependencies(releaseId: string, dependencies: readonly VersionDependency[]): void {
    const insert = this.#database.prepare(
      `INSERT INTO narrative_script_release_dependencies (
        version_dependency_id, script_release_id, upstream_kind, upstream_id,
        upstream_version, dependency_kind, selector_scope,
        compatibility_policy_version, created_from, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const fieldInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_dependency_fields (
        version_dependency_id, field_path
      ) VALUES (?, ?)`,
    );
    const memberInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_dependency_members (
        version_dependency_id, member_id
      ) VALUES (?, ?)`,
    );
    dependencies.forEach((dependency) => {
      insert.run(
        dependency.versionDependencyId,
        releaseId,
        dependency.upstreamVersionRef.kind,
        dependency.upstreamVersionRef.id,
        dependency.upstreamVersionRef.version,
        dependency.dependencyKind,
        dependency.selector.scope,
        dependency.compatibilityPolicyVersion,
        dependency.createdFrom,
        dependency.createdAt,
      );
      dependency.selector.fieldPaths.forEach((field) =>
        fieldInsert.run(dependency.versionDependencyId, field),
      );
      dependency.selector.memberIds.forEach((memberId) =>
        memberInsert.run(dependency.versionDependencyId, memberId),
      );
    });
  }

  #insertChangeSet(changeSet: ScriptReleaseChangeSet, changeItemIds: readonly string[]): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_script_release_change_sets (
          script_release_change_set_id, from_script_release_id, to_script_release_id,
          reason, actor, created_at
        ) VALUES (?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        changeSet.scriptReleaseChangeSetId,
        changeSet.fromScriptReleaseId,
        changeSet.toScriptReleaseId,
        changeSet.reason,
        changeSet.createdAt,
      );
    const itemInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_change_items (
        change_item_id, script_release_change_set_id, member_kind, member_id, change_type
      ) VALUES (?, ?, ?, ?, ?)`,
    );
    const fieldInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_change_item_fields (change_item_id, field_path)
      VALUES (?, ?)`,
    );
    const kindInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_change_item_kinds (change_item_id, dependency_kind)
      VALUES (?, ?)`,
    );
    const flowItemInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_flow_change_items (
        change_item_id, script_release_change_set_id, member_kind, member_id, change_type
      ) VALUES (?, ?, ?, ?, ?)`,
    );
    const flowFieldInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_flow_change_item_fields (change_item_id, field_path)
      VALUES (?, ?)`,
    );
    const flowKindInsert = this.#database.prepare(
      `INSERT INTO narrative_script_release_flow_change_item_kinds (
        change_item_id, dependency_kind
      ) VALUES (?, ?)`,
    );
    changeSet.changeItems.forEach((item, index) => {
      const itemId = requireInternalId(changeItemIds, index, 'Change item');
      const flow = isFlowChangeKind(item.memberKind);
      (flow ? flowItemInsert : itemInsert).run(
        itemId,
        changeSet.scriptReleaseChangeSetId,
        item.memberKind,
        item.memberId,
        item.changeType,
      );
      item.fieldPaths.forEach((field) =>
        (flow ? flowFieldInsert : fieldInsert).run(itemId, field),
      );
      item.dependencyKinds.forEach((kind) =>
        (flow ? flowKindInsert : kindInsert).run(itemId, kind),
      );
    });
  }

  #strings(table: string, column: string, ownerColumn: string, ownerId: string): string[] {
    return (
      this.#database
        .prepare(
          `SELECT ${column} AS value FROM ${table} WHERE ${ownerColumn} = ? ORDER BY ${column}`,
        )
        .all(ownerId) as readonly { readonly value: string }[]
    ).map((row) => row.value);
  }

  #findReceipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint, result_id AS resultId
        FROM narrative_script_release_commands WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as ReceiptRow | undefined;
  }

  #recordCommand(
    idempotencyKey: string,
    operation: ReceiptRow['operation'],
    fingerprint: string,
    resultId: string,
    occurredAt: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_script_release_commands (
          idempotency_key, operation, intent_fingerprint, result_id, project_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, operation, fingerprint, resultId, this.#projectId, occurredAt);
  }

  #recordEvent(
    ids: ScriptReleaseMutationIds,
    eventType: 'ScriptReleased' | 'ScriptReleaseImpactAssessed' | 'ScriptReleaseRevoked',
    payloadJson: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_script_release_audit_log (
          audit_id, project_id, script_release_id, event_type, payload_json, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ids.auditId,
        this.#projectId,
        ids.scriptReleaseId,
        eventType,
        payloadJson,
        ids.occurredAt,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_script_release_outbox (
          event_id, project_id, script_release_id, event_type,
          payload_json, occurred_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.#projectId,
        ids.scriptReleaseId,
        eventType,
        payloadJson,
        ids.occurredAt,
      );
  }
}

function requireInternalId(ids: readonly string[], index: number, label: string): string {
  const id = ids[index];
  if (id === undefined) {
    throw new NarrativeError('INTERNAL_ERROR', `${label} identifier is missing.`);
  }
  return id;
}

function isFlowChangeKind(
  kind: ScriptReleaseChangeSet['changeItems'][number]['memberKind'],
): kind is 'dialogue_interaction' | 'performance_beat' {
  return kind === 'dialogue_interaction' || kind === 'performance_beat';
}
