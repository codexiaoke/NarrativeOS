import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  scriptHandoffVersionSchema,
  storyFinalizationWorkspaceSchema,
  storyValidationFindingSchema,
  storyValidationReportVersionSchema,
  type NarrativeCreateScriptHandoffRequest,
  type NarrativeRunStoryValidationRequest,
  type ScriptHandoffVersion,
  type StoryFinalizationWorkspace,
  type StoryValidationFinding,
  type StoryValidationReportVersion,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { z } from 'zod';

import type { ProjectScope } from '../application/ports';
import { NarrativeError, narrativeIntentFingerprint } from '../domain/narrative';
import { withStoryValidationRemediation } from './story-validation-remediation';

const storedStoryValidationFindingSchema = z.union([
  storyValidationFindingSchema,
  storyValidationFindingSchema.omit({ remediation: true }),
]);

interface CurrentCoordinates {
  readonly ontologyReleaseId: string;
  readonly plotPlanVersionId: string;
  readonly storyBaselineId: string;
  readonly targetCanonScopeId: string;
}

interface FinalizationRow {
  readonly currentScriptHandoffVersionId: string | null;
  readonly currentValidationReportVersionId: string | null;
}

interface ReceiptRow {
  readonly intentHash: string;
  readonly operation: 'create_handoff' | 'run_validation';
  readonly resultVersionId: string;
}

export interface FinalizationMutationIds {
  readonly auditId: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly stableId: string;
  readonly versionId: string;
}

export class SqliteStoryFinalizationRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteStoryFinalizationRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0029_project_story_finalization');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Story finalization storage is unavailable.');
    }
    return new SqliteStoryFinalizationRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public getWorkspace(): StoryFinalizationWorkspace {
    const coordinates = this.#coordinates(false);
    const finalization = this.#finalization();
    const currentReport =
      finalization?.currentValidationReportVersionId === null || finalization === undefined
        ? null
        : this.#readReport(finalization.currentValidationReportVersionId);
    const currentHandoff =
      finalization?.currentScriptHandoffVersionId === null || finalization === undefined
        ? null
        : this.#readHandoff(finalization.currentScriptHandoffVersionId);
    return storyFinalizationWorkspaceSchema.parse({
      currentHandoff,
      currentReport,
      handoffIsCurrent:
        coordinates !== null &&
        currentHandoff !== null &&
        matchesCoordinates(currentHandoff, coordinates) &&
        currentReport?.validationReportVersionId === currentHandoff.validationReportVersionId &&
        currentReport.status === 'passing',
      projectId: this.projectId,
      reportIsCurrent:
        coordinates !== null &&
        currentReport !== null &&
        matchesCoordinates(currentReport, coordinates),
    });
  }

  public publishReport(
    input: NarrativeRunStoryValidationRequest['payload'],
    findings: readonly StoryValidationFinding[],
    ids: FinalizationMutationIds,
  ): StoryValidationReportVersion {
    return this.database.transaction(() => {
      const intentHash = intentHashFor(input);
      const replay = this.#receipt(input.idempotencyKey);
      if (replay !== undefined) {
        this.#assertReplay(replay, 'run_validation', intentHash);
        return this.#readReport(replay.resultVersionId);
      }
      const coordinates = this.#coordinates(true);
      assertExpectedCoordinates(input, coordinates);
      const finalization = this.#finalization();
      if (
        (finalization?.currentValidationReportVersionId ?? null) !==
        input.expectedCurrentValidationReportVersionId
      ) {
        throw new NarrativeError('CONFLICT', 'Validation report changed. Refresh and retry.');
      }
      const previous =
        finalization?.currentValidationReportVersionId === null || finalization === undefined
          ? null
          : this.#readReport(finalization.currentValidationReportVersionId);
      const version = (previous?.version ?? 0) + 1;
      const validationReportId = previous?.validationReportId ?? ids.stableId;
      const status = findings.some(({ severity }) => severity === 'hard') ? 'blocked' : 'passing';
      const contentHash = hashContent({ coordinates, findings, status });
      this.database
        .prepare(
          `INSERT INTO narrative_story_validation_report_versions (
            validation_report_version_id, validation_report_id, project_id, version,
            target_canon_scope_id, ontology_release_id, story_baseline_id,
            plot_plan_version_id, status, findings_json, reason, content_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ids.versionId,
          validationReportId,
          this.projectId,
          version,
          coordinates.targetCanonScopeId,
          coordinates.ontologyReleaseId,
          coordinates.storyBaselineId,
          coordinates.plotPlanVersionId,
          status,
          JSON.stringify(findings),
          input.reason,
          contentHash,
          ids.occurredAt,
        );
      this.#upsertFinalization(
        'current_validation_report_version_id',
        ids.versionId,
        ids.occurredAt,
      );
      this.#recordCommand(
        input.idempotencyKey,
        'run_validation',
        intentHash,
        ids.versionId,
        ids.occurredAt,
      );
      this.#recordEvent(ids, 'StoryValidationReportPublished', {
        status,
        validationReportVersionId: ids.versionId,
      });
      return this.#readReport(ids.versionId);
    })();
  }

  public createHandoff(
    input: NarrativeCreateScriptHandoffRequest['payload'],
    ids: FinalizationMutationIds,
  ): ScriptHandoffVersion {
    return this.database.transaction(() => {
      const intentHash = intentHashFor(input);
      const replay = this.#receipt(input.idempotencyKey);
      if (replay !== undefined) {
        this.#assertReplay(replay, 'create_handoff', intentHash);
        return this.#readHandoff(replay.resultVersionId);
      }
      const coordinates = this.#coordinates(true);
      assertExpectedCoordinates(input, coordinates);
      const finalization = this.#finalization();
      if (
        (finalization?.currentScriptHandoffVersionId ?? null) !==
        input.expectedCurrentScriptHandoffVersionId
      ) {
        throw new NarrativeError('CONFLICT', 'Script handoff changed. Refresh and retry.');
      }
      if (finalization?.currentValidationReportVersionId !== input.validationReportVersionId) {
        throw new NarrativeError('CONFLICT', 'Validation report is no longer current.');
      }
      const report = this.#readReport(input.validationReportVersionId);
      if (report.status !== 'passing' || !matchesCoordinates(report, coordinates)) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Script handoff requires a passing report for the current story inputs.',
        );
      }
      const previous =
        finalization.currentScriptHandoffVersionId === null
          ? null
          : this.#readHandoff(finalization.currentScriptHandoffVersionId);
      const version = (previous?.version ?? 0) + 1;
      const scriptHandoffId = previous?.scriptHandoffId ?? ids.stableId;
      const contentHash = hashContent({
        coordinates,
        validationReportVersionId: input.validationReportVersionId,
      });
      this.database
        .prepare(
          `INSERT INTO narrative_script_handoff_versions (
            script_handoff_version_id, script_handoff_id, project_id, version,
            validation_report_version_id, target_canon_scope_id, ontology_release_id,
            story_baseline_id, plot_plan_version_id, status, reason, content_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?, ?)`,
        )
        .run(
          ids.versionId,
          scriptHandoffId,
          this.projectId,
          version,
          input.validationReportVersionId,
          coordinates.targetCanonScopeId,
          coordinates.ontologyReleaseId,
          coordinates.storyBaselineId,
          coordinates.plotPlanVersionId,
          input.reason,
          contentHash,
          ids.occurredAt,
        );
      this.#upsertFinalization('current_script_handoff_version_id', ids.versionId, ids.occurredAt);
      this.#recordCommand(
        input.idempotencyKey,
        'create_handoff',
        intentHash,
        ids.versionId,
        ids.occurredAt,
      );
      this.#recordEvent(ids, 'ScriptHandoffCreated', {
        scriptHandoffVersionId: ids.versionId,
        validationReportVersionId: input.validationReportVersionId,
      });
      return this.#readHandoff(ids.versionId);
    })();
  }

  #coordinates(required: true): CurrentCoordinates;
  #coordinates(required: false): CurrentCoordinates | null;
  #coordinates(required: boolean): CurrentCoordinates | null {
    const row = this.database
      .prepare(
        `SELECT n.target_canon_scope_id AS targetCanonScopeId,
          graph.ontology_release_id AS ontologyReleaseId,
          n.current_story_baseline_id AS storyBaselineId,
          plan.current_plot_plan_version_id AS plotPlanVersionId
        FROM narrative_projects n
        JOIN story_graph_baselines graph
          ON graph.story_baseline_id = n.current_story_baseline_id
        LEFT JOIN narrative_plot_plans plan ON plan.narrative_project_id = n.narrative_project_id
        WHERE n.project_id = ?`,
      )
      .get(this.projectId) as CurrentCoordinates | undefined;
    if (row === undefined || row.plotPlanVersionId === null) {
      if (!required) return null;
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Story finalization requires a current Story Baseline and Plot Plan.',
      );
    }
    return row;
  }

  #finalization(): FinalizationRow | undefined {
    return this.database
      .prepare(
        `SELECT current_validation_report_version_id AS currentValidationReportVersionId,
          current_script_handoff_version_id AS currentScriptHandoffVersionId
        FROM narrative_story_finalizations WHERE project_id = ?`,
      )
      .get(this.projectId) as FinalizationRow | undefined;
  }

  #readReport(versionId: string): StoryValidationReportVersion {
    const row = this.database
      .prepare(
        `SELECT validation_report_version_id AS validationReportVersionId,
          validation_report_id AS validationReportId, project_id AS projectId, version,
          target_canon_scope_id AS targetCanonScopeId,
          ontology_release_id AS ontologyReleaseId, story_baseline_id AS storyBaselineId,
          plot_plan_version_id AS plotPlanVersionId, status, findings_json AS findingsJson,
          reason, content_hash AS contentHash, created_at AS createdAt
        FROM narrative_story_validation_report_versions
        WHERE validation_report_version_id = ? AND project_id = ?`,
      )
      .get(versionId, this.projectId) as
      | (Omit<StoryValidationReportVersion, 'findings'> & { readonly findingsJson: string })
      | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Validation report not found.');
    const { findingsJson, ...report } = row;
    const storedFindings = z
      .array(storedStoryValidationFindingSchema)
      .max(2_000)
      .parse(JSON.parse(findingsJson) as unknown);
    return storyValidationReportVersionSchema.parse({
      ...report,
      findings: storedFindings.map((finding) =>
        'remediation' in finding ? finding : withStoryValidationRemediation(finding),
      ),
    });
  }

  #readHandoff(versionId: string): ScriptHandoffVersion {
    const row = this.database
      .prepare(
        `SELECT script_handoff_version_id AS scriptHandoffVersionId,
          script_handoff_id AS scriptHandoffId, project_id AS projectId, version,
          validation_report_version_id AS validationReportVersionId,
          target_canon_scope_id AS targetCanonScopeId,
          ontology_release_id AS ontologyReleaseId, story_baseline_id AS storyBaselineId,
          plot_plan_version_id AS plotPlanVersionId, status, reason,
          content_hash AS contentHash, created_at AS createdAt
        FROM narrative_script_handoff_versions
        WHERE script_handoff_version_id = ? AND project_id = ?`,
      )
      .get(versionId, this.projectId) as ScriptHandoffVersion | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Script handoff not found.');
    return scriptHandoffVersionSchema.parse(row);
  }

  #receipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.database
      .prepare(
        `SELECT operation, intent_hash AS intentHash, result_version_id AS resultVersionId
        FROM narrative_story_finalization_commands
        WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.projectId) as ReceiptRow | undefined;
  }

  #assertReplay(receipt: ReceiptRow, operation: ReceiptRow['operation'], intentHash: string): void {
    if (receipt.operation !== operation || receipt.intentHash !== intentHash) {
      throw new NarrativeError('CONFLICT', 'Story finalization idempotency key was reused.');
    }
  }

  #upsertFinalization(column: string, versionId: string, occurredAt: string): void {
    if (
      !['current_validation_report_version_id', 'current_script_handoff_version_id'].includes(
        column,
      )
    )
      throw new Error('Invalid finalization pointer.');
    this.database
      .prepare(
        `INSERT INTO narrative_story_finalizations (
          project_id, ${column}, created_at, updated_at
        ) VALUES (?, ?, ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET ${column} = excluded.${column},
          updated_at = excluded.updated_at`,
      )
      .run(this.projectId, versionId, occurredAt, occurredAt);
  }

  #recordCommand(
    idempotencyKey: string,
    operation: ReceiptRow['operation'],
    intentHash: string,
    resultVersionId: string,
    createdAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO narrative_story_finalization_commands (
          idempotency_key, project_id, operation, intent_hash, result_version_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.projectId, operation, intentHash, resultVersionId, createdAt);
  }

  #recordEvent(
    ids: FinalizationMutationIds,
    eventType: 'ScriptHandoffCreated' | 'StoryValidationReportPublished',
    payload: Record<string, unknown>,
  ): void {
    const payloadJson = JSON.stringify({ projectId: this.projectId, ...payload });
    this.database
      .prepare(
        `INSERT INTO narrative_story_finalization_audit_log (
          audit_id, project_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.projectId, eventType, ids.occurredAt, payloadJson);
    this.database
      .prepare(
        `INSERT INTO narrative_story_finalization_outbox (
          event_id, project_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, NULL)`,
      )
      .run(ids.eventId, this.projectId, eventType, ids.occurredAt, payloadJson);
  }
}

function matchesCoordinates(
  value: Pick<
    StoryValidationReportVersion,
    'ontologyReleaseId' | 'plotPlanVersionId' | 'storyBaselineId' | 'targetCanonScopeId'
  >,
  coordinates: CurrentCoordinates,
): boolean {
  return (
    value.ontologyReleaseId === coordinates.ontologyReleaseId &&
    value.plotPlanVersionId === coordinates.plotPlanVersionId &&
    value.storyBaselineId === coordinates.storyBaselineId &&
    value.targetCanonScopeId === coordinates.targetCanonScopeId
  );
}

function assertExpectedCoordinates(
  input: { readonly expectedPlotPlanVersionId: string; readonly expectedStoryBaselineId: string },
  coordinates: CurrentCoordinates,
): void {
  if (
    input.expectedPlotPlanVersionId !== coordinates.plotPlanVersionId ||
    input.expectedStoryBaselineId !== coordinates.storyBaselineId
  ) {
    throw new NarrativeError('CONFLICT', 'Story inputs changed. Refresh and retry.');
  }
}

function intentHashFor(input: object): string {
  const intent = { ...input } as Record<string, unknown>;
  delete intent.idempotencyKey;
  return createHash('sha256').update(narrativeIntentFingerprint(intent)).digest('hex');
}

function hashContent(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
