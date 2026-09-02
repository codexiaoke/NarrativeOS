import path from 'node:path';

import {
  storyAssertionSchema,
  storyEntityVersionSchema,
  storyEventVersionSchema,
  storyFactMutationResultSchema,
  storyGraphBaselineSchema,
  mainAgentCharacterDesignSnapshotSchema,
  worldStateSnapshotSchema,
  type NarrativeAssertStoryFactRequest,
  type NarrativeCreateStoryEntityRequest,
  type NarrativeEndStoryAssertionRequest,
  type NarrativeGetWorldStateRequest,
  type NarrativeRecordStoryEventRequest,
  type StoryAssertion,
  type StoryEntityNarrativeProfile,
  type StoryEntityVersion,
  type StoryEventVersion,
  type StoryFactMutationResult,
  type StorylineProposal,
  type WorldBuildingProposal,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type {
  ApplyWorldBuildingChangeSetInput,
  ApplyStorylineChangeSetInput,
  GraphMutationIds,
  WorldBuildingChangeSetResult,
  WorldChangeSetIds,
  StorylineChangeSetIds,
  StorylineChangeSetResult,
} from '../application/temporal-graph-service';
import type { ProjectScope } from '../application/ports';
import { NarrativeError, narrativeIntentFingerprint } from '../domain/narrative';

type GraphOperation =
  'assertStoryFact' | 'createStoryEntity' | 'endStoryAssertion' | 'recordStoryEvent';
type GraphEventType =
  'StoryAssertionEnded' | 'StoryEntityCreated' | 'StoryEventRecorded' | 'StoryFactAsserted';

interface NarrativeContextRow {
  readonly canonScopeId: string;
  readonly currentStoryBaselineId: string;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly narrativeProjectId: string;
  readonly ontologyReleaseId: string;
  readonly storyDesignVersionId: string;
  readonly version: number;
}
interface ReceiptRow {
  readonly intentFingerprint: string;
  readonly operation: GraphOperation;
  readonly resultRecordId: string;
  readonly resultStoryBaselineId: string;
}
interface WorldChangeSetReceiptRow {
  readonly changedRecordIdsJson: string;
  readonly intentFingerprint: string;
  readonly resultStoryBaselineId: string;
}
type StorylineChangeSetReceiptRow = WorldChangeSetReceiptRow;
interface BaselineRow {
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly factChangeSetId: string | null;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly ontologyReleaseId: string;
  readonly parentStoryBaselineId: string | null;
  readonly storyBaselineId: string;
  readonly storyDesignVersionId: string;
  readonly version: number;
}
interface EntityRow {
  readonly aliasesJson: string;
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly description: string;
  readonly displayName: string;
  readonly entityTypeId: StoryEntityVersion['entityTypeId'];
  readonly narrativeProfileJson: string | null;
  readonly storyEntityId: string;
  readonly storyEntityVersionId: string;
  readonly version: number;
}
interface EventRow {
  readonly action: string | null;
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly discourseEndOrdinal: number | null;
  readonly discourseStartOrdinal: number | null;
  readonly eventType: StoryEventVersion['eventType'];
  readonly locationEntityId: string | null;
  readonly objective: string | null;
  readonly outcome: string | null;
  readonly realityFrameId: string;
  readonly reviewStatus: StoryEventVersion['reviewStatus'];
  readonly storyEventId: string;
  readonly storyEventVersionId: string;
  readonly title: string;
  readonly trigger: string | null;
  readonly turn: string | null;
  readonly version: number;
  readonly worldEndOrdinal: number | null;
  readonly worldStartOrdinal: number;
}
interface EventStateDeltaRow {
  readonly assertionId: string;
  readonly deltaId: string;
  readonly endWorldOrdinal: number | null;
  readonly kind: 'assert_fact' | 'end_fact';
  readonly ordinal: number;
  readonly storyEventVersionId: string;
}
interface EventVersionEvidenceRow {
  readonly evidenceId: string;
  readonly note: string;
  readonly storyEventVersionId: string;
}

type StorylineEventInput =
  StorylineProposal['events'][number] | StorylineProposal['eventRevisions'][number];
type InternalAssertionInput = Omit<NarrativeAssertStoryFactRequest['payload'], 'assertionKind'> & {
  readonly assertionKind: StoryAssertion['assertionKind'];
};
interface AssertionRow {
  readonly assertionId: string;
  readonly assertionKind: StoryAssertion['assertionKind'];
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly confidence: number;
  readonly createdAt: string;
  readonly discourseEndOrdinal: number | null;
  readonly discourseStartOrdinal: number | null;
  readonly endedAtWorldOrdinal: number | null;
  readonly objectId: string | null;
  readonly objectKind: 'entity' | 'event' | null;
  readonly ontologyReleaseId: 'core:narrative:v1';
  readonly predicateDefinitionId: string;
  readonly predicateKind: 'field' | 'relation';
  readonly realityFrameId: string;
  readonly reviewStatus: StoryAssertion['reviewStatus'];
  readonly scalarKind: 'boolean' | 'decimal' | 'integer' | 'string' | null;
  readonly scalarValueJson: string | null;
  readonly subjectId: string;
  readonly subjectKind: 'entity' | 'event';
  readonly supersedesAssertionId: string | null;
  readonly worldEndOrdinal: number | null;
  readonly worldStartOrdinal: number;
}
interface AssertionTemporalRow {
  readonly endedAtWorldOrdinal: number | null;
  readonly worldEndOrdinal: number | null;
  readonly worldStartOrdinal: number;
}
interface EvidenceRow {
  readonly evidenceId: string;
  readonly kind: 'author_decision' | 'source_document';
  readonly locatorLabel: string | null;
  readonly note: string | null;
  readonly ownerId: string;
  readonly sourceDocumentVersionId: string | null;
}
interface CharacterDesignRow {
  readonly characterDesignVersionId: string;
  readonly committedAt: string;
  readonly contentJson: string;
  readonly version: number;
}

export class SqliteTemporalGraphRepository {
  readonly #database: Database.Database;
  readonly #projectId: string;

  private constructor(database: Database.Database, projectId: string) {
    this.#database = database;
    this.#projectId = projectId;
  }

  public static async open(scope: ProjectScope): Promise<SqliteTemporalGraphRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    const migration = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get('0036_project_causal_storyline_changesets');
    if (migration === undefined) {
      database.close();
      throw new NarrativeError('DEPENDENCY_ERROR', 'Temporal Narrative Graph is unavailable.');
    }
    return new SqliteTemporalGraphRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.#database.close();
    return Promise.resolve();
  }

  public async createStoryEntity(
    input: NarrativeCreateStoryEntityRequest['payload'],
    ids: GraphMutationIds,
  ): Promise<StoryFactMutationResult> {
    assertProfileMatchesEntityType(input.entityTypeId, input.narrativeProfile ?? null);
    return this.#mutate(input, ids, 'createStoryEntity', 'StoryEntityCreated', () => {
      this.#database
        .prepare(
          `INSERT INTO story_entities (
            story_entity_id, narrative_project_id, canon_scope_id,
            entity_type_id, ontology_release_id, created_at
          ) SELECT ?, narrative_project_id, ?, ?, ontology_version_key, ?
          FROM narrative_projects WHERE project_id = ?`,
        )
        .run(ids.recordId, input.canonScopeId, input.entityTypeId, ids.occurredAt, this.#projectId);
      this.#database
        .prepare(
          `INSERT INTO story_entity_versions (
            story_entity_version_id, story_entity_id, version, display_name,
            aliases_json, description, narrative_profile_json, created_by, created_at
          ) VALUES (?, ?, 1, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          ids.recordVersionId,
          ids.recordId,
          input.displayName,
          JSON.stringify(input.aliases),
          input.description,
          input.narrativeProfile == null ? null : JSON.stringify(input.narrativeProfile),
          ids.occurredAt,
        );
      this.#database
        .prepare(
          `INSERT INTO story_baseline_entity_versions (
            story_baseline_id, story_entity_id, story_entity_version_id
          ) VALUES (?, ?, ?)`,
        )
        .run(ids.storyBaselineId, ids.recordId, ids.recordVersionId);
    });
  }

  public async recordStoryEvent(
    input: NarrativeRecordStoryEventRequest['payload'],
    ids: GraphMutationIds,
  ): Promise<StoryFactMutationResult> {
    return this.#mutate(input, ids, 'recordStoryEvent', 'StoryEventRecorded', () => {
      this.#assertGraphCoordinates(
        ids.storyBaselineId,
        input.canonScopeId,
        input.branchId,
        input.realityFrameId,
      );
      for (const participant of input.participants) {
        this.#requireEntityInBaseline(
          ids.storyBaselineId,
          input.canonScopeId,
          participant.storyEntityId,
        );
      }
      if (input.locationEntityId !== null) {
        const typeId = this.#requireEntityInBaseline(
          ids.storyBaselineId,
          input.canonScopeId,
          input.locationEntityId,
        );
        if (typeId !== 'nos.core.location') {
          throw new NarrativeError('VALIDATION_ERROR', 'Story Event location must be a Location.');
        }
      }
      this.#validateEvidence(input.canonScopeId, input.evidence, false);
      const world = input.worldRange;
      const discourse = input.discourseRange;
      this.#database
        .prepare(
          `INSERT INTO story_events (
            story_event_id, narrative_project_id, canon_scope_id, created_at
          ) SELECT ?, narrative_project_id, ?, ? FROM narrative_projects WHERE project_id = ?`,
        )
        .run(ids.recordId, input.canonScopeId, ids.occurredAt, this.#projectId);
      this.#database
        .prepare(
          `INSERT INTO story_event_versions (
            story_event_version_id, story_event_id, version, event_type, title,
            branch_id, reality_frame_id, world_start_ordinal, world_end_ordinal,
            discourse_start_ordinal, discourse_end_ordinal, location_entity_id,
            review_status, created_by, created_at
          ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', 'user', ?)`,
        )
        .run(
          ids.recordVersionId,
          ids.recordId,
          input.eventType,
          input.title,
          input.branchId,
          input.realityFrameId,
          world.startOrdinal,
          world.endOrdinal,
          discourse?.startOrdinal ?? null,
          discourse?.endOrdinal ?? null,
          input.locationEntityId,
          ids.occurredAt,
        );
      const insertParticipant = this.#database.prepare(
        `INSERT INTO story_event_participants (
          story_event_version_id, story_entity_id, role, ordinal
        ) VALUES (?, ?, ?, ?)`,
      );
      input.participants.forEach((participant, ordinal) =>
        insertParticipant.run(
          ids.recordVersionId,
          participant.storyEntityId,
          participant.role,
          ordinal,
        ),
      );
      this.#insertEvidence('event', ids.recordId, input.evidence, ids.evidenceIds);
      this.#database
        .prepare(
          `INSERT INTO story_baseline_event_versions (
            story_baseline_id, story_event_id, story_event_version_id
          ) VALUES (?, ?, ?)`,
        )
        .run(ids.storyBaselineId, ids.recordId, ids.recordVersionId);
    });
  }

  public async assertStoryFact(
    input: NarrativeAssertStoryFactRequest['payload'],
    ids: GraphMutationIds,
  ): Promise<StoryFactMutationResult> {
    return this.#mutate(input, ids, 'assertStoryFact', 'StoryFactAsserted', () =>
      this.#writeAssertion(input, ids),
    );
  }

  public async endStoryAssertion(
    input: NarrativeEndStoryAssertionRequest['payload'],
    ids: GraphMutationIds,
  ): Promise<StoryFactMutationResult> {
    return this.#mutate(
      input,
      ids,
      'endStoryAssertion',
      'StoryAssertionEnded',
      () => this.#writeAssertionEnd(input, ids),
      input.assertionId,
    );
  }

  public applyWorldBuildingChangeSet(
    input: ApplyWorldBuildingChangeSetInput,
    ids: WorldChangeSetIds,
  ): Promise<WorldBuildingChangeSetResult> {
    if (input.projectId !== this.#projectId) {
      throw new NarrativeError('NOT_FOUND', 'Project was not found.');
    }
    const intent: Record<string, unknown> = { ...input };
    delete intent.idempotencyKey;
    const fingerprint = narrativeIntentFingerprint(intent);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#database
          .prepare(
            `SELECT intent_fingerprint AS intentFingerprint,
              result_story_baseline_id AS resultStoryBaselineId,
              changed_record_ids_json AS changedRecordIdsJson
            FROM narrative_world_changeset_commands
            WHERE idempotency_key = ? AND narrative_project_id IN (
              SELECT narrative_project_id FROM narrative_projects WHERE project_id = ?
            )`,
          )
          .get(input.idempotencyKey, this.#projectId) as WorldChangeSetReceiptRow | undefined;
        if (receipt !== undefined) {
          if (receipt.intentFingerprint !== fingerprint) {
            throw new NarrativeError(
              'CONFLICT',
              'World ChangeSet idempotency key was already used for another intent.',
            );
          }
          return {
            baseline: this.#readBaseline(receipt.resultStoryBaselineId),
            changedRecordIds: JSON.parse(receipt.changedRecordIdsJson) as readonly string[],
          };
        }
        const context = this.#requireContext();
        if (
          context.currentStoryBaselineId !== input.expectedStoryBaselineId ||
          context.canonScopeId !== input.canonScopeId
        ) {
          throw new NarrativeError('CONFLICT', 'Story Baseline changed or Canon is not writable.');
        }
        this.#assertGraphCoordinates(
          input.expectedStoryBaselineId,
          input.canonScopeId,
          input.branchId,
          input.realityFrameId,
        );
        const currentEntities = new Map(
          this.#readEntities(input.expectedStoryBaselineId).map((entity) => [
            entity.storyEntityId,
            entity,
          ]),
        );
        input.proposal.entityRevisions.forEach((revision) => {
          const current = currentEntities.get(revision.storyEntityId);
          if (
            current === undefined ||
            current.storyEntityVersionId !== revision.expectedStoryEntityVersionId ||
            current.entityTypeId !== revision.entityTypeId
          ) {
            throw new NarrativeError(
              'CONFLICT',
              'Entity revision is stale or changes the stable entity type.',
            );
          }
          assertProfileMatchesEntityType(revision.entityTypeId, revision.narrativeProfile);
        });
        input.proposal.entities.forEach((entity) =>
          assertProfileMatchesEntityType(entity.entityTypeId, entity.narrativeProfile),
        );

        this.#advanceBaseline(context, input, {
          auditId: ids.auditId,
          eventId: ids.eventId,
          evidenceIds: [],
          factChangeSetId: ids.factChangeSetId,
          occurredAt: ids.occurredAt,
          recordId: input.proposal.entities[0]?.proposedEntityKey ?? ids.storyBaselineId,
          recordVersionId: ids.storyBaselineId,
          storyBaselineId: ids.storyBaselineId,
        });
        const proposedIds = new Map<string, string>();
        input.proposal.entities.forEach((entity, index) => {
          const storyEntityId = requireAt(ids.entityIds, index, 'Entity ID');
          const storyEntityVersionId = requireAt(ids.entityVersionIds, index, 'Entity Version ID');
          proposedIds.set(entity.proposedEntityKey, storyEntityId);
          this.#database
            .prepare(
              `INSERT INTO story_entities (
                story_entity_id, narrative_project_id, canon_scope_id,
                entity_type_id, ontology_release_id, created_at
              ) SELECT ?, narrative_project_id, ?, ?, ontology_version_key, ?
              FROM narrative_projects WHERE project_id = ?`,
            )
            .run(
              storyEntityId,
              input.canonScopeId,
              entity.entityTypeId,
              ids.occurredAt,
              this.#projectId,
            );
          this.#database
            .prepare(
              `INSERT INTO story_entity_versions (
                story_entity_version_id, story_entity_id, version, display_name,
                aliases_json, description, narrative_profile_json, created_by, created_at
              ) VALUES (?, ?, 1, ?, ?, ?, ?, 'user', ?)`,
            )
            .run(
              storyEntityVersionId,
              storyEntityId,
              entity.displayName,
              JSON.stringify(entity.aliases),
              entity.description,
              entity.narrativeProfile === null ? null : JSON.stringify(entity.narrativeProfile),
              ids.occurredAt,
            );
          this.#database
            .prepare(
              `INSERT INTO story_baseline_entity_versions (
                story_baseline_id, story_entity_id, story_entity_version_id
              ) VALUES (?, ?, ?)`,
            )
            .run(ids.storyBaselineId, storyEntityId, storyEntityVersionId);
        });

        input.proposal.entityRevisions.forEach((revision, index) => {
          const current = currentEntities.get(revision.storyEntityId);
          if (current === undefined) {
            throw new NarrativeError('CONFLICT', 'Entity revision target is unavailable.');
          }
          const storyEntityVersionId = requireAt(
            ids.revisionVersionIds,
            index,
            'Revision Version ID',
          );
          this.#database
            .prepare(
              `INSERT INTO story_entity_versions (
                story_entity_version_id, story_entity_id, version, display_name,
                aliases_json, description, narrative_profile_json, created_by, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
            )
            .run(
              storyEntityVersionId,
              revision.storyEntityId,
              current.version + 1,
              revision.displayName,
              JSON.stringify(revision.aliases),
              revision.description,
              JSON.stringify(revision.narrativeProfile),
              ids.occurredAt,
            );
          this.#database
            .prepare(
              `UPDATE story_baseline_entity_versions SET story_entity_version_id = ?
              WHERE story_baseline_id = ? AND story_entity_id = ?`,
            )
            .run(storyEntityVersionId, ids.storyBaselineId, revision.storyEntityId);
        });

        input.proposal.assertionEnds.forEach((ending, index) =>
          this.#writeAssertionEnd(
            {
              assertionId: ending.assertionId,
              canonScopeId: input.canonScopeId,
              endWorldOrdinal: ending.endWorldOrdinal,
              expectedStoryBaselineId: input.expectedStoryBaselineId,
              idempotencyKey: input.idempotencyKey,
              projectId: input.projectId,
              reason: input.reason,
            },
            {
              auditId: ids.auditId,
              eventId: ids.eventId,
              evidenceIds: [],
              factChangeSetId: ids.factChangeSetId,
              occurredAt: ids.occurredAt,
              recordId: ending.assertionId,
              recordVersionId: requireAt(ids.terminationIds, index, 'Assertion Termination ID'),
              storyBaselineId: ids.storyBaselineId,
            },
          ),
        );

        input.proposal.assertions.forEach((assertion, index) => {
          const assertionId = requireAt(ids.assertionIds, index, 'Assertion ID');
          const evidenceId = requireAt(ids.assertionEvidenceIds, index, 'Assertion Evidence ID');
          this.#writeAssertion(
            {
              assertion:
                assertion.predicateKind === 'relation'
                  ? {
                      object: resolveChangeSetRef(assertion.object, proposedIds),
                      predicateDefinitionId: assertion.predicateDefinitionId,
                      predicateKind: 'relation',
                    }
                  : {
                      predicateDefinitionId: assertion.predicateDefinitionId,
                      predicateKind: 'field',
                      scalarValue: assertion.value,
                    },
              assertionKind: 'author_decision',
              branchId: input.branchId,
              canonScopeId: input.canonScopeId,
              confidence: 1,
              discourseRange: assertion.discourseRange,
              evidence: [{ kind: 'author_decision', note: input.proposal.rationale }],
              expectedStoryBaselineId: input.expectedStoryBaselineId,
              idempotencyKey: input.idempotencyKey,
              projectId: input.projectId,
              realityFrameId: input.realityFrameId,
              reason: input.reason,
              subject: resolveChangeSetRef(assertion.subject, proposedIds),
              supersedesAssertionId: assertion.supersedesAssertionId,
              worldRange: assertion.worldRange,
            },
            {
              auditId: ids.auditId,
              eventId: ids.eventId,
              evidenceIds: [evidenceId],
              factChangeSetId: ids.factChangeSetId,
              occurredAt: ids.occurredAt,
              recordId: assertionId,
              recordVersionId: assertionId,
              storyBaselineId: ids.storyBaselineId,
            },
          );
        });

        const changedRecordIds = [
          ...ids.entityIds,
          ...input.proposal.entityRevisions.map(({ storyEntityId }) => storyEntityId),
          ...ids.assertionIds,
          ...input.proposal.assertionEnds.map(({ assertionId }) => assertionId),
        ];
        this.#recordWorldChangeSet(
          input,
          ids,
          context.narrativeProjectId,
          fingerprint,
          changedRecordIds,
        );
        return { baseline: this.#readBaseline(ids.storyBaselineId), changedRecordIds };
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'World ChangeSet application failed.', false, {
        cause: error,
      });
    }
  }

  public applyStorylineChangeSet(
    input: ApplyStorylineChangeSetInput,
    ids: StorylineChangeSetIds,
  ): Promise<StorylineChangeSetResult> {
    if (input.projectId !== this.#projectId) {
      throw new NarrativeError('NOT_FOUND', 'Project was not found.');
    }
    const intent: Record<string, unknown> = { ...input };
    delete intent.idempotencyKey;
    const fingerprint = narrativeIntentFingerprint(intent);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#database
          .prepare(
            `SELECT intent_fingerprint AS intentFingerprint,
              result_story_baseline_id AS resultStoryBaselineId,
              changed_record_ids_json AS changedRecordIdsJson
            FROM narrative_storyline_changeset_commands
            WHERE idempotency_key = ? AND narrative_project_id IN (
              SELECT narrative_project_id FROM narrative_projects WHERE project_id = ?
            )`,
          )
          .get(input.idempotencyKey, this.#projectId) as StorylineChangeSetReceiptRow | undefined;
        if (receipt !== undefined) {
          if (receipt.intentFingerprint !== fingerprint) {
            throw new NarrativeError(
              'CONFLICT',
              'Storyline ChangeSet idempotency key was already used for another intent.',
            );
          }
          return {
            baseline: this.#readBaseline(receipt.resultStoryBaselineId),
            changedRecordIds: JSON.parse(receipt.changedRecordIdsJson) as readonly string[],
          };
        }

        const context = this.#requireContext();
        if (
          context.currentStoryBaselineId !== input.expectedStoryBaselineId ||
          context.canonScopeId !== input.canonScopeId
        ) {
          throw new NarrativeError('CONFLICT', 'Story Baseline changed or Canon is not writable.');
        }
        this.#assertGraphCoordinates(
          input.expectedStoryBaselineId,
          input.canonScopeId,
          input.branchId,
          input.realityFrameId,
        );
        const currentEvents = new Map(
          this.#readEvents(input.expectedStoryBaselineId).map((event) => [
            event.storyEventId,
            event,
          ]),
        );
        input.proposal.eventRevisions.forEach((revision) => {
          const current = currentEvents.get(revision.storyEventId);
          if (
            current === undefined ||
            current.storyEventVersionId !== revision.expectedStoryEventVersionId
          ) {
            throw new NarrativeError('CONFLICT', 'Story Event revision is stale or unavailable.');
          }
        });
        for (const event of [...input.proposal.events, ...input.proposal.eventRevisions]) {
          for (const predecessor of event.causalPredecessors) {
            if (predecessor.kind === 'existing' && !currentEvents.has(predecessor.storyEventId)) {
              throw new NarrativeError(
                'VALIDATION_ERROR',
                'Causal predecessor is not present in the current Story Baseline.',
              );
            }
          }
        }

        const proposedEventIds = new Map<string, string>();
        input.proposal.events.forEach((event, index) =>
          proposedEventIds.set(
            event.proposedEventKey,
            requireAt(ids.eventIds, index, 'Story Event ID'),
          ),
        );
        this.#assertCausalGraphAcyclic(
          input.expectedStoryBaselineId,
          input.proposal,
          proposedEventIds,
        );

        this.#advanceBaseline(context, input, {
          auditId: ids.auditId,
          eventId: ids.eventId,
          evidenceIds: [],
          factChangeSetId: ids.factChangeSetId,
          occurredAt: ids.occurredAt,
          recordId:
            ids.eventIds[0] ??
            input.proposal.eventRevisions[0]?.storyEventId ??
            ids.storyBaselineId,
          recordVersionId:
            ids.eventVersionIds[0] ?? ids.revisionVersionIds[0] ?? ids.storyBaselineId,
          storyBaselineId: ids.storyBaselineId,
        });
        for (const revision of input.proposal.eventRevisions) {
          this.#database
            .prepare(
              `DELETE FROM story_baseline_assertions
              WHERE story_baseline_id = ? AND assertion_id IN (
                SELECT assertion_id FROM story_assertions
                WHERE predicate_kind = 'relation'
                  AND predicate_definition_id = 'nos.rel.causes'
                  AND object_kind = 'event' AND object_id = ?
              )`,
            )
            .run(ids.storyBaselineId, revision.storyEventId);
        }

        const adoptedEvents: Array<{
          readonly event: StorylineEventInput;
          readonly storyEventId: string;
          readonly storyEventVersionId: string;
        }> = [];
        input.proposal.events.forEach((event, index) => {
          const storyEventId = requireAt(ids.eventIds, index, 'Story Event ID');
          const storyEventVersionId = requireAt(
            ids.eventVersionIds,
            index,
            'Story Event Version ID',
          );
          this.#database
            .prepare(
              `INSERT INTO story_events (
                story_event_id, narrative_project_id, canon_scope_id, created_at
              ) SELECT ?, narrative_project_id, ?, ?
              FROM narrative_projects WHERE project_id = ?`,
            )
            .run(storyEventId, input.canonScopeId, ids.occurredAt, this.#projectId);
          this.#writeStorylineEventVersion(
            input,
            event,
            storyEventId,
            storyEventVersionId,
            1,
            requireAt(ids.eventEvidenceIds, index, 'Event Evidence ID'),
            ids,
          );
          this.#database
            .prepare(
              `INSERT INTO story_baseline_event_versions (
                story_baseline_id, story_event_id, story_event_version_id
              ) VALUES (?, ?, ?)`,
            )
            .run(ids.storyBaselineId, storyEventId, storyEventVersionId);
          adoptedEvents.push({ event, storyEventId, storyEventVersionId });
        });
        input.proposal.eventRevisions.forEach((event, index) => {
          const current = currentEvents.get(event.storyEventId);
          if (current === undefined) {
            throw new NarrativeError('CONFLICT', 'Story Event revision target is unavailable.');
          }
          const storyEventVersionId = requireAt(
            ids.revisionVersionIds,
            index,
            'Story Event Revision Version ID',
          );
          this.#writeStorylineEventVersion(
            input,
            event,
            event.storyEventId,
            storyEventVersionId,
            current.version + 1,
            requireAt(ids.revisionEvidenceIds, index, 'Revision Evidence ID'),
            ids,
          );
          this.#database
            .prepare(
              `UPDATE story_baseline_event_versions SET story_event_version_id = ?
              WHERE story_baseline_id = ? AND story_event_id = ?`,
            )
            .run(storyEventVersionId, ids.storyBaselineId, event.storyEventId);
          adoptedEvents.push({
            event,
            storyEventId: event.storyEventId,
            storyEventVersionId,
          });
        });

        let assertionIndex = 0;
        let assertionEvidenceIndex = 0;
        let terminationIndex = 0;
        let stateDeltaIndex = 0;
        let causalIndex = 0;
        adoptedEvents.forEach(({ event, storyEventId, storyEventVersionId }) => {
          event.stateDeltas.forEach((delta, ordinal) => {
            const deltaId = requireAt(ids.stateDeltaIds, stateDeltaIndex++, 'State Delta ID');
            if (delta.kind === 'assert_fact') {
              const assertionId = requireAt(ids.assertionIds, assertionIndex++, 'Assertion ID');
              const evidenceId = requireAt(
                ids.assertionEvidenceIds,
                assertionEvidenceIndex++,
                'Assertion Evidence ID',
              );
              this.#writeAssertion(
                {
                  assertion:
                    delta.predicateKind === 'relation'
                      ? {
                          object: { kind: 'entity', storyEntityId: delta.object.storyEntityId },
                          predicateDefinitionId: delta.predicateDefinitionId,
                          predicateKind: 'relation',
                        }
                      : {
                          predicateDefinitionId: delta.predicateDefinitionId,
                          predicateKind: 'field',
                          scalarValue: delta.value,
                        },
                  assertionKind: 'event_effect',
                  branchId: input.branchId,
                  canonScopeId: input.canonScopeId,
                  confidence: 1,
                  discourseRange: delta.discourseRange,
                  evidence: [{ kind: 'author_decision', note: event.evidenceNote }],
                  expectedStoryBaselineId: input.expectedStoryBaselineId,
                  idempotencyKey: input.idempotencyKey,
                  projectId: input.projectId,
                  realityFrameId: input.realityFrameId,
                  reason: input.reason,
                  subject: { kind: 'entity', storyEntityId: delta.subject.storyEntityId },
                  supersedesAssertionId: delta.supersedesAssertionId,
                  worldRange: delta.worldRange,
                },
                {
                  auditId: ids.auditId,
                  eventId: ids.eventId,
                  evidenceIds: [evidenceId],
                  factChangeSetId: ids.factChangeSetId,
                  occurredAt: ids.occurredAt,
                  recordId: assertionId,
                  recordVersionId: assertionId,
                  storyBaselineId: ids.storyBaselineId,
                },
              );
              this.#insertEventStateDelta(
                deltaId,
                storyEventVersionId,
                ordinal,
                'assert_fact',
                assertionId,
                null,
              );
              return;
            }
            this.#writeAssertionEnd(
              {
                assertionId: delta.assertionId,
                canonScopeId: input.canonScopeId,
                endWorldOrdinal: delta.endWorldOrdinal,
                expectedStoryBaselineId: input.expectedStoryBaselineId,
                idempotencyKey: input.idempotencyKey,
                projectId: input.projectId,
                reason: input.reason,
              },
              {
                auditId: ids.auditId,
                eventId: ids.eventId,
                evidenceIds: [],
                factChangeSetId: ids.factChangeSetId,
                occurredAt: ids.occurredAt,
                recordId: delta.assertionId,
                recordVersionId: requireAt(
                  ids.terminationIds,
                  terminationIndex++,
                  'Assertion Termination ID',
                ),
                storyBaselineId: ids.storyBaselineId,
              },
            );
            this.#insertEventStateDelta(
              deltaId,
              storyEventVersionId,
              ordinal,
              'end_fact',
              delta.assertionId,
              delta.endWorldOrdinal,
            );
          });

          event.causalPredecessors.forEach((predecessor) => {
            const predecessorId = resolveStorylineEventRef(predecessor, proposedEventIds);
            const assertionId = requireAt(
              ids.causalAssertionIds,
              causalIndex,
              'Causal Assertion ID',
            );
            const evidenceId = requireAt(
              ids.causalAssertionEvidenceIds,
              causalIndex++,
              'Causal Assertion Evidence ID',
            );
            this.#writeAssertion(
              {
                assertion: {
                  object: { kind: 'event', storyEventId },
                  predicateDefinitionId: 'nos.rel.causes',
                  predicateKind: 'relation',
                },
                assertionKind: 'author_decision',
                branchId: input.branchId,
                canonScopeId: input.canonScopeId,
                confidence: 1,
                discourseRange: event.discourseRange,
                evidence: [{ kind: 'author_decision', note: event.evidenceNote }],
                expectedStoryBaselineId: input.expectedStoryBaselineId,
                idempotencyKey: input.idempotencyKey,
                projectId: input.projectId,
                realityFrameId: input.realityFrameId,
                reason: input.reason,
                subject: { kind: 'event', storyEventId: predecessorId },
                supersedesAssertionId: null,
                worldRange: event.worldRange,
              },
              {
                auditId: ids.auditId,
                eventId: ids.eventId,
                evidenceIds: [evidenceId],
                factChangeSetId: ids.factChangeSetId,
                occurredAt: ids.occurredAt,
                recordId: assertionId,
                recordVersionId: assertionId,
                storyBaselineId: ids.storyBaselineId,
              },
            );
          });
        });

        const changedRecordIds = [
          ...ids.eventIds,
          ...input.proposal.eventRevisions.map(({ storyEventId }) => storyEventId),
          ...ids.assertionIds,
          ...ids.causalAssertionIds,
          ...adoptedEvents.flatMap(({ event }) =>
            event.stateDeltas.flatMap((delta) =>
              delta.kind === 'end_fact' ? [delta.assertionId] : [],
            ),
          ),
        ];
        this.#recordStorylineChangeSet(
          input,
          ids,
          context.narrativeProjectId,
          fingerprint,
          changedRecordIds,
        );
        return { baseline: this.#readBaseline(ids.storyBaselineId), changedRecordIds };
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', 'Storyline ChangeSet application failed.', false, {
        cause: error,
      });
    }
  }

  #writeStorylineEventVersion(
    input: ApplyStorylineChangeSetInput,
    event: StorylineEventInput,
    storyEventId: string,
    storyEventVersionId: string,
    version: number,
    evidenceId: string,
    ids: StorylineChangeSetIds,
  ): void {
    for (const participant of event.participants) {
      this.#requireEntityInBaseline(
        ids.storyBaselineId,
        input.canonScopeId,
        participant.storyEntityId,
      );
    }
    if (event.location !== null) {
      const typeId = this.#requireEntityInBaseline(
        ids.storyBaselineId,
        input.canonScopeId,
        event.location.storyEntityId,
      );
      if (typeId !== 'nos.core.location') {
        throw new NarrativeError('VALIDATION_ERROR', 'Story Event location must be a Location.');
      }
    }
    const discourse = event.discourseRange;
    this.#database
      .prepare(
        `INSERT INTO story_event_versions (
          story_event_version_id, story_event_id, version, event_type, title,
          branch_id, reality_frame_id, world_start_ordinal, world_end_ordinal,
          discourse_start_ordinal, discourse_end_ordinal, location_entity_id,
          review_status, created_by, created_at, objective, trigger, action, turn, outcome
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'accepted', 'user', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        storyEventVersionId,
        storyEventId,
        version,
        event.eventType,
        event.title,
        input.branchId,
        input.realityFrameId,
        event.worldRange.startOrdinal,
        event.worldRange.endOrdinal,
        discourse?.startOrdinal ?? null,
        discourse?.endOrdinal ?? null,
        event.location?.storyEntityId ?? null,
        ids.occurredAt,
        event.objective,
        event.trigger,
        event.action,
        event.turn,
        event.outcome,
      );
    const insertParticipant = this.#database.prepare(
      `INSERT INTO story_event_participants (
        story_event_version_id, story_entity_id, role, ordinal
      ) VALUES (?, ?, ?, ?)`,
    );
    event.participants.forEach((participant, ordinal) =>
      insertParticipant.run(
        storyEventVersionId,
        participant.storyEntityId,
        participant.role,
        ordinal,
      ),
    );
    this.#database
      .prepare(
        `INSERT INTO story_event_version_evidence (
          evidence_id, story_event_version_id, ordinal, kind, note
        ) VALUES (?, ?, 0, 'author_decision', ?)`,
      )
      .run(evidenceId, storyEventVersionId, event.evidenceNote);
  }

  #insertEventStateDelta(
    deltaId: string,
    storyEventVersionId: string,
    ordinal: number,
    kind: 'assert_fact' | 'end_fact',
    assertionId: string,
    endWorldOrdinal: number | null,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO story_event_state_deltas (
          delta_id, story_event_version_id, ordinal, kind, assertion_id, end_world_ordinal
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(deltaId, storyEventVersionId, ordinal, kind, assertionId, endWorldOrdinal);
  }

  #assertCausalGraphAcyclic(
    storyBaselineId: string,
    proposal: StorylineProposal,
    proposedEventIds: ReadonlyMap<string, string>,
  ): void {
    const revisedIds = new Set(proposal.eventRevisions.map(({ storyEventId }) => storyEventId));
    const graph = new Map<string, Set<string>>();
    const addEdge = (from: string, to: string): void => {
      const targets = graph.get(from) ?? new Set<string>();
      targets.add(to);
      graph.set(from, targets);
    };
    for (const assertion of this.#readAssertions(storyBaselineId)) {
      if (
        assertion.predicateKind === 'relation' &&
        assertion.predicateDefinitionId === 'nos.rel.causes' &&
        assertion.subject.kind === 'event' &&
        assertion.object.kind === 'event' &&
        !revisedIds.has(assertion.object.storyEventId)
      ) {
        addEdge(assertion.subject.storyEventId, assertion.object.storyEventId);
      }
    }
    for (const event of proposal.events) {
      const targetId = requireMapped(
        proposedEventIds,
        event.proposedEventKey,
        'Proposed Story Event',
      );
      for (const predecessor of event.causalPredecessors) {
        addEdge(resolveStorylineEventRef(predecessor, proposedEventIds), targetId);
      }
    }
    for (const event of proposal.eventRevisions) {
      for (const predecessor of event.causalPredecessors) {
        addEdge(resolveStorylineEventRef(predecessor, proposedEventIds), event.storyEventId);
      }
    }
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (node: string): boolean => {
      if (visiting.has(node)) return true;
      if (visited.has(node)) return false;
      visiting.add(node);
      const cyclic = [...(graph.get(node) ?? [])].some((target) => visit(target));
      visiting.delete(node);
      visited.add(node);
      return cyclic;
    };
    if ([...graph.keys()].some((node) => visit(node))) {
      throw new NarrativeError('VALIDATION_ERROR', 'Storyline causal graph must be acyclic.');
    }
  }

  #recordStorylineChangeSet(
    input: ApplyStorylineChangeSetInput,
    ids: StorylineChangeSetIds,
    narrativeProjectId: string,
    fingerprint: string,
    changedRecordIds: readonly string[],
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_storyline_changeset_commands (
          idempotency_key, narrative_project_id, intent_fingerprint,
          result_story_baseline_id, changed_record_ids_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        narrativeProjectId,
        fingerprint,
        ids.storyBaselineId,
        JSON.stringify(changedRecordIds),
        ids.occurredAt,
      );
    const payloadJson = JSON.stringify({
      causalAssertionCount: ids.causalAssertionIds.length,
      changedRecordIds,
      eventCreateCount: input.proposal.events.length,
      eventRevisionCount: input.proposal.eventRevisions.length,
      stateDeltaCount: ids.stateDeltaIds.length,
      storyBaselineId: ids.storyBaselineId,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_storyline_changeset_audit_log (
          audit_id, project_id, narrative_project_id, fact_change_set_id,
          event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, 'StorylineChangeSetApplied', ?, ?)`,
      )
      .run(
        ids.auditId,
        this.#projectId,
        narrativeProjectId,
        ids.factChangeSetId,
        ids.occurredAt,
        payloadJson,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_storyline_changeset_outbox (
          event_id, project_id, narrative_project_id, fact_change_set_id,
          event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, 'StorylineChangeSetApplied', ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.#projectId,
        narrativeProjectId,
        ids.factChangeSetId,
        ids.occurredAt,
        payloadJson,
      );
  }

  public async getWorldState(
    input: NarrativeGetWorldStateRequest['payload'],
  ): Promise<WorldStateSnapshot> {
    const baseline = this.#readBaseline(input.storyBaselineId);
    if (baseline.canonScopeId !== input.canonScopeId) {
      throw new NarrativeError('NOT_FOUND', 'Story Baseline was not found in this Canon.');
    }
    this.#assertGraphCoordinates(
      input.storyBaselineId,
      input.canonScopeId,
      input.branchId,
      input.realityFrameId,
    );
    const entities = this.#readEntities(input.storyBaselineId).filter(
      (entity) => input.entityIds.length === 0 || input.entityIds.includes(entity.storyEntityId),
    );
    const entitySet = new Set(input.entityIds);
    const events = this.#readEvents(input.storyBaselineId).filter(
      (event) =>
        event.branchId === input.branchId &&
        event.realityFrameId === input.realityFrameId &&
        event.worldRange.startOrdinal <= input.worldOrdinal &&
        (entitySet.size === 0 ||
          (event.locationEntityId !== null && entitySet.has(event.locationEntityId)) ||
          event.participants.some((participant) => entitySet.has(participant.storyEntityId))),
    );
    const assertions = this.#readAssertions(input.storyBaselineId).filter(
      (assertion) =>
        assertion.branchId === input.branchId &&
        assertion.realityFrameId === input.realityFrameId &&
        effectiveAt(
          {
            endOrdinal: assertion.endedAtWorldOrdinal ?? assertion.worldRange.endOrdinal,
            startOrdinal: assertion.worldRange.startOrdinal,
          },
          input.worldOrdinal,
        ) &&
        (input.reviewScope === 'all' || assertion.reviewStatus === 'accepted') &&
        (entitySet.size === 0 ||
          (assertion.subject.kind === 'entity' && entitySet.has(assertion.subject.storyEntityId)) ||
          ('object' in assertion &&
            assertion.object.kind === 'entity' &&
            entitySet.has(assertion.object.storyEntityId))),
    );
    return worldStateSnapshotSchema.parse({
      assertions,
      baseline,
      characterDesign: this.#readCharacterDesign(),
      conflicts: this.#conflicts(assertions),
      cursor: {
        branchId: input.branchId,
        canonScopeId: input.canonScopeId,
        projectId: input.projectId,
        realityFrameId: input.realityFrameId,
        reviewScope: input.reviewScope,
        storyBaselineId: input.storyBaselineId,
        worldOrdinal: input.worldOrdinal,
      },
      entities,
      events,
      inverseRelations: this.#inverseRelations(assertions),
    });
  }

  public getBaselineAssertions(storyBaselineId: string): readonly StoryAssertion[] {
    this.#readBaseline(storyBaselineId);
    return this.#readAssertions(storyBaselineId);
  }

  #writeAssertion(input: InternalAssertionInput, ids: GraphMutationIds): void {
    this.#assertGraphCoordinates(
      ids.storyBaselineId,
      input.canonScopeId,
      input.branchId,
      input.realityFrameId,
    );
    const subjectType = this.#nodeType(ids.storyBaselineId, input.canonScopeId, input.subject);
    this.#validateEvidence(
      input.canonScopeId,
      input.evidence,
      input.assertionKind === 'source_explicit',
    );
    if (
      input.assertionKind === 'source_explicit' &&
      input.evidence.some((evidence) => evidence.kind !== 'source_document')
    ) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        'Source-explicit facts require Source Document evidence.',
      );
    }
    const assertion = input.assertion;
    let objectKind: string | null = null;
    let objectId: string | null = null;
    let scalarKind: string | null = null;
    let scalarJson: string | null = null;
    if (assertion.predicateKind === 'relation') {
      const objectType = this.#nodeType(ids.storyBaselineId, input.canonScopeId, assertion.object);
      const relation = this.#database
        .prepare(
          `SELECT conflict_strategy AS conflictStrategy
          FROM narrative_ontology_relation_definitions
          WHERE ontology_release_id = 'core:narrative:v1' AND relation_id = ?`,
        )
        .get(assertion.predicateDefinitionId) as { readonly conflictStrategy: string } | undefined;
      if (relation === undefined) {
        throw new NarrativeError('VALIDATION_ERROR', 'Story Relation is not defined.');
      }
      this.#assertRelationType('domain', assertion.predicateDefinitionId, subjectType);
      this.#assertRelationType('range', assertion.predicateDefinitionId, objectType);
      if (relation.conflictStrategy === 'reject_overlap') {
        this.#assertNoRejectedOverlap(input, ids.storyBaselineId);
      }
      objectKind = assertion.object.kind;
      objectId = nodeId(assertion.object);
    } else {
      const field = this.#database
        .prepare(
          `SELECT owner_type_id AS ownerTypeId, value_kind AS valueKind
          FROM narrative_ontology_field_definitions
          WHERE ontology_release_id = 'core:narrative:v1' AND field_id = ?`,
        )
        .get(assertion.predicateDefinitionId) as
        { readonly ownerTypeId: string; readonly valueKind: string } | undefined;
      if (
        field === undefined ||
        field.ownerTypeId !== subjectType ||
        field.valueKind !== assertion.scalarValue.kind
      ) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          'Story Field owner or scalar value kind is invalid.',
        );
      }
      scalarKind = assertion.scalarValue.kind;
      scalarJson = JSON.stringify(assertion.scalarValue.value);
    }
    if (input.supersedesAssertionId !== null) {
      this.#requireAssertionInBaseline(
        ids.storyBaselineId,
        input.canonScopeId,
        input.supersedesAssertionId,
      );
    }
    const discourse = input.discourseRange;
    this.#database
      .prepare(
        `INSERT INTO story_assertions (
          assertion_id, narrative_project_id, canon_scope_id, subject_kind, subject_id,
          predicate_kind, predicate_definition_id, object_kind, object_id,
          scalar_kind, scalar_value_json, branch_id, reality_frame_id,
          world_start_ordinal, world_end_ordinal,
          discourse_start_ordinal, discourse_end_ordinal,
          assertion_kind, review_status, confidence, ontology_release_id,
          supersedes_assertion_id, created_by, created_at
        ) SELECT ?, narrative_project_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, 'accepted', ?, ontology_version_key, ?, 'user', ?
        FROM narrative_projects WHERE project_id = ?`,
      )
      .run(
        ids.recordId,
        input.canonScopeId,
        input.subject.kind,
        nodeId(input.subject),
        assertion.predicateKind,
        assertion.predicateDefinitionId,
        objectKind,
        objectId,
        scalarKind,
        scalarJson,
        input.branchId,
        input.realityFrameId,
        input.worldRange.startOrdinal,
        input.worldRange.endOrdinal,
        discourse?.startOrdinal ?? null,
        discourse?.endOrdinal ?? null,
        input.assertionKind,
        input.confidence,
        input.supersedesAssertionId,
        ids.occurredAt,
        this.#projectId,
      );
    this.#insertEvidence('assertion', ids.recordId, input.evidence, ids.evidenceIds);
    this.#database
      .prepare(
        `INSERT INTO story_baseline_assertions (story_baseline_id, assertion_id)
        VALUES (?, ?)`,
      )
      .run(ids.storyBaselineId, ids.recordId);
  }

  #writeAssertionEnd(
    input: NarrativeEndStoryAssertionRequest['payload'],
    ids: GraphMutationIds,
  ): void {
    const assertion = this.#requireAssertionInBaseline(
      ids.storyBaselineId,
      input.canonScopeId,
      input.assertionId,
    );
    if (
      input.endWorldOrdinal <= assertion.worldStartOrdinal ||
      (assertion.worldEndOrdinal !== null && input.endWorldOrdinal > assertion.worldEndOrdinal) ||
      assertion.endedAtWorldOrdinal !== null
    ) {
      throw new NarrativeError('VALIDATION_ERROR', 'Assertion end ordinal is invalid.');
    }
    this.#database
      .prepare(
        `INSERT INTO story_assertion_terminations (
          assertion_termination_id, assertion_id, end_world_ordinal, created_by, created_at
        ) VALUES (?, ?, ?, 'user', ?)`,
      )
      .run(ids.recordVersionId, input.assertionId, input.endWorldOrdinal, ids.occurredAt);
    this.#database
      .prepare(
        `INSERT INTO story_baseline_assertion_terminations (
          story_baseline_id, assertion_termination_id
        ) VALUES (?, ?)`,
      )
      .run(ids.storyBaselineId, ids.recordVersionId);
  }

  #recordWorldChangeSet(
    input: ApplyWorldBuildingChangeSetInput,
    ids: WorldChangeSetIds,
    narrativeProjectId: string,
    fingerprint: string,
    changedRecordIds: readonly string[],
  ): void {
    const changedRecordIdsJson = JSON.stringify(changedRecordIds);
    this.#database
      .prepare(
        `INSERT INTO narrative_world_changeset_commands (
          idempotency_key, narrative_project_id, intent_fingerprint,
          result_story_baseline_id, changed_record_ids_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.idempotencyKey,
        narrativeProjectId,
        fingerprint,
        ids.storyBaselineId,
        changedRecordIdsJson,
        ids.occurredAt,
      );
    const payloadJson = JSON.stringify({
      assertionCount: input.proposal.assertions.length,
      assertionEndCount: input.proposal.assertionEnds.length,
      changedRecordIds,
      entityCreateCount: input.proposal.entities.length,
      entityRevisionCount: input.proposal.entityRevisions.length,
      storyBaselineId: ids.storyBaselineId,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_world_changeset_audit_log (
          audit_id, project_id, narrative_project_id, fact_change_set_id,
          event_type, occurred_at, payload_json
        ) VALUES (?, ?, ?, ?, 'WorldChangeSetApplied', ?, ?)`,
      )
      .run(
        ids.auditId,
        this.#projectId,
        narrativeProjectId,
        ids.factChangeSetId,
        ids.occurredAt,
        payloadJson,
      );
    this.#database
      .prepare(
        `INSERT INTO narrative_world_changeset_outbox (
          event_id, project_id, narrative_project_id, fact_change_set_id,
          event_type, occurred_at, payload_json, published_at
        ) VALUES (?, ?, ?, ?, 'WorldChangeSetApplied', ?, ?, NULL)`,
      )
      .run(
        ids.eventId,
        this.#projectId,
        narrativeProjectId,
        ids.factChangeSetId,
        ids.occurredAt,
        payloadJson,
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
    ids: GraphMutationIds,
    operation: GraphOperation,
    eventType: GraphEventType,
    write: () => void,
    resultRecordId = ids.recordId,
  ): Promise<StoryFactMutationResult> {
    if (input.projectId !== this.#projectId) {
      throw new NarrativeError('NOT_FOUND', 'Project was not found.');
    }
    const intent: Record<string, unknown> = { ...input };
    delete intent.idempotencyKey;
    const fingerprint = narrativeIntentFingerprint(intent);
    try {
      const result = this.#database.transaction(() => {
        const receipt = this.#findReceipt(input.idempotencyKey);
        if (receipt !== undefined) {
          if (receipt.intentFingerprint !== fingerprint || receipt.operation !== operation) {
            throw new NarrativeError(
              'CONFLICT',
              'Idempotency key was already used for a different graph mutation.',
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
          resultRecordId,
          context.narrativeProjectId,
        );
        return this.#readMutationResult(ids.storyBaselineId, resultRecordId, operation);
      })();
      return Promise.resolve(result);
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError(
        'INTERNAL_ERROR',
        'Temporal Narrative Graph mutation failed.',
        false,
        { cause: error },
      );
    }
  }

  #advanceBaseline(
    context: NarrativeContextRow,
    input: { readonly canonScopeId: string; readonly reason: string },
    ids: GraphMutationIds,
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
    for (const table of [
      'story_baseline_entity_versions',
      'story_baseline_event_versions',
      'story_baseline_assertions',
      'story_baseline_assertion_terminations',
      'story_baseline_proposition_versions',
      'story_baseline_epistemic_states',
      'story_baseline_epistemic_terminations',
      'story_baseline_disclosure_states',
      'story_baseline_disclosure_terminations',
    ]) {
      const columns = this.#membershipColumns(table);
      this.#database
        .prepare(
          `INSERT INTO ${table} (story_baseline_id, ${columns.join(', ')})
          SELECT ?, ${columns.join(', ')} FROM ${table} WHERE story_baseline_id = ?`,
        )
        .run(ids.storyBaselineId, context.currentStoryBaselineId);
    }
    this.#database
      .prepare(
        `UPDATE narrative_projects SET current_story_baseline_id = ?
        WHERE narrative_project_id = ? AND current_story_baseline_id = ?`,
      )
      .run(ids.storyBaselineId, context.narrativeProjectId, context.currentStoryBaselineId);
  }

  #membershipColumns(table: string): readonly string[] {
    if (table === 'story_baseline_entity_versions') {
      return ['story_entity_id', 'story_entity_version_id'];
    }
    if (table === 'story_baseline_event_versions') {
      return ['story_event_id', 'story_event_version_id'];
    }
    if (table === 'story_baseline_assertions') return ['assertion_id'];
    if (table === 'story_baseline_assertion_terminations') {
      return ['assertion_termination_id'];
    }
    if (table === 'story_baseline_proposition_versions') {
      return ['proposition_id', 'proposition_version_id'];
    }
    if (table === 'story_baseline_epistemic_states') return ['epistemic_state_id'];
    if (table === 'story_baseline_disclosure_states') return ['disclosure_state_id'];
    return ['termination_id'];
  }

  #recordMutation(
    idempotencyKey: string,
    fingerprint: string,
    operation: GraphOperation,
    eventType: GraphEventType,
    reason: string,
    ids: GraphMutationIds,
    resultRecordId: string,
    narrativeProjectId: string,
  ): void {
    this.#database
      .prepare(
        `INSERT INTO narrative_graph_commands (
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
        resultRecordId,
        ids.occurredAt,
      );
    const payload = JSON.stringify({
      factChangeSetId: ids.factChangeSetId,
      reason,
      recordId: resultRecordId,
      storyBaselineId: ids.storyBaselineId,
    });
    this.#database
      .prepare(
        `INSERT INTO narrative_graph_audit_log (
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
        `INSERT INTO narrative_graph_outbox (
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

  #findReceipt(idempotencyKey: string): ReceiptRow | undefined {
    return this.#database
      .prepare(
        `SELECT operation, intent_fingerprint AS intentFingerprint,
          result_story_baseline_id AS resultStoryBaselineId,
          result_record_id AS resultRecordId
        FROM narrative_graph_commands c
        JOIN narrative_projects n ON n.narrative_project_id = c.narrative_project_id
        WHERE c.idempotency_key = ? AND n.project_id = ?`,
      )
      .get(idempotencyKey, this.#projectId) as ReceiptRow | undefined;
  }

  #requireContext(): NarrativeContextRow {
    const row = this.#database
      .prepare(
        `SELECT n.narrative_project_id AS narrativeProjectId,
          n.target_canon_scope_id AS canonScopeId,
          n.current_story_baseline_id AS currentStoryBaselineId,
          b.story_design_version_id AS storyDesignVersionId, b.version,
          b.main_branch_id AS mainBranchId,
          b.main_reality_frame_id AS mainRealityFrameId,
          b.ontology_version_key AS ontologyReleaseId
        FROM narrative_projects n JOIN story_baselines b
          ON b.story_baseline_id = n.current_story_baseline_id
        WHERE n.project_id = ?`,
      )
      .get(this.#projectId) as NarrativeContextRow | undefined;
    if (row === undefined) throw new NarrativeError('CONFLICT', 'Narrative is not initialized.');
    return row;
  }

  #readMutationResult(
    storyBaselineId: string,
    recordId: string,
    operation: GraphOperation,
  ): StoryFactMutationResult {
    const baseline = this.#readBaseline(storyBaselineId);
    if (baseline.factChangeSetId === null || baseline.parentStoryBaselineId === null) {
      throw new NarrativeError('DEPENDENCY_ERROR', 'Fact mutation result is incomplete.');
    }
    const changeSet = this.#database
      .prepare(
        `SELECT fact_change_set_id AS factChangeSetId,
          from_story_baseline_id AS fromStoryBaselineId,
          to_story_baseline_id AS toStoryBaselineId, reason, actor, created_at AS createdAt
        FROM narrative_fact_change_sets WHERE fact_change_set_id = ?`,
      )
      .get(baseline.factChangeSetId);
    return storyFactMutationResultSchema.parse({
      baseline,
      changeSet,
      changedAssertion:
        operation === 'assertStoryFact' || operation === 'endStoryAssertion'
          ? this.#readAssertions(storyBaselineId).find(
              (assertion) => assertion.assertionId === recordId,
            )
          : null,
      changedEntity:
        operation === 'createStoryEntity'
          ? this.#readEntities(storyBaselineId).find((entity) => entity.storyEntityId === recordId)
          : null,
      changedEvent:
        operation === 'recordStoryEvent'
          ? this.#readEvents(storyBaselineId).find((event) => event.storyEventId === recordId)
          : null,
    });
  }

  #readBaseline(storyBaselineId: string): ReturnType<typeof storyGraphBaselineSchema.parse> {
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

  #readEntities(storyBaselineId: string): readonly StoryEntityVersion[] {
    const rows = this.#database
      .prepare(
        `SELECT e.story_entity_id AS storyEntityId, e.canon_scope_id AS canonScopeId,
          e.entity_type_id AS entityTypeId,
          v.story_entity_version_id AS storyEntityVersionId, v.version,
          v.display_name AS displayName, v.aliases_json AS aliasesJson,
          v.description, v.narrative_profile_json AS narrativeProfileJson,
          v.created_at AS createdAt
        FROM story_baseline_entity_versions member
        JOIN story_entities e ON e.story_entity_id = member.story_entity_id
        JOIN story_entity_versions v
          ON v.story_entity_version_id = member.story_entity_version_id
        WHERE member.story_baseline_id = ? ORDER BY e.story_entity_id`,
      )
      .all(storyBaselineId) as readonly EntityRow[];
    return rows.map((row) =>
      storyEntityVersionSchema.parse({
        aliases: JSON.parse(row.aliasesJson) as unknown,
        canonScopeId: row.canonScopeId,
        createdAt: row.createdAt,
        createdBy: 'user',
        description: row.description,
        displayName: row.displayName,
        entityTypeId: row.entityTypeId,
        narrativeProfile:
          row.narrativeProfileJson === null
            ? null
            : (JSON.parse(row.narrativeProfileJson) as unknown),
        storyEntityId: row.storyEntityId,
        storyEntityVersionId: row.storyEntityVersionId,
        version: row.version,
      }),
    );
  }

  #readCharacterDesign() {
    const row = this.#database
      .prepare(
        `SELECT version.character_design_version_id AS characterDesignVersionId,
          version.version, version.content_json AS contentJson,
          version.created_at AS committedAt
        FROM narrative_character_design_bindings binding
        JOIN narrative_projects project
          ON project.narrative_project_id = binding.narrative_project_id
        JOIN narrative_character_design_versions version
          ON version.character_design_version_id = binding.current_character_design_version_id
        WHERE project.project_id = ?`,
      )
      .get(this.#projectId) as CharacterDesignRow | undefined;
    if (row === undefined) return null;
    const bindings = this.#database
      .prepare(
        `SELECT character_key AS characterKey, story_entity_id AS storyEntityId
        FROM narrative_character_design_members
        WHERE character_design_version_id = ? ORDER BY character_key`,
      )
      .all(row.characterDesignVersionId);
    return mainAgentCharacterDesignSnapshotSchema.parse({
      characterBindings: bindings,
      committedAt: row.committedAt,
      content: JSON.parse(row.contentJson),
      version: row.version,
    });
  }

  #readEvents(storyBaselineId: string): readonly StoryEventVersion[] {
    const rows = this.#database
      .prepare(
        `SELECT e.story_event_id AS storyEventId, e.canon_scope_id AS canonScopeId,
          v.story_event_version_id AS storyEventVersionId, v.version, v.event_type AS eventType,
          v.title, v.branch_id AS branchId, v.reality_frame_id AS realityFrameId,
          v.world_start_ordinal AS worldStartOrdinal,
          v.world_end_ordinal AS worldEndOrdinal,
          v.discourse_start_ordinal AS discourseStartOrdinal,
          v.discourse_end_ordinal AS discourseEndOrdinal,
          v.location_entity_id AS locationEntityId, v.review_status AS reviewStatus,
          v.objective, v.trigger, v.action, v.turn, v.outcome,
          v.created_at AS createdAt
        FROM story_baseline_event_versions member
        JOIN story_events e ON e.story_event_id = member.story_event_id
        JOIN story_event_versions v ON v.story_event_version_id = member.story_event_version_id
        WHERE member.story_baseline_id = ? ORDER BY e.story_event_id`,
      )
      .all(storyBaselineId) as readonly EventRow[];
    const participants = this.#database
      .prepare(
        `SELECT p.story_event_version_id AS storyEventVersionId,
          p.story_entity_id AS storyEntityId, p.role
        FROM story_event_participants p
        JOIN story_baseline_event_versions member
          ON member.story_event_version_id = p.story_event_version_id
        WHERE member.story_baseline_id = ? ORDER BY p.story_event_version_id, p.ordinal`,
      )
      .all(storyBaselineId) as readonly {
      readonly role: StoryEventVersion['participants'][number]['role'];
      readonly storyEntityId: string;
      readonly storyEventVersionId: string;
    }[];
    const evidence = this.#readEvidence(
      'event',
      rows.map((row) => row.storyEventId),
    );
    const versionEvidence = this.#database
      .prepare(
        `SELECT evidence_id AS evidenceId, story_event_version_id AS storyEventVersionId, note
        FROM story_event_version_evidence
        WHERE story_event_version_id IN (
          SELECT story_event_version_id FROM story_baseline_event_versions
          WHERE story_baseline_id = ?
        ) ORDER BY story_event_version_id, ordinal`,
      )
      .all(storyBaselineId) as readonly EventVersionEvidenceRow[];
    const stateDeltas = this.#database
      .prepare(
        `SELECT delta_id AS deltaId, story_event_version_id AS storyEventVersionId,
          ordinal, kind, assertion_id AS assertionId, end_world_ordinal AS endWorldOrdinal
        FROM story_event_state_deltas
        WHERE story_event_version_id IN (
          SELECT story_event_version_id FROM story_baseline_event_versions
          WHERE story_baseline_id = ?
        ) ORDER BY story_event_version_id, ordinal`,
      )
      .all(storyBaselineId) as readonly EventStateDeltaRow[];
    const causalRows = this.#database
      .prepare(
        `SELECT a.subject_id AS predecessorId, a.object_id AS storyEventId
        FROM story_baseline_assertions member
        JOIN story_assertions a ON a.assertion_id = member.assertion_id
        WHERE member.story_baseline_id = ?
          AND a.predicate_kind = 'relation'
          AND a.predicate_definition_id = 'nos.rel.causes'
          AND a.subject_kind = 'event' AND a.object_kind = 'event'
        ORDER BY a.object_id, a.subject_id`,
      )
      .all(storyBaselineId) as readonly {
      readonly predecessorId: string;
      readonly storyEventId: string;
    }[];
    return rows.map((row) =>
      storyEventVersionSchema.parse({
        action: row.action,
        branchId: row.branchId,
        causalPredecessorEventIds: causalRows
          .filter(({ storyEventId }) => storyEventId === row.storyEventId)
          .map(({ predecessorId }) => predecessorId),
        canonScopeId: row.canonScopeId,
        createdAt: row.createdAt,
        createdBy: 'user',
        discourseRange: range(row.discourseStartOrdinal, row.discourseEndOrdinal),
        evidence: (() => {
          const current = versionEvidence
            .filter((item) => item.storyEventVersionId === row.storyEventVersionId)
            .map(({ evidenceId, note }) => ({
              evidenceId,
              kind: 'author_decision' as const,
              note,
            }));
          return current.length > 0
            ? current
            : evidence.filter((item) => item.ownerId === row.storyEventId).map(mapEvidence);
        })(),
        eventType: row.eventType,
        locationEntityId: row.locationEntityId,
        objective: row.objective,
        outcome: row.outcome,
        participants: participants
          .filter((participant) => participant.storyEventVersionId === row.storyEventVersionId)
          .map(({ role, storyEntityId }) => ({ role, storyEntityId })),
        realityFrameId: row.realityFrameId,
        reviewStatus: row.reviewStatus,
        storyEventId: row.storyEventId,
        storyEventVersionId: row.storyEventVersionId,
        stateDeltas: stateDeltas
          .filter((delta) => delta.storyEventVersionId === row.storyEventVersionId)
          .map((delta) =>
            delta.kind === 'assert_fact'
              ? {
                  assertionId: delta.assertionId,
                  deltaId: delta.deltaId,
                  kind: delta.kind,
                  ordinal: delta.ordinal,
                }
              : {
                  assertionId: delta.assertionId,
                  deltaId: delta.deltaId,
                  endWorldOrdinal: delta.endWorldOrdinal,
                  kind: delta.kind,
                  ordinal: delta.ordinal,
                },
          ),
        title: row.title,
        trigger: row.trigger,
        turn: row.turn,
        version: row.version,
        worldRange: range(row.worldStartOrdinal, row.worldEndOrdinal),
      }),
    );
  }

  #readAssertions(storyBaselineId: string): readonly StoryAssertion[] {
    const rows = this.#database
      .prepare(
        `SELECT a.assertion_id AS assertionId, a.canon_scope_id AS canonScopeId,
          a.subject_kind AS subjectKind, a.subject_id AS subjectId,
          a.predicate_kind AS predicateKind,
          a.predicate_definition_id AS predicateDefinitionId,
          a.object_kind AS objectKind, a.object_id AS objectId,
          a.scalar_kind AS scalarKind, a.scalar_value_json AS scalarValueJson,
          a.branch_id AS branchId, a.reality_frame_id AS realityFrameId,
          a.world_start_ordinal AS worldStartOrdinal,
          a.world_end_ordinal AS worldEndOrdinal,
          a.discourse_start_ordinal AS discourseStartOrdinal,
          a.discourse_end_ordinal AS discourseEndOrdinal,
          a.assertion_kind AS assertionKind, a.review_status AS reviewStatus,
          a.confidence, a.ontology_release_id AS ontologyReleaseId,
          a.supersedes_assertion_id AS supersedesAssertionId,
          a.created_at AS createdAt, t.end_world_ordinal AS endedAtWorldOrdinal
        FROM story_baseline_assertions member
        JOIN story_assertions a ON a.assertion_id = member.assertion_id
        LEFT JOIN story_assertion_terminations t ON t.assertion_id = a.assertion_id
          AND EXISTS (
            SELECT 1 FROM story_baseline_assertion_terminations baseline_termination
            WHERE baseline_termination.story_baseline_id = member.story_baseline_id
              AND baseline_termination.assertion_termination_id = t.assertion_termination_id
          )
        WHERE member.story_baseline_id = ? ORDER BY a.assertion_id`,
      )
      .all(storyBaselineId) as readonly AssertionRow[];
    const evidence = this.#readEvidence(
      'assertion',
      rows.map((row) => row.assertionId),
    );
    return rows.map((row) => {
      const common = {
        assertionId: row.assertionId,
        assertionKind: row.assertionKind,
        branchId: row.branchId,
        canonScopeId: row.canonScopeId,
        confidence: row.confidence,
        createdAt: row.createdAt,
        createdBy: 'user' as const,
        discourseRange: range(row.discourseStartOrdinal, row.discourseEndOrdinal),
        endedAtWorldOrdinal: row.endedAtWorldOrdinal,
        evidence: evidence.filter((item) => item.ownerId === row.assertionId).map(mapEvidence),
        ontologyReleaseId: row.ontologyReleaseId,
        predicateDefinitionId: row.predicateDefinitionId,
        realityFrameId: row.realityFrameId,
        reviewStatus: row.reviewStatus,
        subject: toNodeRef(row.subjectKind, row.subjectId),
        supersedesAssertionId: row.supersedesAssertionId,
        worldRange: range(row.worldStartOrdinal, row.worldEndOrdinal),
      };
      return storyAssertionSchema.parse(
        row.predicateKind === 'relation'
          ? {
              ...common,
              object: toNodeRef(row.objectKind ?? 'entity', row.objectId ?? ''),
              predicateKind: 'relation',
            }
          : {
              ...common,
              predicateKind: 'field',
              scalarValue: {
                kind: row.scalarKind,
                value: JSON.parse(row.scalarValueJson ?? 'null') as unknown,
              },
            },
      );
    });
  }

  #readEvidence(ownerKind: string, ownerIds: readonly string[]): readonly EvidenceRow[] {
    if (ownerIds.length === 0) return [];
    const placeholders = ownerIds.map(() => '?').join(', ');
    return this.#database
      .prepare(
        `SELECT evidence_id AS evidenceId, owner_id AS ownerId, kind, note,
          source_document_version_id AS sourceDocumentVersionId,
          locator_label AS locatorLabel FROM story_evidence
        WHERE owner_kind = ? AND owner_id IN (${placeholders}) ORDER BY owner_id, evidence_id`,
      )
      .all(ownerKind, ...ownerIds) as readonly EvidenceRow[];
  }

  #insertEvidence(
    ownerKind: 'assertion' | 'event',
    ownerId: string,
    evidence: readonly ({ readonly kind: string } & Record<string, unknown>)[],
    evidenceIds: readonly string[],
  ): void {
    const insert = this.#database.prepare(
      `INSERT INTO story_evidence (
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

  #validateEvidence(
    canonScopeId: string,
    evidence: readonly ({ readonly kind: string } & Record<string, unknown>)[],
    requireSameCanon: boolean,
  ): void {
    for (const item of evidence) {
      if (item.kind !== 'source_document') continue;
      const row = this.#database
        .prepare(
          `SELECT v.canon_scope_id AS canonScopeId FROM source_document_versions v
          JOIN source_works w ON w.source_work_id = v.source_work_id
          JOIN narrative_projects n ON n.narrative_project_id = w.narrative_project_id
          WHERE v.source_document_version_id = ? AND n.project_id = ?`,
        )
        .get(item.sourceDocumentVersionId, this.#projectId) as
        { readonly canonScopeId: string } | undefined;
      if (row === undefined || (requireSameCanon && row.canonScopeId !== canonScopeId)) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          requireSameCanon
            ? 'Source Document evidence does not belong to this Canon.'
            : 'Source Document evidence does not belong to this Narrative Project.',
        );
      }
    }
  }

  #assertGraphCoordinates(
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

  #nodeType(
    storyBaselineId: string,
    canonScopeId: string,
    node: NarrativeAssertStoryFactRequest['payload']['subject'],
  ): string {
    if (node.kind === 'entity') {
      return this.#requireEntityInBaseline(storyBaselineId, canonScopeId, node.storyEntityId);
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

  #requireEntityInBaseline(
    storyBaselineId: string,
    canonScopeId: string,
    storyEntityId: string,
  ): string {
    const row = this.#database
      .prepare(
        `SELECT entity.entity_type_id AS entityTypeId
        FROM story_baseline_entity_versions member
        JOIN story_entities entity ON entity.story_entity_id = member.story_entity_id
        WHERE member.story_baseline_id = ? AND entity.story_entity_id = ?
          AND entity.canon_scope_id = ?`,
      )
      .get(storyBaselineId, storyEntityId, canonScopeId) as
      { readonly entityTypeId: string } | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Story Entity was not found.');
    return row.entityTypeId;
  }

  #requireAssertionInBaseline(
    storyBaselineId: string,
    canonScopeId: string,
    assertionId: string,
  ): AssertionTemporalRow {
    const row = this.#database
      .prepare(
        `SELECT a.world_start_ordinal AS worldStartOrdinal,
          a.world_end_ordinal AS worldEndOrdinal,
          t.end_world_ordinal AS endedAtWorldOrdinal
        FROM story_baseline_assertions member
        JOIN story_assertions a ON a.assertion_id = member.assertion_id
        LEFT JOIN story_assertion_terminations t ON t.assertion_id = a.assertion_id
          AND EXISTS (
            SELECT 1 FROM story_baseline_assertion_terminations bt
            WHERE bt.story_baseline_id = member.story_baseline_id
              AND bt.assertion_termination_id = t.assertion_termination_id
          )
        WHERE member.story_baseline_id = ? AND a.assertion_id = ? AND a.canon_scope_id = ?`,
      )
      .get(storyBaselineId, assertionId, canonScopeId) as AssertionTemporalRow | undefined;
    if (row === undefined) throw new NarrativeError('NOT_FOUND', 'Story Assertion was not found.');
    return row;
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
      throw new NarrativeError('VALIDATION_ERROR', `Story Relation ${kind} Type is invalid.`);
    }
  }

  #assertNoRejectedOverlap(input: InternalAssertionInput, storyBaselineId: string): void {
    const assertion = input.assertion;
    const row = this.#database
      .prepare(
        `SELECT 1 AS present FROM story_baseline_assertions member
        JOIN story_assertions existing ON existing.assertion_id = member.assertion_id
        LEFT JOIN story_assertion_terminations termination ON termination.assertion_id = existing.assertion_id
        WHERE member.story_baseline_id = ? AND existing.subject_kind = ?
          AND existing.subject_id = ? AND existing.predicate_definition_id = ?
          AND existing.branch_id = ? AND existing.reality_frame_id = ?
          AND (? IS NULL OR existing.world_start_ordinal < ?)
          AND COALESCE(termination.end_world_ordinal, existing.world_end_ordinal, 2147483647) > ?
        LIMIT 1`,
      )
      .get(
        storyBaselineId,
        input.subject.kind,
        nodeId(input.subject),
        assertion.predicateDefinitionId,
        input.branchId,
        input.realityFrameId,
        input.worldRange.endOrdinal,
        input.worldRange.endOrdinal,
        input.worldRange.startOrdinal,
      );
    if (row !== undefined) {
      throw new NarrativeError(
        'CONFLICT',
        'Story Assertion overlaps a mutually exclusive temporal fact.',
      );
    }
  }

  #conflicts(assertions: readonly StoryAssertion[]) {
    const groups = new Map<string, StoryAssertion[]>();
    for (const assertion of assertions) {
      const key = `${assertion.subject.kind}:${nodeId(assertion.subject)}:${assertion.predicateDefinitionId}`;
      groups.set(key, [...(groups.get(key) ?? []), assertion]);
    }
    return [...groups.values()]
      .filter((group) => group.length > 1)
      .map((group) => {
        const first = group[0];
        if (first === undefined) throw new Error('Conflict group is empty.');
        const relation = this.#database
          .prepare(
            `SELECT conflict_strategy AS conflictStrategy
            FROM narrative_ontology_relation_definitions
            WHERE ontology_release_id = ? AND relation_id = ?`,
          )
          .get(first.ontologyReleaseId, first.predicateDefinitionId) as
          | {
              readonly conflictStrategy:
                'allow_conflict_set' | 'reject_overlap' | 'replace_current';
            }
          | undefined;
        return {
          assertionIds: group.map((assertion) => assertion.assertionId),
          conflictStrategy: relation?.conflictStrategy ?? ('allow_conflict_set' as const),
          predicateDefinitionId: first.predicateDefinitionId,
          subject: first.subject,
        };
      });
  }

  #inverseRelations(assertions: readonly StoryAssertion[]) {
    const inverseByPredicate = new Map<string, string>();
    const rows = this.#database
      .prepare(
        `SELECT relation_id AS relationId, inverse_relation_id AS inverseRelationId
        FROM narrative_ontology_relation_definitions
        WHERE ontology_release_id = 'core:narrative:v1' AND inverse_relation_id IS NOT NULL`,
      )
      .all() as readonly { readonly inverseRelationId: string; readonly relationId: string }[];
    for (const row of rows) inverseByPredicate.set(row.relationId, row.inverseRelationId);
    return assertions.flatMap((assertion) => {
      if (assertion.predicateKind !== 'relation') return [];
      const inversePredicateDefinitionId = inverseByPredicate.get(assertion.predicateDefinitionId);
      if (inversePredicateDefinitionId === undefined) return [];
      return [
        {
          inversePredicateDefinitionId,
          object: assertion.subject,
          sourceAssertionId: assertion.assertionId,
          sourcePredicateDefinitionId: assertion.predicateDefinitionId,
          subject: assertion.object,
        },
      ];
    });
  }
}

function nodeId(node: StoryAssertion['subject']): string {
  return node.kind === 'entity' ? node.storyEntityId : node.storyEventId;
}

function toNodeRef(kind: 'entity' | 'event', id: string) {
  return kind === 'entity'
    ? ({ kind, storyEntityId: id } as const)
    : ({ kind, storyEventId: id } as const);
}

function range(startOrdinal: number | null, endOrdinal: number | null) {
  return startOrdinal === null ? null : { endOrdinal, startOrdinal };
}

function effectiveAt(
  timeRange: { readonly endOrdinal: number | null; readonly startOrdinal: number },
  ordinal: number,
): boolean {
  return (
    timeRange.startOrdinal <= ordinal &&
    (timeRange.endOrdinal === null || ordinal < timeRange.endOrdinal)
  );
}

function mapEvidence(row: EvidenceRow) {
  return row.kind === 'author_decision'
    ? { evidenceId: row.evidenceId, kind: row.kind, note: row.note }
    : {
        evidenceId: row.evidenceId,
        kind: row.kind,
        locatorLabel: row.locatorLabel,
        sourceDocumentVersionId: row.sourceDocumentVersionId,
      };
}

function assertProfileMatchesEntityType(
  entityTypeId: StoryEntityVersion['entityTypeId'],
  profile: StoryEntityNarrativeProfile | null,
): void {
  if (profile === null) return;
  const expectedProfileKind = entityTypeId.replace('nos.core.', '');
  if (profile.profileKind !== expectedProfileKind) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      `Narrative profile ${profile.profileKind} does not match ${entityTypeId}.`,
    );
  }
}

function resolveChangeSetRef(
  ref: WorldBuildingProposal['assertions'][number]['subject'],
  proposedIds: ReadonlyMap<string, string>,
): { readonly kind: 'entity'; readonly storyEntityId: string } {
  if (ref.kind === 'existing') {
    return { kind: 'entity', storyEntityId: ref.storyEntityId };
  }
  const storyEntityId = proposedIds.get(ref.proposedEntityKey);
  if (storyEntityId === undefined) {
    throw new NarrativeError('VALIDATION_ERROR', 'Proposed entity reference was not found.');
  }
  return { kind: 'entity', storyEntityId };
}

function requireAt<T>(values: readonly T[], index: number, label: string): T {
  const value = values[index];
  if (value === undefined) {
    throw new NarrativeError('INTERNAL_ERROR', `${label} allocation is incomplete.`);
  }
  return value;
}

function resolveStorylineEventRef(
  ref: StorylineEventInput['causalPredecessors'][number],
  proposedEventIds: ReadonlyMap<string, string>,
): string {
  return ref.kind === 'existing'
    ? ref.storyEventId
    : requireMapped(proposedEventIds, ref.proposedEventKey, 'Proposed Story Event');
}

function requireMapped(values: ReadonlyMap<string, string>, key: string, label: string): string {
  const value = values.get(key);
  if (value === undefined) {
    throw new NarrativeError('VALIDATION_ERROR', `${label} reference was not found.`);
  }
  return value;
}
