import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  createLibraryEvaluateDirectingRulesRequest,
  createLibraryGetDirectingKnowledgeCatalogRequest,
  createProjectBindDirectingKnowledgeRequest,
  createProjectCreateRequest,
  createProjectGetDirectingKnowledgeBindingRequest,
  createProjectRollbackDirectingKnowledgeRequest,
  type DeliveryClassificationSelection,
  type DirectingKnowledgeBindingVersion,
  type DirectingKnowledgeBindingCollection,
  type DirectingKnowledgeCatalog,
  type DirectingRuleEvaluationResult,
  type ProjectDetails,
} from '@narrativeos/contracts';
import type { InternalKernelResponse } from '@narrativeos/contracts/internal';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from '../../../kernel-service';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '16:9',
  contentFormTermId: 'nos.delivery.form.film_previsualization',
  language: 'zh-CN',
  primaryPlatform: 'undecided',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'single', targetDurationSeconds: 90 },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('Directing Knowledge integration', () => {
  it('loads hashed Library releases, versions project bindings and rolls back explicitly', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-directing-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const created = requireSuccess(
      await service.handle(
        createProjectCreateRequest(randomUUID(), {
          creationSource: 'blank',
          deliveryClassification,
          idempotencyKey: randomUUID(),
          name: '导演知识项目',
        }),
      ),
    ) as ProjectDetails;
    const projectId = created.projectId;
    const catalog = requireSuccess(
      await service.handle(createLibraryGetDirectingKnowledgeCatalogRequest(randomUUID())),
    ) as DirectingKnowledgeCatalog;
    expect(catalog).toMatchObject({
      recommendedRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
      rulePackReleases: [
        { releaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID, version: 1 },
        {
          parentReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
          releaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
          version: 2,
        },
      ],
      vocabularyRelease: {
        vocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
      },
    });

    const initialKey = randomUUID();
    const initialRequest = createProjectBindDirectingKnowledgeRequest(randomUUID(), {
      cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
      directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
      expectedCurrentBindingVersionId: null,
      idempotencyKey: initialKey,
      projectId,
      reason: '锁定首版导演规则。',
    });
    const initial = requireSuccess(await service.handle(initialRequest));
    const replay = requireSuccess(
      await service.handle(
        createProjectBindDirectingKnowledgeRequest(randomUUID(), initialRequest.payload),
      ),
    ) as DirectingRuleEvaluationResult;
    expect(replay).toEqual(initial);
    const v1 = initial as DirectingKnowledgeBindingVersion;

    const v2 = requireSuccess(
      await service.handle(
        createProjectBindDirectingKnowledgeRequest(randomUUID(), {
          cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
          directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
          expectedCurrentBindingVersionId: v1.bindingVersionId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '采用增加注意目标诊断的规则包。',
        }),
      ),
    ) as DirectingKnowledgeBindingVersion;
    expect(v2).toMatchObject({ changeKind: 'rebind', version: 2 });

    const evaluation = requireSuccess(
      await service.handle(
        createLibraryEvaluateDirectingRulesRequest(randomUUID(), {
          bindingVersionId: v2.bindingVersionId,
          facts: [
            { fieldId: 'shot.rights_status', state: 'known', value: 'cleared' },
            {
              fieldId: 'shot.technical_capability_satisfied',
              state: 'known',
              value: true,
            },
            { fieldId: 'shot.duration_frames', state: 'known', value: 48 },
            { fieldId: 'scene.character_count', state: 'known', value: 2 },
            {
              fieldId: 'scene.spatial_axis_defined',
              reason: '尚未建立 Staging。',
              state: 'unknown',
            },
            { fieldId: 'scene.has_dialogue', state: 'known', value: true },
            { fieldId: 'coverage.has_master', state: 'known', value: false },
            { fieldId: 'coverage.beat_coverage_complete', state: 'known', value: true },
            { fieldId: 'shot.has_attention_target', state: 'known', value: false },
          ],
          projectId,
        }),
      ),
    ) as DirectingRuleEvaluationResult;
    expect(evaluation).toMatchObject({
      bindingVersionId: v2.bindingVersionId,
      rulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
    });
    expect(
      evaluation.items.find((item) => item.ruleId === 'nos.directing.rule.multi_character_axis'),
    ).toMatchObject({ status: 'insufficient_evidence' });

    const rolledBack = requireSuccess(
      await service.handle(
        createProjectRollbackDirectingKnowledgeRequest(randomUUID(), {
          expectedCurrentBindingVersionId: v2.bindingVersionId,
          idempotencyKey: randomUUID(),
          projectId,
          reason: '回滚注意目标规则以复现旧方案。',
          targetBindingVersionId: v1.bindingVersionId,
        }),
      ),
    ) as DirectingKnowledgeBindingVersion;
    expect(rolledBack).toMatchObject({
      changeKind: 'rollback',
      directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
      parentBindingVersionId: v2.bindingVersionId,
      rolledBackToBindingVersionId: v1.bindingVersionId,
      version: 3,
    });
    const history = requireSuccess(
      await service.handle(
        createProjectGetDirectingKnowledgeBindingRequest(randomUUID(), {
          bindingVersionId: null,
          projectId,
        }),
      ),
    ) as DirectingKnowledgeBindingCollection;
    expect(history).toMatchObject({
      currentBindingVersionId: rolledBack.bindingVersionId,
      items: [{ version: 3 }, { version: 2 }, { version: 1 }],
      state: 'ready',
    });

    const stale = await service.handle(
      createProjectBindDirectingKnowledgeRequest(randomUUID(), {
        cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
        directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
        expectedCurrentBindingVersionId: v2.bindingVersionId,
        idempotencyKey: randomUUID(),
        projectId,
        reason: '过期写入。',
      }),
    );
    expect(stale).toMatchObject({ error: { code: 'CONFLICT' }, ok: false });

    const projectDatabase = new Database(
      path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
      { readonly: true },
    );
    try {
      expect(count(projectDatabase, 'project_directing_knowledge_binding_versions')).toBe(3);
      expect(count(projectDatabase, 'project_directing_knowledge_commands')).toBe(3);
      expect(count(projectDatabase, 'project_directing_knowledge_audit_log')).toBe(3);
      expect(count(projectDatabase, 'project_directing_knowledge_outbox')).toBe(3);
      expect(projectDatabase.pragma('foreign_key_check')).toEqual([]);
    } finally {
      projectDatabase.close();
    }
    await service.close();
  });

  it('rejects forged releases and field values without writing a binding', async () => {
    const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-directing-gate-'));
    cleanupPaths.push(workspaceRoot);
    const service = await createKernelService({ logger, workspaceRoot });
    const project = requireSuccess(
      await service.handle(
        createProjectCreateRequest(randomUUID(), {
          creationSource: 'blank',
          deliveryClassification,
          idempotencyKey: randomUUID(),
          name: '导演知识门禁',
        }),
      ),
    ) as ProjectDetails;
    const response = await service.handle(
      createProjectBindDirectingKnowledgeRequest(randomUUID(), {
        cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
        directingRulePackReleaseId: 'nos.library.directing-rule-pack.forged:v9',
        expectedCurrentBindingVersionId: null,
        idempotencyKey: randomUUID(),
        projectId: project.projectId,
        reason: '伪造规则包。',
      }),
    );
    expect(response).toMatchObject({ error: { code: 'VALIDATION_ERROR' }, ok: false });
    await service.close();
  });
});

function requireSuccess(response: InternalKernelResponse | undefined): unknown {
  if (response === undefined || !response.ok) {
    throw new Error(`Expected a successful response: ${JSON.stringify(response)}`);
  }
  return response.result;
}

function count(database: Database.Database, table: string): number {
  return (database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number })
    .count;
}
