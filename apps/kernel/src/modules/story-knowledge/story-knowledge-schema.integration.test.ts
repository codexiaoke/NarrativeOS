import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createProjectCreateRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from '../../kernel-service';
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
});
