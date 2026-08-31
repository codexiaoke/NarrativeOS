import { createHash, randomUUID } from 'node:crypto';

import {
  CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
  createStoryKnowledgeCommitChangeSetRequest,
  createStoryKnowledgeGetSnapshotRequest,
  createStoryKnowledgeInitializeRequest,
  storyKnowledgeCommitChangeSetResponseSchema,
  storyKnowledgeGetSnapshotResponseSchema,
  storyKnowledgeInitializeResponseSchema,
  storyKnowledgeOntologyTermKeySchema,
  storyKnowledgeTimeRangeSchema,
  type StoryKnowledgeChangeSetInput,
  type StoryKnowledgeFactInput,
  type StoryKnowledgeNodeInput,
  type StoryKnowledgeRelationshipInput,
  type StoryKnowledgeSnapshot,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const LATEST_WORLD_ORDINAL = 2_147_483_647;
const patchRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);
const stableOrLocalRefSchema = z.union([z.uuid(), patchRefSchema]);

const knowledgeNodePatchSchema = z
  .object({
    description: z.string().trim().max(2_000).optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    nodeId: z.uuid().optional(),
    nodeTypeKey: storyKnowledgeOntologyTermKeySchema.optional(),
    ref: patchRefSchema,
  })
  .strict();

const knowledgeParticipantPatchSchema = z
  .object({
    nodeRef: stableOrLocalRefSchema,
    roleKey: storyKnowledgeOntologyTermKeySchema,
  })
  .strict();

const knowledgeRelationshipPatchSchema = z
  .object({
    description: z.string().trim().max(2_000).optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    participants: z.array(knowledgeParticipantPatchSchema).min(2).max(20).optional(),
    ref: patchRefSchema,
    relationshipId: z.uuid().optional(),
    relationshipTypeKey: storyKnowledgeOntologyTermKeySchema.optional(),
  })
  .strict();

const knowledgeEventPatchSchema = z
  .object({
    causalPredecessorRefs: z.array(stableOrLocalRefSchema).max(100).optional(),
    discourseRange: storyKnowledgeTimeRangeSchema.nullable().optional(),
    eventId: z.uuid().optional(),
    eventTypeKey: storyKnowledgeOntologyTermKeySchema.optional(),
    locationRef: stableOrLocalRefSchema.nullable().optional(),
    participants: z.array(knowledgeParticipantPatchSchema).min(1).max(1_000).optional(),
    ref: patchRefSchema,
    summary: z.string().trim().max(2_000).optional(),
    title: z.string().trim().min(1).max(160).optional(),
    worldRange: storyKnowledgeTimeRangeSchema.optional(),
  })
  .strict();

const knowledgeFactValuePatchSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('boolean'), value: z.boolean() }).strict(),
  z.object({ kind: z.literal('decimal'), value: z.number().finite() }).strict(),
  z.object({ kind: z.literal('integer'), value: z.number().int() }).strict(),
  z.object({ kind: z.literal('node_ref'), nodeRef: stableOrLocalRefSchema }).strict(),
  z.object({ kind: z.literal('string'), value: z.string().trim().min(1).max(2_000) }).strict(),
]);

const knowledgeFactPatchSchema = z
  .object({
    assertionKind: z
      .enum(['adaptation_decision', 'author_decision', 'event_effect', 'rule_derived'])
      .default('author_decision'),
    causedByEventRef: stableOrLocalRefSchema.optional(),
    confidence: z.number().min(0).max(1).default(1),
    discourseRange: storyKnowledgeTimeRangeSchema.nullable().default(null),
    predicateKey: storyKnowledgeOntologyTermKeySchema,
    ref: patchRefSchema,
    reviewStatus: z.enum(['accepted', 'proposed', 'rejected']).default('accepted'),
    subjectRef: stableOrLocalRefSchema,
    value: knowledgeFactValuePatchSchema,
    worldRange: storyKnowledgeTimeRangeSchema,
  })
  .strict();

const knowledgeEndFactPatchSchema = z
  .object({
    endWorldOrdinal: z.number().int().min(0).max(LATEST_WORLD_ORDINAL),
    eventRef: stableOrLocalRefSchema,
    factId: z.uuid(),
  })
  .strict();

export const storyKnowledgeGetArgumentsSchema = z
  .object({
    worldOrdinal: z.number().int().min(0).max(LATEST_WORLD_ORDINAL).default(LATEST_WORLD_ORDINAL),
  })
  .strict();

export const storyKnowledgePatchArgumentsSchema = z
  .object({
    baseRevisionId: z.uuid(),
    endFacts: z.array(knowledgeEndFactPatchSchema).max(500).default([]),
    events: z.array(knowledgeEventPatchSchema).max(200).default([]),
    evidenceNote: z.string().trim().min(1).max(1_000).optional(),
    facts: z.array(knowledgeFactPatchSchema).max(500).default([]),
    intent: z.string().trim().min(1).max(4_000),
    nodes: z.array(knowledgeNodePatchSchema).max(100).default([]),
    patchKey: patchRefSchema,
    reason: z.string().trim().min(1).max(1_000),
    relationships: z.array(knowledgeRelationshipPatchSchema).max(100).default([]),
  })
  .strict()
  .superRefine((patch, context) => {
    if (
      patch.nodes.length +
        patch.relationships.length +
        patch.events.length +
        patch.facts.length +
        patch.endFacts.length ===
      0
    ) {
      context.addIssue({ code: 'custom', message: 'An AI knowledge patch cannot be empty.' });
    }
  });

type StoryKnowledgePatch = z.infer<typeof storyKnowledgePatchArgumentsSchema>;
type StoryKnowledgeEventEffectInput = StoryKnowledgeChangeSetInput['effects'][number];
type StoryKnowledgeEventInput = StoryKnowledgeChangeSetInput['events'][number];

const ontologyGuide = {
  eventParticipantRoleExamples: [
    'nos.role.event.actor',
    'nos.role.event.affected',
    'nos.role.event.witness',
  ],
  eventTypeKeys: [
    'nos.event.action',
    'nos.event.death',
    'nos.event.deception',
    'nos.event.decision',
    'nos.event.discovery',
    'nos.event.injury',
    'nos.event.movement',
    'nos.event.relationship_change',
    'nos.event.revelation',
    'nos.event.rule_effect',
    'nos.event.transfer',
  ],
  nodeTypeKeys: [
    'nos.core.character',
    'nos.core.location',
    'nos.core.organization',
    'nos.core.prop',
    'nos.core.resource',
    'nos.core.world_rule',
    'nos.core.obligation',
  ],
  ontologyPackageId: CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
  predicates: [
    {
      key: 'nos.predicate.relationship.status',
      subjectType: 'nos.core.relationship',
      valueKind: 'string',
    },
    {
      key: 'nos.predicate.relationship.trust',
      subjectType: 'nos.core.relationship',
      valueKind: 'decimal',
    },
    {
      key: 'nos.predicate.relationship.intimacy',
      subjectType: 'nos.core.relationship',
      valueKind: 'decimal',
    },
    {
      key: 'nos.predicate.relationship.conflict',
      subjectType: 'nos.core.relationship',
      valueKind: 'decimal',
    },
    {
      key: 'nos.predicate.relationship.power_holder',
      objectTypes: ['nos.core.character', 'nos.core.organization'],
      subjectType: 'nos.core.relationship',
      valueKind: 'node_ref',
    },
    {
      key: 'nos.predicate.character.location',
      objectTypes: ['nos.core.location'],
      subjectType: 'nos.core.character',
      valueKind: 'node_ref',
    },
    {
      key: 'nos.predicate.character.injury_status',
      subjectType: 'nos.core.character',
      valueKind: 'string',
    },
    {
      key: 'nos.predicate.prop.holder',
      objectTypes: ['nos.core.character', 'nos.core.organization'],
      subjectType: 'nos.core.prop',
      valueKind: 'node_ref',
    },
    {
      key: 'nos.predicate.resource.quantity',
      subjectType: 'nos.core.resource',
      valueKind: 'decimal',
    },
    {
      key: 'nos.predicate.obligation.status',
      subjectType: 'nos.core.obligation',
      valueKind: 'string',
    },
  ],
  relationshipTypes: [
    {
      key: 'nos.relationship.kinship.parent_child',
      roles: [
        { key: 'nos.role.kinship.parent', maximum: 1, minimum: 1 },
        { key: 'nos.role.kinship.child', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.kinship.spouse',
      roles: [{ key: 'nos.role.kinship.spouse', maximum: 2, minimum: 2 }],
    },
    {
      key: 'nos.relationship.kinship.sibling',
      roles: [{ key: 'nos.role.kinship.sibling', maximum: 2, minimum: 2 }],
    },
    {
      key: 'nos.relationship.institution.reporting',
      roles: [
        { key: 'nos.role.institution.manager', maximum: 1, minimum: 1 },
        { key: 'nos.role.institution.report', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.institution.authorization',
      roles: [
        { key: 'nos.role.institution.grantor', maximum: 1, minimum: 1 },
        { key: 'nos.role.institution.grantee', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.institution.membership',
      roles: [
        { key: 'nos.role.institution.organization', maximum: 1, minimum: 1 },
        { key: 'nos.role.institution.member', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.social.alliance',
      roles: [{ key: 'nos.role.social.party', maximum: 2, minimum: 2 }],
    },
    {
      key: 'nos.relationship.social.opposition',
      roles: [{ key: 'nos.role.social.party', maximum: 2, minimum: 2 }],
    },
    {
      key: 'nos.relationship.care.protection',
      roles: [
        { key: 'nos.role.care.protector', maximum: 1, minimum: 1 },
        { key: 'nos.role.care.protected', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.dependency.material',
      roles: [
        { key: 'nos.role.dependency.provider', maximum: 1, minimum: 1 },
        { key: 'nos.role.dependency.dependent', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.debt.obligation',
      roles: [
        { key: 'nos.role.debt.creditor', maximum: 1, minimum: 1 },
        { key: 'nos.role.debt.debtor', maximum: 1, minimum: 1 },
      ],
    },
    {
      key: 'nos.relationship.trust.interpersonal',
      roles: [
        { key: 'nos.role.trust.trustor', maximum: 1, minimum: 1 },
        { key: 'nos.role.trust.trustee', maximum: 1, minimum: 1 },
      ],
    },
  ],
} as const;

/**
 * Presents the versioned Story Knowledge Kernel as an AI-oriented patch surface.
 * The model uses short local refs; this service owns stable IDs, revision IDs and CAS metadata.
 */
export class ProjectStoryKnowledgeToolService {
  readonly #kernel: KernelClient;
  readonly #projectId: string | null;

  public constructor(kernel: KernelClient, projectId: string | null) {
    this.#kernel = kernel;
    this.#projectId = projectId;
  }

  public async getSnapshot(arguments_: unknown) {
    const { worldOrdinal } = storyKnowledgeGetArgumentsSchema.parse(arguments_);
    const projectId = this.#requireProjectId();
    const head = await this.#initialize(projectId);
    const snapshot = await this.#readSnapshot({
      branchId: head.branchId,
      projectId,
      worldOrdinal,
    });
    return {
      baseRevisionId: snapshot.revision.revisionId,
      branchId: snapshot.revision.branchId,
      contractVersion: 1,
      ontology: ontologyGuide,
      snapshot,
    };
  }

  public async applyPatch(arguments_: unknown) {
    const patch = storyKnowledgePatchArgumentsSchema.parse(arguments_);
    const projectId = this.#requireProjectId();
    const head = await this.#initialize(projectId);
    const baseSnapshot = await this.#readSnapshot({
      branchId: head.branchId,
      projectId,
      revisionId: patch.baseRevisionId,
      worldOrdinal: LATEST_WORLD_ORDINAL,
    });
    const built = buildChangeSet(projectId, head.branchId, patch, baseSnapshot);
    const response = storyKnowledgeCommitChangeSetResponseSchema.parse(
      await this.#kernel.request(
        createStoryKnowledgeCommitChangeSetRequest(randomUUID(), built.changeSet),
      ),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return {
      changed: response.result.changed,
      contractVersion: 1,
      message: 'AI 修改已作为一个原子 Canon Revision 写入，可继续用自然语言调整。',
      refs: built.refs,
      revision: response.result.revision,
    };
  }

  async #initialize(projectId: string) {
    const response = storyKnowledgeInitializeResponseSchema.parse(
      await this.#kernel.request(createStoryKnowledgeInitializeRequest(randomUUID(), projectId)),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  async #readSnapshot(input: {
    readonly branchId: string;
    readonly projectId: string;
    readonly revisionId?: string | undefined;
    readonly worldOrdinal: number;
  }) {
    const response = storyKnowledgeGetSnapshotResponseSchema.parse(
      await this.#kernel.request(createStoryKnowledgeGetSnapshotRequest(randomUUID(), input)),
    );
    if (!response.ok) throw kernelFailure(response.error);
    return response.result;
  }

  #requireProjectId(): string {
    if (this.#projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.#projectId;
  }
}

function buildChangeSet(
  projectId: string,
  branchId: string,
  patch: StoryKnowledgePatch,
  snapshot: StoryKnowledgeSnapshot,
): {
  readonly changeSet: StoryKnowledgeChangeSetInput;
  readonly refs: readonly {
    readonly kind: string;
    readonly ref: string;
    readonly stableId: string;
  }[];
} {
  const nodeById = new Map(snapshot.nodes.map((node) => [node.nodeId, node]));
  const relationshipById = new Map(
    snapshot.relationships.map((relationship) => [relationship.relationshipId, relationship]),
  );
  const eventById = new Map(snapshot.events.map((event) => [event.eventId, event]));
  const factById = new Map(snapshot.facts.map((fact) => [fact.factId, fact]));
  const entityRefs = new Map<string, string>();
  const eventRefs = new Map<string, string>();
  const factRefs = new Map<string, string>();
  const claimedEntityIds = new Set<string>();
  const claimedEventIds = new Set<string>();
  const refs: { kind: string; ref: string; stableId: string }[] = [];

  for (const node of patch.nodes) {
    assertAvailableRef(entityRefs, node.ref, 'Knowledge Node');
    const nodeId = node.nodeId ?? patchUuid(projectId, patch.patchKey, `node:${node.ref}`);
    assertAvailableStableId(claimedEntityIds, nodeId, 'Knowledge Node');
    entityRefs.set(node.ref, nodeId);
    refs.push({ kind: 'node', ref: node.ref, stableId: nodeId });
  }
  for (const relationship of patch.relationships) {
    assertAvailableRef(entityRefs, relationship.ref, 'Knowledge Node');
    const relationshipId =
      relationship.relationshipId ??
      patchUuid(projectId, patch.patchKey, `relationship:${relationship.ref}`);
    assertAvailableStableId(claimedEntityIds, relationshipId, 'Knowledge Node');
    entityRefs.set(relationship.ref, relationshipId);
    refs.push({ kind: 'relationship', ref: relationship.ref, stableId: relationshipId });
  }
  for (const event of patch.events) {
    assertAvailableRef(eventRefs, event.ref, 'Story Event');
    const eventId = event.eventId ?? patchUuid(projectId, patch.patchKey, `event:${event.ref}`);
    assertAvailableStableId(claimedEventIds, eventId, 'Story Event');
    eventRefs.set(event.ref, eventId);
    refs.push({ kind: 'event', ref: event.ref, stableId: eventId });
  }
  for (const fact of patch.facts) {
    assertAvailableRef(factRefs, fact.ref, 'Temporal Fact');
    const factId = patchUuid(projectId, patch.patchKey, `fact:${fact.ref}`);
    factRefs.set(fact.ref, factId);
    refs.push({ kind: 'fact', ref: fact.ref, stableId: factId });
  }

  const resolveEntityRef = (ref: string): string => {
    const local = entityRefs.get(ref);
    if (local !== undefined) return local;
    if (nodeById.has(ref) || relationshipById.has(ref)) return ref;
    throw patchError('KNOWLEDGE_NODE_NOT_FOUND', `知识节点引用“${ref}”不存在。`);
  };
  const resolveEventRef = (ref: string): string => {
    const local = eventRefs.get(ref);
    if (local !== undefined) return local;
    if (eventById.has(ref)) return ref;
    throw patchError('KNOWLEDGE_EVENT_NOT_FOUND', `故事事件引用“${ref}”不存在。`);
  };

  const nodes: StoryKnowledgeNodeInput[] = patch.nodes.map((node) => {
    const nodeId = entityRefs.get(node.ref);
    if (nodeId === undefined) throw patchError('KNOWLEDGE_PATCH_INVALID', '节点引用解析失败。');
    const current = node.nodeId === undefined ? undefined : nodeById.get(node.nodeId);
    if (node.nodeId !== undefined && current === undefined) {
      throw patchError('KNOWLEDGE_NODE_NOT_FOUND', `要修改的知识节点 ${node.nodeId} 不存在。`);
    }
    if (
      current !== undefined &&
      node.nodeTypeKey !== undefined &&
      node.nodeTypeKey !== current.nodeTypeKey
    ) {
      throw patchError('KNOWLEDGE_TYPE_IMMUTABLE', '稳定知识节点不能改变类型，请新建节点。');
    }
    return {
      description: node.description ?? current?.description ?? '',
      displayName:
        node.displayName ??
        current?.displayName ??
        requiredPatchField(`nodes.${node.ref}.displayName`),
      nodeId,
      nodeRevisionId: patchUuid(projectId, patch.patchKey, `node-revision:${node.ref}`),
      nodeTypeKey:
        node.nodeTypeKey ??
        current?.nodeTypeKey ??
        requiredPatchField(`nodes.${node.ref}.nodeTypeKey`),
    };
  });

  const relationships: StoryKnowledgeRelationshipInput[] = patch.relationships.map(
    (relationship) => {
      const relationshipId = entityRefs.get(relationship.ref);
      if (relationshipId === undefined) {
        throw patchError('KNOWLEDGE_PATCH_INVALID', '关系引用解析失败。');
      }
      const current =
        relationship.relationshipId === undefined
          ? undefined
          : relationshipById.get(relationship.relationshipId);
      if (relationship.relationshipId !== undefined && current === undefined) {
        throw patchError(
          'KNOWLEDGE_RELATIONSHIP_NOT_FOUND',
          `要修改的关系 ${relationship.relationshipId} 不存在。`,
        );
      }
      if (
        current !== undefined &&
        relationship.relationshipTypeKey !== undefined &&
        relationship.relationshipTypeKey !== current.relationshipTypeKey
      ) {
        throw patchError('KNOWLEDGE_TYPE_IMMUTABLE', '稳定人物关系不能改变类型，请新建关系。');
      }
      const participants =
        relationship.participants?.map((participant, ordinal) => ({
          nodeId: resolveEntityRef(participant.nodeRef),
          ordinal,
          roleKey: participant.roleKey,
        })) ?? current?.participants;
      return {
        description: relationship.description ?? current?.description ?? '',
        displayName:
          relationship.displayName ??
          current?.displayName ??
          requiredPatchField(`relationships.${relationship.ref}.displayName`),
        participants:
          participants ?? requiredPatchField(`relationships.${relationship.ref}.participants`),
        relationshipId,
        relationshipNodeRevisionId: patchUuid(
          projectId,
          patch.patchKey,
          `relationship-revision:${relationship.ref}`,
        ),
        relationshipTypeKey:
          relationship.relationshipTypeKey ??
          current?.relationshipTypeKey ??
          requiredPatchField(`relationships.${relationship.ref}.relationshipTypeKey`),
      };
    },
  );

  const needsEvidence = patch.events.length > 0 || patch.facts.length > 0;
  const evidenceId = patchUuid(projectId, patch.patchKey, 'evidence:author-decision');
  const events: StoryKnowledgeEventInput[] = patch.events.map((event) => {
    const eventId = eventRefs.get(event.ref);
    if (eventId === undefined) throw patchError('KNOWLEDGE_PATCH_INVALID', '事件引用解析失败。');
    const current = event.eventId === undefined ? undefined : eventById.get(event.eventId);
    if (event.eventId !== undefined && current === undefined) {
      throw patchError('KNOWLEDGE_EVENT_NOT_FOUND', `要修改的故事事件 ${event.eventId} 不存在。`);
    }
    const participants =
      event.participants?.map((participant, ordinal) => ({
        nodeId: resolveEntityRef(participant.nodeRef),
        ordinal,
        roleKey: participant.roleKey,
      })) ?? current?.participants;
    return {
      causalPredecessorIds:
        event.causalPredecessorRefs?.map(resolveEventRef) ?? current?.causalPredecessorIds ?? [],
      discourseRange:
        event.discourseRange === undefined
          ? (current?.discourseRange ?? null)
          : event.discourseRange,
      eventId,
      eventRevisionId: patchUuid(projectId, patch.patchKey, `event-revision:${event.ref}`),
      eventTypeKey:
        event.eventTypeKey ??
        current?.eventTypeKey ??
        requiredPatchField(`events.${event.ref}.eventTypeKey`),
      evidenceIds:
        current === undefined ? [evidenceId] : [...new Set([...current.evidenceIds, evidenceId])],
      locationNodeId:
        event.locationRef === undefined
          ? (current?.locationNodeId ?? null)
          : event.locationRef === null
            ? null
            : resolveEntityRef(event.locationRef),
      participants: participants ?? requiredPatchField(`events.${event.ref}.participants`),
      summary: event.summary ?? current?.summary ?? '',
      title: event.title ?? current?.title ?? requiredPatchField(`events.${event.ref}.title`),
      worldRange:
        event.worldRange ??
        current?.worldRange ??
        requiredPatchField(`events.${event.ref}.worldRange`),
    };
  });

  const facts: StoryKnowledgeFactInput[] = patch.facts.map((fact) => {
    const factId = factRefs.get(fact.ref);
    if (factId === undefined) throw patchError('KNOWLEDGE_PATCH_INVALID', '事实引用解析失败。');
    if (fact.assertionKind === 'event_effect' && fact.causedByEventRef === undefined) {
      throw patchError(
        'KNOWLEDGE_PATCH_INCOMPLETE',
        `事件效果事实 ${fact.ref} 必须提供 causedByEventRef。`,
      );
    }
    if (fact.assertionKind !== 'event_effect' && fact.causedByEventRef !== undefined) {
      throw patchError(
        'KNOWLEDGE_PATCH_INVALID',
        `只有 event_effect 事实可以提供 causedByEventRef：${fact.ref}。`,
      );
    }
    return {
      assertionKind: fact.assertionKind,
      confidence: fact.confidence,
      discourseRange: fact.discourseRange,
      evidenceIds: [evidenceId],
      factId,
      predicateKey: fact.predicateKey,
      reviewStatus: fact.reviewStatus,
      subjectNodeId: resolveEntityRef(fact.subjectRef),
      value:
        fact.value.kind === 'node_ref'
          ? { kind: 'node_ref', nodeId: resolveEntityRef(fact.value.nodeRef) }
          : fact.value,
      worldRange: fact.worldRange,
    };
  });

  const effects: StoryKnowledgeEventEffectInput[] = [];
  for (const fact of patch.facts) {
    if (fact.assertionKind !== 'event_effect' || fact.causedByEventRef === undefined) continue;
    const factId = factRefs.get(fact.ref);
    if (factId === undefined) throw patchError('KNOWLEDGE_PATCH_INVALID', '事实引用解析失败。');
    effects.push({
      effectId: patchUuid(projectId, patch.patchKey, `assert-effect:${fact.ref}`),
      eventId: resolveEventRef(fact.causedByEventRef),
      factId,
      kind: 'assert_fact',
    });
  }
  for (const [index, endFact] of patch.endFacts.entries()) {
    if (!factById.has(endFact.factId)) {
      throw patchError('KNOWLEDGE_FACT_NOT_FOUND', `要结束的当前事实 ${endFact.factId} 不存在。`);
    }
    effects.push({
      effectId: patchUuid(projectId, patch.patchKey, `end-effect:${String(index)}`),
      endWorldOrdinal: endFact.endWorldOrdinal,
      eventId: resolveEventRef(endFact.eventRef),
      factId: endFact.factId,
      kind: 'end_fact',
      terminationId: patchUuid(projectId, patch.patchKey, `termination:${String(index)}`),
    });
  }

  return {
    changeSet: {
      baseRevisionId: patch.baseRevisionId,
      branchId,
      changeSetId: patchUuid(projectId, patch.patchKey, 'change-set'),
      editIntentId: patchUuid(projectId, patch.patchKey, 'edit-intent'),
      effects,
      events,
      evidence: needsEvidence
        ? [
            {
              evidenceId,
              kind: 'author_decision',
              note: patch.evidenceNote ?? patch.reason,
            },
          ]
        : [],
      facts,
      idempotencyKey: patchUuid(projectId, patch.patchKey, 'idempotency'),
      intent: patch.intent,
      nodes,
      origin: 'ai',
      projectId,
      reason: patch.reason,
      relationships,
    },
    refs,
  };
}

function assertAvailableRef(map: ReadonlyMap<string, string>, ref: string, label: string): void {
  if (map.has(ref)) {
    throw patchError('KNOWLEDGE_PATCH_INVALID', `${label} 局部引用“${ref}”重复。`);
  }
}

function assertAvailableStableId(ids: Set<string>, id: string, label: string): void {
  if (ids.has(id)) {
    throw patchError('KNOWLEDGE_PATCH_INVALID', `${label} 稳定 ID ${id} 在补丁中重复。`);
  }
  ids.add(id);
}

function requiredPatchField(path: string): never {
  throw patchError('KNOWLEDGE_PATCH_INCOMPLETE', `新建内容缺少必填字段：${path}。`);
}

function patchUuid(projectId: string, patchKey: string, purpose: string): string {
  const characters = createHash('sha256')
    .update(`${projectId}\u0000${patchKey}\u0000${purpose}`)
    .digest('hex')
    .slice(0, 32)
    .split('');
  characters[12] = '5';
  characters[16] = ((Number.parseInt(characters[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  const hex = characters.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function patchError(code: string, message: string): ProjectAgentToolError {
  return new ProjectAgentToolError(code, message);
}

function kernelFailure(error: { readonly code: string; readonly message: string }) {
  return new ProjectAgentToolError(error.code, error.message);
}
