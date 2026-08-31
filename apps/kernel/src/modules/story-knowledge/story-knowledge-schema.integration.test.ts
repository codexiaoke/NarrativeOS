import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createProjectCreateRequest,
  createStoryKnowledgeCommitChangeSetRequest,
  createStoryKnowledgeGetSnapshotRequest,
  createStoryKnowledgeInitializeRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from '../../kernel-service';
import { StoryKnowledgeService } from './application/story-knowledge-service';
import {
  CORE_STORY_KNOWLEDGE_ONTOLOGY,
  coreStoryKnowledgeOntologyContentHash,
} from './domain/core-story-ontology';
import { PROJECT_STORY_KNOWLEDGE_MIGRATION_ID } from '../workspace-project/infrastructure/migrations';

const cleanupPaths: string[] = [];
const logger = { error: () => undefined, info: () => undefined, warn: () => undefined };
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.short_drama',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 3,
    targetEpisodeDurationSeconds: 120,
  },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Story Knowledge schema', () => {
  it('installs an empty v2 kernel and its immutable core ontology for every new project', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-story-knowledge-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const response = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: 'Story Knowledge v2',
      }),
    );
    if (response?.ok !== true || response.operation !== 'project.create') {
      throw new Error('Project creation did not succeed.');
    }

    const database = new Database(
      path.join(
        workspaceRoot,
        'projects',
        `${response.result.projectId}.nosproj`,
        'project.sqlite',
      ),
      { readonly: true },
    );
    try {
      expect(
        database
          .prepare('SELECT 1 AS present FROM schema_migrations WHERE migration_id = ?')
          .get(PROJECT_STORY_KNOWLEDGE_MIGRATION_ID),
      ).toEqual({ present: 1 });
      expect(
        database
          .prepare(
            `SELECT ontology_package_id AS packageId, content_hash AS contentHash
             FROM story_knowledge_ontology_packages`,
          )
          .get(),
      ).toEqual({
        contentHash: coreStoryKnowledgeOntologyContentHash(),
        packageId: CORE_STORY_KNOWLEDGE_ONTOLOGY.packageId,
      });
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM story_knowledge_ontology_node_types) AS nodeTypes,
              (SELECT count(*) FROM story_knowledge_ontology_relationship_types) AS relationships,
              (SELECT count(*) FROM story_knowledge_ontology_event_types) AS eventTypes,
              (SELECT count(*) FROM story_knowledge_ontology_predicates) AS predicates,
              (SELECT count(*) FROM story_knowledge_canon_revisions) AS revisions,
              (SELECT count(*) FROM story_knowledge_nodes) AS nodes`,
          )
          .get(),
      ).toEqual({
        eventTypes: CORE_STORY_KNOWLEDGE_ONTOLOGY.eventTypes.length,
        nodeTypes: CORE_STORY_KNOWLEDGE_ONTOLOGY.nodeTypes.length,
        nodes: 0,
        predicates: CORE_STORY_KNOWLEDGE_ONTOLOGY.predicates.length,
        relationships: CORE_STORY_KNOWLEDGE_ONTOLOGY.relationshipTypes.length,
        revisions: 0,
      });
    } finally {
      database.close();
      await service.close();
    }
  });

  it('routes initialize, atomic commit, and temporal snapshot through the public Kernel protocol', async () => {
    const { projectId, workspaceRoot } = await createProject('Story Knowledge 公共协议');
    const service = await createKernelService({ logger, workspaceRoot });
    try {
      const initialized = await service.handle(
        createStoryKnowledgeInitializeRequest(randomUUID(), projectId),
      );
      if (initialized?.ok !== true || initialized.operation !== 'storyKnowledge.initialize') {
        throw new Error('Story Knowledge initialization did not succeed.');
      }

      const changeSet = nodeOnlyChangeSet(
        projectId,
        initialized.result.branchId,
        initialized.result.currentRevision.revisionId,
      );
      const committed = await service.handle(
        createStoryKnowledgeCommitChangeSetRequest(randomUUID(), changeSet),
      );
      if (committed?.ok !== true || committed.operation !== 'storyKnowledge.commitChangeSet') {
        throw new Error('Story Knowledge commit did not succeed.');
      }
      expect(committed.result.revision).toMatchObject({ sequence: 2, status: 'draft' });

      await expect(
        service.handle(
          createStoryKnowledgeGetSnapshotRequest(randomUUID(), {
            branchId: initialized.result.branchId,
            projectId,
            worldOrdinal: 0,
          }),
        ),
      ).resolves.toMatchObject({
        ok: true,
        operation: 'storyKnowledge.getSnapshot',
        result: {
          nodes: [{ displayName: '后来者' }],
          revision: { revisionId: committed.result.revision.revisionId },
        },
      });

      await expect(
        service.handle(
          createStoryKnowledgeCommitChangeSetRequest(
            randomUUID(),
            nodeOnlyChangeSet(
              projectId,
              initialized.result.branchId,
              initialized.result.currentRevision.revisionId,
            ),
          ),
        ),
      ).resolves.toMatchObject({
        error: { code: 'CONFLICT', retryable: false },
        ok: false,
        operation: 'storyKnowledge.commitChangeSet',
      });
    } finally {
      await service.close();
    }
  });

  it('atomically commits and restores a relationship-changing Story Event', async () => {
    const { projectId, projectRoot, workspaceRoot } =
      await createProject('Story Knowledge 原子闭环');
    const storyKnowledge = new StoryKnowledgeService({
      resolveProjectScope: async (requestedProjectId) => {
        if (requestedProjectId !== projectId) throw new Error('Project was not found.');
        return { projectId, projectRoot };
      },
    });
    const head = await storyKnowledge.initializeProject(projectId);
    const changeSet = relationshipChangeSet(
      projectId,
      head.branchId,
      head.currentRevision.revisionId,
    );

    const committed = await storyKnowledge.commitChangeSet(changeSet);
    expect(committed.revision).toMatchObject({
      parentRevisionId: head.currentRevision.revisionId,
      sequence: 2,
      status: 'draft',
    });
    expect(committed.changed).toMatchObject({
      effectIds: changeSet.effects.map((effect) => effect.effectId),
      eventIds: [changeSet.events[0]?.eventId],
      factIds: changeSet.facts.map((fact) => fact.factId),
      nodeIds: changeSet.nodes.map((node) => node.nodeId),
      relationshipIds: [changeSet.relationships[0]?.relationshipId],
    });

    const rootRevision = await storyKnowledge.getSnapshot({
      branchId: head.branchId,
      projectId,
      revisionId: head.currentRevision.revisionId,
      worldOrdinal: 10,
    });
    expect(rootRevision).toMatchObject({ events: [], facts: [], nodes: [], relationships: [] });

    const beforeEvent = await storyKnowledge.getSnapshot({
      branchId: head.branchId,
      projectId,
      revisionId: committed.revision.revisionId,
      worldOrdinal: 9,
    });
    expect(beforeEvent).toMatchObject({
      events: [],
      facts: [{ value: { kind: 'string', value: '敌对' } }],
      nodes: [{}, {}],
    });
    expect(beforeEvent.relationships).toHaveLength(1);

    const afterRestart = new StoryKnowledgeService({
      resolveProjectScope: async () => ({ projectId, projectRoot }),
    });
    const afterEvent = await afterRestart.getSnapshot({
      branchId: head.branchId,
      projectId,
      worldOrdinal: 10,
    });
    expect(afterEvent.nodes.map((node) => node.displayName)).toEqual(['儿子', '父亲']);
    expect(afterEvent.relationships).toMatchObject([
      {
        displayName: '父子关系',
        participants: [
          { roleKey: 'nos.role.kinship.parent' },
          { roleKey: 'nos.role.kinship.child' },
        ],
        relationshipTypeKey: 'nos.relationship.kinship.parent_child',
      },
    ]);
    expect(afterEvent.events).toMatchObject([
      {
        evidence: [{ kind: 'author_decision', note: '关系弧硬节点。' }],
        eventTypeKey: 'nos.event.relationship_change',
        title: '父子第一次坦白',
      },
    ]);
    expect(afterEvent.facts).toMatchObject([
      {
        assertionKind: 'event_effect',
        evidence: [{ kind: 'author_decision' }],
        predicateKey: 'nos.predicate.relationship.status',
        value: { kind: 'string', value: '克制合作' },
      },
    ]);
    const causalHistory = await afterRestart.getSnapshot({
      branchId: head.branchId,
      projectId,
      worldOrdinal: 11,
    });
    expect(causalHistory.events).toHaveLength(1);

    await expect(afterRestart.commitChangeSet(changeSet)).resolves.toEqual(committed);
    await expect(
      afterRestart.commitChangeSet({
        ...nodeOnlyChangeSet(projectId, head.branchId, head.currentRevision.revisionId),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const invalid = relationshipChangeSet(projectId, head.branchId, committed.revision.revisionId);
    const invalidFather = invalid.nodes[0];
    if (invalidFather === undefined) throw new Error('Fixture father is missing.');
    invalid.nodes[0] = { ...invalidFather, nodeTypeKey: 'nos.core.location' };
    await expect(afterRestart.commitChangeSet(invalid)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    const database = new Database(path.join(projectRoot, 'project.sqlite'), { readonly: true });
    try {
      expect(
        database
          .prepare(
            `SELECT
              (SELECT count(*) FROM story_knowledge_canon_revisions) AS revisions,
              (SELECT count(*) FROM story_knowledge_change_sets) AS changeSets,
              (SELECT count(*) FROM story_knowledge_nodes) AS nodes,
              (SELECT count(*) FROM story_knowledge_events) AS events,
              (SELECT count(*) FROM story_knowledge_facts) AS facts`,
          )
          .get(),
      ).toEqual({ changeSets: 1, events: 1, facts: 2, nodes: 3, revisions: 2 });
      expect(database.pragma('foreign_key_check')).toEqual([]);
      expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      database.close();
    }

    expect(workspaceRoot).toContain('narrativeos-story-knowledge-');
  });
});

async function createProject(name: string): Promise<{
  readonly projectId: string;
  readonly projectRoot: string;
  readonly workspaceRoot: string;
}> {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-story-knowledge-'));
  cleanupPaths.push(workspaceRoot);
  const service = await createKernelService({ logger, workspaceRoot });
  try {
    const response = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name,
      }),
    );
    if (response?.ok !== true || response.operation !== 'project.create') {
      throw new Error('Project creation did not succeed.');
    }
    return {
      projectId: response.result.projectId,
      projectRoot: path.join(workspaceRoot, 'projects', `${response.result.projectId}.nosproj`),
      workspaceRoot,
    };
  } finally {
    await service.close();
  }
}

function relationshipChangeSet(projectId: string, branchId: string, baseRevisionId: string) {
  const fatherId = randomUUID();
  const sonId = randomUUID();
  const relationshipId = randomUUID();
  const eventId = randomUUID();
  const evidenceId = randomUUID();
  const initialFactId = randomUUID();
  const factId = randomUUID();
  return {
    baseRevisionId,
    branchId,
    changeSetId: randomUUID(),
    editIntentId: randomUUID(),
    effects: [
      {
        effectId: randomUUID(),
        endWorldOrdinal: 10,
        eventId,
        factId: initialFactId,
        kind: 'end_fact' as const,
        terminationId: randomUUID(),
      },
      { effectId: randomUUID(), eventId, factId, kind: 'assert_fact' as const },
    ],
    events: [
      {
        causalPredecessorIds: [],
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        eventId,
        eventRevisionId: randomUUID(),
        eventTypeKey: 'nos.event.relationship_change',
        evidenceIds: [evidenceId],
        locationNodeId: null,
        participants: [
          { nodeId: fatherId, ordinal: 0, roleKey: 'nos.role.event.actor' },
          { nodeId: sonId, ordinal: 1, roleKey: 'nos.role.event.affected' },
        ],
        summary: '父亲决定停止回避儿子。',
        title: '父子第一次坦白',
        worldRange: { endOrdinal: 11, startOrdinal: 10 },
      },
    ],
    evidence: [{ evidenceId, kind: 'author_decision' as const, note: '关系弧硬节点。' }],
    facts: [
      {
        assertionKind: 'author_decision' as const,
        confidence: 1,
        discourseRange: null,
        evidenceIds: [evidenceId],
        factId: initialFactId,
        predicateKey: 'nos.predicate.relationship.status',
        reviewStatus: 'accepted' as const,
        subjectNodeId: relationshipId,
        value: { kind: 'string' as const, value: '敌对' },
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      },
      {
        assertionKind: 'event_effect' as const,
        confidence: 1,
        discourseRange: { endOrdinal: 2, startOrdinal: 1 },
        evidenceIds: [evidenceId],
        factId,
        predicateKey: 'nos.predicate.relationship.status',
        reviewStatus: 'accepted' as const,
        subjectNodeId: relationshipId,
        value: { kind: 'string' as const, value: '克制合作' },
        worldRange: { endOrdinal: null, startOrdinal: 10 },
      },
    ],
    idempotencyKey: randomUUID(),
    intent: '让父子关系从敌对转为克制合作。',
    nodes: [
      {
        description: '守着旧房间的父亲。',
        displayName: '父亲',
        nodeId: fatherId,
        nodeRevisionId: randomUUID(),
        nodeTypeKey: 'nos.core.character',
      },
      {
        description: '准备出租父亲房间的儿子。',
        displayName: '儿子',
        nodeId: sonId,
        nodeRevisionId: randomUUID(),
        nodeTypeKey: 'nos.core.character',
      },
    ],
    origin: 'ai' as const,
    projectId,
    reason: '建立人物、关系、事件和关系状态事实。',
    relationships: [
      {
        description: '血缘明确，但当前关系紧张。',
        displayName: '父子关系',
        participants: [
          { nodeId: fatherId, ordinal: 0, roleKey: 'nos.role.kinship.parent' },
          { nodeId: sonId, ordinal: 1, roleKey: 'nos.role.kinship.child' },
        ],
        relationshipId,
        relationshipNodeRevisionId: randomUUID(),
        relationshipTypeKey: 'nos.relationship.kinship.parent_child',
      },
    ],
  };
}

function nodeOnlyChangeSet(projectId: string, branchId: string, baseRevisionId: string) {
  return {
    baseRevisionId,
    branchId,
    changeSetId: randomUUID(),
    editIntentId: randomUUID(),
    effects: [],
    events: [],
    evidence: [],
    facts: [],
    idempotencyKey: randomUUID(),
    intent: '新增一个人物。',
    nodes: [
      {
        description: '',
        displayName: '后来者',
        nodeId: randomUUID(),
        nodeRevisionId: randomUUID(),
        nodeTypeKey: 'nos.core.character',
      },
    ],
    origin: 'ai' as const,
    projectId,
    reason: '测试并发保护。',
    relationships: [],
  };
}
