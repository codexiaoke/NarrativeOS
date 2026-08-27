import path from 'node:path';

import {
  arcContractDraftSchema,
  beatContractDraftSchema,
  climaxContractDraftSchema,
  dramaticObligationDraftSchema,
  episodeContractDraftSchema,
  narrativeAnalyzePlotPlanRequestSchema,
  plotPlanSnapshotSchema,
  plotPlanVersionSchema,
  plotThreadDraftSchema,
  sceneContractDraftSchema,
  sceneTreatmentDraftSchema,
  storyGraphBaselineSchema,
  type NarrativeAnalyzePlotPlanRequest,
  type NarrativeGetPlotPlanRequest,
  type NarrativePublishPlotPlanRequest,
  type PlotPlanAnalysis,
  type PlotPlanDraft,
  type PlotPlanSnapshot,
  type PlotPlanVersion,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { PlotPlanMutationIds } from '../application/narrative-plot-service';
import type { ProjectScope } from '../application/ports';
import { NarrativeError, narrativeIntentFingerprint } from '../domain/narrative';
import { analyzePlotPlan, plotPlanContentHash, validatePlotPlanDraft } from '../domain/plot-plan';
import { plotPlanStageFingerprints } from '../domain/plot-plan-stage-fingerprint';

interface PlotContextRow {
  readonly canonScopeId: string;
  readonly currentPlotPlanVersionId: string | null;
  readonly currentStoryBaselineId: string;
  readonly narrativeProjectId: string;
  readonly plotPlanId: string | null;
}

interface PlotVersionRow {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly contentHash: string;
  readonly createdAt: string;
  readonly ontologyReleaseId: 'core:narrative:v1';
  readonly plotPlanId: string;
  readonly plotPlanVersionId: string;
  readonly projectId: string;
  readonly realityFrameId: string;
  readonly reason: string;
  readonly reviewStatus: 'accepted';
  readonly storyBaselineId: string;
  readonly themeStatement: string;
  readonly version: number;
}

interface PlotReceiptRow {
  readonly intentFingerprint: string;
  readonly resultPlotPlanVersionId: string;
}

interface PlotChangeSetRow {
  readonly actor: 'user';
  readonly createdAt: string;
  readonly fromPlotPlanVersionId: string | null;
  readonly plotChangeSetId: string;
  readonly reason: string;
  readonly toPlotPlanVersionId: string;
}

type JsonRow = Readonly<Record<string, string | number | null>>;

export class SqliteNarrativePlotRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteNarrativePlotRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get('0040_project_episode_contracts');
    if (migration === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative Plot storage is unavailable.');
    }
    return new SqliteNarrativePlotRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public publish(
    input: NarrativePublishPlotPlanRequest['payload'],
    ids: PlotPlanMutationIds,
  ): Promise<PlotPlanVersion> {
    this.#assertProject(input.projectId);
    const intent: Record<string, unknown> = { ...input };
    delete intent.idempotencyKey;
    const fingerprint = narrativeIntentFingerprint(intent);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#findReceipt(input.idempotencyKey);
        if (receipt !== undefined) {
          if (receipt.intentFingerprint !== fingerprint) {
            throw new NarrativeError(
              'CONFLICT',
              'Idempotency key was already used for a different Plot Plan publication.',
            );
          }
          return this.#readVersion(receipt.resultPlotPlanVersionId);
        }
        const context = this.#requireContext();
        if (
          context.currentPlotPlanVersionId !== input.expectedCurrentPlotPlanVersionId ||
          context.currentStoryBaselineId !== input.storyBaselineId ||
          context.canonScopeId !== input.canonScopeId
        ) {
          throw new NarrativeError(
            'CONFLICT',
            'Plot Plan or Story Baseline changed, or Canon is not writable.',
          );
        }
        this.#assertCoordinates(input);
        const previous =
          context.currentPlotPlanVersionId === null
            ? null
            : this.#readVersion(context.currentPlotPlanVersionId);
        validatePlotPlanDraft(input.plan, previous);
        this.#validateStoryReferences(input);
        const plotPlanId = context.plotPlanId ?? ids.plotPlanId;
        const version = (previous?.version ?? 0) + 1;
        const contentHash = plotPlanContentHash({
          branchId: input.branchId,
          canonScopeId: input.canonScopeId,
          plan: input.plan,
          realityFrameId: input.realityFrameId,
          storyBaselineId: input.storyBaselineId,
        });
        if (context.plotPlanId === null) {
          this.#database
            .prepare(
              `INSERT INTO narrative_plot_plans (
                plot_plan_id, narrative_project_id, canon_scope_id,
                current_plot_plan_version_id, created_at
              ) VALUES (?, ?, ?, NULL, ?)`,
            )
            .run(plotPlanId, context.narrativeProjectId, input.canonScopeId, ids.occurredAt);
        }
        this.#insertVersion(input, ids, plotPlanId, version, contentHash);
        this.#insertPlanObjects(input.plan, ids.plotPlanVersionId);
        this.#database
          .prepare(
            `INSERT INTO narrative_plot_change_sets (
              plot_change_set_id, plot_plan_id, from_plot_plan_version_id,
              to_plot_plan_version_id, reason, actor, created_at
            ) VALUES (?, ?, ?, ?, ?, 'user', ?)`,
          )
          .run(
            ids.plotChangeSetId,
            plotPlanId,
            context.currentPlotPlanVersionId,
            ids.plotPlanVersionId,
            input.reason,
            ids.occurredAt,
          );
        const update = this.#database
          .prepare(
            `UPDATE narrative_plot_plans SET current_plot_plan_version_id = ?
            WHERE plot_plan_id = ? AND current_plot_plan_version_id IS ?`,
          )
          .run(ids.plotPlanVersionId, plotPlanId, context.currentPlotPlanVersionId);
        if (update.changes !== 1) {
          throw new NarrativeError('CONFLICT', 'Plot Plan changed concurrently.');
        }
        this.#recordPublication(input, ids, context.narrativeProjectId, fingerprint, contentHash);
        return this.#readVersion(ids.plotPlanVersionId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Plot Plan publication failed.', false, {
        cause: error,
      });
    }
  }

  public get(input: NarrativeGetPlotPlanRequest['payload']): Promise<PlotPlanSnapshot> {
    this.#assertProject(input.projectId);
    const context = this.#requireContext();
    const requested = input.plotPlanVersionId ?? context.currentPlotPlanVersionId;
    if (requested === null) {
      return Promise.resolve(
        plotPlanSnapshotSchema.parse({
          currentVersion: null,
          projectId: this.#projectId,
          state: 'not_initialized',
        }),
      );
    }
    return Promise.resolve(
      plotPlanSnapshotSchema.parse({
        currentVersion: this.#readVersion(requested),
        projectId: this.#projectId,
        state: 'ready',
      }),
    );
  }

  public analyze(input: NarrativeAnalyzePlotPlanRequest['payload']): Promise<PlotPlanAnalysis> {
    this.#assertProject(input.projectId);
    narrativeAnalyzePlotPlanRequestSchema.shape.payload.parse(input);
    return Promise.resolve(
      analyzePlotPlan(this.#readVersion(input.plotPlanVersionId), input.discourseOrdinal),
    );
  }

  #insertVersion(
    input: NarrativePublishPlotPlanRequest['payload'],
    ids: PlotPlanMutationIds,
    plotPlanId: string,
    version: number,
    contentHash: string,
  ): void {
    const stageFingerprints = plotPlanStageFingerprints(input.plan);
    this.#database
      .prepare(
        `INSERT INTO narrative_plot_plan_versions (
          plot_plan_version_id, plot_plan_id, version, project_id, canon_scope_id,
          story_baseline_id, branch_id, reality_frame_id, ontology_release_id,
          theme_statement, reason, content_hash, structure_content_hash, scene_content_hash,
          review_status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'core:narrative:v1', ?, ?, ?, ?, ?, 'accepted', 'user', ?)`,
      )
      .run(
        ids.plotPlanVersionId,
        plotPlanId,
        version,
        this.#projectId,
        input.canonScopeId,
        input.storyBaselineId,
        input.branchId,
        input.realityFrameId,
        input.plan.themeStatement,
        input.reason,
        contentHash,
        stageFingerprints.structure,
        stageFingerprints.scene,
        ids.occurredAt,
      );
  }

  #insertPlanObjects(plan: PlotPlanDraft, plotPlanVersionId: string): void {
    const threadInsert = this.#database.prepare(
      `INSERT INTO narrative_plot_threads (
        plot_plan_version_id, plot_thread_id, list_order, kind, title, goal, conflict,
        participant_character_ids_json, start_scene_contract_id, end_scene_contract_id,
        phase, arc_contract_ids_json, ending_requirement
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.plotThreads.forEach((item, index) =>
      threadInsert.run(
        plotPlanVersionId,
        item.plotThreadId,
        index,
        item.kind,
        item.title,
        item.goal,
        item.conflict,
        json(item.participantCharacterIds),
        item.startSceneContractId,
        item.endSceneContractId,
        item.phase,
        json(item.arcContractIds),
        item.endingRequirement,
      ),
    );
    const obligationInsert = this.#database.prepare(
      `INSERT INTO narrative_dramatic_obligations (
        plot_plan_version_id, dramatic_obligation_id, list_order, plot_thread_id,
        kind, title, lifecycle_state, importance, setup_scene_contract_id,
        payoff_start_ordinal, payoff_end_ordinal, expected_payoff,
        actual_payoff_scene_contract_id, author_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.dramaticObligations.forEach((item, index) =>
      obligationInsert.run(
        plotPlanVersionId,
        item.dramaticObligationId,
        index,
        item.plotThreadId,
        item.kind,
        item.title,
        item.lifecycleState,
        item.importance,
        item.setupSceneContractId,
        item.payoffDiscourseRange.startOrdinal,
        item.payoffDiscourseRange.endOrdinal,
        item.expectedPayoff,
        item.actualPayoffSceneContractId,
        item.authorReason,
      ),
    );
    const arcInsert = this.#database.prepare(
      `INSERT INTO narrative_arc_contracts (
        plot_plan_version_id, arc_contract_id, list_order, subject_kind, subject_id,
        start_state, desire, need, obstacle, turning_points_json, critical_choice,
        cost, end_state, theme_relation, required_story_event_ids_json,
        forbidden_story_event_ids_json, obligation_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.arcContracts.forEach((item, index) =>
      arcInsert.run(
        plotPlanVersionId,
        item.arcContractId,
        index,
        item.subject.kind,
        item.subject.kind === 'character' ? item.subject.characterId : item.subject.plotThreadId,
        item.startState,
        item.desire,
        item.need,
        item.obstacle,
        json(item.turningPoints),
        item.criticalChoice,
        item.cost,
        item.endState,
        item.themeRelation,
        json(item.requiredStoryEventIds),
        json(item.forbiddenStoryEventIds),
        json(item.obligationIds),
      ),
    );
    const sceneInsert = this.#database.prepare(
      `INSERT INTO narrative_scene_contracts (
        plot_plan_version_id, scene_contract_id, list_order, title, plot_thread_ids_json,
        world_start_ordinal, world_end_ordinal, discourse_start_ordinal, discourse_end_ordinal,
        pov_character_id, present_character_ids_json, location_story_entity_id,
        goal, obstacle, preconditions_json, required_actions_json, required_choices_json,
        turn, disclosure_contract_json, state_delta_requirements_json,
        advances_obligation_ids_json, closes_obligation_ids_json,
        required_story_event_ids_json, forbidden_story_event_ids_json,
        exit_state, next_preconditions_json, hook, realization_constraints_json, production_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.sceneContracts.forEach((item, index) =>
      sceneInsert.run(
        plotPlanVersionId,
        item.sceneContractId,
        index,
        item.title,
        json(item.plotThreadIds),
        item.worldRange.startOrdinal,
        item.worldRange.endOrdinal,
        item.discourseRange.startOrdinal,
        item.discourseRange.endOrdinal,
        item.povCharacterId,
        json(item.presentCharacterIds),
        item.locationStoryEntityId,
        item.goal,
        item.obstacle,
        json(item.preconditions),
        json(item.requiredActions),
        json(item.requiredChoices),
        item.turn,
        json(item.disclosureContract),
        json(item.stateDeltaRequirements),
        json(item.advancesObligationIds),
        json(item.closesObligationIds),
        json(item.requiredStoryEventIds),
        json(item.forbiddenStoryEventIds),
        item.exitState,
        json(item.nextPreconditions),
        item.hook,
        json(item.realizationConstraints),
        item.productionNotes,
      ),
    );
    const episodeInsert = this.#database.prepare(
      `INSERT INTO narrative_episode_contracts (
        plot_plan_version_id, episode_contract_id, list_order, season_number,
        episode_number, title, logline, opening_hook, ending_hook,
        target_duration_seconds, scene_contract_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.episodeContracts.forEach((item, index) =>
      episodeInsert.run(
        plotPlanVersionId,
        item.episodeContractId,
        index,
        item.seasonNumber,
        item.episodeNumber,
        item.title,
        item.logline,
        item.openingHook,
        item.endingHook,
        item.targetDurationSeconds,
        json(item.sceneContractIds),
      ),
    );
    const beatInsert = this.#database.prepare(
      `INSERT INTO narrative_beat_contracts (
        plot_plan_version_id, beat_contract_id, scene_contract_id, beat_order,
        goal, action, reaction, information_change, state_delta_requirements_json,
        previous_beat_contract_id, next_beat_contract_id, referenced_story_event_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.beatContracts.forEach((item) =>
      beatInsert.run(
        plotPlanVersionId,
        item.beatContractId,
        item.sceneContractId,
        item.order,
        item.goal,
        item.action,
        item.reaction,
        item.informationChange,
        json(item.stateDeltaRequirements),
        item.previousBeatContractId,
        item.nextBeatContractId,
        json(item.referencedStoryEventIds),
      ),
    );
    const treatmentInsert = this.#database.prepare(
      `INSERT INTO narrative_scene_treatments (
        plot_plan_version_id, scene_treatment_id, scene_contract_id, list_order,
        heading, atmosphere, dramatic_action, participants_json, elements_json, turn, exit_hook
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    plan.sceneTreatments.forEach((item, index) =>
      treatmentInsert.run(
        plotPlanVersionId,
        item.sceneTreatmentId,
        item.sceneContractId,
        index,
        item.heading,
        item.atmosphere,
        item.dramaticAction,
        json(item.participants),
        json(item.elements),
        item.turn,
        item.exitHook,
      ),
    );
    const climax = plan.climaxContract;
    this.#database
      .prepare(
        `INSERT INTO narrative_climax_contracts (
          plot_plan_version_id, climax_contract_id, primary_plot_thread_id,
          protagonist_character_id, theme_question, active_choice, cost,
          required_setup_obligation_ids_json, predecessor_story_event_ids_json,
          opposing_force, failure_risk, irreversible_state_delta_requirements_json,
          must_resolve_obligation_ids_json, allowed_unresolved_obligation_ids_json,
          aftermath, final_character_state
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        plotPlanVersionId,
        climax.climaxContractId,
        climax.primaryPlotThreadId,
        climax.protagonistCharacterId,
        climax.themeQuestion,
        climax.activeChoice,
        climax.cost,
        json(climax.requiredSetupObligationIds),
        json(climax.predecessorStoryEventIds),
        climax.opposingForce,
        climax.failureRisk,
        json(climax.irreversibleStateDeltaRequirements),
        json(climax.mustResolveObligationIds),
        json(climax.allowedUnresolvedObligationIds),
        climax.aftermath,
        climax.finalCharacterState,
      );
  }

  #recordPublication(
    input: NarrativePublishPlotPlanRequest['payload'],
    ids: PlotPlanMutationIds,
    narrativeProjectId: string,
    fingerprint: string,
    contentHash: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_plot_commands (
          idempotency_key, narrative_project_id, operation, intent_fingerprint,
          result_plot_plan_version_id, created_at
        ) VALUES (?, ?, 'publishPlotPlanVersion', ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        narrativeProjectId,
        fingerprint,
        ids.plotPlanVersionId,
        ids.occurredAt,
      );
    const payload = json({
      contentHash,
      plotChangeSetId: ids.plotChangeSetId,
      plotPlanVersionId: ids.plotPlanVersionId,
      reason: input.reason,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_plot_audit_log (
          audit_id, project_id, narrative_project_id, plot_plan_version_id,
          plot_change_set_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, 'PlotPlanVersionPublished', ?, ?)`,
      )
      .run(
        ids.auditId,
        this.#projectId,
        narrativeProjectId,
        ids.plotPlanVersionId,
        ids.plotChangeSetId,
        ids.occurredAt,
        payload,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_plot_outbox (
          event_id, project_id, narrative_project_id, plot_plan_version_id,
          plot_change_set_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, 'PlotPlanVersionPublished', ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.#projectId,
        narrativeProjectId,
        ids.plotPlanVersionId,
        ids.plotChangeSetId,
        ids.occurredAt,
        payload,
      );
  }

  #validateStoryReferences(input: NarrativePublishPlotPlanRequest['payload']): void {
    const characterIds = new Set<string>();
    const locationIds = new Set<string>();
    const eventIds = new Set<string>();
    const propositionIds = new Set<string>();
    const assertionIds = new Set<string>();
    const scenesById = new Map(
      input.plan.sceneContracts.map((scene) => [scene.sceneContractId, scene]),
    );
    for (const thread of input.plan.plotThreads) {
      thread.participantCharacterIds.forEach((id) => characterIds.add(id));
    }
    for (const arc of input.plan.arcContracts) {
      if (arc.subject.kind === 'character') characterIds.add(arc.subject.characterId);
      arc.requiredStoryEventIds.forEach((id) => eventIds.add(id));
      arc.forbiddenStoryEventIds.forEach((id) => eventIds.add(id));
    }
    for (const scene of input.plan.sceneContracts) {
      characterIds.add(scene.povCharacterId);
      scene.presentCharacterIds.forEach((id) => characterIds.add(id));
      if (scene.locationStoryEntityId !== null) locationIds.add(scene.locationStoryEntityId);
      scene.requiredStoryEventIds.forEach((id) => eventIds.add(id));
      scene.forbiddenStoryEventIds.forEach((id) => eventIds.add(id));
      scene.disclosureContract.allowedReveals.forEach((item) =>
        propositionIds.add(item.propositionId),
      );
      scene.disclosureContract.mustNotRevealPropositionIds.forEach((id) => propositionIds.add(id));
      for (const delta of scene.stateDeltaRequirements) {
        collectDelta(delta, { assertionIds, characterIds, propositionIds });
        if (delta.kind === 'epistemic_transition_required' && delta.fromStance !== null) {
          this.#assertEpistemicStateAt(input, scene.worldRange.startOrdinal, delta);
        }
        if (delta.kind === 'disclosure_transition_required') {
          this.#assertDisclosureStateAt(
            input,
            scene.discourseRange.startOrdinal,
            delta.propositionId,
            delta.fromState,
          );
        }
      }
      for (const reveal of scene.disclosureContract.allowedReveals) {
        this.#assertDisclosureStateAt(
          input,
          scene.discourseRange.startOrdinal,
          reveal.propositionId,
          reveal.targetBeforeState,
        );
      }
    }
    for (const beat of input.plan.beatContracts) {
      beat.referencedStoryEventIds.forEach((id) => eventIds.add(id));
      const scene = scenesById.get(beat.sceneContractId);
      if (scene === undefined) {
        throw new NarrativeError('VALIDATION_ERROR', 'Beat parent Scene Contract is invalid.');
      }
      for (const delta of beat.stateDeltaRequirements) {
        collectDelta(delta, { assertionIds, characterIds, propositionIds });
        if (delta.kind === 'epistemic_transition_required' && delta.fromStance !== null) {
          this.#assertEpistemicStateAt(input, scene.worldRange.startOrdinal, delta);
        }
        if (delta.kind === 'disclosure_transition_required') {
          this.#assertDisclosureStateAt(
            input,
            scene.discourseRange.startOrdinal,
            delta.propositionId,
            delta.fromState,
          );
        }
      }
    }
    for (const treatment of input.plan.sceneTreatments) {
      treatment.participants.forEach((participant) => characterIds.add(participant.characterId));
      for (const element of treatment.elements) {
        element.referencedStoryEventIds.forEach((id) => eventIds.add(id));
        if (element.kind === 'dialogue') {
          characterIds.add(element.speakerCharacterId);
          element.addresseeCharacterIds.forEach((id) => characterIds.add(id));
        }
      }
    }
    characterIds.add(input.plan.climaxContract.protagonistCharacterId);
    input.plan.climaxContract.predecessorStoryEventIds.forEach((id) => eventIds.add(id));
    input.plan.climaxContract.irreversibleStateDeltaRequirements.forEach((delta) =>
      collectDelta(delta, { assertionIds, characterIds, propositionIds }),
    );

    characterIds.forEach((id) =>
      this.#assertEntityType(input.storyBaselineId, id, 'nos.core.character'),
    );
    locationIds.forEach((id) =>
      this.#assertEntityType(input.storyBaselineId, id, 'nos.core.location'),
    );
    eventIds.forEach((id) => this.#assertEvent(input, id));
    propositionIds.forEach((id) => this.#assertProposition(input.storyBaselineId, id));
    assertionIds.forEach((id) => this.#assertAssertion(input, id));
  }

  #assertCoordinates(input: NarrativePublishPlotPlanRequest['payload']): void {
    const baseline = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_graph_baselines baseline
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = baseline.narrative_project_id
        WHERE baseline.story_baseline_id = ? AND baseline.canon_scope_id = ?
          AND baseline.ontology_release_id = 'core:narrative:v1'
          AND narrative.project_id = ?`,
      )
      .get(input.storyBaselineId, input.canonScopeId, this.#projectId);
    const branch = this.#database
      .prepare(
        `SELECT 1 AS present FROM narrative_story_branches branch
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = branch.narrative_project_id
        WHERE branch.branch_id = ? AND branch.canon_scope_id = ? AND narrative.project_id = ?`,
      )
      .get(input.branchId, input.canonScopeId, this.#projectId);
    const frame = this.#database
      .prepare(
        `SELECT 1 AS present FROM narrative_reality_frames frame
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = frame.narrative_project_id
        WHERE frame.reality_frame_id = ? AND frame.canon_scope_id = ? AND narrative.project_id = ?`,
      )
      .get(input.realityFrameId, input.canonScopeId, this.#projectId);
    if (baseline === undefined || branch === undefined || frame === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Plot Plan coordinates are invalid.');
    }
  }

  #assertEntityType(storyBaselineId: string, entityId: string, typeId: string): void {
    const row = this.#database
      .prepare(
        `SELECT entity.entity_type_id AS typeId FROM story_baseline_entity_versions member
        JOIN story_entities entity ON entity.story_entity_id = member.story_entity_id
        WHERE member.story_baseline_id = ? AND member.story_entity_id = ?`,
      )
      .get(storyBaselineId, entityId) as { readonly typeId: string } | undefined;
    if (row?.typeId !== typeId) {
      throw new NarrativeError('VALIDATION_ERROR', 'Plot Plan Story Entity Type is invalid.');
    }
  }

  #assertEvent(input: NarrativePublishPlotPlanRequest['payload'], eventId: string): void {
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_event_versions member
        JOIN story_event_versions version
          ON version.story_event_version_id = member.story_event_version_id
        WHERE member.story_baseline_id = ? AND member.story_event_id = ?
          AND version.branch_id = ? AND version.reality_frame_id = ?`,
      )
      .get(input.storyBaselineId, eventId, input.branchId, input.realityFrameId);
    if (row === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Plot Plan Story Event is invalid.');
    }
  }

  #assertProposition(storyBaselineId: string, propositionId: string): void {
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_proposition_versions
        WHERE story_baseline_id = ? AND proposition_id = ?`,
      )
      .get(storyBaselineId, propositionId);
    if (row === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Plot Plan Proposition is invalid.');
    }
  }

  #assertAssertion(input: NarrativePublishPlotPlanRequest['payload'], assertionId: string): void {
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_assertions member
        JOIN story_assertions assertion ON assertion.assertion_id = member.assertion_id
        WHERE member.story_baseline_id = ? AND member.assertion_id = ?
          AND assertion.branch_id = ? AND assertion.reality_frame_id = ?`,
      )
      .get(input.storyBaselineId, assertionId, input.branchId, input.realityFrameId);
    if (row === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Plot Plan Story Assertion is invalid.');
    }
  }

  #assertEpistemicStateAt(
    input: NarrativePublishPlotPlanRequest['payload'],
    ordinal: number,
    delta: Extract<
      PlotPlanDraft['sceneContracts'][number]['stateDeltaRequirements'][number],
      { readonly kind: 'epistemic_transition_required' }
    >,
  ): void {
    const rows = this.#database
      .prepare(
        `SELECT state.stance FROM story_baseline_epistemic_states member
        JOIN narrative_character_epistemic_states state
          ON state.epistemic_state_id = member.epistemic_state_id
        LEFT JOIN narrative_epistemic_state_terminations termination
          ON termination.epistemic_state_id = state.epistemic_state_id
          AND EXISTS (
            SELECT 1 FROM story_baseline_epistemic_terminations baseline_termination
            WHERE baseline_termination.story_baseline_id = member.story_baseline_id
              AND baseline_termination.termination_id = termination.termination_id
          )
        WHERE member.story_baseline_id = ? AND state.holder_character_id = ?
          AND state.proposition_id = ? AND state.branch_id = ? AND state.reality_frame_id = ?
          AND state.world_start_ordinal <= ?
          AND COALESCE(termination.end_world_ordinal, state.world_end_ordinal, 2147483647) > ?`,
      )
      .all(
        input.storyBaselineId,
        delta.holderCharacterId,
        delta.propositionId,
        input.branchId,
        input.realityFrameId,
        ordinal,
        ordinal,
      ) as readonly { readonly stance: string }[];
    if (rows.length !== 1 || rows[0]?.stance !== delta.fromStance) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Scene Contract Epistemic precondition does not match the locked Story Baseline.',
      );
    }
  }

  #assertDisclosureStateAt(
    input: NarrativePublishPlotPlanRequest['payload'],
    ordinal: number,
    propositionId: string,
    expectedState: string,
  ): void {
    const rows = this.#database
      .prepare(
        `SELECT state.disclosure_state AS disclosureState
        FROM story_baseline_disclosure_states member
        JOIN narrative_audience_disclosure_states state
          ON state.disclosure_state_id = member.disclosure_state_id
        LEFT JOIN narrative_disclosure_state_terminations termination
          ON termination.disclosure_state_id = state.disclosure_state_id
          AND EXISTS (
            SELECT 1 FROM story_baseline_disclosure_terminations baseline_termination
            WHERE baseline_termination.story_baseline_id = member.story_baseline_id
              AND baseline_termination.termination_id = termination.termination_id
          )
        WHERE member.story_baseline_id = ? AND state.proposition_id = ?
          AND state.audience_scope = 'general' AND state.branch_id = ?
          AND state.reality_frame_id = ? AND state.discourse_start_ordinal <= ?
          AND COALESCE(termination.end_discourse_ordinal, state.discourse_end_ordinal, 2147483647) > ?`,
      )
      .all(
        input.storyBaselineId,
        propositionId,
        input.branchId,
        input.realityFrameId,
        ordinal,
        ordinal,
      ) as readonly { readonly disclosureState: string }[];
    if (rows.length !== 1 || rows[0]?.disclosureState !== expectedState) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Disclosure Contract precondition does not match the locked Story Baseline.',
      );
    }
  }

  #readVersion(plotPlanVersionId: string): PlotPlanVersion {
    const row = this.#database
      .prepare(
        `SELECT version.plot_plan_version_id AS plotPlanVersionId,
          version.plot_plan_id AS plotPlanId, version.version, version.project_id AS projectId,
          version.canon_scope_id AS canonScopeId, version.story_baseline_id AS storyBaselineId,
          version.branch_id AS branchId, version.reality_frame_id AS realityFrameId,
          version.ontology_release_id AS ontologyReleaseId,
          version.theme_statement AS themeStatement, version.reason,
          version.content_hash AS contentHash, version.review_status AS reviewStatus,
          version.created_at AS createdAt
        FROM narrative_plot_plan_versions version
        WHERE version.plot_plan_version_id = ? AND version.project_id = ?`,
      )
      .get(plotPlanVersionId, this.#projectId) as PlotVersionRow | undefined;
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Plot Plan Version was not found.');
    const metadata = { createdAt: row.createdAt, createdBy: 'user' as const, version: row.version };
    const storyBaseline = this.#readStoryBaseline(row.storyBaselineId);
    const changeSet = this.#database
      .prepare(
        `SELECT plot_change_set_id AS plotChangeSetId,
          from_plot_plan_version_id AS fromPlotPlanVersionId,
          to_plot_plan_version_id AS toPlotPlanVersionId, reason, actor,
          created_at AS createdAt FROM narrative_plot_change_sets
        WHERE to_plot_plan_version_id = ?`,
      )
      .get(plotPlanVersionId) as PlotChangeSetRow | undefined;
    if (changeSet === undefined) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Plot Change Set is missing.');
    }
    const threads = this.#readThreads(plotPlanVersionId).map((item) => ({ ...item, ...metadata }));
    const obligations = this.#readObligations(plotPlanVersionId).map((item) => ({
      ...item,
      ...metadata,
    }));
    const arcs = this.#readArcs(plotPlanVersionId).map((item) => ({ ...item, ...metadata }));
    const episodes = this.#readEpisodes(plotPlanVersionId).map((item) => ({
      ...item,
      ...metadata,
    }));
    const scenes = this.#readScenes(plotPlanVersionId).map((item) => ({ ...item, ...metadata }));
    const beats = this.#readBeats(plotPlanVersionId).map((item) => ({ ...item, ...metadata }));
    const treatments = this.#readTreatments(plotPlanVersionId).map((item) => ({
      ...item,
      ...metadata,
    }));
    const climax = { ...this.#readClimax(plotPlanVersionId), ...metadata };
    return plotPlanVersionSchema.parse({
      arcContracts: arcs,
      beatContracts: beats,
      branchId: row.branchId,
      canonScopeId: row.canonScopeId,
      climaxContract: climax,
      contentHash: row.contentHash,
      createdAt: row.createdAt,
      createdBy: 'user',
      dramaticObligations: obligations,
      episodeContracts: episodes,
      ontologyReleaseId: row.ontologyReleaseId,
      plotChangeSet: changeSet,
      plotPlanId: row.plotPlanId,
      plotPlanVersionId: row.plotPlanVersionId,
      plotThreads: threads,
      projectId: row.projectId,
      realityFrameId: row.realityFrameId,
      reason: row.reason,
      reviewStatus: row.reviewStatus,
      sceneContracts: scenes,
      sceneTreatments: treatments,
      storyBaseline,
      themeStatement: row.themeStatement,
      version: row.version,
    });
  }

  #readThreads(versionId: string): PlotPlanDraft['plotThreads'] {
    return this.#rows('narrative_plot_threads', versionId).map((row) =>
      plotThreadDraftSchema.parse({
        arcContractIds: parseJson(row.arc_contract_ids_json),
        conflict: row.conflict,
        endSceneContractId: row.end_scene_contract_id,
        endingRequirement: row.ending_requirement,
        goal: row.goal,
        kind: row.kind,
        participantCharacterIds: parseJson(row.participant_character_ids_json),
        phase: row.phase,
        plotThreadId: row.plot_thread_id,
        startSceneContractId: row.start_scene_contract_id,
        title: row.title,
      }),
    );
  }

  #readObligations(versionId: string): PlotPlanDraft['dramaticObligations'] {
    return this.#rows('narrative_dramatic_obligations', versionId).map((row) =>
      dramaticObligationDraftSchema.parse({
        actualPayoffSceneContractId: row.actual_payoff_scene_contract_id,
        authorReason: row.author_reason,
        dramaticObligationId: row.dramatic_obligation_id,
        expectedPayoff: row.expected_payoff,
        importance: row.importance,
        kind: row.kind,
        lifecycleState: row.lifecycle_state,
        payoffDiscourseRange: {
          endOrdinal: row.payoff_end_ordinal,
          startOrdinal: row.payoff_start_ordinal,
        },
        plotThreadId: row.plot_thread_id,
        setupSceneContractId: row.setup_scene_contract_id,
        title: row.title,
      }),
    );
  }

  #readArcs(versionId: string): PlotPlanDraft['arcContracts'] {
    return this.#rows('narrative_arc_contracts', versionId).map((row) =>
      arcContractDraftSchema.parse({
        arcContractId: row.arc_contract_id,
        cost: row.cost,
        criticalChoice: row.critical_choice,
        desire: row.desire,
        endState: row.end_state,
        forbiddenStoryEventIds: parseJson(row.forbidden_story_event_ids_json),
        need: row.need,
        obstacle: row.obstacle,
        obligationIds: parseJson(row.obligation_ids_json),
        requiredStoryEventIds: parseJson(row.required_story_event_ids_json),
        startState: row.start_state,
        subject:
          row.subject_kind === 'character'
            ? { characterId: row.subject_id, kind: 'character' }
            : { kind: 'plot_thread', plotThreadId: row.subject_id },
        themeRelation: row.theme_relation,
        turningPoints: parseJson(row.turning_points_json),
      }),
    );
  }

  #readEpisodes(versionId: string): PlotPlanDraft['episodeContracts'] {
    return this.#rows('narrative_episode_contracts', versionId).map((row) =>
      episodeContractDraftSchema.parse({
        endingHook: row.ending_hook,
        episodeContractId: row.episode_contract_id,
        episodeNumber: row.episode_number,
        logline: row.logline,
        openingHook: row.opening_hook,
        sceneContractIds: parseJson(row.scene_contract_ids_json),
        seasonNumber: row.season_number,
        targetDurationSeconds: row.target_duration_seconds,
        title: row.title,
      }),
    );
  }

  #readScenes(versionId: string): PlotPlanDraft['sceneContracts'] {
    return this.#rows('narrative_scene_contracts', versionId).map((row) =>
      sceneContractDraftSchema.parse({
        advancesObligationIds: parseJson(row.advances_obligation_ids_json),
        closesObligationIds: parseJson(row.closes_obligation_ids_json),
        disclosureContract: parseJson(row.disclosure_contract_json),
        discourseRange: {
          endOrdinal: row.discourse_end_ordinal,
          startOrdinal: row.discourse_start_ordinal,
        },
        exitState: row.exit_state,
        forbiddenStoryEventIds: parseJson(row.forbidden_story_event_ids_json),
        goal: row.goal,
        hook: row.hook,
        locationStoryEntityId: row.location_story_entity_id,
        nextPreconditions: parseJson(row.next_preconditions_json),
        obstacle: row.obstacle,
        plotThreadIds: parseJson(row.plot_thread_ids_json),
        povCharacterId: row.pov_character_id,
        preconditions: parseJson(row.preconditions_json),
        presentCharacterIds: parseJson(row.present_character_ids_json),
        productionNotes: row.production_notes,
        realizationConstraints: parseJson(row.realization_constraints_json),
        requiredActions: parseJson(row.required_actions_json),
        requiredChoices: parseJson(row.required_choices_json),
        requiredStoryEventIds: parseJson(row.required_story_event_ids_json),
        sceneContractId: row.scene_contract_id,
        stateDeltaRequirements: parseJson(row.state_delta_requirements_json),
        title: row.title,
        turn: row.turn,
        worldRange: { endOrdinal: row.world_end_ordinal, startOrdinal: row.world_start_ordinal },
      }),
    );
  }

  #readBeats(versionId: string): PlotPlanDraft['beatContracts'] {
    const rows = this.#database
      .prepare(
        `SELECT * FROM narrative_beat_contracts WHERE plot_plan_version_id = ?
        ORDER BY scene_contract_id, beat_order`,
      )
      .all(versionId) as readonly JsonRow[];
    return rows.map((row) =>
      beatContractDraftSchema.parse({
        action: row.action,
        beatContractId: row.beat_contract_id,
        goal: row.goal,
        informationChange: row.information_change,
        nextBeatContractId: row.next_beat_contract_id,
        order: row.beat_order,
        previousBeatContractId: row.previous_beat_contract_id,
        reaction: row.reaction,
        referencedStoryEventIds: parseJson(row.referenced_story_event_ids_json),
        sceneContractId: row.scene_contract_id,
        stateDeltaRequirements: parseJson(row.state_delta_requirements_json),
      }),
    );
  }

  #readTreatments(versionId: string): PlotPlanDraft['sceneTreatments'] {
    return this.#rows('narrative_scene_treatments', versionId).map((row) =>
      sceneTreatmentDraftSchema.parse({
        atmosphere: row.atmosphere,
        dramaticAction: row.dramatic_action,
        elements: parseJson(row.elements_json),
        exitHook: row.exit_hook,
        heading: row.heading,
        participants: parseJson(row.participants_json),
        sceneContractId: row.scene_contract_id,
        sceneTreatmentId: row.scene_treatment_id,
        turn: row.turn,
      }),
    );
  }

  #readClimax(versionId: string): PlotPlanDraft['climaxContract'] {
    const row = this.#database
      .prepare('SELECT * FROM narrative_climax_contracts WHERE plot_plan_version_id = ?')
      .get(versionId) as JsonRow | undefined;
    if (row === undefined)
      throw new NarrativeError('DEPENDENCY_ERROR', 'Climax Contract is missing.');
    return climaxContractDraftSchema.parse({
      activeChoice: row.active_choice,
      aftermath: row.aftermath,
      allowedUnresolvedObligationIds: parseJson(row.allowed_unresolved_obligation_ids_json),
      climaxContractId: row.climax_contract_id,
      cost: row.cost,
      failureRisk: row.failure_risk,
      finalCharacterState: row.final_character_state,
      irreversibleStateDeltaRequirements: parseJson(row.irreversible_state_delta_requirements_json),
      mustResolveObligationIds: parseJson(row.must_resolve_obligation_ids_json),
      opposingForce: row.opposing_force,
      predecessorStoryEventIds: parseJson(row.predecessor_story_event_ids_json),
      primaryPlotThreadId: row.primary_plot_thread_id,
      protagonistCharacterId: row.protagonist_character_id,
      requiredSetupObligationIds: parseJson(row.required_setup_obligation_ids_json),
      themeQuestion: row.theme_question,
    });
  }

  #rows(table: string, versionId: string): readonly JsonRow[] {
    return this.#database
      .prepare(`SELECT * FROM ${table} WHERE plot_plan_version_id = ? ORDER BY list_order`)
      .all(versionId) as readonly JsonRow[];
  }

  #readStoryBaseline(storyBaselineId: string) {
    const row = this.#database
      .prepare(
        `SELECT baseline.story_baseline_id AS storyBaselineId,
          baseline.canon_scope_id AS canonScopeId,
          baseline.story_design_version_id AS storyDesignVersionId,
          baseline.version, baseline.created_at AS createdAt,
          graph.parent_story_baseline_id AS parentStoryBaselineId,
          graph.fact_change_set_id AS factChangeSetId,
          graph.main_branch_id AS mainBranchId,
          graph.main_reality_frame_id AS mainRealityFrameId,
          graph.ontology_release_id AS ontologyReleaseId
        FROM story_baselines baseline
        JOIN story_graph_baselines graph ON graph.story_baseline_id = baseline.story_baseline_id
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = graph.narrative_project_id
        WHERE baseline.story_baseline_id = ? AND narrative.project_id = ?`,
      )
      .get(storyBaselineId, this.#projectId);
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Story Baseline was not found.');
    return storyGraphBaselineSchema.parse(row);
  }

  #requireContext(): PlotContextRow {
    const row = this.#database
      .prepare(
        `SELECT narrative.narrative_project_id AS narrativeProjectId,
          narrative.target_canon_scope_id AS canonScopeId,
          narrative.current_story_baseline_id AS currentStoryBaselineId,
          plan.plot_plan_id AS plotPlanId,
          plan.current_plot_plan_version_id AS currentPlotPlanVersionId
        FROM narrative_projects narrative
        LEFT JOIN narrative_plot_plans plan
          ON plan.narrative_project_id = narrative.narrative_project_id
        WHERE narrative.project_id = ?`,
      )
      .get(this.#projectId) as PlotContextRow | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Narrative was not initialized.');
    return row;
  }

  #findReceipt(idempotencyKey: string): PlotReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT intent_fingerprint AS intentFingerprint,
          result_plot_plan_version_id AS resultPlotPlanVersionId
        FROM narrative_plot_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as PlotReceiptRow | undefined;
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId) {
      throw new NarrativeError('NOT_FOUND', 'Project was not found.');
    }
  }
}

function collectDelta(
  delta: PlotPlanDraft['sceneContracts'][number]['stateDeltaRequirements'][number],
  targets: {
    readonly assertionIds: Set<string>;
    readonly characterIds: Set<string>;
    readonly propositionIds: Set<string>;
  },
): void {
  if (delta.kind === 'assertion_required') targets.assertionIds.add(delta.assertionId);
  if (delta.kind === 'epistemic_transition_required') {
    targets.characterIds.add(delta.holderCharacterId);
    targets.propositionIds.add(delta.propositionId);
  }
  if (delta.kind === 'disclosure_transition_required') {
    targets.propositionIds.add(delta.propositionId);
  }
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function parseJson(value: string | number | null | undefined): unknown {
  if (typeof value !== 'string') {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Plot Plan typed JSON is invalid.');
  }
  try {
    return JSON.parse(value) as unknown;
  } catch (error) {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Plot Plan typed JSON is invalid.', false, {
      cause: error,
    });
  }
}
