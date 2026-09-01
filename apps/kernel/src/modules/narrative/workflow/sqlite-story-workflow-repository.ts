import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
  storyCoreDocumentSchema,
  storyWorkflowStageCompletionSchema,
  type StoryWorkflowOutputSnapshot,
  type StoryWorkflowStageCompletion,
  type StoryWorkflowStageId,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ProjectScope } from '../application/ports';
import { NarrativeError } from '../domain/narrative';

interface WorkflowRunRow {
  readonly activeStageId: StoryWorkflowStageId;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
  readonly workflowRunId: string;
}

interface CompletionRow {
  readonly completedBy: 'automation' | 'user';
  readonly completedAt: string;
  readonly completionId: string;
  readonly outputFingerprint: string;
  readonly outputMetricsJson: string;
  readonly outputRefsJson: string;
  readonly reason: string;
  readonly stageId: StoryWorkflowStageId;
  readonly workflowVersion: number;
}

export interface StoryWorkflowFacts {
  readonly assertionIds: readonly string[];
  readonly beatCount: number;
  readonly characterEntityVersionIds: readonly string[];
  readonly entityVersionIds: readonly string[];
  readonly episodeCount: number;
  readonly episodesWithScenesCount: number;
  readonly eventVersionIds: readonly string[];
  readonly locationEntityVersionIds: readonly string[];
  readonly profiledCharacterEntityVersionIds: readonly string[];
  readonly relationAssertionIds: readonly string[];
  readonly logline: string | null;
  readonly mode: 'adaptation' | 'original' | null;
  readonly ontologyReleaseId: string | null;
  readonly plotPlanVersionId: string | null;
  readonly plotSceneFingerprint: string | null;
  readonly plotStructureFingerprint: string | null;
  readonly sceneCount: number;
  readonly scenesWithBeatsCount: number;
  readonly scenesWithTreatmentsCount: number;
  readonly storyBaselineId: string | null;
  readonly storyCoreContentHash: string | null;
  readonly storyDesignVersionId: string | null;
  readonly targetCanonScopeId: string | null;
  readonly targetClassificationVersionId: string | null;
  readonly themeDirection: string | null;
  readonly title: string | null;
  readonly worldRuleEntityVersionIds: readonly string[];
  readonly validationReportVersionId: string | null;
  readonly validationReportContentHash: string | null;
  readonly validationReportPassingAndCurrent: boolean;
  readonly worldBuildingAssertionIds: readonly string[];
  readonly scriptHandoffVersionId: string | null;
  readonly scriptHandoffContentHash: string | null;
  readonly scriptHandoffIsCurrent: boolean;
}

export interface StoryWorkflowStoredState {
  readonly completions: ReadonlyMap<StoryWorkflowStageId, StoryWorkflowStageCompletion>;
  readonly facts: StoryWorkflowFacts;
  readonly run: WorkflowRunRow | null;
}

export interface StoryWorkflowMutationIds {
  readonly auditId: string;
  readonly completionId?: string;
  readonly eventId: string;
  readonly occurredAt: string;
  readonly workflowRunId: string;
}

export class SqliteStoryWorkflowRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(scope: ProjectScope): Promise<SqliteStoryWorkflowRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const ready = database
      .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
      .get('0026_project_story_development_workflow');
    if (ready === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Story workflow storage is unavailable.');
    }
    return new SqliteStoryWorkflowRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public read(): StoryWorkflowStoredState {
    return {
      completions: this.#readCompletions(),
      facts: this.#readFacts(),
      run: this.#readRun(),
    };
  }

  public activate(input: {
    readonly expectedVersion: number;
    readonly idempotencyKey: string;
    readonly intentHash: string;
    readonly ids: StoryWorkflowMutationIds;
    readonly stageId: StoryWorkflowStageId;
  }): void {
    this.database
      .transaction(() => {
        if (this.#replay(input.idempotencyKey, input.intentHash)) return;
        const run = this.#assertVersion(input.expectedVersion);
        const version = input.expectedVersion + 1;
        this.#upsertRun(run, input.ids.workflowRunId, input.stageId, version, input.ids.occurredAt);
        this.#recordCommand(
          input.idempotencyKey,
          input.intentHash,
          'activate',
          version,
          input.ids.occurredAt,
        );
        this.#recordEvent(input.ids, 'StoryWorkflowStageActivated', input.stageId, version);
      })
      .immediate();
  }

  public complete(input: {
    readonly completedBy: 'automation' | 'user';
    readonly expectedVersion: number;
    readonly idempotencyKey: string;
    readonly intentHash: string;
    readonly ids: StoryWorkflowMutationIds & { readonly completionId: string };
    readonly output: StoryWorkflowOutputSnapshot;
    readonly reason: string;
    readonly stageId: StoryWorkflowStageId;
  }): void {
    this.database
      .transaction(() => {
        if (this.#replay(input.idempotencyKey, input.intentHash)) return;
        const run = this.#assertVersion(input.expectedVersion);
        const activeStageId = run?.activeStageId ?? 'creative_brief';
        if (activeStageId !== input.stageId) {
          throw new NarrativeError(
            'CONFLICT',
            'Only the active story workflow stage can be completed.',
          );
        }
        const version = input.expectedVersion + 1;
        this.#upsertRun(run, input.ids.workflowRunId, input.stageId, version, input.ids.occurredAt);
        this.database
          .prepare(
            `INSERT INTO narrative_story_workflow_stage_completions (
            completion_id, workflow_run_id, stage_id, workflow_version, completed_by,
            reason, output_fingerprint, output_refs_json, output_metrics_json, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.ids.completionId,
            run?.workflowRunId ?? input.ids.workflowRunId,
            input.stageId,
            version,
            input.completedBy,
            input.reason,
            input.output.fingerprint,
            JSON.stringify(input.output.refs),
            JSON.stringify(input.output.metrics),
            input.ids.occurredAt,
          );
        this.#recordCommand(
          input.idempotencyKey,
          input.intentHash,
          'complete',
          version,
          input.ids.occurredAt,
        );
        this.#recordEvent(input.ids, 'StoryWorkflowStageCompleted', input.stageId, version);
      })
      .immediate();
  }

  public refreshCompletion(input: {
    readonly expectedVersion: number;
    readonly idempotencyKey: string;
    readonly ids: StoryWorkflowMutationIds & { readonly completionId: string };
    readonly intentHash: string;
    readonly output: StoryWorkflowOutputSnapshot;
    readonly reason: string;
    readonly stageId: StoryWorkflowStageId;
  }): void {
    this.database
      .transaction(() => {
        if (this.#replay(input.idempotencyKey, input.intentHash)) return;
        const run = this.#assertVersion(input.expectedVersion);
        if (run === null || !this.#readCompletions().has(input.stageId)) {
          throw new NarrativeError('CONFLICT', 'Story workflow completion is unavailable.');
        }
        const version = input.expectedVersion + 1;
        this.#upsertRun(
          run,
          input.ids.workflowRunId,
          run.activeStageId,
          version,
          input.ids.occurredAt,
        );
        this.database
          .prepare(
            `INSERT INTO narrative_story_workflow_stage_completions (
            completion_id, workflow_run_id, stage_id, workflow_version, completed_by,
            reason, output_fingerprint, output_refs_json, output_metrics_json, completed_at
          ) VALUES (?, ?, ?, ?, 'automation', ?, ?, ?, ?, ?)`,
          )
          .run(
            input.ids.completionId,
            run.workflowRunId,
            input.stageId,
            version,
            input.reason,
            input.output.fingerprint,
            JSON.stringify(input.output.refs),
            JSON.stringify(input.output.metrics),
            input.ids.occurredAt,
          );
        this.#recordCommand(
          input.idempotencyKey,
          input.intentHash,
          'complete',
          version,
          input.ids.occurredAt,
        );
        this.#recordEvent(input.ids, 'StoryWorkflowStageCompleted', input.stageId, version);
      })
      .immediate();
  }

  #readRun(): WorkflowRunRow | null {
    return (
      (this.database
        .prepare(
          `SELECT workflow_run_id AS workflowRunId, active_stage_id AS activeStageId,
            version, created_at AS createdAt, updated_at AS updatedAt
          FROM narrative_story_workflow_runs WHERE project_id = ?`,
        )
        .get(this.projectId) as WorkflowRunRow | undefined) ?? null
    );
  }

  #readCompletions(): ReadonlyMap<StoryWorkflowStageId, StoryWorkflowStageCompletion> {
    const rows = this.database
      .prepare(
        `SELECT completion_id AS completionId, stage_id AS stageId,
          completed_by AS completedBy,
          workflow_version AS workflowVersion, reason,
          output_fingerprint AS outputFingerprint, output_refs_json AS outputRefsJson,
          output_metrics_json AS outputMetricsJson, completed_at AS completedAt
        FROM narrative_story_workflow_stage_completions completion
        WHERE workflow_run_id = (
          SELECT workflow_run_id FROM narrative_story_workflow_runs WHERE project_id = ?
        ) AND completion.workflow_version > COALESCE((
          SELECT MAX(CAST(json_extract(activation.payload_json, '$.workflowVersion') AS INTEGER))
          FROM narrative_story_workflow_audit_log activation
          WHERE activation.project_id = ?
            AND activation.workflow_run_id = completion.workflow_run_id
            AND activation.event_type = 'StoryWorkflowStageActivated'
            AND json_extract(activation.payload_json, '$.stageId') = completion.stage_id
        ), 0) AND workflow_version = (
          SELECT MAX(latest.workflow_version)
          FROM narrative_story_workflow_stage_completions latest
          WHERE latest.workflow_run_id = completion.workflow_run_id
            AND latest.stage_id = completion.stage_id
        )`,
      )
      .all(this.projectId, this.projectId) as readonly CompletionRow[];
    return new Map(
      rows.map((row) => [
        row.stageId,
        storyWorkflowStageCompletionSchema.parse({
          completedAt: row.completedAt,
          completedBy: row.completedBy,
          completionId: row.completionId,
          output: {
            fingerprint: row.outputFingerprint,
            metrics: JSON.parse(row.outputMetricsJson) as unknown,
            refs: JSON.parse(row.outputRefsJson) as unknown,
          },
          reason: row.reason,
          stageId: row.stageId,
          workflowVersion: row.workflowVersion,
        }),
      ]),
    );
  }

  #readFacts(): StoryWorkflowFacts {
    const narrative = this.database
      .prepare(
        `SELECT n.mode, n.target_canon_scope_id AS targetCanonScopeId,
          n.current_story_design_version_id AS storyDesignVersionId,
          n.current_story_baseline_id AS storyBaselineId,
          g.ontology_release_id AS ontologyReleaseId,
          d.title, d.logline, d.theme_direction AS themeDirection,
          d.story_core_json AS storyCoreJson,
          classification.current_classification_version_id AS targetClassificationVersionId
        FROM narrative_projects n
        JOIN story_design_versions d
          ON d.story_design_version_id = n.current_story_design_version_id
        JOIN story_graph_baselines g ON g.story_baseline_id = n.current_story_baseline_id
        LEFT JOIN narrative_classification_bindings classification
          ON classification.canon_scope_id = n.target_canon_scope_id
        WHERE n.project_id = ?`,
      )
      .get(this.projectId) as
      | {
          readonly logline: string;
          readonly mode: 'adaptation' | 'original';
          readonly ontologyReleaseId: string;
          readonly storyBaselineId: string;
          readonly storyCoreJson: string | null;
          readonly storyDesignVersionId: string;
          readonly targetCanonScopeId: string;
          readonly targetClassificationVersionId: string | null;
          readonly themeDirection: string | null;
          readonly title: string;
        }
      | undefined;

    if (narrative === undefined) {
      return {
        assertionIds: [],
        beatCount: 0,
        characterEntityVersionIds: [],
        entityVersionIds: [],
        episodeCount: 0,
        episodesWithScenesCount: 0,
        eventVersionIds: [],
        locationEntityVersionIds: [],
        profiledCharacterEntityVersionIds: [],
        relationAssertionIds: [],
        logline: null,
        mode: null,
        ontologyReleaseId: null,
        plotPlanVersionId: null,
        plotSceneFingerprint: null,
        plotStructureFingerprint: null,
        sceneCount: 0,
        scenesWithBeatsCount: 0,
        scenesWithTreatmentsCount: 0,
        storyBaselineId: null,
        storyCoreContentHash: null,
        storyDesignVersionId: null,
        targetCanonScopeId: null,
        targetClassificationVersionId: null,
        themeDirection: null,
        title: null,
        worldRuleEntityVersionIds: [],
        validationReportVersionId: null,
        validationReportContentHash: null,
        validationReportPassingAndCurrent: false,
        worldBuildingAssertionIds: [],
        scriptHandoffVersionId: null,
        scriptHandoffContentHash: null,
        scriptHandoffIsCurrent: false,
      };
    }

    const entities = this.database
      .prepare(
        `SELECT entity.entity_type_id AS entityTypeId,
          version.narrative_profile_json IS NOT NULL AS hasNarrativeProfile,
          baseline.story_entity_version_id AS storyEntityVersionId
        FROM story_baseline_entity_versions baseline
        JOIN story_entities entity ON entity.story_entity_id = baseline.story_entity_id
        JOIN story_entity_versions version
          ON version.story_entity_version_id = baseline.story_entity_version_id
        WHERE baseline.story_baseline_id = ? ORDER BY baseline.story_entity_version_id`,
      )
      .all(narrative.storyBaselineId) as readonly {
      readonly entityTypeId: string;
      readonly hasNarrativeProfile: number;
      readonly storyEntityVersionId: string;
    }[];
    const eventVersionIds = this.database
      .prepare(
        `SELECT story_event_version_id AS id FROM story_baseline_event_versions
        WHERE story_baseline_id = ? ORDER BY story_event_version_id`,
      )
      .all(narrative.storyBaselineId) as readonly { readonly id: string }[];
    const assertionIds = this.database
      .prepare(
        `SELECT baseline.assertion_id AS id,
          assertion.assertion_kind AS assertionKind,
          assertion.object_kind AS objectKind,
          assertion.predicate_definition_id AS predicateDefinitionId,
          assertion.predicate_kind AS predicateKind,
          assertion.subject_kind AS subjectKind
        FROM story_baseline_assertions baseline
        JOIN story_assertions assertion ON assertion.assertion_id = baseline.assertion_id
        WHERE baseline.story_baseline_id = ? ORDER BY baseline.assertion_id`,
      )
      .all(narrative.storyBaselineId) as readonly {
      readonly assertionKind: string;
      readonly id: string;
      readonly objectKind: string | null;
      readonly predicateDefinitionId: string;
      readonly predicateKind: 'field' | 'relation';
      readonly subjectKind: string;
    }[];
    const worldBuildingAssertions = assertionIds.filter(
      ({ assertionKind, objectKind, predicateDefinitionId, predicateKind, subjectKind }) =>
        assertionKind !== 'event_effect' &&
        !(
          predicateKind === 'relation' &&
          predicateDefinitionId === 'nos.rel.causes' &&
          subjectKind === 'event' &&
          objectKind === 'event'
        ),
    );
    const plot = this.database
      .prepare(
        `SELECT plan.current_plot_plan_version_id AS plotPlanVersionId,
          version.scene_content_hash AS plotSceneFingerprint,
          version.structure_content_hash AS plotStructureFingerprint,
          (SELECT COUNT(*) FROM narrative_episode_contracts episode
            WHERE episode.plot_plan_version_id = plan.current_plot_plan_version_id) AS episodeCount,
          (SELECT COUNT(*) FROM narrative_episode_contracts episode
            WHERE episode.plot_plan_version_id = plan.current_plot_plan_version_id
              AND json_array_length(episode.scene_contract_ids_json) > 0) AS episodesWithScenesCount,
          (SELECT COUNT(*) FROM narrative_scene_contracts scene
            WHERE scene.plot_plan_version_id = plan.current_plot_plan_version_id) AS sceneCount,
          (SELECT COUNT(*) FROM narrative_beat_contracts beat
            WHERE beat.plot_plan_version_id = plan.current_plot_plan_version_id) AS beatCount,
          (SELECT COUNT(DISTINCT beat.scene_contract_id) FROM narrative_beat_contracts beat
            WHERE beat.plot_plan_version_id = plan.current_plot_plan_version_id) AS scenesWithBeatsCount,
          (SELECT COUNT(DISTINCT treatment.scene_contract_id) FROM narrative_scene_treatments treatment
            WHERE treatment.plot_plan_version_id = plan.current_plot_plan_version_id) AS scenesWithTreatmentsCount
        FROM narrative_plot_plans plan
        LEFT JOIN narrative_plot_plan_versions version
          ON version.plot_plan_version_id = plan.current_plot_plan_version_id
        WHERE plan.narrative_project_id = (
          SELECT narrative_project_id FROM narrative_projects WHERE project_id = ?
        )`,
      )
      .get(this.projectId) as
      | {
          readonly beatCount: number;
          readonly episodeCount: number;
          readonly episodesWithScenesCount: number;
          readonly plotPlanVersionId: string | null;
          readonly plotSceneFingerprint: string | null;
          readonly plotStructureFingerprint: string | null;
          readonly sceneCount: number;
          readonly scenesWithBeatsCount: number;
          readonly scenesWithTreatmentsCount: number;
        }
      | undefined;
    const finalization = this.database
      .prepare(
        `SELECT report.validation_report_version_id AS validationReportVersionId,
          report.content_hash AS validationReportContentHash,
          CASE WHEN report.status = 'passing'
            AND report.story_baseline_id = ?
            AND report.plot_plan_version_id = ?
            AND report.target_canon_scope_id = ?
            AND report.ontology_release_id = ? THEN 1 ELSE 0 END
            AS validationReportPassingAndCurrent,
          handoff.script_handoff_version_id AS scriptHandoffVersionId,
          handoff.content_hash AS scriptHandoffContentHash,
          CASE WHEN handoff.story_baseline_id = ?
            AND handoff.plot_plan_version_id = ?
            AND handoff.target_canon_scope_id = ?
            AND handoff.ontology_release_id = ?
            AND handoff.validation_report_version_id = report.validation_report_version_id
            AND report.status = 'passing' THEN 1 ELSE 0 END AS scriptHandoffIsCurrent
        FROM narrative_story_finalizations finalization
        LEFT JOIN narrative_story_validation_report_versions report
          ON report.validation_report_version_id = finalization.current_validation_report_version_id
        LEFT JOIN narrative_script_handoff_versions handoff
          ON handoff.script_handoff_version_id = finalization.current_script_handoff_version_id
        WHERE finalization.project_id = ?`,
      )
      .get(
        narrative.storyBaselineId,
        plot?.plotPlanVersionId ?? '',
        narrative.targetCanonScopeId,
        narrative.ontologyReleaseId,
        narrative.storyBaselineId,
        plot?.plotPlanVersionId ?? '',
        narrative.targetCanonScopeId,
        narrative.ontologyReleaseId,
        this.projectId,
      ) as
      | {
          readonly scriptHandoffContentHash: string | null;
          readonly scriptHandoffIsCurrent: number;
          readonly scriptHandoffVersionId: string | null;
          readonly validationReportContentHash: string | null;
          readonly validationReportPassingAndCurrent: number;
          readonly validationReportVersionId: string | null;
        }
      | undefined;

    const parsedStoryCore =
      narrative.storyCoreJson === null
        ? null
        : storyCoreDocumentSchema.safeParse(JSON.parse(narrative.storyCoreJson) as unknown);
    const storyCoreContentHash =
      parsedStoryCore?.success === true
        ? createHash('sha256').update(JSON.stringify(parsedStoryCore.data)).digest('hex')
        : null;

    return {
      assertionIds: assertionIds.map(({ id }) => id),
      beatCount: plot?.beatCount ?? 0,
      characterEntityVersionIds: entities
        .filter(({ entityTypeId }) => entityTypeId === 'nos.core.character')
        .map(({ storyEntityVersionId }) => storyEntityVersionId),
      entityVersionIds: entities.map(({ storyEntityVersionId }) => storyEntityVersionId),
      episodeCount: plot?.episodeCount ?? 0,
      episodesWithScenesCount: plot?.episodesWithScenesCount ?? 0,
      eventVersionIds: eventVersionIds.map(({ id }) => id),
      locationEntityVersionIds: entities
        .filter(({ entityTypeId }) => entityTypeId === 'nos.core.location')
        .map(({ storyEntityVersionId }) => storyEntityVersionId),
      profiledCharacterEntityVersionIds: entities
        .filter(
          ({ entityTypeId, hasNarrativeProfile }) =>
            entityTypeId === 'nos.core.character' && hasNarrativeProfile === 1,
        )
        .map(({ storyEntityVersionId }) => storyEntityVersionId),
      relationAssertionIds: worldBuildingAssertions
        .filter(({ predicateKind }) => predicateKind === 'relation')
        .map(({ id }) => id),
      logline: narrative.logline,
      mode: narrative.mode,
      ontologyReleaseId: narrative.ontologyReleaseId,
      plotPlanVersionId: plot?.plotPlanVersionId ?? null,
      plotSceneFingerprint: plot?.plotSceneFingerprint ?? null,
      plotStructureFingerprint: plot?.plotStructureFingerprint ?? null,
      sceneCount: plot?.sceneCount ?? 0,
      scenesWithBeatsCount: plot?.scenesWithBeatsCount ?? 0,
      scenesWithTreatmentsCount: plot?.scenesWithTreatmentsCount ?? 0,
      storyBaselineId: narrative.storyBaselineId,
      storyCoreContentHash,
      storyDesignVersionId: narrative.storyDesignVersionId,
      targetCanonScopeId: narrative.targetCanonScopeId,
      targetClassificationVersionId: narrative.targetClassificationVersionId,
      themeDirection: narrative.themeDirection,
      title: narrative.title,
      worldRuleEntityVersionIds: entities
        .filter(({ entityTypeId }) => entityTypeId === 'nos.core.world_rule')
        .map(({ storyEntityVersionId }) => storyEntityVersionId),
      validationReportVersionId: finalization?.validationReportVersionId ?? null,
      validationReportContentHash: finalization?.validationReportContentHash ?? null,
      validationReportPassingAndCurrent: finalization?.validationReportPassingAndCurrent === 1,
      worldBuildingAssertionIds: worldBuildingAssertions.map(({ id }) => id),
      scriptHandoffVersionId: finalization?.scriptHandoffVersionId ?? null,
      scriptHandoffContentHash: finalization?.scriptHandoffContentHash ?? null,
      scriptHandoffIsCurrent: finalization?.scriptHandoffIsCurrent === 1,
    };
  }

  #replay(idempotencyKey: string, intentHash: string): boolean {
    const row = this.database
      .prepare(
        `SELECT intent_hash AS intentHash FROM narrative_story_workflow_commands
        WHERE idempotency_key = ? AND project_id = ?`,
      )
      .get(idempotencyKey, this.projectId) as { readonly intentHash: string } | undefined;
    if (row === undefined) return false;
    if (row.intentHash !== intentHash) {
      throw new NarrativeError('CONFLICT', 'Story workflow idempotency key was reused.');
    }
    return true;
  }

  #assertVersion(expectedVersion: number): WorkflowRunRow | null {
    const run = this.#readRun();
    const currentVersion = run?.version ?? 0;
    if (currentVersion !== expectedVersion) {
      throw new NarrativeError('CONFLICT', 'Story workflow version changed. Refresh and retry.');
    }
    return run;
  }

  #upsertRun(
    run: WorkflowRunRow | null,
    workflowRunId: string,
    activeStageId: StoryWorkflowStageId,
    version: number,
    occurredAt: string,
  ): void {
    if (run === null) {
      this.database
        .prepare(
          `INSERT INTO narrative_story_workflow_runs (
            workflow_run_id, project_id, definition_release_id, active_stage_id,
            version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          workflowRunId,
          this.projectId,
          STORY_DEVELOPMENT_WORKFLOW_DEFINITION_RELEASE_ID,
          activeStageId,
          version,
          occurredAt,
          occurredAt,
        );
      return;
    }
    const result = this.database
      .prepare(
        `UPDATE narrative_story_workflow_runs
        SET active_stage_id = ?, version = ?, updated_at = ?
        WHERE workflow_run_id = ? AND project_id = ? AND version = ?`,
      )
      .run(activeStageId, version, occurredAt, run.workflowRunId, this.projectId, run.version);
    if (result.changes !== 1) {
      throw new NarrativeError('CONFLICT', 'Story workflow version changed. Refresh and retry.');
    }
  }

  #recordCommand(
    idempotencyKey: string,
    intentHash: string,
    operation: 'activate' | 'complete',
    workflowVersion: number,
    createdAt: string,
  ): void {
    this.database
      .prepare(
        `INSERT INTO narrative_story_workflow_commands (
          idempotency_key, project_id, operation, intent_hash, workflow_version, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(idempotencyKey, this.projectId, operation, intentHash, workflowVersion, createdAt);
  }

  #recordEvent(
    ids: StoryWorkflowMutationIds,
    eventType: 'StoryWorkflowStageActivated' | 'StoryWorkflowStageCompleted',
    stageId: StoryWorkflowStageId,
    workflowVersion: number,
  ): void {
    const payload = JSON.stringify({ stageId, workflowVersion });
    const workflowRunId = this.#readRun()?.workflowRunId ?? ids.workflowRunId;
    this.database
      .prepare(
        `INSERT INTO narrative_story_workflow_audit_log (
          audit_id, project_id, workflow_run_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(ids.auditId, this.projectId, workflowRunId, eventType, ids.occurredAt, payload);
    this.database
      .prepare(
        `INSERT INTO narrative_story_workflow_outbox (
          event_id, project_id, workflow_run_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(ids.eventId, this.projectId, workflowRunId, eventType, ids.occurredAt, payload);
  }
}

export function storyWorkflowIntentHash(value: Readonly<Record<string, unknown>>): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
