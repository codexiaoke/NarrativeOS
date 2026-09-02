import path from 'node:path';

import {
  CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
  storyKnowledgeChangeSetInputSchema,
  storyKnowledgeChangeSummarySchema,
  storyKnowledgeCommitResultSchema,
  storyKnowledgeProjectHeadSchema,
  storyKnowledgeSnapshotSchema,
  mainAgentCharacterDesignSnapshotSchema,
  type StoryKnowledgeCanonRevision,
  type StoryKnowledgeChangeSetInput,
  type StoryKnowledgeChangeSummary,
  type StoryKnowledgeCommitResult,
  type StoryKnowledgeEvidence,
  type StoryKnowledgeEvidenceInput,
  type StoryKnowledgeFactInput,
  type StoryKnowledgeFactValue,
  type StoryKnowledgeProjectHead,
  type StoryKnowledgeSnapshot,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';

import type { StoryKnowledgeProjectScope } from '../application/ports';
import { StoryKnowledgeError } from '../domain/story-knowledge-error';
import { PROJECT_STORY_KNOWLEDGE_VERSIONED_LINKS_MIGRATION_ID } from '../../workspace-project/infrastructure/migrations';

interface CommitMetadata {
  readonly createdAt: string;
  readonly revisionId: string;
}

interface InitializeMetadata extends CommitMetadata {
  readonly branchId: string;
}

interface RevisionRow {
  readonly branchId: string;
  readonly createdAt: string;
  readonly ontologyPackageId: string;
  readonly parentRevisionId: string | null;
  readonly projectId: string;
  readonly revisionId: string;
  readonly sequence: number;
  readonly status: StoryKnowledgeCanonRevision['status'];
}

interface HeadRow extends RevisionRow {
  readonly currentRevisionId: string;
}

interface ChangeSetReceiptRow {
  readonly changeSetId: string;
  readonly changeSummaryJson: string;
  readonly intentFingerprint: string;
  readonly resultRevisionId: string;
}

interface RelationshipRoleRow {
  readonly maximum: number;
  readonly minimum: number;
  readonly roleKey: string;
}

interface PredicateRow {
  readonly conflictStrategy: 'allow_overlap' | 'reject_overlap';
  readonly subjectNodeTypeKey: string;
  readonly valueKind: StoryKnowledgeFactValue['kind'];
}

interface VisibleFactRow {
  readonly factId: string;
  readonly subjectNodeId: string;
  readonly predicateKey: string;
  readonly worldEndOrdinal: number | null;
  readonly worldStartOrdinal: number;
  readonly terminationEndOrdinal: number | null;
  readonly terminationSequence: number | null;
}

interface NodeSnapshotRow {
  readonly createdRevisionId: string;
  readonly description: string;
  readonly displayName: string;
  readonly nodeId: string;
  readonly nodeRevisionId: string;
  readonly nodeTypeKey: string;
  readonly version: number;
}

interface RelationshipSnapshotRow {
  readonly relationshipId: string;
  readonly relationshipTypeKey: string;
}

interface ParticipantRow {
  readonly nodeId: string;
  readonly ordinal: number;
  readonly roleKey: string;
}

interface EventSnapshotRow {
  readonly createdRevisionId: string;
  readonly discourseEndOrdinal: number | null;
  readonly discourseStartOrdinal: number | null;
  readonly eventId: string;
  readonly eventRevisionId: string;
  readonly eventTypeKey: string;
  readonly locationNodeId: string | null;
  readonly summary: string;
  readonly title: string;
  readonly version: number;
  readonly worldEndOrdinal: number | null;
  readonly worldStartOrdinal: number;
}

interface FactSnapshotRow extends VisibleFactRow {
  readonly assertedRevisionId: string;
  readonly assertionKind: StoryKnowledgeFactInput['assertionKind'];
  readonly booleanValue: number | null;
  readonly confidence: number;
  readonly decimalValue: number | null;
  readonly discourseEndOrdinal: number | null;
  readonly discourseStartOrdinal: number | null;
  readonly integerValue: number | null;
  readonly objectNodeId: string | null;
  readonly reviewStatus: StoryKnowledgeFactInput['reviewStatus'];
  readonly stringValue: string | null;
  readonly valueKind: StoryKnowledgeFactValue['kind'];
}

interface EvidenceRow {
  readonly artifactRevisionId: string | null;
  readonly contentHash: string | null;
  readonly createdRevisionId: string;
  readonly evidenceId: string;
  readonly kind: StoryKnowledgeEvidenceInput['kind'];
  readonly locatorLabel: string | null;
  readonly note: string | null;
}

interface CharacterDesignRow {
  readonly characterDesignVersionId: string;
  readonly committedAt: string;
  readonly contentJson: string;
  readonly version: number;
}

const RELATIONSHIP_NODE_TYPE_KEY = 'nos.core.relationship';

export class SqliteStoryKnowledgeRepository {
  private constructor(
    private readonly database: Database.Database,
    private readonly projectId: string,
  ) {}

  public static async open(
    scope: StoryKnowledgeProjectScope,
  ): Promise<SqliteStoryKnowledgeRepository> {
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    const migrated = database
      .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
      .get(PROJECT_STORY_KNOWLEDGE_VERSIONED_LINKS_MIGRATION_ID);
    if (migrated === undefined) {
      database.close();
      throw new StoryKnowledgeError('INTERNAL_ERROR', 'Story Knowledge schema is unavailable.');
    }
    const project = database
      .prepare('SELECT project_id AS projectId FROM project_metadata')
      .get() as { readonly projectId: string } | undefined;
    if (project?.projectId !== scope.projectId) {
      database.close();
      throw new StoryKnowledgeError('NOT_FOUND', 'Project was not found.');
    }
    return new SqliteStoryKnowledgeRepository(database, scope.projectId);
  }

  public close(): Promise<void> {
    this.database.close();
    return Promise.resolve();
  }

  public initialize(metadata: InitializeMetadata): Promise<StoryKnowledgeProjectHead> {
    try {
      const result = this.database.transaction(() => {
        const existing = this.#readDefaultHead();
        if (existing !== undefined) return this.#mapHead(existing);

        this.database
          .prepare(
            `INSERT INTO story_knowledge_branches
              (branch_id, project_id, parent_branch_id, label, created_at)
             VALUES (?, ?, NULL, '工作草稿', ?)`,
          )
          .run(metadata.branchId, this.projectId, metadata.createdAt);
        this.database
          .prepare(
            `INSERT INTO story_knowledge_canon_revisions
              (revision_id, project_id, branch_id, parent_revision_id, sequence,
               status, ontology_package_id, created_at)
             VALUES (?, ?, ?, NULL, 1, 'draft', ?, ?)`,
          )
          .run(
            metadata.revisionId,
            this.projectId,
            metadata.branchId,
            CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
            metadata.createdAt,
          );
        this.database
          .prepare(
            `INSERT INTO story_knowledge_project_heads
              (project_id, branch_id, current_revision_id, is_default, updated_at)
             VALUES (?, ?, ?, 1, ?)`,
          )
          .run(this.projectId, metadata.branchId, metadata.revisionId, metadata.createdAt);
        return this.#mapHead(this.#requireHead(metadata.branchId));
      })();
      return Promise.resolve(result);
    } catch (error) {
      throw this.#mapError(error, 'Story Knowledge initialization failed.');
    }
  }

  public commitChangeSet(
    input: StoryKnowledgeChangeSetInput,
    metadata: CommitMetadata,
  ): Promise<StoryKnowledgeCommitResult> {
    const parsed = storyKnowledgeChangeSetInputSchema.parse(input);
    if (parsed.projectId !== this.projectId) {
      throw new StoryKnowledgeError('NOT_FOUND', 'Project was not found.');
    }
    const fingerprint = stableStringify(withoutIdempotencyKey(parsed));
    const summary = changeSummary(parsed);

    try {
      const result = this.database.transaction(() => {
        const receipt = this.#findReceipt(parsed.idempotencyKey);
        if (receipt !== undefined) {
          if (receipt.intentFingerprint !== fingerprint) {
            throw new StoryKnowledgeError(
              'CONFLICT',
              'Idempotency key was already used for a different Story Knowledge ChangeSet.',
            );
          }
          return this.#readCommitResult(receipt);
        }

        const duplicateChangeSet = this.database
          .prepare(
            `SELECT 1 AS present FROM story_knowledge_change_sets
             WHERE project_id = ? AND change_set_id = ?`,
          )
          .get(this.projectId, parsed.changeSetId);
        if (duplicateChangeSet !== undefined) {
          throw new StoryKnowledgeError('CONFLICT', 'ChangeSet ID is already in use.');
        }

        const head = this.#requireHead(parsed.branchId);
        if (head.currentRevisionId !== parsed.baseRevisionId) {
          throw new StoryKnowledgeError(
            'CONFLICT',
            'Canon Revision changed before the ChangeSet could be committed.',
          );
        }

        this.#validateChangeSet(parsed, head);
        this.database
          .prepare(
            `INSERT INTO story_knowledge_canon_revisions
              (revision_id, project_id, branch_id, parent_revision_id, sequence,
               status, ontology_package_id, created_at)
             VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`,
          )
          .run(
            metadata.revisionId,
            this.projectId,
            parsed.branchId,
            parsed.baseRevisionId,
            head.sequence + 1,
            head.ontologyPackageId,
            metadata.createdAt,
          );
        this.database
          .prepare(
            `INSERT INTO story_knowledge_change_sets
              (change_set_id, project_id, branch_id, base_revision_id, result_revision_id,
               edit_intent_id, idempotency_key, intent_fingerprint, intent_text, origin,
               reason, change_summary_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            parsed.changeSetId,
            this.projectId,
            parsed.branchId,
            parsed.baseRevisionId,
            metadata.revisionId,
            parsed.editIntentId,
            parsed.idempotencyKey,
            fingerprint,
            parsed.intent,
            parsed.origin,
            parsed.reason,
            JSON.stringify(summary),
            metadata.createdAt,
          );

        this.#writeEvidence(parsed, metadata.revisionId);
        this.#writeNodes(parsed, metadata.revisionId);
        this.#writeRelationships(parsed, metadata.revisionId);
        this.#writeEvents(parsed, metadata.revisionId);
        this.#writeFacts(parsed, metadata.revisionId);
        this.#writeEffects(parsed, metadata.revisionId);
        this.#writeEvidenceLinks(parsed);

        const updated = this.database
          .prepare(
            `UPDATE story_knowledge_project_heads
             SET current_revision_id = ?, updated_at = ?
             WHERE project_id = ? AND branch_id = ? AND current_revision_id = ?`,
          )
          .run(
            metadata.revisionId,
            metadata.createdAt,
            this.projectId,
            parsed.branchId,
            parsed.baseRevisionId,
          );
        if (updated.changes !== 1) {
          throw new StoryKnowledgeError('CONFLICT', 'Canon Revision changed during commit.');
        }

        return storyKnowledgeCommitResultSchema.parse({
          changeSetId: parsed.changeSetId,
          changed: summary,
          revision: this.#mapRevision(this.#readRevision(metadata.revisionId)),
        });
      })();
      return Promise.resolve(result);
    } catch (error) {
      throw this.#mapError(error, 'Story Knowledge ChangeSet commit failed.');
    }
  }

  public getSnapshot(input: {
    readonly branchId: string;
    readonly projectId: string;
    readonly revisionId?: string | undefined;
    readonly worldOrdinal: number;
  }): Promise<StoryKnowledgeSnapshot> {
    if (input.projectId !== this.projectId) {
      throw new StoryKnowledgeError('NOT_FOUND', 'Project was not found.');
    }
    if (!Number.isSafeInteger(input.worldOrdinal) || input.worldOrdinal < 0) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'World ordinal is invalid.');
    }
    const head = this.#requireHead(input.branchId);
    const revision = this.#readRevision(input.revisionId ?? head.currentRevisionId);
    if (revision.branchId !== input.branchId || revision.projectId !== this.projectId) {
      throw new StoryKnowledgeError('NOT_FOUND', 'Canon Revision was not found in this branch.');
    }
    const nodes = this.#readNodes(input.branchId, revision.sequence);
    const nodeById = new Map(nodes.map((node) => [node.nodeId, node]));
    const relationships = this.#readRelationships(input.branchId, revision.sequence, nodeById);
    const events = this.#readEvents(input.branchId, revision.sequence, input.worldOrdinal);
    const facts = this.#readFacts(input.branchId, revision.sequence, input.worldOrdinal);
    return Promise.resolve(
      storyKnowledgeSnapshotSchema.parse({
        characterDesign:
          revision.revisionId === head.currentRevisionId ? this.#readCharacterDesign() : null,
        events,
        facts,
        nodes: nodes.filter((node) => node.nodeTypeKey !== RELATIONSHIP_NODE_TYPE_KEY),
        relationships,
        revision: this.#mapRevision(revision),
        worldOrdinal: input.worldOrdinal,
      }),
    );
  }

  #readCharacterDesign() {
    const row = this.database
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
      .get(this.projectId) as CharacterDesignRow | undefined;
    if (row === undefined) return null;
    const bindings = this.database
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

  #validateChangeSet(input: StoryKnowledgeChangeSetInput, head: HeadRow): void {
    const newNodeTypes = new Map(input.nodes.map((node) => [node.nodeId, node.nodeTypeKey]));
    for (const relationship of input.relationships) {
      newNodeTypes.set(relationship.relationshipId, RELATIONSHIP_NODE_TYPE_KEY);
    }

    this.#assertUniqueInputIds(
      [
        ...input.nodes.map((node) => node.nodeId),
        ...input.relationships.map((relationship) => relationship.relationshipId),
      ],
      'Knowledge Node',
    );
    this.#assertUniqueInputIds(
      input.events.map((event) => event.eventId),
      'Story Event',
    );
    for (const node of input.nodes) {
      if (node.nodeTypeKey === RELATIONSHIP_NODE_TYPE_KEY) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'Relationship nodes must be changed through the Relationship collection.',
        );
      }
      this.#validateNodeIdentity(node.nodeId, node.nodeTypeKey, head);
    }
    for (const relationship of input.relationships) {
      this.#validateNodeIdentity(relationship.relationshipId, RELATIONSHIP_NODE_TYPE_KEY, head);
      this.#validateRelationshipIdentity(relationship, head);
    }
    for (const event of input.events) {
      this.#validateEventIdentity(event.eventId, head);
    }

    this.#assertIdsAbsent('story_knowledge_node_revisions', 'node_revision_id', [
      ...input.nodes.map((node) => node.nodeRevisionId),
      ...input.relationships.map((relationship) => relationship.relationshipNodeRevisionId),
    ]);
    this.#assertIdsAbsent(
      'story_knowledge_evidence',
      'evidence_id',
      input.evidence.map((evidence) => evidence.evidenceId),
    );
    this.#assertIdsAbsent(
      'story_knowledge_event_revisions',
      'event_revision_id',
      input.events.map((event) => event.eventRevisionId),
    );
    this.#assertIdsAbsent(
      'story_knowledge_facts',
      'fact_id',
      input.facts.map((fact) => fact.factId),
    );
    this.#assertIdsAbsent(
      'story_knowledge_event_effects',
      'effect_id',
      input.effects.map((effect) => effect.effectId),
    );
    this.#assertIdsAbsent(
      'story_knowledge_fact_terminations',
      'termination_id',
      input.effects.flatMap((effect) => (effect.kind === 'end_fact' ? [effect.terminationId] : [])),
    );

    for (const node of input.nodes) {
      this.#assertOntologyDefinitionExists(
        'story_knowledge_ontology_node_types',
        'node_type_key',
        node.nodeTypeKey,
        head.ontologyPackageId,
        'Knowledge Node type',
      );
    }
    for (const relationship of input.relationships) {
      this.#validateRelationship(relationship, newNodeTypes, head.ontologyPackageId);
    }
    this.#validateEvidenceAndReferences(input, newNodeTypes, head);
    this.#validateEvents(input, newNodeTypes, head);
    this.#validateFacts(input, newNodeTypes, head);
    this.#validateEffects(input, newNodeTypes, head);
    this.#validateCausalGraph(input, head);
    this.#validateFactOverlaps(input, head);
  }

  #validateRelationship(
    relationship: StoryKnowledgeChangeSetInput['relationships'][number],
    newNodeTypes: ReadonlyMap<string, string>,
    ontologyPackageId: string,
  ): void {
    const roles = this.database
      .prepare(
        `SELECT role_key AS roleKey, minimum_count AS minimum, maximum_count AS maximum
         FROM story_knowledge_ontology_relationship_roles
         WHERE ontology_package_id = ? AND relationship_type_key = ?`,
      )
      .all(ontologyPackageId, relationship.relationshipTypeKey) as readonly RelationshipRoleRow[];
    if (roles.length === 0) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'Relationship type is not defined.');
    }
    const participantNodeIds = new Set<string>();
    for (const participant of relationship.participants) {
      if (participantNodeIds.has(participant.nodeId)) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'A node cannot occupy multiple roles in the same relationship.',
        );
      }
      participantNodeIds.add(participant.nodeId);
    }
    for (const role of roles) {
      const participants = relationship.participants.filter(
        (participant) => participant.roleKey === role.roleKey,
      );
      if (participants.length < role.minimum || participants.length > role.maximum) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          `Relationship role ${role.roleKey} has invalid cardinality.`,
        );
      }
      const allowedRows = this.database
        .prepare(
          `SELECT node_type_key AS nodeTypeKey
           FROM story_knowledge_ontology_relationship_role_node_types
           WHERE ontology_package_id = ? AND relationship_type_key = ? AND role_key = ?`,
        )
        .all(ontologyPackageId, relationship.relationshipTypeKey, role.roleKey) as readonly {
        readonly nodeTypeKey: string;
      }[];
      const allowed = new Set(allowedRows.map((row) => row.nodeTypeKey));
      for (const participant of participants) {
        const nodeType = this.#resolveNodeType(participant.nodeId, newNodeTypes);
        if (!allowed.has(nodeType)) {
          throw new StoryKnowledgeError(
            'VALIDATION_ERROR',
            `Node type ${nodeType} cannot occupy relationship role ${role.roleKey}.`,
          );
        }
      }
    }
    const definedRoles = new Set(roles.map((role) => role.roleKey));
    if (relationship.participants.some((participant) => !definedRoles.has(participant.roleKey))) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'Relationship contains an unknown role.');
    }
  }

  #validateEvidenceAndReferences(
    input: StoryKnowledgeChangeSetInput,
    newNodeTypes: ReadonlyMap<string, string>,
    head: HeadRow,
  ): void {
    const newEvidence = new Map(input.evidence.map((evidence) => [evidence.evidenceId, evidence]));
    const usedEvidence = new Set<string>();
    const assertEvidence = (evidenceId: string): StoryKnowledgeEvidenceInput['kind'] => {
      const created = newEvidence.get(evidenceId);
      if (created !== undefined) {
        usedEvidence.add(evidenceId);
        return created.kind;
      }
      const existing = this.database
        .prepare(
          `SELECT e.kind
           FROM story_knowledge_evidence e
           JOIN story_knowledge_canon_revisions r ON r.revision_id = e.created_revision_id
           WHERE e.project_id = ? AND e.evidence_id = ? AND r.branch_id = ? AND r.sequence <= ?`,
        )
        .get(this.projectId, evidenceId, head.branchId, head.sequence) as
        { readonly kind: StoryKnowledgeEvidenceInput['kind'] } | undefined;
      if (existing === undefined) {
        throw new StoryKnowledgeError('VALIDATION_ERROR', 'Evidence reference was not found.');
      }
      return existing.kind;
    };

    for (const event of input.events) {
      if (event.evidenceIds.length === 0) {
        throw new StoryKnowledgeError('VALIDATION_ERROR', 'Story Events require evidence.');
      }
      event.evidenceIds.forEach(assertEvidence);
      event.participants.forEach((participant) =>
        this.#resolveNodeType(participant.nodeId, newNodeTypes),
      );
      if (event.locationNodeId !== null) {
        const locationType = this.#resolveNodeType(event.locationNodeId, newNodeTypes);
        if (locationType !== 'nos.core.location') {
          throw new StoryKnowledgeError(
            'VALIDATION_ERROR',
            'Event location must be a Location node.',
          );
        }
      }
    }
    for (const fact of input.facts) {
      if (fact.reviewStatus === 'accepted' && fact.evidenceIds.length === 0) {
        throw new StoryKnowledgeError('VALIDATION_ERROR', 'Accepted facts require evidence.');
      }
      const evidenceKinds = fact.evidenceIds.map(assertEvidence);
      if (fact.assertionKind === 'source_explicit' && !evidenceKinds.includes('source_artifact')) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'Source-explicit facts require source Artifact evidence.',
        );
      }
    }
    if (input.evidence.some((evidence) => !usedEvidence.has(evidence.evidenceId))) {
      throw new StoryKnowledgeError(
        'VALIDATION_ERROR',
        'New evidence must be linked to an Event or Temporal Fact.',
      );
    }
  }

  #validateEvents(
    input: StoryKnowledgeChangeSetInput,
    _newNodeTypes: ReadonlyMap<string, string>,
    head: HeadRow,
  ): void {
    for (const event of input.events) {
      this.#assertOntologyDefinitionExists(
        'story_knowledge_ontology_event_types',
        'event_type_key',
        event.eventTypeKey,
        head.ontologyPackageId,
        'Story Event type',
      );
    }
  }

  #validateFacts(
    input: StoryKnowledgeChangeSetInput,
    newNodeTypes: ReadonlyMap<string, string>,
    head: HeadRow,
  ): void {
    for (const fact of input.facts) {
      const predicate = this.database
        .prepare(
          `SELECT subject_node_type_key AS subjectNodeTypeKey, value_kind AS valueKind,
             conflict_strategy AS conflictStrategy
           FROM story_knowledge_ontology_predicates
           WHERE ontology_package_id = ? AND predicate_key = ?`,
        )
        .get(head.ontologyPackageId, fact.predicateKey) as PredicateRow | undefined;
      if (predicate === undefined) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'Temporal Fact predicate is not defined.',
        );
      }
      const subjectType = this.#resolveNodeType(fact.subjectNodeId, newNodeTypes);
      if (subjectType !== predicate.subjectNodeTypeKey) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          `Predicate ${fact.predicateKey} cannot be asserted on ${subjectType}.`,
        );
      }
      if (fact.value.kind !== predicate.valueKind) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          `Predicate ${fact.predicateKey} requires a ${predicate.valueKind} value.`,
        );
      }
      if (fact.value.kind === 'node_ref') {
        const objectType = this.#resolveNodeType(fact.value.nodeId, newNodeTypes);
        const allowed = this.database
          .prepare(
            `SELECT 1 AS present FROM story_knowledge_ontology_predicate_object_types
             WHERE ontology_package_id = ? AND predicate_key = ? AND node_type_key = ?`,
          )
          .get(head.ontologyPackageId, fact.predicateKey, objectType);
        if (allowed === undefined) {
          throw new StoryKnowledgeError(
            'VALIDATION_ERROR',
            `Node type ${objectType} is not valid for predicate ${fact.predicateKey}.`,
          );
        }
      }
    }
  }

  #validateEffects(
    input: StoryKnowledgeChangeSetInput,
    newNodeTypes: ReadonlyMap<string, string>,
    head: HeadRow,
  ): void {
    const newEvents = new Map(input.events.map((event) => [event.eventId, event]));
    const newFacts = new Map(input.facts.map((fact) => [fact.factId, fact]));
    const assertedFacts = new Set<string>();
    const endedFacts = new Set<string>();

    for (const effect of input.effects) {
      const event = newEvents.get(effect.eventId);
      if (event === undefined && !this.#eventExists(effect.eventId, head)) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'Event Effect references a missing Event.',
        );
      }
      const fact = newFacts.get(effect.factId) ?? this.#readFactInput(effect.factId, head);
      if (fact === undefined) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'Event Effect references a missing fact.',
        );
      }
      if (effect.kind === 'assert_fact') {
        if (!newFacts.has(effect.factId) || fact.assertionKind !== 'event_effect') {
          throw new StoryKnowledgeError(
            'VALIDATION_ERROR',
            'assert_fact effects must reference a new event_effect Temporal Fact.',
          );
        }
        if (assertedFacts.has(effect.factId)) {
          throw new StoryKnowledgeError('VALIDATION_ERROR', 'A fact cannot be asserted twice.');
        }
        assertedFacts.add(effect.factId);
      } else {
        if (endedFacts.has(effect.factId) || this.#factHasTermination(effect.factId)) {
          throw new StoryKnowledgeError('VALIDATION_ERROR', 'A fact cannot be ended twice.');
        }
        if (
          effect.endWorldOrdinal <= fact.worldRange.startOrdinal ||
          (fact.worldRange.endOrdinal !== null &&
            effect.endWorldOrdinal > fact.worldRange.endOrdinal)
        ) {
          throw new StoryKnowledgeError('VALIDATION_ERROR', 'Fact termination time is invalid.');
        }
        endedFacts.add(effect.factId);
      }
    }

    for (const fact of input.facts) {
      if (fact.assertionKind === 'event_effect' && !assertedFacts.has(fact.factId)) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'Every event_effect fact must be linked from an Event Effect.',
        );
      }
    }

    for (const event of input.events) {
      if (event.eventTypeKey !== 'nos.event.relationship_change') continue;
      const changesRelationship =
        input.effects.some((effect) => {
          if (effect.eventId !== event.eventId) return false;
          const fact = newFacts.get(effect.factId) ?? this.#readFactInput(effect.factId, head);
          return (
            fact !== undefined &&
            this.#resolveNodeType(fact.subjectNodeId, newNodeTypes) === RELATIONSHIP_NODE_TYPE_KEY
          );
        }) || this.#eventHasRelationshipEffect(event.eventId, head);
      if (!changesRelationship) {
        throw new StoryKnowledgeError(
          'VALIDATION_ERROR',
          'A relationship_change Event must change a Relationship fact.',
        );
      }
    }
  }

  #validateCausalGraph(input: StoryKnowledgeChangeSetInput, head: HeadRow): void {
    const newEventIds = new Set(input.events.map((event) => event.eventId));
    const predecessors = this.#readCausalGraph(head);
    for (const event of input.events) {
      if (event.causalPredecessorIds.includes(event.eventId)) {
        throw new StoryKnowledgeError('VALIDATION_ERROR', 'An Event cannot cause itself.');
      }
      for (const predecessorId of event.causalPredecessorIds) {
        if (!newEventIds.has(predecessorId) && !this.#eventExists(predecessorId, head)) {
          throw new StoryKnowledgeError('VALIDATION_ERROR', 'Causal predecessor was not found.');
        }
      }
      predecessors.set(event.eventId, event.causalPredecessorIds);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (eventId: string): void => {
      if (visiting.has(eventId)) {
        throw new StoryKnowledgeError('VALIDATION_ERROR', 'Story Event causal graph is cyclic.');
      }
      if (visited.has(eventId)) return;
      visiting.add(eventId);
      for (const predecessorId of predecessors.get(eventId) ?? []) visit(predecessorId);
      visiting.delete(eventId);
      visited.add(eventId);
    };
    for (const eventId of predecessors.keys()) visit(eventId);
  }

  #validateFactOverlaps(input: StoryKnowledgeChangeSetInput, head: HeadRow): void {
    const newTerminations = new Map(
      input.effects.flatMap((effect) =>
        effect.kind === 'end_fact' ? [[effect.factId, effect.endWorldOrdinal] as const] : [],
      ),
    );
    const existing = this.#readVisibleFacts(head);
    for (const fact of input.facts) {
      if (fact.reviewStatus !== 'accepted') continue;
      const predicate = this.database
        .prepare(
          `SELECT conflict_strategy AS conflictStrategy,
             subject_node_type_key AS subjectNodeTypeKey, value_kind AS valueKind
           FROM story_knowledge_ontology_predicates
           WHERE ontology_package_id = ? AND predicate_key = ?`,
        )
        .get(head.ontologyPackageId, fact.predicateKey) as PredicateRow;
      if (predicate.conflictStrategy !== 'reject_overlap') continue;

      for (const current of existing) {
        if (
          current.subjectNodeId !== fact.subjectNodeId ||
          current.predicateKey !== fact.predicateKey
        ) {
          continue;
        }
        const visibleTermination =
          current.terminationSequence !== null && current.terminationSequence <= head.sequence
            ? current.terminationEndOrdinal
            : null;
        const currentEnd = earliestEnd(
          current.worldEndOrdinal,
          visibleTermination,
          newTerminations.get(current.factId) ?? null,
        );
        if (
          rangesOverlap(
            fact.worldRange.startOrdinal,
            effectiveInputEnd(fact, newTerminations),
            current.worldStartOrdinal,
            currentEnd,
          )
        ) {
          throw new StoryKnowledgeError(
            'CONFLICT',
            `Temporal Fact overlaps an existing ${fact.predicateKey} fact.`,
          );
        }
      }
    }

    for (let leftIndex = 0; leftIndex < input.facts.length; leftIndex += 1) {
      const left = input.facts[leftIndex];
      if (left === undefined || left.reviewStatus !== 'accepted') continue;
      const predicate = this.database
        .prepare(
          `SELECT conflict_strategy AS conflictStrategy,
             subject_node_type_key AS subjectNodeTypeKey, value_kind AS valueKind
           FROM story_knowledge_ontology_predicates
           WHERE ontology_package_id = ? AND predicate_key = ?`,
        )
        .get(head.ontologyPackageId, left.predicateKey) as PredicateRow;
      if (predicate.conflictStrategy !== 'reject_overlap') continue;
      for (let rightIndex = leftIndex + 1; rightIndex < input.facts.length; rightIndex += 1) {
        const right = input.facts[rightIndex];
        if (
          right === undefined ||
          right.reviewStatus !== 'accepted' ||
          left.subjectNodeId !== right.subjectNodeId ||
          left.predicateKey !== right.predicateKey
        ) {
          continue;
        }
        if (
          rangesOverlap(
            left.worldRange.startOrdinal,
            effectiveInputEnd(left, newTerminations),
            right.worldRange.startOrdinal,
            effectiveInputEnd(right, newTerminations),
          )
        ) {
          throw new StoryKnowledgeError(
            'CONFLICT',
            `ChangeSet contains overlapping ${left.predicateKey} facts.`,
          );
        }
      }
    }
  }

  #writeEvidence(input: StoryKnowledgeChangeSetInput, revisionId: string): void {
    const insert = this.database.prepare(
      `INSERT INTO story_knowledge_evidence
        (evidence_id, project_id, kind, note, artifact_revision_id, content_hash,
         locator_label, created_revision_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const evidence of input.evidence) {
      insert.run(
        evidence.evidenceId,
        this.projectId,
        evidence.kind,
        evidence.kind === 'author_decision' ? evidence.note : null,
        evidence.kind === 'source_artifact' ? evidence.artifactRevisionId : null,
        evidence.kind === 'source_artifact' ? evidence.contentHash : null,
        evidence.kind === 'source_artifact' ? evidence.locatorLabel : null,
        revisionId,
      );
    }
  }

  #writeNodes(input: StoryKnowledgeChangeSetInput, revisionId: string): void {
    for (const node of input.nodes) {
      this.#insertNode(
        node.nodeId,
        node.nodeRevisionId,
        node.nodeTypeKey,
        node.displayName,
        node.description,
        revisionId,
      );
    }
  }

  #writeRelationships(input: StoryKnowledgeChangeSetInput, revisionId: string): void {
    for (const relationship of input.relationships) {
      const existing = this.database
        .prepare(
          `SELECT relationship_type_key AS relationshipTypeKey
           FROM story_knowledge_relationships WHERE relationship_id = ?`,
        )
        .get(relationship.relationshipId) as { readonly relationshipTypeKey: string } | undefined;
      this.#insertNode(
        relationship.relationshipId,
        relationship.relationshipNodeRevisionId,
        RELATIONSHIP_NODE_TYPE_KEY,
        relationship.displayName,
        relationship.description,
        revisionId,
      );
      if (existing === undefined) {
        this.database
          .prepare(
            `INSERT INTO story_knowledge_relationships
              (relationship_id, relationship_type_key, ontology_package_id, created_revision_id)
             VALUES (?, ?, ?, ?)`,
          )
          .run(
            relationship.relationshipId,
            relationship.relationshipTypeKey,
            CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
            revisionId,
          );
      }
      const insertParticipant = this.database.prepare(
        `INSERT INTO story_knowledge_relationship_participants
          (relationship_node_revision_id, relationship_id, node_id, role_key, ordinal)
         VALUES (?, ?, ?, ?, ?)`,
      );
      for (const participant of relationship.participants) {
        insertParticipant.run(
          relationship.relationshipNodeRevisionId,
          relationship.relationshipId,
          participant.nodeId,
          participant.roleKey,
          participant.ordinal,
        );
      }
    }
  }

  #insertNode(
    nodeId: string,
    nodeRevisionId: string,
    nodeTypeKey: string,
    displayName: string,
    description: string,
    revisionId: string,
  ): void {
    const existing = this.database
      .prepare('SELECT node_type_key AS nodeTypeKey FROM story_knowledge_nodes WHERE node_id = ?')
      .get(nodeId) as { readonly nodeTypeKey: string } | undefined;
    if (existing === undefined) {
      this.database
        .prepare(
          `INSERT INTO story_knowledge_nodes
            (node_id, project_id, node_type_key, ontology_package_id, created_revision_id)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          nodeId,
          this.projectId,
          nodeTypeKey,
          CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
          revisionId,
        );
    } else if (existing.nodeTypeKey !== nodeTypeKey) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'Knowledge Node type cannot be changed.');
    }
    const nextVersion = this.#nextVersion('story_knowledge_node_revisions', 'node_id', nodeId);
    this.database
      .prepare(
        `INSERT INTO story_knowledge_node_revisions
          (node_revision_id, node_id, revision_id, version, display_name, description)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(nodeRevisionId, nodeId, revisionId, nextVersion, displayName, description);
  }

  #writeEvents(input: StoryKnowledgeChangeSetInput, revisionId: string): void {
    for (const event of input.events) {
      const existing = this.database
        .prepare('SELECT 1 AS present FROM story_knowledge_events WHERE event_id = ?')
        .get(event.eventId);
      if (existing === undefined) {
        this.database
          .prepare(
            `INSERT INTO story_knowledge_events (event_id, project_id, created_revision_id)
             VALUES (?, ?, ?)`,
          )
          .run(event.eventId, this.projectId, revisionId);
      }
      const nextVersion = this.#nextVersion(
        'story_knowledge_event_revisions',
        'event_id',
        event.eventId,
      );
      this.database
        .prepare(
          `INSERT INTO story_knowledge_event_revisions
            (event_revision_id, event_id, revision_id, version, event_type_key,
             ontology_package_id, title, summary, location_node_id, world_start_ordinal,
             world_end_ordinal, discourse_start_ordinal, discourse_end_ordinal)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          event.eventRevisionId,
          event.eventId,
          revisionId,
          nextVersion,
          event.eventTypeKey,
          CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
          event.title,
          event.summary,
          event.locationNodeId,
          event.worldRange.startOrdinal,
          event.worldRange.endOrdinal,
          event.discourseRange?.startOrdinal ?? null,
          event.discourseRange?.endOrdinal ?? null,
        );
      const insertParticipant = this.database.prepare(
        `INSERT INTO story_knowledge_event_participants
          (event_revision_id, node_id, role_key, ordinal) VALUES (?, ?, ?, ?)`,
      );
      for (const participant of event.participants) {
        insertParticipant.run(
          event.eventRevisionId,
          participant.nodeId,
          participant.roleKey,
          participant.ordinal,
        );
      }
      const insertCause = this.database.prepare(
        `INSERT INTO story_knowledge_event_causes (event_revision_id, predecessor_event_id)
         VALUES (?, ?)`,
      );
      for (const predecessorId of event.causalPredecessorIds) {
        insertCause.run(event.eventRevisionId, predecessorId);
      }
    }
  }

  #writeFacts(input: StoryKnowledgeChangeSetInput, revisionId: string): void {
    const insert = this.database.prepare(
      `INSERT INTO story_knowledge_facts
        (fact_id, project_id, subject_node_id, predicate_key, ontology_package_id,
         value_kind, boolean_value, decimal_value, integer_value, string_value,
         object_node_id, world_start_ordinal, world_end_ordinal, discourse_start_ordinal,
         discourse_end_ordinal, assertion_kind, review_status, confidence, asserted_revision_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const fact of input.facts) {
      const values = factValueColumns(fact.value);
      insert.run(
        fact.factId,
        this.projectId,
        fact.subjectNodeId,
        fact.predicateKey,
        CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
        fact.value.kind,
        values.booleanValue,
        values.decimalValue,
        values.integerValue,
        values.stringValue,
        values.objectNodeId,
        fact.worldRange.startOrdinal,
        fact.worldRange.endOrdinal,
        fact.discourseRange?.startOrdinal ?? null,
        fact.discourseRange?.endOrdinal ?? null,
        fact.assertionKind,
        fact.reviewStatus,
        fact.confidence,
        revisionId,
      );
    }
  }

  #writeEffects(input: StoryKnowledgeChangeSetInput, revisionId: string): void {
    const insertTermination = this.database.prepare(
      `INSERT INTO story_knowledge_fact_terminations
        (termination_id, fact_id, end_world_ordinal, created_revision_id)
       VALUES (?, ?, ?, ?)`,
    );
    const insertEffect = this.database.prepare(
      `INSERT INTO story_knowledge_event_effects
        (effect_id, event_id, effect_kind, fact_id, termination_id, created_revision_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const effect of input.effects) {
      if (effect.kind === 'end_fact') {
        insertTermination.run(
          effect.terminationId,
          effect.factId,
          effect.endWorldOrdinal,
          revisionId,
        );
      }
      insertEffect.run(
        effect.effectId,
        effect.eventId,
        effect.kind,
        effect.factId,
        effect.kind === 'end_fact' ? effect.terminationId : null,
        revisionId,
      );
    }
  }

  #writeEvidenceLinks(input: StoryKnowledgeChangeSetInput): void {
    const insertEventEvidence = this.database.prepare(
      `INSERT OR IGNORE INTO story_knowledge_event_revision_evidence
        (event_revision_id, evidence_id) VALUES (?, ?)`,
    );
    const insertFactEvidence = this.database.prepare(
      `INSERT OR IGNORE INTO story_knowledge_fact_evidence
        (fact_id, evidence_id) VALUES (?, ?)`,
    );
    for (const event of input.events) {
      for (const evidenceId of event.evidenceIds) {
        insertEventEvidence.run(event.eventRevisionId, evidenceId);
      }
    }
    for (const fact of input.facts) {
      for (const evidenceId of fact.evidenceIds) insertFactEvidence.run(fact.factId, evidenceId);
    }
  }

  #readNodes(branchId: string, sequence: number): readonly NodeSnapshotRow[] {
    return this.database
      .prepare(
        `SELECT n.node_id AS nodeId, n.node_type_key AS nodeTypeKey,
           n.created_revision_id AS createdRevisionId,
           nr.node_revision_id AS nodeRevisionId, nr.version, nr.display_name AS displayName,
           nr.description
         FROM story_knowledge_nodes n
         JOIN story_knowledge_canon_revisions created
           ON created.revision_id = n.created_revision_id
         JOIN story_knowledge_node_revisions nr ON nr.node_id = n.node_id
         JOIN story_knowledge_canon_revisions revised ON revised.revision_id = nr.revision_id
         WHERE n.project_id = ? AND created.branch_id = ? AND created.sequence <= ?
           AND revised.branch_id = ? AND revised.sequence = (
             SELECT MAX(candidate.sequence)
             FROM story_knowledge_node_revisions candidate_revision
             JOIN story_knowledge_canon_revisions candidate
               ON candidate.revision_id = candidate_revision.revision_id
             WHERE candidate_revision.node_id = n.node_id
               AND candidate.branch_id = ? AND candidate.sequence <= ?
           )
         ORDER BY nr.display_name, n.node_id`,
      )
      .all(
        this.projectId,
        branchId,
        sequence,
        branchId,
        branchId,
        sequence,
      ) as readonly NodeSnapshotRow[];
  }

  #readRelationships(
    branchId: string,
    sequence: number,
    nodeById: ReadonlyMap<string, NodeSnapshotRow>,
  ): readonly unknown[] {
    const rows = this.database
      .prepare(
        `SELECT relationship_id AS relationshipId, relationship_type_key AS relationshipTypeKey
         FROM story_knowledge_relationships relationship
         JOIN story_knowledge_canon_revisions created
           ON created.revision_id = relationship.created_revision_id
         WHERE created.branch_id = ? AND created.sequence <= ?
         ORDER BY relationship_id`,
      )
      .all(branchId, sequence) as readonly RelationshipSnapshotRow[];
    return rows.map((row) => {
      const node = nodeById.get(row.relationshipId);
      if (node === undefined) {
        throw new StoryKnowledgeError('INTERNAL_ERROR', 'Relationship node projection is missing.');
      }
      const participants = this.database
        .prepare(
          `SELECT node_id AS nodeId, ordinal, role_key AS roleKey
           FROM story_knowledge_relationship_participants
           WHERE relationship_node_revision_id = ? ORDER BY ordinal`,
        )
        .all(node.nodeRevisionId) as readonly ParticipantRow[];
      return {
        createdRevisionId: node.createdRevisionId,
        description: node.description,
        displayName: node.displayName,
        participants,
        relationshipId: row.relationshipId,
        relationshipNodeRevisionId: node.nodeRevisionId,
        relationshipTypeKey: row.relationshipTypeKey,
        version: node.version,
      };
    });
  }

  #readEvents(branchId: string, sequence: number, worldOrdinal: number): readonly unknown[] {
    // Events are causal history up to the cursor. Their end ordinal describes duration;
    // unlike a Temporal Fact termination, it does not remove a completed Event from history.
    const rows = this.database
      .prepare(
        `SELECT e.event_id AS eventId, e.created_revision_id AS createdRevisionId,
           er.event_revision_id AS eventRevisionId, er.version,
           er.event_type_key AS eventTypeKey, er.title, er.summary,
           er.location_node_id AS locationNodeId,
           er.world_start_ordinal AS worldStartOrdinal,
           er.world_end_ordinal AS worldEndOrdinal,
           er.discourse_start_ordinal AS discourseStartOrdinal,
           er.discourse_end_ordinal AS discourseEndOrdinal
         FROM story_knowledge_events e
         JOIN story_knowledge_canon_revisions created ON created.revision_id = e.created_revision_id
         JOIN story_knowledge_event_revisions er ON er.event_id = e.event_id
         JOIN story_knowledge_canon_revisions revised ON revised.revision_id = er.revision_id
         WHERE e.project_id = ? AND created.branch_id = ? AND created.sequence <= ?
           AND er.world_start_ordinal <= ?
           AND (
             NOT EXISTS (
               SELECT 1 FROM narrative_storyline_event_members any_storyline
               WHERE any_storyline.event_id = e.event_id
             )
             OR EXISTS (
               SELECT 1
               FROM narrative_storyline_design_bindings storyline_binding
               JOIN narrative_projects storyline_project
                 ON storyline_project.narrative_project_id = storyline_binding.narrative_project_id
               JOIN narrative_storyline_event_members current_storyline
                 ON current_storyline.storyline_design_version_id =
                   storyline_binding.current_storyline_design_version_id
               WHERE storyline_project.project_id = e.project_id
                 AND current_storyline.event_id = e.event_id
             )
           )
           AND revised.branch_id = ? AND revised.sequence = (
             SELECT MAX(candidate.sequence)
             FROM story_knowledge_event_revisions candidate_revision
             JOIN story_knowledge_canon_revisions candidate
               ON candidate.revision_id = candidate_revision.revision_id
             WHERE candidate_revision.event_id = e.event_id
               AND candidate.branch_id = ? AND candidate.sequence <= ?
           )
         ORDER BY er.world_start_ordinal, e.event_id`,
      )
      .all(
        this.projectId,
        branchId,
        sequence,
        worldOrdinal,
        branchId,
        branchId,
        sequence,
      ) as readonly EventSnapshotRow[];
    return rows.map((row) => {
      const participants = this.database
        .prepare(
          `SELECT node_id AS nodeId, ordinal, role_key AS roleKey
           FROM story_knowledge_event_participants
           WHERE event_revision_id = ? ORDER BY ordinal`,
        )
        .all(row.eventRevisionId) as readonly ParticipantRow[];
      const causes = this.database
        .prepare(
          `SELECT predecessor_event_id AS predecessorEventId
           FROM story_knowledge_event_causes WHERE event_revision_id = ?
           ORDER BY predecessor_event_id`,
        )
        .all(row.eventRevisionId) as readonly { readonly predecessorEventId: string }[];
      const evidence = this.#readEventEvidence(row.eventRevisionId);
      return {
        causalPredecessorIds: causes.map((cause) => cause.predecessorEventId),
        createdRevisionId: row.createdRevisionId,
        discourseRange:
          row.discourseStartOrdinal === null
            ? null
            : { endOrdinal: row.discourseEndOrdinal, startOrdinal: row.discourseStartOrdinal },
        eventId: row.eventId,
        eventRevisionId: row.eventRevisionId,
        eventTypeKey: row.eventTypeKey,
        evidence,
        evidenceIds: evidence.map((item) => item.evidenceId),
        locationNodeId: row.locationNodeId,
        participants,
        summary: row.summary,
        title: row.title,
        version: row.version,
        worldRange: { endOrdinal: row.worldEndOrdinal, startOrdinal: row.worldStartOrdinal },
      };
    });
  }

  #readFacts(branchId: string, sequence: number, worldOrdinal: number): readonly unknown[] {
    const rows = this.#readVisibleFacts({ branchId, sequence }).filter((row) => {
      const visibleTermination =
        row.terminationSequence !== null && row.terminationSequence <= sequence
          ? row.terminationEndOrdinal
          : null;
      const end = earliestEnd(row.worldEndOrdinal, visibleTermination);
      return row.worldStartOrdinal <= worldOrdinal && (end === null || worldOrdinal < end);
    }) as readonly FactSnapshotRow[];
    return rows.map((row) => {
      const evidence = this.#readFactEvidence(row.factId);
      const visibleTermination =
        row.terminationSequence !== null && row.terminationSequence <= sequence
          ? row.terminationEndOrdinal
          : null;
      return {
        assertedRevisionId: row.assertedRevisionId,
        assertionKind: row.assertionKind,
        confidence: row.confidence,
        discourseRange:
          row.discourseStartOrdinal === null
            ? null
            : { endOrdinal: row.discourseEndOrdinal, startOrdinal: row.discourseStartOrdinal },
        effectiveEndOrdinal: earliestEnd(row.worldEndOrdinal, visibleTermination),
        evidence,
        evidenceIds: evidence.map((item) => item.evidenceId),
        factId: row.factId,
        predicateKey: row.predicateKey,
        reviewStatus: row.reviewStatus,
        subjectNodeId: row.subjectNodeId,
        value: mapFactValue(row),
        worldRange: { endOrdinal: row.worldEndOrdinal, startOrdinal: row.worldStartOrdinal },
      };
    });
  }

  #readVisibleFacts(head: Pick<HeadRow, 'branchId' | 'sequence'>): readonly FactSnapshotRow[] {
    return this.database
      .prepare(
        `SELECT f.fact_id AS factId, f.subject_node_id AS subjectNodeId,
           f.predicate_key AS predicateKey, f.world_start_ordinal AS worldStartOrdinal,
           f.world_end_ordinal AS worldEndOrdinal, f.asserted_revision_id AS assertedRevisionId,
           f.assertion_kind AS assertionKind, f.review_status AS reviewStatus,
           f.confidence, f.value_kind AS valueKind, f.boolean_value AS booleanValue,
           f.decimal_value AS decimalValue, f.integer_value AS integerValue,
           f.string_value AS stringValue, f.object_node_id AS objectNodeId,
           f.discourse_start_ordinal AS discourseStartOrdinal,
           f.discourse_end_ordinal AS discourseEndOrdinal,
           termination.end_world_ordinal AS terminationEndOrdinal,
           terminated.sequence AS terminationSequence
         FROM story_knowledge_facts f
         JOIN story_knowledge_canon_revisions asserted
           ON asserted.revision_id = f.asserted_revision_id
         LEFT JOIN story_knowledge_fact_terminations termination
           ON termination.fact_id = f.fact_id
         LEFT JOIN story_knowledge_canon_revisions terminated
           ON terminated.revision_id = termination.created_revision_id
         WHERE f.project_id = ? AND asserted.branch_id = ? AND asserted.sequence <= ?
           AND f.review_status = 'accepted'
         ORDER BY f.world_start_ordinal, f.fact_id`,
      )
      .all(this.projectId, head.branchId, head.sequence) as readonly FactSnapshotRow[];
  }

  #readEventEvidence(eventRevisionId: string): readonly StoryKnowledgeEvidence[] {
    const rows = this.database
      .prepare(
        `SELECT e.evidence_id AS evidenceId, e.kind, e.note,
           e.artifact_revision_id AS artifactRevisionId, e.content_hash AS contentHash,
           e.locator_label AS locatorLabel, e.created_revision_id AS createdRevisionId
         FROM story_knowledge_event_revision_evidence link
         JOIN story_knowledge_evidence e ON e.evidence_id = link.evidence_id
         WHERE link.event_revision_id = ? ORDER BY e.evidence_id`,
      )
      .all(eventRevisionId) as readonly EvidenceRow[];
    return rows.map(mapEvidence);
  }

  #readFactEvidence(factId: string): readonly StoryKnowledgeEvidence[] {
    const rows = this.database
      .prepare(
        `SELECT e.evidence_id AS evidenceId, e.kind, e.note,
           e.artifact_revision_id AS artifactRevisionId, e.content_hash AS contentHash,
           e.locator_label AS locatorLabel, e.created_revision_id AS createdRevisionId
         FROM story_knowledge_fact_evidence link
         JOIN story_knowledge_evidence e ON e.evidence_id = link.evidence_id
         WHERE link.fact_id = ? ORDER BY e.evidence_id`,
      )
      .all(factId) as readonly EvidenceRow[];
    return rows.map(mapEvidence);
  }

  #readFactInput(factId: string, head: HeadRow): StoryKnowledgeFactInput | undefined {
    const row = this.#readVisibleFacts(head).find((fact) => fact.factId === factId) as
      FactSnapshotRow | undefined;
    if (row === undefined) return undefined;
    const evidence = this.#readFactEvidence(row.factId);
    return {
      assertionKind: row.assertionKind,
      confidence: row.confidence,
      discourseRange:
        row.discourseStartOrdinal === null
          ? null
          : { endOrdinal: row.discourseEndOrdinal, startOrdinal: row.discourseStartOrdinal },
      evidenceIds: evidence.map((item) => item.evidenceId),
      factId: row.factId,
      predicateKey: row.predicateKey,
      reviewStatus: row.reviewStatus,
      subjectNodeId: row.subjectNodeId,
      value: mapFactValue(row),
      worldRange: { endOrdinal: row.worldEndOrdinal, startOrdinal: row.worldStartOrdinal },
    };
  }

  #readCommitResult(receipt: ChangeSetReceiptRow): StoryKnowledgeCommitResult {
    return storyKnowledgeCommitResultSchema.parse({
      changeSetId: receipt.changeSetId,
      changed: storyKnowledgeChangeSummarySchema.parse(JSON.parse(receipt.changeSummaryJson)),
      revision: this.#mapRevision(this.#readRevision(receipt.resultRevisionId)),
    });
  }

  #findReceipt(idempotencyKey: string): ChangeSetReceiptRow | undefined {
    return this.database
      .prepare(
        `SELECT change_set_id AS changeSetId, result_revision_id AS resultRevisionId,
           intent_fingerprint AS intentFingerprint, change_summary_json AS changeSummaryJson
         FROM story_knowledge_change_sets WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(this.projectId, idempotencyKey) as ChangeSetReceiptRow | undefined;
  }

  #readDefaultHead(): HeadRow | undefined {
    return this.database
      .prepare(
        `${HEAD_SELECTION}
         WHERE head.project_id = ? AND head.is_default = 1`,
      )
      .get(this.projectId) as HeadRow | undefined;
  }

  #requireHead(branchId: string): HeadRow {
    const row = this.database
      .prepare(
        `${HEAD_SELECTION}
         WHERE head.project_id = ? AND head.branch_id = ?`,
      )
      .get(this.projectId, branchId) as HeadRow | undefined;
    if (row === undefined) {
      throw new StoryKnowledgeError('NOT_FOUND', 'Story Knowledge branch was not found.');
    }
    return row;
  }

  #readRevision(revisionId: string): RevisionRow {
    const row = this.database
      .prepare(
        `SELECT revision_id AS revisionId, project_id AS projectId, branch_id AS branchId,
           parent_revision_id AS parentRevisionId, sequence, status,
           ontology_package_id AS ontologyPackageId, created_at AS createdAt
         FROM story_knowledge_canon_revisions WHERE revision_id = ? AND project_id = ?`,
      )
      .get(revisionId, this.projectId) as RevisionRow | undefined;
    if (row === undefined) {
      throw new StoryKnowledgeError('NOT_FOUND', 'Canon Revision was not found.');
    }
    return row;
  }

  #mapHead(row: HeadRow): StoryKnowledgeProjectHead {
    return storyKnowledgeProjectHeadSchema.parse({
      branchId: row.branchId,
      currentRevision: this.#mapRevision(row),
    });
  }

  #mapRevision(row: RevisionRow): StoryKnowledgeCanonRevision {
    if (row.ontologyPackageId !== CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID) {
      throw new StoryKnowledgeError('INTERNAL_ERROR', 'Unsupported Story Knowledge ontology.');
    }
    return {
      branchId: row.branchId,
      createdAt: row.createdAt,
      ontologyPackageId: row.ontologyPackageId,
      parentRevisionId: row.parentRevisionId,
      projectId: row.projectId,
      revisionId: row.revisionId,
      sequence: row.sequence,
      status: row.status,
    };
  }

  #validateNodeIdentity(nodeId: string, nodeTypeKey: string, head: HeadRow): void {
    const row = this.database
      .prepare(
        `SELECT node.project_id AS projectId, node.node_type_key AS nodeTypeKey,
           created.branch_id AS branchId, created.sequence
         FROM story_knowledge_nodes node
         JOIN story_knowledge_canon_revisions created
           ON created.revision_id = node.created_revision_id
         WHERE node.node_id = ?`,
      )
      .get(nodeId) as
      | {
          readonly branchId: string;
          readonly nodeTypeKey: string;
          readonly projectId: string;
          readonly sequence: number;
        }
      | undefined;
    if (row === undefined) return;
    if (
      row.projectId !== this.projectId ||
      row.branchId !== head.branchId ||
      row.sequence > head.sequence
    ) {
      throw new StoryKnowledgeError(
        'CONFLICT',
        'Knowledge Node is not visible from the base Canon Revision.',
      );
    }
    if (row.nodeTypeKey !== nodeTypeKey) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'Knowledge Node type cannot be changed.');
    }
  }

  #validateRelationshipIdentity(
    relationship: StoryKnowledgeChangeSetInput['relationships'][number],
    head: HeadRow,
  ): void {
    const row = this.database
      .prepare(
        `SELECT relationship.relationship_type_key AS relationshipTypeKey,
           created.branch_id AS branchId, created.sequence
         FROM story_knowledge_relationships relationship
         JOIN story_knowledge_canon_revisions created
           ON created.revision_id = relationship.created_revision_id
         WHERE relationship.relationship_id = ?`,
      )
      .get(relationship.relationshipId) as
      | {
          readonly branchId: string;
          readonly relationshipTypeKey: string;
          readonly sequence: number;
        }
      | undefined;
    if (row === undefined) {
      const occupied = this.database
        .prepare('SELECT 1 AS present FROM story_knowledge_nodes WHERE node_id = ?')
        .get(relationship.relationshipId);
      if (occupied !== undefined) {
        throw new StoryKnowledgeError(
          'CONFLICT',
          'Knowledge Node ID is already used by a non-Relationship node.',
        );
      }
      return;
    }
    if (row.branchId !== head.branchId || row.sequence > head.sequence) {
      throw new StoryKnowledgeError(
        'CONFLICT',
        'Relationship is not visible from the base Canon Revision.',
      );
    }
    if (row.relationshipTypeKey !== relationship.relationshipTypeKey) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'Relationship type cannot be changed.');
    }
  }

  #validateEventIdentity(eventId: string, head: HeadRow): void {
    const row = this.database
      .prepare(
        `SELECT event.project_id AS projectId, created.branch_id AS branchId, created.sequence
         FROM story_knowledge_events event
         JOIN story_knowledge_canon_revisions created
           ON created.revision_id = event.created_revision_id
         WHERE event.event_id = ?`,
      )
      .get(eventId) as
      | { readonly branchId: string; readonly projectId: string; readonly sequence: number }
      | undefined;
    if (row === undefined) return;
    if (
      row.projectId !== this.projectId ||
      row.branchId !== head.branchId ||
      row.sequence > head.sequence
    ) {
      throw new StoryKnowledgeError(
        'CONFLICT',
        'Story Event is not visible from the base Canon Revision.',
      );
    }
  }

  #readCausalGraph(head: HeadRow): Map<string, readonly string[]> {
    const rows = this.database
      .prepare(
        `SELECT event.event_id AS eventId, cause.predecessor_event_id AS predecessorEventId
         FROM story_knowledge_events event
         JOIN story_knowledge_canon_revisions created
           ON created.revision_id = event.created_revision_id
         JOIN story_knowledge_event_revisions event_revision
           ON event_revision.event_id = event.event_id
         JOIN story_knowledge_canon_revisions revised
           ON revised.revision_id = event_revision.revision_id
         LEFT JOIN story_knowledge_event_causes cause
           ON cause.event_revision_id = event_revision.event_revision_id
         WHERE event.project_id = ? AND created.branch_id = ? AND created.sequence <= ?
           AND revised.branch_id = ? AND revised.sequence = (
             SELECT MAX(candidate.sequence)
             FROM story_knowledge_event_revisions candidate_revision
             JOIN story_knowledge_canon_revisions candidate
               ON candidate.revision_id = candidate_revision.revision_id
             WHERE candidate_revision.event_id = event.event_id
               AND candidate.branch_id = ? AND candidate.sequence <= ?
           )
         ORDER BY event.event_id, cause.predecessor_event_id`,
      )
      .all(
        this.projectId,
        head.branchId,
        head.sequence,
        head.branchId,
        head.branchId,
        head.sequence,
      ) as readonly {
      readonly eventId: string;
      readonly predecessorEventId: string | null;
    }[];
    const graph = new Map<string, string[]>();
    for (const row of rows) {
      const eventPredecessors = graph.get(row.eventId) ?? [];
      if (row.predecessorEventId !== null) eventPredecessors.push(row.predecessorEventId);
      graph.set(row.eventId, eventPredecessors);
    }
    return graph;
  }

  #eventHasRelationshipEffect(eventId: string, head: HeadRow): boolean {
    return (
      this.database
        .prepare(
          `SELECT 1 AS present
           FROM story_knowledge_event_effects effect
           JOIN story_knowledge_facts fact ON fact.fact_id = effect.fact_id
           JOIN story_knowledge_nodes subject ON subject.node_id = fact.subject_node_id
           JOIN story_knowledge_canon_revisions created
             ON created.revision_id = effect.created_revision_id
           WHERE effect.event_id = ? AND subject.node_type_key = ?
             AND created.branch_id = ? AND created.sequence <= ?
           LIMIT 1`,
        )
        .get(eventId, RELATIONSHIP_NODE_TYPE_KEY, head.branchId, head.sequence) !== undefined
    );
  }

  #resolveNodeType(nodeId: string, newNodeTypes: ReadonlyMap<string, string>): string {
    const created = newNodeTypes.get(nodeId);
    if (created !== undefined) return created;
    const row = this.database
      .prepare(
        `SELECT node_type_key AS nodeTypeKey FROM story_knowledge_nodes
         WHERE project_id = ? AND node_id = ?`,
      )
      .get(this.projectId, nodeId) as { readonly nodeTypeKey: string } | undefined;
    if (row === undefined) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', 'Knowledge Node reference was not found.');
    }
    return row.nodeTypeKey;
  }

  #eventExists(eventId: string, head: HeadRow): boolean {
    return (
      this.database
        .prepare(
          `SELECT 1 AS present FROM story_knowledge_events event
           JOIN story_knowledge_canon_revisions revision
             ON revision.revision_id = event.created_revision_id
           WHERE event.project_id = ? AND event.event_id = ?
             AND revision.branch_id = ? AND revision.sequence <= ?`,
        )
        .get(this.projectId, eventId, head.branchId, head.sequence) !== undefined
    );
  }

  #factHasTermination(factId: string): boolean {
    return (
      this.database
        .prepare('SELECT 1 AS present FROM story_knowledge_fact_terminations WHERE fact_id = ?')
        .get(factId) !== undefined
    );
  }

  #assertOntologyDefinitionExists(
    table: string,
    keyColumn: string,
    key: string,
    ontologyPackageId: string,
    label: string,
  ): void {
    const allowed = new Set([
      'story_knowledge_ontology_event_types:event_type_key',
      'story_knowledge_ontology_node_types:node_type_key',
    ]);
    if (!allowed.has(`${table}:${keyColumn}`)) {
      throw new StoryKnowledgeError('INTERNAL_ERROR', 'Unsafe ontology lookup.');
    }
    const row = this.database
      .prepare(
        `SELECT 1 AS present FROM ${table}
         WHERE ontology_package_id = ? AND ${keyColumn} = ?`,
      )
      .get(ontologyPackageId, key);
    if (row === undefined) {
      throw new StoryKnowledgeError('VALIDATION_ERROR', `${label} is not defined.`);
    }
  }

  #assertIdsAbsent(table: string, column: string, ids: readonly string[]): void {
    const allowed = new Set([
      'story_knowledge_event_effects:effect_id',
      'story_knowledge_event_revisions:event_revision_id',
      'story_knowledge_events:event_id',
      'story_knowledge_evidence:evidence_id',
      'story_knowledge_fact_terminations:termination_id',
      'story_knowledge_facts:fact_id',
      'story_knowledge_node_revisions:node_revision_id',
      'story_knowledge_nodes:node_id',
      'story_knowledge_relationships:relationship_id',
    ]);
    if (!allowed.has(`${table}:${column}`)) {
      throw new StoryKnowledgeError('INTERNAL_ERROR', 'Unsafe identity lookup.');
    }
    const uniqueIds = new Set<string>();
    const find = this.database.prepare(`SELECT 1 AS present FROM ${table} WHERE ${column} = ?`);
    for (const id of ids) {
      if (uniqueIds.has(id) || find.get(id) !== undefined) {
        throw new StoryKnowledgeError('CONFLICT', `Stable ID ${id} is already in use.`);
      }
      uniqueIds.add(id);
    }
  }

  #assertUniqueInputIds(ids: readonly string[], label: string): void {
    if (new Set(ids).size !== ids.length) {
      throw new StoryKnowledgeError(
        'VALIDATION_ERROR',
        `${label} can be changed only once per ChangeSet.`,
      );
    }
  }

  #nextVersion(table: string, identityColumn: string, identityId: string): number {
    const allowed = new Set([
      'story_knowledge_event_revisions:event_id',
      'story_knowledge_node_revisions:node_id',
    ]);
    if (!allowed.has(`${table}:${identityColumn}`)) {
      throw new StoryKnowledgeError('INTERNAL_ERROR', 'Unsafe version lookup.');
    }
    const row = this.database
      .prepare(`SELECT MAX(version) AS maximum FROM ${table} WHERE ${identityColumn} = ?`)
      .get(identityId) as { readonly maximum: number | null };
    return (row.maximum ?? 0) + 1;
  }

  #mapError(error: unknown, fallback: string): Error {
    if (error instanceof StoryKnowledgeError) return error;
    return new StoryKnowledgeError('INTERNAL_ERROR', fallback, { cause: error });
  }
}

const HEAD_SELECTION = `
  SELECT head.current_revision_id AS currentRevisionId,
    revision.revision_id AS revisionId, revision.project_id AS projectId,
    revision.branch_id AS branchId, revision.parent_revision_id AS parentRevisionId,
    revision.sequence, revision.status, revision.ontology_package_id AS ontologyPackageId,
    revision.created_at AS createdAt
  FROM story_knowledge_project_heads head
  JOIN story_knowledge_canon_revisions revision
    ON revision.revision_id = head.current_revision_id`;

function changeSummary(input: StoryKnowledgeChangeSetInput): StoryKnowledgeChangeSummary {
  return storyKnowledgeChangeSummarySchema.parse({
    effectIds: input.effects.map((effect) => effect.effectId),
    eventIds: input.events.map((event) => event.eventId),
    evidenceIds: input.evidence.map((evidence) => evidence.evidenceId),
    factIds: input.facts.map((fact) => fact.factId),
    nodeIds: input.nodes.map((node) => node.nodeId),
    relationshipIds: input.relationships.map((relationship) => relationship.relationshipId),
  });
}

function withoutIdempotencyKey(input: StoryKnowledgeChangeSetInput): object {
  const intent: Record<string, unknown> = { ...input };
  delete intent.idempotencyKey;
  return intent;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, sortJson(entry)]),
  );
}

function factValueColumns(value: StoryKnowledgeFactValue): {
  readonly booleanValue: number | null;
  readonly decimalValue: number | null;
  readonly integerValue: number | null;
  readonly objectNodeId: string | null;
  readonly stringValue: string | null;
} {
  return {
    booleanValue: value.kind === 'boolean' ? Number(value.value) : null,
    decimalValue: value.kind === 'decimal' ? value.value : null,
    integerValue: value.kind === 'integer' ? value.value : null,
    objectNodeId: value.kind === 'node_ref' ? value.nodeId : null,
    stringValue: value.kind === 'string' ? value.value : null,
  };
}

function mapFactValue(row: FactSnapshotRow): StoryKnowledgeFactValue {
  if (row.valueKind === 'boolean' && row.booleanValue !== null) {
    return { kind: 'boolean', value: row.booleanValue === 1 };
  }
  if (row.valueKind === 'decimal' && row.decimalValue !== null) {
    return { kind: 'decimal', value: row.decimalValue };
  }
  if (row.valueKind === 'integer' && row.integerValue !== null) {
    return { kind: 'integer', value: row.integerValue };
  }
  if (row.valueKind === 'node_ref' && row.objectNodeId !== null) {
    return { kind: 'node_ref', nodeId: row.objectNodeId };
  }
  if (row.valueKind === 'string' && row.stringValue !== null) {
    return { kind: 'string', value: row.stringValue };
  }
  throw new StoryKnowledgeError('INTERNAL_ERROR', 'Temporal Fact value is corrupt.');
}

function mapEvidence(row: EvidenceRow): StoryKnowledgeEvidence {
  if (row.kind === 'author_decision' && row.note !== null) {
    return {
      createdRevisionId: row.createdRevisionId,
      evidenceId: row.evidenceId,
      kind: 'author_decision',
      note: row.note,
    };
  }
  if (
    row.kind === 'source_artifact' &&
    row.artifactRevisionId !== null &&
    row.contentHash !== null &&
    row.locatorLabel !== null
  ) {
    return {
      artifactRevisionId: row.artifactRevisionId,
      contentHash: row.contentHash,
      createdRevisionId: row.createdRevisionId,
      evidenceId: row.evidenceId,
      kind: 'source_artifact',
      locatorLabel: row.locatorLabel,
    };
  }
  throw new StoryKnowledgeError('INTERNAL_ERROR', 'Evidence record is corrupt.');
}

function effectiveInputEnd(
  fact: StoryKnowledgeFactInput,
  terminations: ReadonlyMap<string, number>,
): number | null {
  return earliestEnd(fact.worldRange.endOrdinal, terminations.get(fact.factId) ?? null);
}

function earliestEnd(...values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length === 0 ? null : Math.min(...present);
}

function rangesOverlap(
  leftStart: number,
  leftEnd: number | null,
  rightStart: number,
  rightEnd: number | null,
): boolean {
  return (
    leftStart < (rightEnd ?? Number.POSITIVE_INFINITY) &&
    rightStart < (leftEnd ?? Number.POSITIVE_INFINITY)
  );
}
