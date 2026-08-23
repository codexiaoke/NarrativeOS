import path from 'node:path';

import {
  audienceDisclosureSnapshotSchema,
  audienceDisclosureStateSchema,
  characterEpistemicStateSchema,
  characterKnowledgeSnapshotSchema,
  cognitionMutationResultSchema,
  propositionVersionSchema,
  storyGraphBaselineSchema,
  type AudienceDisclosureSnapshot,
  type AudienceDisclosureState,
  type CharacterEpistemicState,
  type CharacterKnowledgeSnapshot,
  type CognitionMutationResult,
  type NarrativeCreatePropositionRequest,
  type NarrativeGetAudienceDisclosureRequest,
  type NarrativeGetCharacterKnowledgeRequest,
  type NarrativeSetAudienceDisclosureStateRequest,
  type NarrativeSetCharacterEpistemicStateRequest,
  type PropositionVersion,
  type StoryEvidenceInput,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { CognitionMutationIds } from '../application/narrative-cognition-service';
import type { ProjectScope } from '../application/ports';
import { NarrativeError, narrativeIntentFingerprint } from '../domain/narrative';

type CognitionOperation =
  'createProposition' | 'setAudienceDisclosureState' | 'setCharacterEpistemicState';
type CognitionEventType =
  'AudienceDisclosureStateSet' | 'CharacterEpistemicStateSet' | 'PropositionCreated';

interface ContextRow {
  readonly canonScopeId: string;
  readonly currentStoryBaselineId: string;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly narrativeProjectId: string;
  readonly ontologyReleaseId: string;
  readonly storyDesignVersionId: string;
  readonly version: number;
}
interface BaselineRow {
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly factChangeSetId: string | null;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly ontologyReleaseId: 'core:narrative:v1';
  readonly parentStoryBaselineId: string | null;
  readonly storyBaselineId: string;
  readonly storyDesignVersionId: string;
  readonly version: number;
}
interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: CognitionOperation;
  readonly resultRecordId: string;
  readonly resultStoryBaselineId: string;
}
interface PropositionRow {
  readonly canonScopeId: string;
  readonly canonicalExpression: string;
  readonly createdAt: string;
  readonly objectId: string | null;
  readonly objectKind: 'entity' | 'event' | null;
  readonly ontologyReleaseId: 'core:narrative:v1';
  readonly predicateDefinitionId: string;
  readonly predicateKind: 'field' | 'relation';
  readonly propositionId: string;
  readonly propositionVersionId: string;
  readonly reviewStatus: 'accepted';
  readonly scalarKind: 'boolean' | 'decimal' | 'integer' | 'string' | null;
  readonly scalarValueJson: string | null;
  readonly subjectId: string;
  readonly subjectKind: 'entity' | 'event';
  readonly version: number;
}
interface EpistemicRow {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly causeKind: 'author_decision' | 'story_event';
  readonly causeNote: string | null;
  readonly causeStoryEventId: string | null;
  readonly cognitiveCause: CharacterEpistemicState['cause'] extends {
    readonly cognitiveCause: infer Cause;
  }
    ? Cause | null
    : string | null;
  readonly confidence: number;
  readonly createdAt: string;
  readonly endedAtWorldOrdinal: number | null;
  readonly epistemicStateId: string;
  readonly holderCharacterId: string;
  readonly propositionId: string;
  readonly realityFrameId: string;
  readonly reviewStatus: 'accepted';
  readonly stance: CharacterEpistemicState['stance'];
  readonly supersedesEpistemicStateId: string | null;
  readonly worldEndOrdinal: number | null;
  readonly worldStartOrdinal: number;
}
interface DisclosureRow {
  readonly audienceScope: 'general';
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly disclosureState: AudienceDisclosureState['disclosureState'];
  readonly disclosureStateId: string;
  readonly discourseEndOrdinal: number | null;
  readonly discourseStartOrdinal: number;
  readonly endedAtDiscourseOrdinal: number | null;
  readonly propositionId: string;
  readonly realityFrameId: string;
  readonly reviewStatus: 'accepted';
  readonly sourceKind: 'author_decision' | 'story_event';
  readonly sourceNote: string | null;
  readonly sourceStoryEventId: string | null;
  readonly supersedesDisclosureStateId: string | null;
}
interface EvidenceRow {
  readonly evidenceId: string;
  readonly kind: 'author_decision' | 'source_document';
  readonly locatorLabel: string | null;
  readonly note: string | null;
  readonly ownerId: string;
  readonly sourceDocumentVersionId: string | null;
}

export class SqliteNarrativeCognitionRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteNarrativeCognitionRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get('0010_project_epistemic_disclosure');
    if (migration === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Narrative cognition storage is unavailable.');
    }
    return new SqliteNarrativeCognitionRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public createProposition(
    input: NarrativeCreatePropositionRequest['payload'],
    ids: CognitionMutationIds,
  ): Promise<CognitionMutationResult> {
    return this.#mutate(input, ids, 'createProposition', 'PropositionCreated', () => {
      this.#validateClaim(ids.storyBaselineId, input.canonScopeId, input.claim);
      this.#validateEvidence(input.evidence);
      const claim = input.claim;
      this.#database
        .prepare(
          `INSERT INTO narrative_propositions (
            proposition_id, narrative_project_id, canon_scope_id, created_at
          ) SELECT ?, narrative_project_id, ?, ? FROM narrative_projects WHERE project_id = ?`,
        )
        .run(ids.recordId, input.canonScopeId, ids.occurredAt, this.#projectId);
      this.#database
        .prepare(
          `INSERT INTO narrative_proposition_versions (
            proposition_version_id, proposition_id, version, canonical_expression,
            subject_kind, subject_id, predicate_kind, predicate_definition_id,
            object_kind, object_id, scalar_kind, scalar_value_json,
            ontology_release_id, review_status, created_by, created_at
          ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            'core:narrative:v1', 'accepted', 'user', ?)`,
        )
        .run(
          ids.recordVersionId,
          ids.recordId,
          input.canonicalExpression,
          claim.subject.kind,
          nodeId(claim.subject),
          claim.predicateKind,
          claim.predicateDefinitionId,
          claim.predicateKind === 'relation' ? claim.object.kind : null,
          claim.predicateKind === 'relation' ? nodeId(claim.object) : null,
          claim.predicateKind === 'field' ? claim.scalarValue.kind : null,
          claim.predicateKind === 'field' ? JSON.stringify(claim.scalarValue.value) : null,
          ids.occurredAt,
        );
      this.#insertEvidence('proposition', ids.recordId, input.evidence, ids.evidenceIds);
      this.#database
        .prepare(
          `INSERT INTO story_baseline_proposition_versions (
            story_baseline_id, proposition_id, proposition_version_id
          ) VALUES (?, ?, ?)`,
        )
        .run(ids.storyBaselineId, ids.recordId, ids.recordVersionId);
    });
  }

  public setCharacterEpistemicState(
    input: NarrativeSetCharacterEpistemicStateRequest['payload'],
    ids: CognitionMutationIds,
  ): Promise<CognitionMutationResult> {
    return this.#mutate(
      input,
      ids,
      'setCharacterEpistemicState',
      'CharacterEpistemicStateSet',
      () => {
        this.#assertCoordinates(
          ids.storyBaselineId,
          input.canonScopeId,
          input.branchId,
          input.realityFrameId,
        );
        const holderType = this.#requireNodeType(ids.storyBaselineId, input.canonScopeId, {
          kind: 'entity',
          storyEntityId: input.holderCharacterId,
        });
        if (holderType !== 'nos.core.character') {
          throw new NarrativeError('VALIDATION_ERROR', 'Epistemic holder must be a Character.');
        }
        this.#requireProposition(ids.storyBaselineId, input.canonScopeId, input.propositionId);
        this.#validateCause(
          ids.storyBaselineId,
          input.canonScopeId,
          input.branchId,
          input.realityFrameId,
          input.cause,
        );
        this.#validateEvidence(input.evidence);
        if (input.supersedesEpistemicStateId !== null) {
          const previous = this.#requireEpistemicState(
            ids.storyBaselineId,
            input,
            input.supersedesEpistemicStateId,
          );
          this.#validateTransitionOrdinal(
            previous.worldStartOrdinal,
            previous.worldEndOrdinal,
            previous.endedAtWorldOrdinal,
            input.worldRange.startOrdinal,
          );
          this.#database
            .prepare(
              `INSERT INTO narrative_epistemic_state_terminations (
                termination_id, epistemic_state_id, end_world_ordinal, created_by, created_at
              ) VALUES (?, ?, ?, 'user', ?)`,
            )
            .run(
              ids.terminationId,
              input.supersedesEpistemicStateId,
              input.worldRange.startOrdinal,
              ids.occurredAt,
            );
          this.#database
            .prepare(
              `INSERT INTO story_baseline_epistemic_terminations (
                story_baseline_id, termination_id
              ) VALUES (?, ?)`,
            )
            .run(ids.storyBaselineId, ids.terminationId);
        }
        this.#assertNoEpistemicOverlap(ids.storyBaselineId, input);
        const cause = input.cause;
        this.#database
          .prepare(
            `INSERT INTO narrative_character_epistemic_states (
              epistemic_state_id, narrative_project_id, canon_scope_id,
              holder_character_id, proposition_id, stance, branch_id, reality_frame_id,
              world_start_ordinal, world_end_ordinal, cause_kind, cognitive_cause,
              cause_story_event_id, cause_note, confidence, review_status,
              supersedes_epistemic_state_id, created_by, created_at
            ) SELECT ?, narrative_project_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              'accepted', ?, 'user', ? FROM narrative_projects WHERE project_id = ?`,
          )
          .run(
            ids.recordId,
            input.canonScopeId,
            input.holderCharacterId,
            input.propositionId,
            input.stance,
            input.branchId,
            input.realityFrameId,
            input.worldRange.startOrdinal,
            input.worldRange.endOrdinal,
            cause.kind,
            cause.kind === 'story_event' ? cause.cognitiveCause : null,
            cause.kind === 'story_event' ? cause.storyEventId : null,
            cause.kind === 'author_decision' ? cause.note : null,
            input.confidence,
            input.supersedesEpistemicStateId,
            ids.occurredAt,
            this.#projectId,
          );
        this.#insertEvidence('epistemic_state', ids.recordId, input.evidence, ids.evidenceIds);
        this.#database
          .prepare(
            `INSERT INTO story_baseline_epistemic_states (
              story_baseline_id, epistemic_state_id
            ) VALUES (?, ?)`,
          )
          .run(ids.storyBaselineId, ids.recordId);
      },
    );
  }

  public setAudienceDisclosureState(
    input: NarrativeSetAudienceDisclosureStateRequest['payload'],
    ids: CognitionMutationIds,
  ): Promise<CognitionMutationResult> {
    return this.#mutate(
      input,
      ids,
      'setAudienceDisclosureState',
      'AudienceDisclosureStateSet',
      () => {
        this.#assertCoordinates(
          ids.storyBaselineId,
          input.canonScopeId,
          input.branchId,
          input.realityFrameId,
        );
        this.#requireProposition(ids.storyBaselineId, input.canonScopeId, input.propositionId);
        this.#validateDisclosureSource(
          ids.storyBaselineId,
          input.canonScopeId,
          input.branchId,
          input.realityFrameId,
          input.source,
        );
        this.#validateEvidence(input.evidence);
        if (input.supersedesDisclosureStateId !== null) {
          const previous = this.#requireDisclosureState(
            ids.storyBaselineId,
            input,
            input.supersedesDisclosureStateId,
          );
          this.#validateTransitionOrdinal(
            previous.discourseStartOrdinal,
            previous.discourseEndOrdinal,
            previous.endedAtDiscourseOrdinal,
            input.discourseRange.startOrdinal,
          );
          this.#database
            .prepare(
              `INSERT INTO narrative_disclosure_state_terminations (
                termination_id, disclosure_state_id, end_discourse_ordinal,
                created_by, created_at
              ) VALUES (?, ?, ?, 'user', ?)`,
            )
            .run(
              ids.terminationId,
              input.supersedesDisclosureStateId,
              input.discourseRange.startOrdinal,
              ids.occurredAt,
            );
          this.#database
            .prepare(
              `INSERT INTO story_baseline_disclosure_terminations (
                story_baseline_id, termination_id
              ) VALUES (?, ?)`,
            )
            .run(ids.storyBaselineId, ids.terminationId);
        }
        this.#assertNoDisclosureOverlap(ids.storyBaselineId, input);
        const source = input.source;
        this.#database
          .prepare(
            `INSERT INTO narrative_audience_disclosure_states (
              disclosure_state_id, narrative_project_id, canon_scope_id,
              audience_scope, proposition_id, disclosure_state, branch_id, reality_frame_id,
              discourse_start_ordinal, discourse_end_ordinal, source_kind,
              source_story_event_id, source_note, review_status,
              supersedes_disclosure_state_id, created_by, created_at
            ) SELECT ?, narrative_project_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
              'accepted', ?, 'user', ? FROM narrative_projects WHERE project_id = ?`,
          )
          .run(
            ids.recordId,
            input.canonScopeId,
            input.audienceScope,
            input.propositionId,
            input.disclosureState,
            input.branchId,
            input.realityFrameId,
            input.discourseRange.startOrdinal,
            input.discourseRange.endOrdinal,
            source.kind,
            source.kind === 'story_event' ? source.storyEventId : null,
            source.kind === 'author_decision' ? source.note : null,
            input.supersedesDisclosureStateId,
            ids.occurredAt,
            this.#projectId,
          );
        this.#insertEvidence('disclosure_state', ids.recordId, input.evidence, ids.evidenceIds);
        this.#database
          .prepare(
            `INSERT INTO story_baseline_disclosure_states (
              story_baseline_id, disclosure_state_id
            ) VALUES (?, ?)`,
          )
          .run(ids.storyBaselineId, ids.recordId);
      },
    );
  }

  public getCharacterKnowledge(
    input: NarrativeGetCharacterKnowledgeRequest['payload'],
  ): Promise<CharacterKnowledgeSnapshot> {
    this.#assertProject(input.projectId);
    const baseline = this.#readBaseline(input.storyBaselineId);
    this.#assertQueryContext(input, baseline);
    const states = this.#readEpistemicStates(input.storyBaselineId).filter(
      (state) =>
        state.branchId === input.branchId &&
        state.realityFrameId === input.realityFrameId &&
        effectiveAt(
          state.worldRange.startOrdinal,
          state.endedAtWorldOrdinal ?? state.worldRange.endOrdinal,
          input.worldOrdinal,
        ) &&
        (input.reviewScope === 'all' || state.reviewStatus === 'accepted') &&
        (input.characterIds.length === 0 || input.characterIds.includes(state.holderCharacterId)) &&
        (input.propositionIds.length === 0 || input.propositionIds.includes(state.propositionId)),
    );
    const propositionIds = new Set([
      ...input.propositionIds,
      ...states.map((state) => state.propositionId),
    ]);
    const propositions = this.#readPropositions(input.storyBaselineId).filter(
      (proposition) => propositionIds.size === 0 || propositionIds.has(proposition.propositionId),
    );
    return Promise.resolve(
      characterKnowledgeSnapshotSchema.parse({
        baseline,
        conflicts: epistemicConflicts(states),
        cursor: input,
        propositions,
        states,
      }),
    );
  }

  public getAudienceDisclosure(
    input: NarrativeGetAudienceDisclosureRequest['payload'],
  ): Promise<AudienceDisclosureSnapshot> {
    this.#assertProject(input.projectId);
    const baseline = this.#readBaseline(input.storyBaselineId);
    this.#assertQueryContext(input, baseline);
    const states = this.#readDisclosureStates(input.storyBaselineId).filter(
      (state) =>
        state.branchId === input.branchId &&
        state.realityFrameId === input.realityFrameId &&
        state.audienceScope === input.audienceScope &&
        effectiveAt(
          state.discourseRange.startOrdinal,
          state.endedAtDiscourseOrdinal ?? state.discourseRange.endOrdinal,
          input.discourseOrdinal,
        ) &&
        (input.reviewScope === 'all' || state.reviewStatus === 'accepted') &&
        (input.propositionIds.length === 0 || input.propositionIds.includes(state.propositionId)),
    );
    const propositionIds = new Set([
      ...input.propositionIds,
      ...states.map((state) => state.propositionId),
    ]);
    const propositions = this.#readPropositions(input.storyBaselineId).filter(
      (proposition) => propositionIds.size === 0 || propositionIds.has(proposition.propositionId),
    );
    return Promise.resolve(
      audienceDisclosureSnapshotSchema.parse({
        baseline,
        conflicts: disclosureConflicts(states),
        cursor: input,
        propositions,
        states,
      }),
    );
  }

  #mutate(
    input: {
      readonly canonScopeId: string;
      readonly expectedStoryBaselineId: string;
      readonly idempotencyKey: string;
      readonly projectId: string;
      readonly reason: string;
    },
    ids: CognitionMutationIds,
    operation: CognitionOperation,
    eventType: CognitionEventType,
    write: () => void,
  ): Promise<CognitionMutationResult> {
    this.#assertProject(input.projectId);
    const intent: Record<string, unknown> = { ...input };
    delete intent.idempotencyKey;
    const fingerprint = narrativeIntentFingerprint(intent);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#findReceipt(input.idempotencyKey);
        if (receipt !== undefined) {
          if (receipt.operation !== operation || receipt.intentFingerprint !== fingerprint) {
            throw new NarrativeError(
              'CONFLICT',
              'Idempotency key was already used for a different cognition mutation.',
            );
          }
          return this.#readMutationResult(
            receipt.resultStoryBaselineId,
            receipt.resultRecordId,
            operation,
          );
        }
        const context = this.#requireContext();
        if (
          context.currentStoryBaselineId !== input.expectedStoryBaselineId ||
          context.canonScopeId !== input.canonScopeId
        ) {
          throw new NarrativeError('CONFLICT', 'Story Baseline changed or Canon is not writable.');
        }
        this.#advanceBaseline(context, input, ids);
        write();
        this.#recordMutation(
          input.idempotencyKey,
          fingerprint,
          operation,
          eventType,
          input.reason,
          ids,
          context.narrativeProjectId,
        );
        return this.#readMutationResult(ids.storyBaselineId, ids.recordId, operation);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Narrative cognition mutation failed.', false, {
        cause: error,
      });
    }
  }

  #advanceBaseline(
    context: ContextRow,
    input: { readonly canonScopeId: string; readonly reason: string },
    ids: CognitionMutationIds,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO story_baselines (
          story_baseline_id, narrative_project_id, canon_scope_id,
          story_design_version_id, version, main_branch_id, ontology_version_key,
          created_at, main_reality_frame_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ids.storyBaselineId,
        context.narrativeProjectId,
        input.canonScopeId,
        context.storyDesignVersionId,
        context.version + 1,
        context.mainBranchId,
        context.ontologyReleaseId,
        ids.occurredAt,
        context.mainRealityFrameId,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_fact_change_sets (
          fact_change_set_id, narrative_project_id, canon_scope_id,
          from_story_baseline_id, to_story_baseline_id, reason, actor, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        ids.factChangeSetId,
        context.narrativeProjectId,
        input.canonScopeId,
        context.currentStoryBaselineId,
        ids.storyBaselineId,
        input.reason,
        ids.occurredAt,
      );
    this.#database
      .prepare(
        `INSERT INTO story_graph_baselines (
          story_baseline_id, narrative_project_id, canon_scope_id,
          parent_story_baseline_id, fact_change_set_id, main_branch_id,
          main_reality_frame_id, ontology_release_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ids.storyBaselineId,
        context.narrativeProjectId,
        input.canonScopeId,
        context.currentStoryBaselineId,
        ids.factChangeSetId,
        context.mainBranchId,
        context.mainRealityFrameId,
        context.ontologyReleaseId,
      );
    for (const [table, columns] of BASELINE_MEMBERSHIPS) {
      this.#database
        .prepare(
          `INSERT INTO ${table} (story_baseline_id, ${columns.join(', ')})
          SELECT ?, ${columns.join(', ')} FROM ${table} WHERE story_baseline_id = ?`,
        )
        .run(ids.storyBaselineId, context.currentStoryBaselineId);
    }
    const update = this.#database
      .prepare(
        `UPDATE narrative_projects SET current_story_baseline_id = ?
        WHERE narrative_project_id = ? AND current_story_baseline_id = ?`,
      )
      .run(ids.storyBaselineId, context.narrativeProjectId, context.currentStoryBaselineId);
    if (update.changes !== 1) {
      throw new NarrativeError('CONFLICT', 'Story Baseline changed concurrently.');
    }
  }

  #recordMutation(
    idempotencyKey: string,
    fingerprint: string,
    operation: CognitionOperation,
    eventType: CognitionEventType,
    reason: string,
    ids: CognitionMutationIds,
    narrativeProjectId: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_cognition_commands (
          idempotency_key, narrative_project_id, operation, intent_fingerprint,
          result_story_baseline_id, result_record_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        idempotencyKey,
        narrativeProjectId,
        operation,
        fingerprint,
        ids.storyBaselineId,
        ids.recordId,
        ids.occurredAt,
      );
    const payload = JSON.stringify({
      factChangeSetId: ids.factChangeSetId,
      reason,
      recordId: ids.recordId,
      storyBaselineId: ids.storyBaselineId,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_cognition_audit_log (
          audit_id, project_id, narrative_project_id, fact_change_set_id,
          event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ids.auditId,
        this.#projectId,
        narrativeProjectId,
        ids.factChangeSetId,
        eventType,
        ids.occurredAt,
        payload,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_cognition_outbox (
          event_id, project_id, narrative_project_id, fact_change_set_id,
          event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.#projectId,
        narrativeProjectId,
        ids.factChangeSetId,
        eventType,
        ids.occurredAt,
        payload,
      );
  }

  #readMutationResult(
    storyBaselineId: string,
    recordId: string,
    operation: CognitionOperation,
  ): CognitionMutationResult {
    const baseline = this.#readBaseline(storyBaselineId);
    if (baseline.factChangeSetId === null || baseline.parentStoryBaselineId === null) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Cognition mutation result is incomplete.');
    }
    const changeSet = this.#database
      .prepare(
        `SELECT fact_change_set_id AS factChangeSetId,
          from_story_baseline_id AS fromStoryBaselineId,
          to_story_baseline_id AS toStoryBaselineId, reason, actor, created_at AS createdAt
        FROM narrative_fact_change_sets WHERE fact_change_set_id = ?`,
      )
      .get(baseline.factChangeSetId);
    return cognitionMutationResultSchema.parse({
      baseline,
      changeSet,
      changedAudienceDisclosureState:
        operation === 'setAudienceDisclosureState'
          ? this.#readDisclosureStates(storyBaselineId).find(
              (state) => state.disclosureStateId === recordId,
            )
          : null,
      changedCharacterEpistemicState:
        operation === 'setCharacterEpistemicState'
          ? this.#readEpistemicStates(storyBaselineId).find(
              (state) => state.epistemicStateId === recordId,
            )
          : null,
      changedProposition:
        operation === 'createProposition'
          ? this.#readPropositions(storyBaselineId).find(
              (proposition) => proposition.propositionId === recordId,
            )
          : null,
    });
  }

  #readBaseline(storyBaselineId: string) {
    const row = this.#database
      .prepare(
        `SELECT b.story_baseline_id AS storyBaselineId,
          b.canon_scope_id AS canonScopeId, b.story_design_version_id AS storyDesignVersionId,
          b.version, b.created_at AS createdAt,
          g.parent_story_baseline_id AS parentStoryBaselineId,
          g.fact_change_set_id AS factChangeSetId, g.main_branch_id AS mainBranchId,
          g.main_reality_frame_id AS mainRealityFrameId,
          g.ontology_release_id AS ontologyReleaseId
        FROM story_graph_baselines g
        JOIN story_baselines b ON b.story_baseline_id = g.story_baseline_id
        JOIN narrative_projects n ON n.narrative_project_id = g.narrative_project_id
        WHERE g.story_baseline_id = ? AND n.project_id = ?`,
      )
      .get(storyBaselineId, this.#projectId) as BaselineRow | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Story Baseline was not found.');
    return storyGraphBaselineSchema.parse(row);
  }

  #readPropositions(storyBaselineId: string): readonly PropositionVersion[] {
    const rows = this.#database
      .prepare(
        `SELECT p.proposition_id AS propositionId, p.canon_scope_id AS canonScopeId,
          v.proposition_version_id AS propositionVersionId, v.version,
          v.canonical_expression AS canonicalExpression,
          v.subject_kind AS subjectKind, v.subject_id AS subjectId,
          v.predicate_kind AS predicateKind,
          v.predicate_definition_id AS predicateDefinitionId,
          v.object_kind AS objectKind, v.object_id AS objectId,
          v.scalar_kind AS scalarKind, v.scalar_value_json AS scalarValueJson,
          v.ontology_release_id AS ontologyReleaseId,
          v.review_status AS reviewStatus, v.created_at AS createdAt
        FROM story_baseline_proposition_versions member
        JOIN narrative_propositions p ON p.proposition_id = member.proposition_id
        JOIN narrative_proposition_versions v
          ON v.proposition_version_id = member.proposition_version_id
        WHERE member.story_baseline_id = ? ORDER BY p.proposition_id`,
      )
      .all(storyBaselineId) as readonly PropositionRow[];
    const evidence = this.#readEvidence(
      'proposition',
      rows.map((row) => row.propositionId),
    );
    return rows.map((row) =>
      propositionVersionSchema.parse({
        canonScopeId: row.canonScopeId,
        canonicalExpression: row.canonicalExpression,
        claim:
          row.predicateKind === 'relation'
            ? {
                object: toNodeRef(row.objectKind ?? 'entity', row.objectId ?? ''),
                predicateDefinitionId: row.predicateDefinitionId,
                predicateKind: 'relation',
                subject: toNodeRef(row.subjectKind, row.subjectId),
              }
            : {
                predicateDefinitionId: row.predicateDefinitionId,
                predicateKind: 'field',
                scalarValue: {
                  kind: row.scalarKind,
                  value: JSON.parse(row.scalarValueJson ?? 'null') as unknown,
                },
                subject: toNodeRef(row.subjectKind, row.subjectId),
              },
        createdAt: row.createdAt,
        createdBy: 'user',
        evidence: evidence.filter((item) => item.ownerId === row.propositionId).map(mapEvidence),
        ontologyReleaseId: row.ontologyReleaseId,
        propositionId: row.propositionId,
        propositionVersionId: row.propositionVersionId,
        reviewStatus: row.reviewStatus,
        version: row.version,
      }),
    );
  }

  #readEpistemicStates(storyBaselineId: string): readonly CharacterEpistemicState[] {
    const rows = this.#database
      .prepare(
        `SELECT state.epistemic_state_id AS epistemicStateId,
          state.canon_scope_id AS canonScopeId,
          state.holder_character_id AS holderCharacterId,
          state.proposition_id AS propositionId, state.stance,
          state.branch_id AS branchId, state.reality_frame_id AS realityFrameId,
          state.world_start_ordinal AS worldStartOrdinal,
          state.world_end_ordinal AS worldEndOrdinal,
          state.cause_kind AS causeKind, state.cognitive_cause AS cognitiveCause,
          state.cause_story_event_id AS causeStoryEventId, state.cause_note AS causeNote,
          state.confidence, state.review_status AS reviewStatus,
          state.supersedes_epistemic_state_id AS supersedesEpistemicStateId,
          state.created_at AS createdAt,
          termination.end_world_ordinal AS endedAtWorldOrdinal
        FROM story_baseline_epistemic_states member
        JOIN narrative_character_epistemic_states state
          ON state.epistemic_state_id = member.epistemic_state_id
        LEFT JOIN narrative_epistemic_state_terminations termination
          ON termination.epistemic_state_id = state.epistemic_state_id
          AND EXISTS (
            SELECT 1 FROM story_baseline_epistemic_terminations bt
            WHERE bt.story_baseline_id = member.story_baseline_id
              AND bt.termination_id = termination.termination_id
          )
        WHERE member.story_baseline_id = ? ORDER BY state.epistemic_state_id`,
      )
      .all(storyBaselineId) as readonly EpistemicRow[];
    const evidence = this.#readEvidence(
      'epistemic_state',
      rows.map((row) => row.epistemicStateId),
    );
    return rows.map((row) =>
      characterEpistemicStateSchema.parse({
        branchId: row.branchId,
        canonScopeId: row.canonScopeId,
        cause:
          row.causeKind === 'author_decision'
            ? { kind: row.causeKind, note: row.causeNote }
            : {
                cognitiveCause: row.cognitiveCause,
                kind: row.causeKind,
                storyEventId: row.causeStoryEventId,
              },
        confidence: row.confidence,
        createdAt: row.createdAt,
        createdBy: 'user',
        endedAtWorldOrdinal: row.endedAtWorldOrdinal,
        epistemicStateId: row.epistemicStateId,
        evidence: evidence.filter((item) => item.ownerId === row.epistemicStateId).map(mapEvidence),
        holderCharacterId: row.holderCharacterId,
        propositionId: row.propositionId,
        realityFrameId: row.realityFrameId,
        reviewStatus: row.reviewStatus,
        stance: row.stance,
        supersedesEpistemicStateId: row.supersedesEpistemicStateId,
        worldRange: { endOrdinal: row.worldEndOrdinal, startOrdinal: row.worldStartOrdinal },
      }),
    );
  }

  #readDisclosureStates(storyBaselineId: string): readonly AudienceDisclosureState[] {
    const rows = this.#database
      .prepare(
        `SELECT state.disclosure_state_id AS disclosureStateId,
          state.canon_scope_id AS canonScopeId, state.audience_scope AS audienceScope,
          state.proposition_id AS propositionId, state.disclosure_state AS disclosureState,
          state.branch_id AS branchId, state.reality_frame_id AS realityFrameId,
          state.discourse_start_ordinal AS discourseStartOrdinal,
          state.discourse_end_ordinal AS discourseEndOrdinal,
          state.source_kind AS sourceKind,
          state.source_story_event_id AS sourceStoryEventId, state.source_note AS sourceNote,
          state.review_status AS reviewStatus,
          state.supersedes_disclosure_state_id AS supersedesDisclosureStateId,
          state.created_at AS createdAt,
          termination.end_discourse_ordinal AS endedAtDiscourseOrdinal
        FROM story_baseline_disclosure_states member
        JOIN narrative_audience_disclosure_states state
          ON state.disclosure_state_id = member.disclosure_state_id
        LEFT JOIN narrative_disclosure_state_terminations termination
          ON termination.disclosure_state_id = state.disclosure_state_id
          AND EXISTS (
            SELECT 1 FROM story_baseline_disclosure_terminations bt
            WHERE bt.story_baseline_id = member.story_baseline_id
              AND bt.termination_id = termination.termination_id
          )
        WHERE member.story_baseline_id = ? ORDER BY state.disclosure_state_id`,
      )
      .all(storyBaselineId) as readonly DisclosureRow[];
    const evidence = this.#readEvidence(
      'disclosure_state',
      rows.map((row) => row.disclosureStateId),
    );
    return rows.map((row) =>
      audienceDisclosureStateSchema.parse({
        audienceScope: row.audienceScope,
        branchId: row.branchId,
        canonScopeId: row.canonScopeId,
        createdAt: row.createdAt,
        createdBy: 'user',
        disclosureState: row.disclosureState,
        disclosureStateId: row.disclosureStateId,
        discourseRange: {
          endOrdinal: row.discourseEndOrdinal,
          startOrdinal: row.discourseStartOrdinal,
        },
        endedAtDiscourseOrdinal: row.endedAtDiscourseOrdinal,
        evidence: evidence
          .filter((item) => item.ownerId === row.disclosureStateId)
          .map(mapEvidence),
        propositionId: row.propositionId,
        realityFrameId: row.realityFrameId,
        reviewStatus: row.reviewStatus,
        source:
          row.sourceKind === 'author_decision'
            ? { kind: row.sourceKind, note: row.sourceNote }
            : { kind: row.sourceKind, storyEventId: row.sourceStoryEventId },
        supersedesDisclosureStateId: row.supersedesDisclosureStateId,
      }),
    );
  }

  #readEvidence(ownerKind: string, ownerIds: readonly string[]): readonly EvidenceRow[] {
    if (ownerIds.length === 0) return [];
    const placeholders = ownerIds.map(() => '?').join(', ');
    return this.#database
      .prepare(
        `SELECT evidence_id AS evidenceId, owner_id AS ownerId, kind, note,
          source_document_version_id AS sourceDocumentVersionId,
          locator_label AS locatorLabel FROM narrative_cognition_evidence
        WHERE owner_kind = ? AND owner_id IN (${placeholders}) ORDER BY owner_id, evidence_id`,
      )
      .all(ownerKind, ...ownerIds) as readonly EvidenceRow[];
  }

  #insertEvidence(
    ownerKind: 'disclosure_state' | 'epistemic_state' | 'proposition',
    ownerId: string,
    evidence: readonly StoryEvidenceInput[],
    evidenceIds: readonly string[],
  ): void {
    const insert = this.#database.prepare(
      `INSERT INTO narrative_cognition_evidence (
        evidence_id, owner_kind, owner_id, kind, note,
        source_document_version_id, locator_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    evidence.forEach((item, index) =>
      insert.run(
        evidenceIds[index],
        ownerKind,
        ownerId,
        item.kind,
        item.kind === 'author_decision' ? item.note : null,
        item.kind === 'source_document' ? item.sourceDocumentVersionId : null,
        item.kind === 'source_document' ? item.locatorLabel : null,
      ),
    );
  }

  #validateEvidence(evidence: readonly StoryEvidenceInput[]): void {
    for (const item of evidence) {
      if (item.kind !== 'source_document') continue;
      const row = this.#database
        .prepare(
          `SELECT 1 AS present FROM source_document_versions version
          JOIN source_works work ON work.source_work_id = version.source_work_id
          JOIN narrative_projects narrative
            ON narrative.narrative_project_id = work.narrative_project_id
          WHERE version.source_document_version_id = ? AND narrative.project_id = ?`,
        )
        .get(item.sourceDocumentVersionId, this.#projectId);
      if (row === undefined) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Cognition evidence does not belong to this Narrative Project.',
        );
      }
    }
  }

  #validateClaim(
    storyBaselineId: string,
    canonScopeId: string,
    claim: NarrativeCreatePropositionRequest['payload']['claim'],
  ): void {
    const subjectType = this.#requireNodeType(storyBaselineId, canonScopeId, claim.subject);
    if (claim.predicateKind === 'relation') {
      const objectType = this.#requireNodeType(storyBaselineId, canonScopeId, claim.object);
      this.#assertRelationType('domain', claim.predicateDefinitionId, subjectType);
      this.#assertRelationType('range', claim.predicateDefinitionId, objectType);
      return;
    }
    const field = this.#database
      .prepare(
        `SELECT owner_type_id AS ownerTypeId, value_kind AS valueKind
        FROM narrative_ontology_field_definitions
        WHERE ontology_release_id = 'core:narrative:v1' AND field_id = ?`,
      )
      .get(claim.predicateDefinitionId) as
      { readonly ownerTypeId: string; readonly valueKind: string } | undefined;
    if (
      field === undefined ||
      field.ownerTypeId !== subjectType ||
      field.valueKind !== claim.scalarValue.kind
    ) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Proposition Field owner or scalar value kind is invalid.',
      );
    }
  }

  #requireNodeType(
    storyBaselineId: string,
    canonScopeId: string,
    node: NarrativeCreatePropositionRequest['payload']['claim']['subject'],
  ): string {
    if (node.kind === 'entity') {
      const row = this.#database
        .prepare(
          `SELECT entity.entity_type_id AS entityTypeId
          FROM story_baseline_entity_versions member
          JOIN story_entities entity ON entity.story_entity_id = member.story_entity_id
          WHERE member.story_baseline_id = ? AND entity.story_entity_id = ?
            AND entity.canon_scope_id = ?`,
        )
        .get(storyBaselineId, node.storyEntityId, canonScopeId) as
        { readonly entityTypeId: string } | undefined;
      if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Story Entity was not found.');
      return row.entityTypeId;
    }
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_event_versions member
        JOIN story_events event ON event.story_event_id = member.story_event_id
        WHERE member.story_baseline_id = ? AND event.story_event_id = ?
          AND event.canon_scope_id = ?`,
      )
      .get(storyBaselineId, node.storyEventId, canonScopeId);
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Story Event was not found.');
    return 'nos.core.story_event';
  }

  #assertRelationType(kind: 'domain' | 'range', relationId: string, typeId: string): void {
    const table =
      kind === 'domain'
        ? 'narrative_ontology_relation_domains'
        : 'narrative_ontology_relation_ranges';
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM ${table}
        WHERE ontology_release_id = 'core:narrative:v1' AND relation_id = ? AND type_id = ?`,
      )
      .get(relationId, typeId);
    if (row === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', `Proposition Relation ${kind} Type is invalid.`);
    }
  }

  #requireProposition(storyBaselineId: string, canonScopeId: string, propositionId: string): void {
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_proposition_versions member
        JOIN narrative_propositions proposition
          ON proposition.proposition_id = member.proposition_id
        WHERE member.story_baseline_id = ? AND proposition.proposition_id = ?
          AND proposition.canon_scope_id = ?`,
      )
      .get(storyBaselineId, propositionId, canonScopeId);
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Proposition was not found.');
  }

  #validateCause(
    storyBaselineId: string,
    canonScopeId: string,
    branchId: string,
    realityFrameId: string,
    cause: NarrativeSetCharacterEpistemicStateRequest['payload']['cause'],
  ): void {
    if (cause.kind === 'author_decision') return;
    this.#requireEventAtCoordinates(
      storyBaselineId,
      canonScopeId,
      branchId,
      realityFrameId,
      cause.storyEventId,
    );
  }

  #validateDisclosureSource(
    storyBaselineId: string,
    canonScopeId: string,
    branchId: string,
    realityFrameId: string,
    source: NarrativeSetAudienceDisclosureStateRequest['payload']['source'],
  ): void {
    if (source.kind === 'author_decision') return;
    this.#requireEventAtCoordinates(
      storyBaselineId,
      canonScopeId,
      branchId,
      realityFrameId,
      source.storyEventId,
    );
  }

  #requireEventAtCoordinates(
    storyBaselineId: string,
    canonScopeId: string,
    branchId: string,
    realityFrameId: string,
    storyEventId: string,
  ): void {
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_event_versions member
        JOIN story_events event ON event.story_event_id = member.story_event_id
        JOIN story_event_versions version
          ON version.story_event_version_id = member.story_event_version_id
        WHERE member.story_baseline_id = ? AND event.story_event_id = ?
          AND event.canon_scope_id = ? AND version.branch_id = ?
          AND version.reality_frame_id = ?`,
      )
      .get(storyBaselineId, storyEventId, canonScopeId, branchId, realityFrameId);
    if (row === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Cognition Story Event cause is invalid.');
    }
  }

  #requireEpistemicState(
    storyBaselineId: string,
    input: NarrativeSetCharacterEpistemicStateRequest['payload'],
    epistemicStateId: string,
  ): EpistemicRow {
    const state = this.#readEpistemicStates(storyBaselineId).find(
      (candidate) => candidate.epistemicStateId === epistemicStateId,
    );
    if (
      state === undefined ||
      state.canonScopeId !== input.canonScopeId ||
      state.branchId !== input.branchId ||
      state.realityFrameId !== input.realityFrameId ||
      state.holderCharacterId !== input.holderCharacterId ||
      state.propositionId !== input.propositionId
    ) {
      throw new NarrativeError('VALIDATION_ERROR', 'Superseded Epistemic State is invalid.');
    }
    return {
      ...state,
      causeKind: state.cause.kind,
      causeNote: state.cause.kind === 'author_decision' ? state.cause.note : null,
      causeStoryEventId: state.cause.kind === 'story_event' ? state.cause.storyEventId : null,
      cognitiveCause: state.cause.kind === 'story_event' ? state.cause.cognitiveCause : null,
      reviewStatus: 'accepted',
      worldEndOrdinal: state.worldRange.endOrdinal,
      worldStartOrdinal: state.worldRange.startOrdinal,
    };
  }

  #requireDisclosureState(
    storyBaselineId: string,
    input: NarrativeSetAudienceDisclosureStateRequest['payload'],
    disclosureStateId: string,
  ): DisclosureRow {
    const state = this.#readDisclosureStates(storyBaselineId).find(
      (candidate) => candidate.disclosureStateId === disclosureStateId,
    );
    if (
      state === undefined ||
      state.canonScopeId !== input.canonScopeId ||
      state.branchId !== input.branchId ||
      state.realityFrameId !== input.realityFrameId ||
      state.audienceScope !== input.audienceScope ||
      state.propositionId !== input.propositionId
    ) {
      throw new NarrativeError('VALIDATION_ERROR', 'Superseded Disclosure State is invalid.');
    }
    return {
      ...state,
      discourseEndOrdinal: state.discourseRange.endOrdinal,
      discourseStartOrdinal: state.discourseRange.startOrdinal,
      sourceKind: state.source.kind,
      sourceNote: state.source.kind === 'author_decision' ? state.source.note : null,
      sourceStoryEventId: state.source.kind === 'story_event' ? state.source.storyEventId : null,
      reviewStatus: 'accepted',
    };
  }

  #validateTransitionOrdinal(
    startOrdinal: number,
    endOrdinal: number | null,
    terminatedOrdinal: number | null,
    nextStartOrdinal: number,
  ): void {
    if (
      nextStartOrdinal <= startOrdinal ||
      terminatedOrdinal !== null ||
      (endOrdinal !== null && nextStartOrdinal > endOrdinal)
    ) {
      throw new NarrativeError('VALIDATION_ERROR', 'Cognition supersession ordinal is invalid.');
    }
  }

  #assertNoEpistemicOverlap(
    storyBaselineId: string,
    input: NarrativeSetCharacterEpistemicStateRequest['payload'],
  ): void {
    const overlap = this.#readEpistemicStates(storyBaselineId).some(
      (state) =>
        state.epistemicStateId !== input.supersedesEpistemicStateId &&
        state.holderCharacterId === input.holderCharacterId &&
        state.propositionId === input.propositionId &&
        state.branchId === input.branchId &&
        state.realityFrameId === input.realityFrameId &&
        overlaps(
          state.worldRange.startOrdinal,
          state.endedAtWorldOrdinal ?? state.worldRange.endOrdinal,
          input.worldRange.startOrdinal,
          input.worldRange.endOrdinal,
        ),
    );
    if (overlap) {
      throw new NarrativeError('CONFLICT', 'Character Epistemic States overlap.');
    }
  }

  #assertNoDisclosureOverlap(
    storyBaselineId: string,
    input: NarrativeSetAudienceDisclosureStateRequest['payload'],
  ): void {
    const overlap = this.#readDisclosureStates(storyBaselineId).some(
      (state) =>
        state.disclosureStateId !== input.supersedesDisclosureStateId &&
        state.audienceScope === input.audienceScope &&
        state.propositionId === input.propositionId &&
        state.branchId === input.branchId &&
        state.realityFrameId === input.realityFrameId &&
        overlaps(
          state.discourseRange.startOrdinal,
          state.endedAtDiscourseOrdinal ?? state.discourseRange.endOrdinal,
          input.discourseRange.startOrdinal,
          input.discourseRange.endOrdinal,
        ),
    );
    if (overlap) throw new NarrativeError('CONFLICT', 'Audience Disclosure States overlap.');
  }

  #assertCoordinates(
    storyBaselineId: string,
    canonScopeId: string,
    branchId: string,
    realityFrameId: string,
  ): void {
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_graph_baselines baseline
        JOIN narrative_story_branches branch
          ON branch.branch_id = ? AND branch.canon_scope_id = baseline.canon_scope_id
        JOIN narrative_reality_frames frame
          ON frame.reality_frame_id = ? AND frame.canon_scope_id = baseline.canon_scope_id
        WHERE baseline.story_baseline_id = ? AND baseline.canon_scope_id = ?`,
      )
      .get(branchId, realityFrameId, storyBaselineId, canonScopeId);
    if (row === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', 'Branch or Reality Frame is invalid.');
    }
  }

  #assertQueryContext(
    input: {
      readonly branchId: string;
      readonly canonScopeId: string;
      readonly realityFrameId: string;
      readonly storyBaselineId: string;
    },
    baseline: ReturnType<typeof storyGraphBaselineSchema.parse>,
  ): void {
    if (baseline.canonScopeId !== input.canonScopeId) {
      throw new NarrativeError('NOT_FOUND', 'Story Baseline was not found in this Canon.');
    }
    this.#assertCoordinates(
      input.storyBaselineId,
      input.canonScopeId,
      input.branchId,
      input.realityFrameId,
    );
  }

  #requireContext(): ContextRow {
    const row = this.#database
      .prepare(
        `SELECT narrative.narrative_project_id AS narrativeProjectId,
          narrative.target_canon_scope_id AS canonScopeId,
          narrative.current_story_baseline_id AS currentStoryBaselineId,
          baseline.story_design_version_id AS storyDesignVersionId, baseline.version,
          baseline.main_branch_id AS mainBranchId,
          baseline.main_reality_frame_id AS mainRealityFrameId,
          baseline.ontology_version_key AS ontologyReleaseId
        FROM narrative_projects narrative JOIN story_baselines baseline
          ON baseline.story_baseline_id = narrative.current_story_baseline_id
        WHERE narrative.project_id = ?`,
      )
      .get(this.#projectId) as ContextRow | undefined;
    if (row === undefined) throw new NarrativeError('CONFLICT', 'Narrative is not initialized.');
    return row;
  }

  #findReceipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT command.operation, command.intent_fingerprint AS intentFingerprint,
          command.result_story_baseline_id AS resultStoryBaselineId,
          command.result_record_id AS resultRecordId
        FROM narrative_cognition_commands command
        JOIN narrative_projects narrative
          ON narrative.narrative_project_id = command.narrative_project_id
        WHERE command.idempotency_key = ? AND narrative.project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as ReceiptRow | undefined;
  }

  #assertProject(projectId: string): void {
    if (projectId !== this.#projectId) {
      throw new NarrativeError('NOT_FOUND', 'Project was not found.');
    }
  }
}

const BASELINE_MEMBERSHIPS: readonly (readonly [string, readonly string[]])[] = [
  ['story_baseline_entity_versions', ['story_entity_id', 'story_entity_version_id']],
  ['story_baseline_event_versions', ['story_event_id', 'story_event_version_id']],
  ['story_baseline_assertions', ['assertion_id']],
  ['story_baseline_assertion_terminations', ['assertion_termination_id']],
  ['story_baseline_proposition_versions', ['proposition_id', 'proposition_version_id']],
  ['story_baseline_epistemic_states', ['epistemic_state_id']],
  ['story_baseline_epistemic_terminations', ['termination_id']],
  ['story_baseline_disclosure_states', ['disclosure_state_id']],
  ['story_baseline_disclosure_terminations', ['termination_id']],
];

function nodeId(
  node:
    | { readonly kind: 'entity'; readonly storyEntityId: string }
    | {
        readonly kind: 'event';
        readonly storyEventId: string;
      },
): string {
  return node.kind === 'entity' ? node.storyEntityId : node.storyEventId;
}

function toNodeRef(kind: 'entity' | 'event', id: string) {
  return kind === 'entity'
    ? ({ kind, storyEntityId: id } as const)
    : ({ kind, storyEventId: id } as const);
}

function mapEvidence(row: EvidenceRow) {
  if (row.kind === 'author_decision') {
    if (row.note === null) throw new NarrativeError('DEPENDENCY_ERROR', 'Evidence is invalid.');
    return { evidenceId: row.evidenceId, kind: row.kind, note: row.note };
  }
  if (row.locatorLabel === null || row.sourceDocumentVersionId === null) {
    throw new NarrativeError('DEPENDENCY_ERROR', 'Evidence is invalid.');
  }
  return {
    evidenceId: row.evidenceId,
    kind: row.kind,
    locatorLabel: row.locatorLabel,
    sourceDocumentVersionId: row.sourceDocumentVersionId,
  };
}

function effectiveAt(start: number, end: number | null, ordinal: number): boolean {
  return start <= ordinal && (end === null || ordinal < end);
}

function overlaps(
  leftStart: number,
  leftEnd: number | null,
  rightStart: number,
  rightEnd: number | null,
): boolean {
  return (rightEnd === null || leftStart < rightEnd) && (leftEnd === null || rightStart < leftEnd);
}

function epistemicConflicts(states: readonly CharacterEpistemicState[]) {
  const groups = new Map<string, CharacterEpistemicState[]>();
  for (const state of states) {
    const key = `${state.holderCharacterId}:${state.propositionId}`;
    groups.set(key, [...(groups.get(key) ?? []), state]);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const first = group[0];
      if (first === undefined) throw new Error('Epistemic conflict group is empty.');
      return {
        epistemicStateIds: group.map((state) => state.epistemicStateId),
        holderCharacterId: first.holderCharacterId,
        propositionId: first.propositionId,
      };
    });
}

function disclosureConflicts(states: readonly AudienceDisclosureState[]) {
  const groups = new Map<string, AudienceDisclosureState[]>();
  for (const state of states) {
    const key = `${state.audienceScope}:${state.propositionId}`;
    groups.set(key, [...(groups.get(key) ?? []), state]);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const first = group[0];
      if (first === undefined) throw new Error('Disclosure conflict group is empty.');
      return {
        audienceScope: first.audienceScope,
        disclosureStateIds: group.map((state) => state.disclosureStateId),
        propositionId: first.propositionId,
      };
    });
}
