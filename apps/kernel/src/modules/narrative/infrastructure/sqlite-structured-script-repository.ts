import path from 'node:path';

import {
  dialogueLineDraftSchema,
  dialogueInteractionDraftSchema,
  scriptActionBlockDraftSchema,
  scriptBeatDraftSchema,
  scriptPerformanceBeatDraftSchema,
  scriptSceneDraftSchema,
  storyGraphBaselineSchema,
  structuredScriptCollectionSchema,
  structuredScriptVersionSchema,
  type NarrativeGetStructuredScriptRequest,
  type NarrativeSaveStructuredScriptRequest,
  type PlotPlanVersion,
  type StructuredScriptCollection,
  type StructuredScriptDraft,
  type StructuredScriptVersion,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { ScriptMutationIds } from '../application/structured-script-service';
import type { ProjectScope } from '../application/ports';
import { NarrativeError, narrativeIntentFingerprint } from '../domain/narrative';
import {
  structuredScriptContentHash,
  validateStructuredScriptDraft,
} from '../domain/structured-script';

interface NarrativeContextRow {
  readonly canonScopeId: string;
  readonly currentStoryBaselineId: string;
  readonly mode: 'adaptation' | 'original';
  readonly narrativeProjectId: string;
}

interface ScriptContextRow {
  readonly currentStructuredScriptVersionId: string | null;
  readonly narrativeRealizationId: string;
}

interface ScriptVersionRow {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly contentHash: string;
  readonly createdAt: string;
  readonly language: string;
  readonly narrativeRealizationId: string;
  readonly plotPlanVersionId: string;
  readonly projectId: string;
  readonly realityFrameId: string;
  readonly reason: string;
  readonly storyBaselineId: string;
  readonly structuredScriptVersionId: string;
  readonly title: string;
  readonly version: number;
}

interface ScriptChangeSetRow {
  readonly actor: 'user';
  readonly createdAt: string;
  readonly fromStructuredScriptVersionId: string | null;
  readonly reason: string;
  readonly scriptChangeSetId: string;
  readonly toStructuredScriptVersionId: string;
}

interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly resultStructuredScriptVersionId: string;
}

type JsonRow = Readonly<Record<string, string | number | null>>;

export class SqliteStructuredScriptRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteStructuredScriptRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get('0021_project_continuous_dialogue');
    if (migration === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Structured Script storage is unavailable.');
    }
    return new SqliteStructuredScriptRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public save(
    input: NarrativeSaveStructuredScriptRequest['payload'],
    ids: ScriptMutationIds,
    plotPlan: PlotPlanVersion,
  ): Promise<StructuredScriptVersion> {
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
              'Idempotency key was already used for a different Structured Script save.',
            );
          }
          return this.#readVersion(receipt.resultStructuredScriptVersionId);
        }
        const narrative = this.#requireNarrativeContext();
        if (narrative.mode !== 'original') {
          throw new NarrativeError(
            'CONFLICT',
            'Adaptation Structured Script requires an Adaptation Plan.',
          );
        }
        if (
          narrative.currentStoryBaselineId !== input.storyBaselineId ||
          narrative.canonScopeId !== input.canonScopeId
        ) {
          throw new NarrativeError('CONFLICT', 'Story Baseline or Target Canon changed.');
        }
        this.#assertPlotCoordinates(input, plotPlan);
        validateStructuredScriptDraft(input.script, plotPlan);
        this.#validateStoryReferences(input, plotPlan);

        let existing: ScriptContextRow | null;
        let createRealization = false;
        let createStructuredScript = false;
        if (input.narrativeRealizationId === null) {
          existing = null;
          createRealization = true;
          createStructuredScript = true;
        } else {
          const scriptContext = this.#findScriptContext(input.narrativeRealizationId);
          if (scriptContext === undefined) {
            this.#requireScreenplayRealization(input.narrativeRealizationId);
            existing = {
              currentStructuredScriptVersionId: null,
              narrativeRealizationId: input.narrativeRealizationId,
            };
            createStructuredScript = true;
          } else {
            existing = scriptContext;
          }
        }
        if (
          existing !== null &&
          existing.currentStructuredScriptVersionId !==
            input.expectedCurrentStructuredScriptVersionId
        ) {
          throw new NarrativeError('CONFLICT', 'Structured Script version changed concurrently.');
        }
        if (
          input.narrativeRealizationId === null &&
          input.expectedCurrentStructuredScriptVersionId !== null
        ) {
          throw new NarrativeError('CONFLICT', 'New Structured Script cannot expect a version.');
        }
        const narrativeRealizationId =
          existing?.narrativeRealizationId ?? ids.narrativeRealizationId;
        const previous =
          existing?.currentStructuredScriptVersionId === null ||
          existing?.currentStructuredScriptVersionId === undefined
            ? null
            : this.#readVersion(existing.currentStructuredScriptVersionId);
        const version = (previous?.version ?? 0) + 1;
        const contentHash = structuredScriptContentHash({
          branchId: input.branchId,
          canonScopeId: input.canonScopeId,
          plotPlanVersionId: input.plotPlanVersionId,
          realityFrameId: input.realityFrameId,
          script: input.script,
          storyBaselineId: input.storyBaselineId,
        });

        if (createRealization) {
          this.#database
            .prepare(
              `INSERT INTO narrative_realizations (
                narrative_realization_id, narrative_project_id, canon_scope_id,
                realization_type, title, created_at
              ) VALUES (?, ?, ?, 'screenplay', ?, ?)`,
            )
            .run(
              narrativeRealizationId,
              narrative.narrativeProjectId,
              input.canonScopeId,
              input.script.title,
              ids.occurredAt,
            );
        }
        if (createStructuredScript) {
          this.#database
            .prepare(
              `INSERT INTO narrative_structured_scripts (
                narrative_realization_id, current_structured_script_version_id, created_at
              ) VALUES (?, NULL, ?)`,
            )
            .run(narrativeRealizationId, ids.occurredAt);
        }

        this.#insertVersion(input, ids, narrativeRealizationId, version, contentHash);
        this.#insertScriptObjects(input.script, ids.structuredScriptVersionId);
        this.#database
          .prepare(
            `INSERT INTO narrative_script_change_sets (
              script_change_set_id, narrative_realization_id,
              from_structured_script_version_id, to_structured_script_version_id,
              reason, actor, created_at
            ) VALUES (?, ?, ?, ?, ?, 'user', ?)`,
          )
          .run(
            ids.scriptChangeSetId,
            narrativeRealizationId,
            previous?.structuredScriptVersionId ?? null,
            ids.structuredScriptVersionId,
            input.reason,
            ids.occurredAt,
          );
        const update = this.#database
          .prepare(
            `UPDATE narrative_structured_scripts
            SET current_structured_script_version_id = ?
            WHERE narrative_realization_id = ? AND current_structured_script_version_id IS ?`,
          )
          .run(
            ids.structuredScriptVersionId,
            narrativeRealizationId,
            previous?.structuredScriptVersionId ?? null,
          );
        if (update.changes !== 1) {
          throw new NarrativeError('CONFLICT', 'Structured Script changed concurrently.');
        }
        this.#recordSave(
          input,
          ids,
          narrative.narrativeProjectId,
          narrativeRealizationId,
          fingerprint,
          contentHash,
        );
        return this.#readVersion(ids.structuredScriptVersionId);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Structured Script save failed.', false, {
        cause: error,
      });
    }
  }

  public get(
    input: NarrativeGetStructuredScriptRequest['payload'],
  ): Promise<StructuredScriptCollection> {
    this.#assertProject(input.projectId);
    this.#requireNarrativeContext();
    let versionIds: readonly string[];
    if (input.structuredScriptVersionId !== null) {
      versionIds = [input.structuredScriptVersionId];
    } else if (input.narrativeRealizationId !== null) {
      const context = this.#requireScriptContext(input.narrativeRealizationId);
      versionIds =
        context.currentStructuredScriptVersionId === null
          ? []
          : [context.currentStructuredScriptVersionId];
    } else {
      versionIds = (
        this.#database
          .prepare(
            `SELECT script.current_structured_script_version_id AS versionId
            FROM narrative_structured_scripts script
            JOIN narrative_realizations realization
              ON realization.narrative_realization_id = script.narrative_realization_id
            JOIN narrative_projects narrative
              ON narrative.narrative_project_id = realization.narrative_project_id
            WHERE narrative.project_id = ?
              AND script.current_structured_script_version_id IS NOT NULL
            ORDER BY script.created_at DESC, script.narrative_realization_id ASC LIMIT 100`,
          )
          .all(this.#projectId) as readonly { readonly versionId: string }[]
      ).map((row) => row.versionId);
    }
    const items = versionIds.map((versionId) => this.#readVersion(versionId));
    return Promise.resolve(
      structuredScriptCollectionSchema.parse({
        items,
        projectId: this.#projectId,
        state: items.length === 0 ? 'empty' : 'ready',
      }),
    );
  }

  #insertVersion(
    input: NarrativeSaveStructuredScriptRequest['payload'],
    ids: ScriptMutationIds,
    narrativeRealizationId: string,
    version: number,
    contentHash: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_structured_script_versions (
          structured_script_version_id, narrative_realization_id, version, project_id,
          plot_plan_version_id, story_baseline_id, canon_scope_id, branch_id,
          reality_frame_id, title, language, reason, content_hash,
          review_status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'user', ?)`,
      )
      .run(
        ids.structuredScriptVersionId,
        narrativeRealizationId,
        version,
        this.#projectId,
        input.plotPlanVersionId,
        input.storyBaselineId,
        input.canonScopeId,
        input.branchId,
        input.realityFrameId,
        input.script.title,
        input.script.language,
        input.reason,
        contentHash,
        ids.occurredAt,
      );
  }

  #insertScriptObjects(script: StructuredScriptDraft, versionId: string): void {
    const sceneInsert = this.#database.prepare(
      `INSERT INTO narrative_script_scenes (
        structured_script_version_id, script_scene_id, scene_contract_id, scene_order,
        heading, summary, entry_text, exit_text, production_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    script.scenes.forEach((item) =>
      sceneInsert.run(
        versionId,
        item.scriptSceneId,
        item.sceneContractId,
        item.order,
        item.heading,
        item.summary,
        item.entryText,
        item.exitText,
        item.productionNotes,
      ),
    );
    const beatInsert = this.#database.prepare(
      `INSERT INTO narrative_script_beats (
        structured_script_version_id, script_beat_id, script_scene_id,
        beat_contract_id, beat_order, realization_summary
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    script.scriptBeats.forEach((item) =>
      beatInsert.run(
        versionId,
        item.scriptBeatId,
        item.scriptSceneId,
        item.beatContractId,
        item.order,
        item.realizationSummary,
      ),
    );
    const actionInsert = this.#database.prepare(
      `INSERT INTO narrative_script_action_blocks (
        structured_script_version_id, script_action_block_id, script_beat_id,
        element_order, text, referenced_story_event_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    script.actionBlocks.forEach((item) =>
      actionInsert.run(
        versionId,
        item.scriptActionBlockId,
        item.scriptBeatId,
        item.order,
        item.text,
        json(item.referencedStoryEventIds),
      ),
    );
    const dialogueInsert = this.#database.prepare(
      `INSERT INTO narrative_dialogue_lines (
        structured_script_version_id, dialogue_line_id, script_beat_id, element_order,
        speaker_character_id, text, language, emotional_intent, delivery_intent,
        is_voice_over, target_duration_milliseconds,
        communicated_proposition_ids_json, referenced_story_event_ids_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    script.dialogueLines.forEach((item) =>
      dialogueInsert.run(
        versionId,
        item.dialogueLineId,
        item.scriptBeatId,
        item.order,
        item.speakerCharacterId,
        item.text,
        item.language,
        item.emotionalIntent,
        item.deliveryIntent,
        item.isVoiceOver ? 1 : 0,
        item.targetDurationMilliseconds,
        json(item.communicatedPropositionIds),
        json(item.referencedStoryEventIds),
      ),
    );
    const dialoguePerformanceInsert = this.#database.prepare(
      `INSERT INTO narrative_dialogue_line_performance (
        structured_script_version_id, dialogue_line_id,
        continuation_of_dialogue_line_id, speech_presentation_intent
      ) VALUES (?, ?, ?, ?)`,
    );
    script.dialogueLines.forEach((item) =>
      dialoguePerformanceInsert.run(
        versionId,
        item.dialogueLineId,
        item.continuationOfDialogueLineId,
        item.speechPresentationIntent,
      ),
    );
    const performanceBeatInsert = this.#database.prepare(
      `INSERT INTO narrative_script_performance_beats (
        structured_script_version_id, script_performance_beat_id, script_beat_id,
        element_order, performance_kind, action_block_id, audibility, duration_kind,
        duration_qualitative, duration_minimum_milliseconds,
        duration_preferred_milliseconds, duration_maximum_milliseconds, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const performanceCharacterInsert = this.#database.prepare(
      `INSERT INTO narrative_script_performance_beat_characters (
        structured_script_version_id, script_performance_beat_id, character_id
      ) VALUES (?, ?, ?)`,
    );
    script.performanceBeats.forEach((item) => {
      const duration = durationColumns(item.durationIntent);
      performanceBeatInsert.run(
        versionId,
        item.scriptPerformanceBeatId,
        item.scriptBeatId,
        item.order,
        item.kind,
        item.actionBlockId,
        item.audibility,
        item.durationIntent.kind,
        duration.qualitative,
        duration.minimum,
        duration.preferred,
        duration.maximum,
        item.note,
      );
      item.characterIds.forEach((characterId) =>
        performanceCharacterInsert.run(versionId, item.scriptPerformanceBeatId, characterId),
      );
    });
    const interactionInsert = this.#database.prepare(
      `INSERT INTO narrative_dialogue_interactions (
        structured_script_version_id, dialogue_interaction_id,
        anchor_dialogue_line_id, entrant_dialogue_line_id,
        timing_relation, interaction_intent, overlap_kind, overlap_qualitative,
        overlap_minimum_milliseconds, overlap_preferred_milliseconds,
        overlap_maximum_milliseconds, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    script.dialogueInteractions.forEach((item) => {
      const overlap = overlapColumns(item.overlapIntent);
      interactionInsert.run(
        versionId,
        item.dialogueInteractionId,
        item.anchorDialogueLineId,
        item.entrantDialogueLineId,
        item.timingRelation,
        item.interactionIntent,
        item.overlapIntent.kind,
        overlap.qualitative,
        overlap.minimum,
        overlap.preferred,
        overlap.maximum,
        item.reason,
      );
    });
  }

  #validateStoryReferences(
    input: NarrativeSaveStructuredScriptRequest['payload'],
    plotPlan: PlotPlanVersion,
  ): void {
    const plotScenes = new Map(plotPlan.sceneContracts.map((item) => [item.sceneContractId, item]));
    const scriptScenes = new Map(input.script.scenes.map((item) => [item.scriptSceneId, item]));
    const scriptBeats = new Map(input.script.scriptBeats.map((item) => [item.scriptBeatId, item]));
    for (const line of input.script.dialogueLines) {
      const beat = scriptBeats.get(line.scriptBeatId);
      const scene = beat === undefined ? undefined : scriptScenes.get(beat.scriptSceneId);
      const contract = scene === undefined ? undefined : plotScenes.get(scene.sceneContractId);
      if (contract === undefined) {
        throw new NarrativeError('VALIDATION_ERROR', 'Dialogue Scene Contract is invalid.');
      }
      if (!contract.presentCharacterIds.includes(line.speakerCharacterId)) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Dialogue speaker must be present in the mapped Scene Contract.',
        );
      }
      this.#assertEntityType(input.storyBaselineId, line.speakerCharacterId, 'nos.core.character');
      for (const propositionId of line.communicatedPropositionIds) {
        this.#assertProposition(input.storyBaselineId, propositionId);
        const allowed = contract.disclosureContract.allowedReveals.some(
          (item) => item.propositionId === propositionId,
        );
        if (
          !allowed ||
          contract.disclosureContract.mustNotRevealPropositionIds.includes(propositionId)
        ) {
          throw new NarrativeError(
            'VALIDATION_ERROR',
            'Dialogue disclosure is not allowed by the Scene Contract.',
          );
        }
      }
      this.#validateEvents(input, contract.forbiddenStoryEventIds, line.referencedStoryEventIds);
    }
    for (const action of input.script.actionBlocks) {
      const beat = scriptBeats.get(action.scriptBeatId);
      const scene = beat === undefined ? undefined : scriptScenes.get(beat.scriptSceneId);
      const contract = scene === undefined ? undefined : plotScenes.get(scene.sceneContractId);
      if (contract === undefined) {
        throw new NarrativeError('VALIDATION_ERROR', 'Action Scene Contract is invalid.');
      }
      this.#validateEvents(input, contract.forbiddenStoryEventIds, action.referencedStoryEventIds);
    }
    for (const performance of input.script.performanceBeats) {
      const beat = scriptBeats.get(performance.scriptBeatId);
      const scene = beat === undefined ? undefined : scriptScenes.get(beat.scriptSceneId);
      const contract = scene === undefined ? undefined : plotScenes.get(scene.sceneContractId);
      if (contract === undefined) {
        throw new NarrativeError('VALIDATION_ERROR', 'Performance Beat Scene Contract is invalid.');
      }
      for (const characterId of performance.characterIds) {
        if (!contract.presentCharacterIds.includes(characterId)) {
          throw new NarrativeError(
            'VALIDATION_ERROR',
            'Performance Beat Character must be present in the mapped Scene Contract.',
          );
        }
        this.#assertEntityType(input.storyBaselineId, characterId, 'nos.core.character');
      }
    }
  }

  #validateEvents(
    input: NarrativeSaveStructuredScriptRequest['payload'],
    forbidden: readonly string[],
    eventIds: readonly string[],
  ): void {
    for (const eventId of eventIds) {
      if (forbidden.includes(eventId)) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Script element references a forbidden Story Event.',
        );
      }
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
        throw new NarrativeError('VALIDATION_ERROR', 'Script Story Event is invalid.');
      }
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
      throw new NarrativeError('VALIDATION_ERROR', 'Dialogue speaker Character is invalid.');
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
      throw new NarrativeError('VALIDATION_ERROR', 'Dialogue Proposition is invalid.');
    }
  }

  #assertPlotCoordinates(
    input: NarrativeSaveStructuredScriptRequest['payload'],
    plotPlan: PlotPlanVersion,
  ): void {
    if (
      plotPlan.projectId !== input.projectId ||
      plotPlan.plotPlanVersionId !== input.plotPlanVersionId ||
      plotPlan.storyBaseline.storyBaselineId !== input.storyBaselineId ||
      plotPlan.canonScopeId !== input.canonScopeId ||
      plotPlan.branchId !== input.branchId ||
      plotPlan.realityFrameId !== input.realityFrameId
    ) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Structured Script coordinates do not match the locked Plot Plan.',
      );
    }
  }

  #recordSave(
    input: NarrativeSaveStructuredScriptRequest['payload'],
    ids: ScriptMutationIds,
    narrativeProjectId: string,
    narrativeRealizationId: string,
    fingerprint: string,
    contentHash: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_script_commands (
          idempotency_key, narrative_project_id, operation, intent_fingerprint,
          result_structured_script_version_id, created_at
        ) VALUES (?, ?, 'saveStructuredScriptVersion', ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        narrativeProjectId,
        fingerprint,
        ids.structuredScriptVersionId,
        ids.occurredAt,
      );
    const payload = json({
      actionBlockCount: input.script.actionBlocks.length,
      contentHash,
      dialogueLineCount: input.script.dialogueLines.length,
      dialogueInteractionCount: input.script.dialogueInteractions.length,
      narrativeRealizationId,
      sceneCount: input.script.scenes.length,
      performanceBeatCount: input.script.performanceBeats.length,
      scriptBeatCount: input.script.scriptBeats.length,
      structuredScriptVersionId: ids.structuredScriptVersionId,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_script_audit_log (
          audit_id, project_id, narrative_project_id, structured_script_version_id,
          script_change_set_id, event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, 'StructuredScriptVersionSaved', ?, ?)`,
      )
      .run(
        ids.auditId,
        this.#projectId,
        narrativeProjectId,
        ids.structuredScriptVersionId,
        ids.scriptChangeSetId,
        ids.occurredAt,
        payload,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_script_outbox (
          event_id, project_id, narrative_project_id, structured_script_version_id,
          script_change_set_id, event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, 'StructuredScriptVersionSaved', ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.#projectId,
        narrativeProjectId,
        ids.structuredScriptVersionId,
        ids.scriptChangeSetId,
        ids.occurredAt,
        payload,
      );
  }

  #readVersion(versionId: string): StructuredScriptVersion {
    const row = this.#database
      .prepare(
        `SELECT version.structured_script_version_id AS structuredScriptVersionId,
          version.narrative_realization_id AS narrativeRealizationId,
          version.version, version.project_id AS projectId,
          version.plot_plan_version_id AS plotPlanVersionId,
          version.story_baseline_id AS storyBaselineId,
          version.canon_scope_id AS canonScopeId, version.branch_id AS branchId,
          version.reality_frame_id AS realityFrameId, version.title, version.language,
          version.reason, version.content_hash AS contentHash,
          version.created_at AS createdAt
        FROM narrative_structured_script_versions version
        JOIN narrative_realizations realization
          ON realization.narrative_realization_id = version.narrative_realization_id
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = realization.narrative_project_id
        WHERE version.structured_script_version_id = ? AND narrative.project_id = ?`,
      )
      .get(versionId, this.#projectId) as ScriptVersionRow | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Script Version was not found.');
    const changeSet = this.#database
      .prepare(
        `SELECT script_change_set_id AS scriptChangeSetId,
          from_structured_script_version_id AS fromStructuredScriptVersionId,
          to_structured_script_version_id AS toStructuredScriptVersionId,
          reason, actor, created_at AS createdAt
        FROM narrative_script_change_sets WHERE to_structured_script_version_id = ?`,
      )
      .get(versionId) as ScriptChangeSetRow | undefined;
    if (changeSet === undefined) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Script ChangeSet is missing.');
    }
    const metadata = { createdAt: row.createdAt, createdBy: 'user' as const, version: row.version };
    return structuredScriptVersionSchema.parse({
      actionBlocks: this.#readActions(versionId).map((item) => ({ ...item, ...metadata })),
      branchId: row.branchId,
      canonScopeId: row.canonScopeId,
      contentHash: row.contentHash,
      createdAt: row.createdAt,
      createdBy: 'user',
      dialogueInteractions: this.#readDialogueInteractions(versionId).map((item) => ({
        ...item,
        ...metadata,
      })),
      dialogueLines: this.#readDialogue(versionId).map((item) => ({ ...item, ...metadata })),
      language: row.language,
      narrativeRealizationId: row.narrativeRealizationId,
      plotPlanVersionId: row.plotPlanVersionId,
      projectId: row.projectId,
      realityFrameId: row.realityFrameId,
      reason: row.reason,
      reviewStatus: 'draft',
      performanceBeats: this.#readPerformanceBeats(versionId).map((item) => ({
        ...item,
        ...metadata,
      })),
      scenes: this.#readScenes(versionId).map((item) => ({ ...item, ...metadata })),
      scriptBeats: this.#readBeats(versionId).map((item) => ({ ...item, ...metadata })),
      scriptChangeSet: changeSet,
      storyBaseline: this.#readStoryBaseline(row.storyBaselineId),
      structuredScriptVersionId: row.structuredScriptVersionId,
      title: row.title,
      version: row.version,
    });
  }

  #readScenes(versionId: string): StructuredScriptDraft['scenes'] {
    return this.#rows('narrative_script_scenes', 'scene_order', versionId).map((row) =>
      scriptSceneDraftSchema.parse({
        entryText: row.entry_text,
        exitText: row.exit_text,
        heading: row.heading,
        order: row.scene_order,
        productionNotes: row.production_notes,
        sceneContractId: row.scene_contract_id,
        scriptSceneId: row.script_scene_id,
        summary: row.summary,
      }),
    );
  }

  #readBeats(versionId: string): StructuredScriptDraft['scriptBeats'] {
    return this.#rows('narrative_script_beats', 'script_scene_id, beat_order', versionId).map(
      (row) =>
        scriptBeatDraftSchema.parse({
          beatContractId: row.beat_contract_id,
          order: row.beat_order,
          realizationSummary: row.realization_summary,
          scriptBeatId: row.script_beat_id,
          scriptSceneId: row.script_scene_id,
        }),
    );
  }

  #readActions(versionId: string): StructuredScriptDraft['actionBlocks'] {
    return this.#rows(
      'narrative_script_action_blocks',
      'script_beat_id, element_order',
      versionId,
    ).map((row) =>
      scriptActionBlockDraftSchema.parse({
        order: row.element_order,
        referencedStoryEventIds: parseJson(row.referenced_story_event_ids_json),
        scriptActionBlockId: row.script_action_block_id,
        scriptBeatId: row.script_beat_id,
        text: row.text,
      }),
    );
  }

  #readDialogue(versionId: string): StructuredScriptDraft['dialogueLines'] {
    const rows = this.#database
      .prepare(
        `SELECT line.*, performance.continuation_of_dialogue_line_id,
          performance.speech_presentation_intent
        FROM narrative_dialogue_lines line
        JOIN narrative_dialogue_line_performance performance
          ON performance.structured_script_version_id = line.structured_script_version_id
          AND performance.dialogue_line_id = line.dialogue_line_id
        WHERE line.structured_script_version_id = ?
        ORDER BY line.script_beat_id, line.element_order`,
      )
      .all(versionId) as readonly JsonRow[];
    return rows.map(
      (row) =>
        dialogueLineDraftSchema.parse({
          communicatedPropositionIds: parseJson(row.communicated_proposition_ids_json),
          continuationOfDialogueLineId: row.continuation_of_dialogue_line_id,
          deliveryIntent: row.delivery_intent,
          dialogueLineId: row.dialogue_line_id,
          emotionalIntent: row.emotional_intent,
          isVoiceOver: row.is_voice_over === 1,
          language: row.language,
          order: row.element_order,
          referencedStoryEventIds: parseJson(row.referenced_story_event_ids_json),
          scriptBeatId: row.script_beat_id,
          speakerCharacterId: row.speaker_character_id,
          speechPresentationIntent: row.speech_presentation_intent,
          targetDurationMilliseconds: row.target_duration_milliseconds,
          text: row.text,
        }),
    );
  }

  #readPerformanceBeats(versionId: string): StructuredScriptDraft['performanceBeats'] {
    return this.#rows(
      'narrative_script_performance_beats',
      'script_beat_id, element_order',
      versionId,
    ).map((row) =>
      scriptPerformanceBeatDraftSchema.parse({
        actionBlockId: row.action_block_id,
        audibility: row.audibility,
        characterIds: this.#database
          .prepare(
            `SELECT character_id AS characterId
            FROM narrative_script_performance_beat_characters
            WHERE structured_script_version_id = ? AND script_performance_beat_id = ?
            ORDER BY character_id`,
          )
          .all(versionId, row.script_performance_beat_id)
          .map((item) => (item as { readonly characterId: string }).characterId),
        durationIntent: readDurationIntent(row),
        kind: row.performance_kind,
        note: row.note,
        order: row.element_order,
        scriptBeatId: row.script_beat_id,
        scriptPerformanceBeatId: row.script_performance_beat_id,
      }),
    );
  }

  #readDialogueInteractions(versionId: string): StructuredScriptDraft['dialogueInteractions'] {
    return this.#rows(
      'narrative_dialogue_interactions',
      'anchor_dialogue_line_id, entrant_dialogue_line_id',
      versionId,
    ).map((row) =>
      dialogueInteractionDraftSchema.parse({
        anchorDialogueLineId: row.anchor_dialogue_line_id,
        dialogueInteractionId: row.dialogue_interaction_id,
        entrantDialogueLineId: row.entrant_dialogue_line_id,
        interactionIntent: row.interaction_intent,
        overlapIntent: readOverlapIntent(row),
        reason: row.reason,
        timingRelation: row.timing_relation,
      }),
    );
  }

  #rows(table: string, orderBy: string, versionId: string): readonly JsonRow[] {
    return this.#database
      .prepare(`SELECT * FROM ${table} WHERE structured_script_version_id = ? ORDER BY ${orderBy}`)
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

  #requireNarrativeContext(): NarrativeContextRow {
    const row = this.#database
      .prepare(
        `SELECT narrative.narrative_project_id AS narrativeProjectId,
          narrative.mode, narrative.target_canon_scope_id AS canonScopeId,
          narrative.current_story_baseline_id AS currentStoryBaselineId
        FROM narrative_projects narrative WHERE narrative.project_id = ?`,
      )
      .get(this.#projectId) as NarrativeContextRow | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Narrative was not initialized.');
    return row;
  }

  #requireScriptContext(narrativeRealizationId: string): ScriptContextRow {
    const row = this.#findScriptContext(narrativeRealizationId);
    if (row === undefined)
      throw new NarrativeError('NOT_FOUND', 'Structured Script was not found.');
    return row;
  }

  #findScriptContext(narrativeRealizationId: string): ScriptContextRow | undefined {
    const row = this.#database
      .prepare(
        `SELECT script.narrative_realization_id AS narrativeRealizationId,
          script.current_structured_script_version_id AS currentStructuredScriptVersionId
        FROM narrative_structured_scripts script
        JOIN narrative_realizations realization
          ON realization.narrative_realization_id = script.narrative_realization_id
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = realization.narrative_project_id
        WHERE script.narrative_realization_id = ? AND narrative.project_id = ?`,
      )
      .get(narrativeRealizationId, this.#projectId) as ScriptContextRow | undefined;
    return row;
  }

  #requireScreenplayRealization(narrativeRealizationId: string): void {
    const row = this.#database
      .prepare(
        `SELECT realization.narrative_realization_id
        FROM narrative_realizations realization
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = realization.narrative_project_id
        WHERE realization.narrative_realization_id = ?
          AND narrative.project_id = ?
          AND realization.realization_type = 'screenplay'`,
      )
      .get(narrativeRealizationId, this.#projectId);
    if (row === undefined) {
      throw new NarrativeError('NOT_FOUND', 'Screenplay realization was not found.');
    }
  }

  #findReceipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT intent_fingerprint AS intentFingerprint,
          result_structured_script_version_id AS resultStructuredScriptVersionId
        FROM narrative_script_commands WHERE idempotency_key = ?`,
      )
      .get(idempotencyKey) as ReceiptRow | undefined;
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId) {
      throw new NarrativeError('VALIDATION_ERROR', 'Project scope does not match request.');
    }
  }
}

function json(value: unknown): string {
  return JSON.stringify(value);
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Stored Structured Script JSON is invalid.');
  }
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Stored Structured Script JSON is invalid.');
  }
}

function durationColumns(
  intent: StructuredScriptDraft['performanceBeats'][number]['durationIntent'],
): {
  readonly maximum: number | null;
  readonly minimum: number | null;
  readonly preferred: number | null;
  readonly qualitative: string | null;
} {
  if (intent.kind === 'qualitative') {
    return { maximum: null, minimum: null, preferred: null, qualitative: intent.value };
  }
  if (intent.kind === 'milliseconds') {
    return {
      maximum: intent.maximum,
      minimum: intent.minimum,
      preferred: intent.preferred,
      qualitative: null,
    };
  }
  return { maximum: null, minimum: null, preferred: null, qualitative: null };
}

function overlapColumns(
  intent: StructuredScriptDraft['dialogueInteractions'][number]['overlapIntent'],
): {
  readonly maximum: number | null;
  readonly minimum: number | null;
  readonly preferred: number | null;
  readonly qualitative: string | null;
} {
  if (intent.kind === 'qualitative') {
    return { maximum: null, minimum: null, preferred: null, qualitative: intent.value };
  }
  if (intent.kind === 'milliseconds') {
    return {
      maximum: intent.maximum,
      minimum: intent.minimum,
      preferred: intent.preferred,
      qualitative: null,
    };
  }
  return { maximum: null, minimum: null, preferred: null, qualitative: null };
}

function readDurationIntent(row: JsonRow): unknown {
  if (row.duration_kind === 'qualitative') {
    return { kind: 'qualitative', value: row.duration_qualitative };
  }
  if (row.duration_kind === 'milliseconds') {
    return {
      kind: 'milliseconds',
      maximum: row.duration_maximum_milliseconds,
      minimum: row.duration_minimum_milliseconds,
      preferred: row.duration_preferred_milliseconds,
    };
  }
  return { kind: 'unspecified' };
}

function readOverlapIntent(row: JsonRow): unknown {
  if (row.overlap_kind === 'qualitative') {
    return { kind: 'qualitative', value: row.overlap_qualitative };
  }
  if (row.overlap_kind === 'milliseconds') {
    return {
      kind: 'milliseconds',
      maximum: row.overlap_maximum_milliseconds,
      minimum: row.overlap_minimum_milliseconds,
      preferred: row.overlap_preferred_milliseconds,
    };
  }
  return { kind: 'unspecified' };
}
