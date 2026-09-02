import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  completeStoryDocumentSchema,
  mainAgentCharacterCommitResultSchema,
  mainAgentCharacterDesignContentSchema,
  type MainAgentCharacterCommitResult,
  type MainAgentCharacterDesignContent,
  type NarrativeCommitMainAgentCharacterDesignRequest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import Database from 'better-sqlite3';

import type { ProjectScopeResolver } from '../application/ports';
import { NarrativeError } from '../domain/narrative';
import { characterDesignQualityError } from './character-design-quality';

const MIGRATION_ID = '0062_project_main_agent_character';
const STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID = 'nos.story-knowledge.core@1';

interface CharacterHeadRow {
  readonly canonScopeId: string;
  readonly completeStoryJson: string | null;
  readonly currentStoryBaselineId: string;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly narrativeProjectId: string;
  readonly ontologyReleaseId: string;
  readonly storyBaselineVersion: number;
  readonly storyDesignVersionId: string;
}

interface CommitReceiptRow {
  readonly inputHash: string;
  readonly resultJson: string;
}

interface ExistingCharacterRow {
  readonly characterKey: string | null;
  readonly displayName: string;
  readonly storyEntityId: string;
}

export class MainAgentCharacterService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public async commit(
    input: NarrativeCommitMainAgentCharacterDesignRequest['payload'],
  ): Promise<MainAgentCharacterCommitResult> {
    const content = mainAgentCharacterDesignContentSchema.parse(input.content);
    const scope = await this.options.projectScopes.resolveProjectScope(input.projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    try {
      if (
        database
          .prepare('SELECT 1 FROM schema_migrations WHERE migration_id = ?')
          .get(MIGRATION_ID) === undefined
      ) {
        throw new NarrativeError('DEPENDENCY_ERROR', '主 Agent 人物存储尚未就绪。');
      }
      const head = readHead(database, input.projectId);
      const completeStory = completeStoryDocumentSchema.parse(
        head.completeStoryJson === null ? null : JSON.parse(head.completeStoryJson),
      );
      const qualityError = characterDesignQualityError(content, completeStory.episodes.length);
      if (qualityError !== null) throw new NarrativeError('VALIDATION_ERROR', qualityError);
      const result = commitCharacterDesign(database, input, content, head);
      this.options.logger.info('narrative.main-agent-character-committed', {
        characterCount: result.characterCount,
        projectId: input.projectId,
        relationshipCount: result.relationshipCount,
        version: result.version,
      });
      return result;
    } catch (error) {
      this.options.logger.error('narrative.main-agent-character-failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', '主 Agent 无法保存正式人物设计。', false, {
        cause: error,
      });
    } finally {
      database.close();
    }
  }
}

function readHead(database: Database.Database, projectId: string): CharacterHeadRow {
  const head = database
    .prepare(
      `SELECT n.narrative_project_id AS narrativeProjectId,
        n.current_story_baseline_id AS currentStoryBaselineId,
        n.target_canon_scope_id AS canonScopeId,
        n.main_branch_id AS mainBranchId,
        n.ontology_version_key AS ontologyReleaseId,
        b.main_reality_frame_id AS mainRealityFrameId,
        b.version AS storyBaselineVersion,
        b.story_design_version_id AS storyDesignVersionId,
        d.complete_story_json AS completeStoryJson
      FROM narrative_projects n
      JOIN story_baselines b ON b.story_baseline_id = n.current_story_baseline_id
      JOIN story_design_versions d ON d.story_design_version_id = b.story_design_version_id
      WHERE n.project_id = ?`,
    )
    .get(projectId) as CharacterHeadRow | undefined;
  if (head === undefined || head.completeStoryJson === null) {
    throw new NarrativeError('DEPENDENCY_ERROR', '请先完成正式故事设计，再创建人物。');
  }
  return head;
}

function commitCharacterDesign(
  database: Database.Database,
  input: NarrativeCommitMainAgentCharacterDesignRequest['payload'],
  content: MainAgentCharacterDesignContent,
  head: CharacterHeadRow,
): MainAgentCharacterCommitResult {
  const inputHash = createHash('sha256')
    .update(
      JSON.stringify({
        content,
        instruction: input.instruction,
        modelId: input.modelId,
        providerId: input.providerId,
        skillName: input.skillName,
        skillVersion: input.skillVersion,
      }),
    )
    .digest('hex');

  return database.transaction(() => {
    const receipt = database
      .prepare(
        `SELECT input_hash AS inputHash, result_json AS resultJson
        FROM narrative_main_agent_character_commits
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(input.projectId, input.idempotencyKey) as CommitReceiptRow | undefined;
    if (receipt !== undefined) {
      if (receipt.inputHash !== inputHash) {
        throw new NarrativeError('CONFLICT', '同一个人物修改键已用于其他内容。');
      }
      return mainAgentCharacterCommitResultSchema.parse(JSON.parse(receipt.resultJson));
    }

    const currentHead = readHead(database, input.projectId);
    if (currentHead.currentStoryBaselineId !== head.currentStoryBaselineId) {
      throw new NarrativeError('CONFLICT', '故事在人物保存期间已被其他修改更新。');
    }
    const currentDesign = database
      .prepare(
        `SELECT current_character_design_version_id AS characterDesignVersionId
        FROM narrative_character_design_bindings WHERE narrative_project_id = ?`,
      )
      .get(head.narrativeProjectId) as { readonly characterDesignVersionId: string } | undefined;
    const previousDesignId = currentDesign?.characterDesignVersionId ?? null;
    const existingCharacters = readExistingCharacters(
      database,
      head.currentStoryBaselineId,
      previousDesignId,
    );
    const existingByKey = new Map(
      existingCharacters
        .filter((item) => item.characterKey !== null)
        .map((item) => [item.characterKey as string, item]),
    );
    const existingByName = new Map(existingCharacters.map((item) => [item.displayName, item]));
    const version = (
      database
        .prepare(
          `SELECT COALESCE(MAX(version), 0) + 1 AS version
          FROM narrative_character_design_versions WHERE narrative_project_id = ?`,
        )
        .get(head.narrativeProjectId) as { readonly version: number }
    ).version;
    const committedAt = new Date().toISOString();
    const characterDesignVersionId = randomUUID();
    const storyBaselineId = randomUUID();
    const factChangeSetId = randomUUID();

    createNextBaseline(database, head, storyBaselineId, factChangeSetId, committedAt);
    database
      .prepare(
        `INSERT INTO narrative_character_design_versions (
          character_design_version_id, narrative_project_id, story_design_version_id,
          version, content_json, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        characterDesignVersionId,
        head.narrativeProjectId,
        head.storyDesignVersionId,
        version,
        JSON.stringify(content),
        committedAt,
      );

    removePreviousCharacterDesignMembership(database, storyBaselineId, previousDesignId);
    const entityIds = new Map<string, string>();
    for (const character of content.characters) {
      const existing =
        existingByKey.get(character.characterKey) ?? existingByName.get(character.name);
      const storyEntityId = existing?.storyEntityId ?? randomUUID();
      const storyEntityVersionId = randomUUID();
      if (existing === undefined) {
        database
          .prepare(
            `INSERT INTO story_entities (
              story_entity_id, narrative_project_id, canon_scope_id,
              entity_type_id, ontology_release_id, created_at
            ) VALUES (?, ?, ?, 'nos.core.character', ?, ?)`,
          )
          .run(
            storyEntityId,
            head.narrativeProjectId,
            head.canonScopeId,
            head.ontologyReleaseId,
            committedAt,
          );
      }
      const entityVersion = (
        database
          .prepare(
            'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM story_entity_versions WHERE story_entity_id = ?',
          )
          .get(storyEntityId) as { readonly version: number }
      ).version;
      database
        .prepare(
          `INSERT INTO story_entity_versions (
            story_entity_version_id, story_entity_id, version, display_name,
            aliases_json, description, narrative_profile_json, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
        )
        .run(
          storyEntityVersionId,
          storyEntityId,
          entityVersion,
          character.name,
          JSON.stringify(character.aliases),
          character.description,
          JSON.stringify(toNarrativeProfile(character)),
          committedAt,
        );
      database
        .prepare(
          `INSERT INTO story_baseline_entity_versions (
            story_baseline_id, story_entity_id, story_entity_version_id
          ) VALUES (?, ?, ?)`,
        )
        .run(storyBaselineId, storyEntityId, storyEntityVersionId);
      database
        .prepare(
          `INSERT INTO narrative_character_design_members (
            character_design_version_id, character_key, story_entity_id, story_entity_version_id
          ) VALUES (?, ?, ?, ?)`,
        )
        .run(characterDesignVersionId, character.characterKey, storyEntityId, storyEntityVersionId);
      entityIds.set(character.characterKey, storyEntityId);
    }

    for (const relationship of content.relationships) {
      const assertionId = randomUUID();
      const evidenceId = randomUUID();
      database
        .prepare(
          `INSERT INTO story_assertions (
            assertion_id, narrative_project_id, canon_scope_id, subject_kind, subject_id,
            predicate_kind, predicate_definition_id, object_kind, object_id,
            scalar_kind, scalar_value_json, branch_id, reality_frame_id,
            world_start_ordinal, world_end_ordinal, discourse_start_ordinal,
            discourse_end_ordinal, assertion_kind, review_status, confidence,
            ontology_release_id, supersedes_assertion_id, created_by, created_at
          ) VALUES (?, ?, ?, 'entity', ?, 'relation', 'nos.rel.related_to', 'entity', ?,
            NULL, NULL, ?, ?, 0, NULL, NULL, NULL, 'author_decision', 'accepted', 1,
            ?, NULL, 'user', ?)`,
        )
        .run(
          assertionId,
          head.narrativeProjectId,
          head.canonScopeId,
          requireEntityId(entityIds, relationship.fromCharacterKey),
          requireEntityId(entityIds, relationship.toCharacterKey),
          head.mainBranchId,
          head.mainRealityFrameId,
          head.ontologyReleaseId,
          committedAt,
        );
      database
        .prepare(
          `INSERT INTO story_evidence (
            evidence_id, owner_kind, owner_id, kind, note,
            source_document_version_id, locator_label
          ) VALUES (?, 'assertion', ?, 'author_decision', ?, NULL, NULL)`,
        )
        .run(evidenceId, assertionId, `人物关系：${relationship.label}`);
      database
        .prepare(
          'INSERT INTO story_baseline_assertions (story_baseline_id, assertion_id) VALUES (?, ?)',
        )
        .run(storyBaselineId, assertionId);
      database
        .prepare(
          `INSERT INTO narrative_character_relationship_members (
            character_design_version_id, relationship_key, assertion_id
          ) VALUES (?, ?, ?)`,
        )
        .run(characterDesignVersionId, relationship.relationshipKey, assertionId);
    }

    commitStoryKnowledge(database, input, content, entityIds, inputHash, committedAt);

    database
      .prepare(
        `INSERT INTO narrative_character_design_bindings (
          narrative_project_id, current_character_design_version_id
        ) VALUES (?, ?)
        ON CONFLICT(narrative_project_id) DO UPDATE SET
          current_character_design_version_id = excluded.current_character_design_version_id`,
      )
      .run(head.narrativeProjectId, characterDesignVersionId);
    const updated = database
      .prepare(
        `UPDATE narrative_projects SET current_story_baseline_id = ?
        WHERE narrative_project_id = ? AND current_story_baseline_id = ?`,
      )
      .run(storyBaselineId, head.narrativeProjectId, head.currentStoryBaselineId).changes;
    if (updated !== 1) throw new NarrativeError('CONFLICT', '人物保存时故事版本发生变化。');

    const result = mainAgentCharacterCommitResultSchema.parse({
      characterCount: content.characters.length,
      committedAt,
      completionLevel: 'full_character_design',
      relationshipCount: content.relationships.length,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
      version,
    });
    database
      .prepare(
        `INSERT INTO narrative_main_agent_character_commits (
          commit_id, project_id, idempotency_key, input_hash, skill_name, skill_version,
          provider_id, model_id, from_story_baseline_id, to_story_baseline_id,
          to_character_design_version_id, result_json, committed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        input.projectId,
        input.idempotencyKey,
        inputHash,
        input.skillName,
        input.skillVersion,
        input.providerId,
        input.modelId,
        head.currentStoryBaselineId,
        storyBaselineId,
        characterDesignVersionId,
        JSON.stringify(result),
        committedAt,
      );
    return result;
  })();
}

function readExistingCharacters(
  database: Database.Database,
  storyBaselineId: string,
  characterDesignVersionId: string | null,
): readonly ExistingCharacterRow[] {
  return database
    .prepare(
      `SELECT member.character_key AS characterKey, entity.story_entity_id AS storyEntityId,
        version.display_name AS displayName
      FROM story_baseline_entity_versions baseline
      JOIN story_entities entity ON entity.story_entity_id = baseline.story_entity_id
      JOIN story_entity_versions version
        ON version.story_entity_version_id = baseline.story_entity_version_id
      LEFT JOIN narrative_character_design_members member
        ON member.story_entity_id = entity.story_entity_id
        AND member.character_design_version_id = ?
      WHERE baseline.story_baseline_id = ? AND entity.entity_type_id = 'nos.core.character'`,
    )
    .all(characterDesignVersionId, storyBaselineId) as readonly ExistingCharacterRow[];
}

function createNextBaseline(
  database: Database.Database,
  head: CharacterHeadRow,
  storyBaselineId: string,
  factChangeSetId: string,
  committedAt: string,
): void {
  database
    .prepare(
      `INSERT INTO story_baselines (
        story_baseline_id, narrative_project_id, canon_scope_id, story_design_version_id,
        version, main_branch_id, ontology_version_key, created_at, main_reality_frame_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      storyBaselineId,
      head.narrativeProjectId,
      head.canonScopeId,
      head.storyDesignVersionId,
      head.storyBaselineVersion + 1,
      head.mainBranchId,
      head.ontologyReleaseId,
      committedAt,
      head.mainRealityFrameId,
    );
  database
    .prepare(
      `INSERT INTO narrative_fact_change_sets (
        fact_change_set_id, narrative_project_id, canon_scope_id,
        from_story_baseline_id, to_story_baseline_id, reason, actor, created_at
      ) VALUES (?, ?, ?, ?, ?, '主 Agent 完整人物设计', 'user', ?)`,
    )
    .run(
      factChangeSetId,
      head.narrativeProjectId,
      head.canonScopeId,
      head.currentStoryBaselineId,
      storyBaselineId,
      committedAt,
    );
  database
    .prepare(
      `INSERT INTO story_graph_baselines (
        story_baseline_id, narrative_project_id, canon_scope_id,
        parent_story_baseline_id, fact_change_set_id, main_branch_id,
        main_reality_frame_id, ontology_release_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      storyBaselineId,
      head.narrativeProjectId,
      head.canonScopeId,
      head.currentStoryBaselineId,
      factChangeSetId,
      head.mainBranchId,
      head.mainRealityFrameId,
      head.ontologyReleaseId,
    );
  copyBaselineMembership(database, head.currentStoryBaselineId, storyBaselineId);
}

function copyBaselineMembership(
  database: Database.Database,
  fromBaselineId: string,
  toBaselineId: string,
): void {
  const memberships: readonly [string, string][] = [
    ['story_baseline_entity_versions', 'story_entity_id, story_entity_version_id'],
    ['story_baseline_event_versions', 'story_event_id, story_event_version_id'],
    ['story_baseline_assertions', 'assertion_id'],
    ['story_baseline_assertion_terminations', 'assertion_termination_id'],
    ['story_baseline_proposition_versions', 'proposition_id, proposition_version_id'],
    ['story_baseline_epistemic_states', 'epistemic_state_id'],
    ['story_baseline_epistemic_terminations', 'termination_id'],
    ['story_baseline_disclosure_states', 'disclosure_state_id'],
    ['story_baseline_disclosure_terminations', 'termination_id'],
  ];
  for (const [table, columns] of memberships) {
    database
      .prepare(
        `INSERT INTO ${table} (story_baseline_id, ${columns})
        SELECT ?, ${columns} FROM ${table} WHERE story_baseline_id = ?`,
      )
      .run(toBaselineId, fromBaselineId);
  }
}

function removePreviousCharacterDesignMembership(
  database: Database.Database,
  storyBaselineId: string,
  previousCharacterDesignVersionId: string | null,
): void {
  database
    .prepare(
      `DELETE FROM story_baseline_entity_versions
      WHERE story_baseline_id = ? AND story_entity_id IN (
        SELECT story_entity_id FROM story_entities WHERE entity_type_id = 'nos.core.character'
      )`,
    )
    .run(storyBaselineId);
  if (previousCharacterDesignVersionId === null) return;
  database
    .prepare(
      `DELETE FROM story_baseline_assertions
      WHERE story_baseline_id = ? AND assertion_id IN (
        SELECT assertion_id FROM narrative_character_relationship_members
        WHERE character_design_version_id = ?
      )`,
    )
    .run(storyBaselineId, previousCharacterDesignVersionId);
}

function toNarrativeProfile(character: MainAgentCharacterDesignContent['characters'][number]) {
  return {
    appearance: { ...character.appearance, states: [] },
    arcDirection: character.arcDirection,
    centralConflict: character.centralConflict,
    externalGoal: character.externalGoal,
    internalNeed: character.internalNeed,
    personalityTraits: character.personalityTraits,
    profileKind: 'character' as const,
    secrets: character.secrets,
    speechStyle: character.speechStyle,
    storyFunction: character.storyFunction,
  };
}

function requireEntityId(ids: ReadonlyMap<string, string>, key: string): string {
  const id = ids.get(key);
  if (id === undefined) throw new NarrativeError('VALIDATION_ERROR', `人物 ${key} 不存在。`);
  return id;
}

interface StoryKnowledgeHeadRow {
  readonly branchId: string;
  readonly currentRevisionId: string;
  readonly sequence: number;
}

function commitStoryKnowledge(
  database: Database.Database,
  input: NarrativeCommitMainAgentCharacterDesignRequest['payload'],
  content: MainAgentCharacterDesignContent,
  entityIds: ReadonlyMap<string, string>,
  inputHash: string,
  committedAt: string,
): void {
  const head = ensureStoryKnowledgeHead(database, input.projectId, committedAt);
  const revisionId = randomUUID();
  const changeSetId = randomUUID();
  database
    .prepare(
      `INSERT INTO story_knowledge_canon_revisions (
        revision_id, project_id, branch_id, parent_revision_id, sequence,
        status, ontology_package_id, created_at
      ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`,
    )
    .run(
      revisionId,
      input.projectId,
      head.branchId,
      head.currentRevisionId,
      head.sequence + 1,
      STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
      committedAt,
    );

  const changedNodeIds: string[] = [];
  const changedRelationshipIds: string[] = [];
  const changedFactIds: string[] = [];
  for (const character of content.characters) {
    const nodeId = requireEntityId(entityIds, character.characterKey);
    insertKnowledgeNodeVersion(
      database,
      input.projectId,
      revisionId,
      nodeId,
      'nos.core.character',
      character.name,
      character.description,
    );
    changedNodeIds.push(nodeId);
  }

  for (const relationship of content.relationships) {
    const relationshipId = stableUuid(
      `${input.projectId}:character-relationship:${relationship.relationshipKey}`,
    );
    const relationshipNodeRevisionId = randomUUID();
    insertKnowledgeNodeVersion(
      database,
      input.projectId,
      revisionId,
      relationshipId,
      'nos.core.relationship',
      relationship.label,
      `${relationship.coreTension}\n起点：${relationship.startState}\n终点：${relationship.finalState}`,
      relationshipNodeRevisionId,
    );
    const graphType = relationshipGraphType(relationship.type);
    const existingRelationship = database
      .prepare(
        'SELECT relationship_type_key AS relationshipTypeKey FROM story_knowledge_relationships WHERE relationship_id = ?',
      )
      .get(relationshipId) as { readonly relationshipTypeKey: string } | undefined;
    if (existingRelationship === undefined) {
      database
        .prepare(
          `INSERT INTO story_knowledge_relationships (
            relationship_id, relationship_type_key, ontology_package_id, created_revision_id
          ) VALUES (?, ?, ?, ?)`,
        )
        .run(relationshipId, graphType.typeKey, STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID, revisionId);
    } else if (existingRelationship.relationshipTypeKey !== graphType.typeKey) {
      throw new NarrativeError('VALIDATION_ERROR', `关系“${relationship.label}”不能改变图谱类型。`);
    }
    const insertParticipant = database.prepare(
      `INSERT INTO story_knowledge_relationship_participants (
        relationship_node_revision_id, relationship_id, node_id, role_key, ordinal
      ) VALUES (?, ?, ?, ?, ?)`,
    );
    insertParticipant.run(
      relationshipNodeRevisionId,
      relationshipId,
      requireEntityId(entityIds, relationship.fromCharacterKey),
      graphType.fromRole,
      0,
    );
    insertParticipant.run(
      relationshipNodeRevisionId,
      relationshipId,
      requireEntityId(entityIds, relationship.toCharacterKey),
      graphType.toRole,
      1,
    );
    terminateCurrentRelationshipStatus(database, relationshipId, revisionId);
    const timeline = [
      {
        endOrdinal: relationship.changes[0]?.episodeNumber ?? null,
        startOrdinal: 0,
        value: relationship.startState,
      },
      ...relationship.changes.map((change, index) => ({
        endOrdinal: relationship.changes[index + 1]?.episodeNumber ?? null,
        startOrdinal: change.episodeNumber,
        value: index === relationship.changes.length - 1 ? relationship.finalState : change.after,
      })),
    ];
    for (const state of timeline) {
      if (state.endOrdinal !== null && state.endOrdinal <= state.startOrdinal) continue;
      const factId = randomUUID();
      database
        .prepare(
          `INSERT INTO story_knowledge_facts (
            fact_id, project_id, subject_node_id, predicate_key, ontology_package_id,
            value_kind, boolean_value, decimal_value, integer_value, string_value,
            object_node_id, world_start_ordinal, world_end_ordinal,
            discourse_start_ordinal, discourse_end_ordinal, assertion_kind,
            review_status, confidence, asserted_revision_id
          ) VALUES (?, ?, ?, 'nos.predicate.relationship.status', ?, 'string',
            NULL, NULL, NULL, ?, NULL, ?, ?, NULL, NULL,
            'author_decision', 'accepted', 1, ?)`,
        )
        .run(
          factId,
          input.projectId,
          relationshipId,
          STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
          state.value,
          state.startOrdinal,
          state.endOrdinal,
          revisionId,
        );
      changedFactIds.push(factId);
    }
    changedRelationshipIds.push(relationshipId);
  }

  const summary = {
    effectIds: [],
    eventIds: [],
    evidenceIds: [],
    factIds: changedFactIds,
    nodeIds: changedNodeIds,
    relationshipIds: changedRelationshipIds,
  };
  database
    .prepare(
      `INSERT INTO story_knowledge_change_sets (
        change_set_id, project_id, branch_id, base_revision_id, result_revision_id,
        edit_intent_id, idempotency_key, intent_fingerprint, intent_text, origin,
        reason, change_summary_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ai', ?, ?, ?)`,
    )
    .run(
      changeSetId,
      input.projectId,
      head.branchId,
      head.currentRevisionId,
      revisionId,
      randomUUID(),
      stableUuid(`${input.idempotencyKey}:story-knowledge`),
      inputHash,
      input.instruction,
      '主 Agent 完整人物设计同步到知识图谱',
      JSON.stringify(summary),
      committedAt,
    );
  const updated = database
    .prepare(
      `UPDATE story_knowledge_project_heads SET current_revision_id = ?, updated_at = ?
      WHERE project_id = ? AND branch_id = ? AND current_revision_id = ?`,
    )
    .run(revisionId, committedAt, input.projectId, head.branchId, head.currentRevisionId).changes;
  if (updated !== 1) throw new NarrativeError('CONFLICT', '知识图谱在人物保存期间发生变化。');
}

function ensureStoryKnowledgeHead(
  database: Database.Database,
  projectId: string,
  committedAt: string,
): StoryKnowledgeHeadRow {
  const existing = database
    .prepare(
      `SELECT head.branch_id AS branchId, head.current_revision_id AS currentRevisionId,
        revision.sequence
      FROM story_knowledge_project_heads head
      JOIN story_knowledge_canon_revisions revision
        ON revision.revision_id = head.current_revision_id
      WHERE head.project_id = ? AND head.is_default = 1`,
    )
    .get(projectId) as StoryKnowledgeHeadRow | undefined;
  if (existing !== undefined) return existing;
  const branchId = randomUUID();
  const revisionId = randomUUID();
  database
    .prepare(
      `INSERT INTO story_knowledge_branches (
        branch_id, project_id, parent_branch_id, label, created_at
      ) VALUES (?, ?, NULL, '工作草稿', ?)`,
    )
    .run(branchId, projectId, committedAt);
  database
    .prepare(
      `INSERT INTO story_knowledge_canon_revisions (
        revision_id, project_id, branch_id, parent_revision_id, sequence,
        status, ontology_package_id, created_at
      ) VALUES (?, ?, ?, NULL, 1, 'draft', ?, ?)`,
    )
    .run(revisionId, projectId, branchId, STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID, committedAt);
  database
    .prepare(
      `INSERT INTO story_knowledge_project_heads (
        project_id, branch_id, current_revision_id, is_default, updated_at
      ) VALUES (?, ?, ?, 1, ?)`,
    )
    .run(projectId, branchId, revisionId, committedAt);
  return { branchId, currentRevisionId: revisionId, sequence: 1 };
}

function insertKnowledgeNodeVersion(
  database: Database.Database,
  projectId: string,
  revisionId: string,
  nodeId: string,
  nodeTypeKey: 'nos.core.character' | 'nos.core.relationship',
  displayName: string,
  description: string,
  nodeRevisionId = randomUUID(),
): void {
  const existing = database
    .prepare('SELECT node_type_key AS nodeTypeKey FROM story_knowledge_nodes WHERE node_id = ?')
    .get(nodeId) as { readonly nodeTypeKey: string } | undefined;
  if (existing === undefined) {
    database
      .prepare(
        `INSERT INTO story_knowledge_nodes (
          node_id, project_id, node_type_key, ontology_package_id, created_revision_id
        ) VALUES (?, ?, ?, ?, ?)`,
      )
      .run(nodeId, projectId, nodeTypeKey, STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID, revisionId);
  } else if (existing.nodeTypeKey !== nodeTypeKey) {
    throw new NarrativeError('VALIDATION_ERROR', '知识图谱节点类型不能改变。');
  }
  const version = (
    database
      .prepare(
        'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM story_knowledge_node_revisions WHERE node_id = ?',
      )
      .get(nodeId) as { readonly version: number }
  ).version;
  database
    .prepare(
      `INSERT INTO story_knowledge_node_revisions (
        node_revision_id, node_id, revision_id, version, display_name, description
      ) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(nodeRevisionId, nodeId, revisionId, version, displayName, description);
}

function terminateCurrentRelationshipStatus(
  database: Database.Database,
  relationshipId: string,
  revisionId: string,
): void {
  const facts = database
    .prepare(
      `SELECT fact.fact_id AS factId, fact.world_start_ordinal AS startOrdinal
      FROM story_knowledge_facts fact
      LEFT JOIN story_knowledge_fact_terminations termination
        ON termination.fact_id = fact.fact_id
      WHERE fact.subject_node_id = ?
        AND fact.predicate_key = 'nos.predicate.relationship.status'
        AND termination.fact_id IS NULL`,
    )
    .all(relationshipId) as readonly { readonly factId: string; readonly startOrdinal: number }[];
  const insert = database.prepare(
    `INSERT INTO story_knowledge_fact_terminations (
      termination_id, fact_id, end_world_ordinal, created_revision_id
    ) VALUES (?, ?, ?, ?)`,
  );
  for (const fact of facts) insert.run(randomUUID(), fact.factId, fact.startOrdinal, revisionId);
}

function relationshipGraphType(
  type: MainAgentCharacterDesignContent['relationships'][number]['type'],
) {
  const pair = (typeKey: string, fromRole: string, toRole = fromRole) => ({
    fromRole,
    toRole,
    typeKey,
  });
  switch (type) {
    case 'alliance':
      return pair('nos.relationship.social.alliance', 'nos.role.social.party');
    case 'debt':
      return pair(
        'nos.relationship.debt.obligation',
        'nos.role.debt.creditor',
        'nos.role.debt.debtor',
      );
    case 'dependency':
      return pair(
        'nos.relationship.dependency.material',
        'nos.role.dependency.provider',
        'nos.role.dependency.dependent',
      );
    case 'opposition':
      return pair('nos.relationship.social.opposition', 'nos.role.social.party');
    case 'parent_child':
      return pair(
        'nos.relationship.kinship.parent_child',
        'nos.role.kinship.parent',
        'nos.role.kinship.child',
      );
    case 'protection':
      return pair(
        'nos.relationship.care.protection',
        'nos.role.care.protector',
        'nos.role.care.protected',
      );
    case 'reporting':
      return pair(
        'nos.relationship.institution.reporting',
        'nos.role.institution.manager',
        'nos.role.institution.report',
      );
    case 'sibling':
      return pair('nos.relationship.kinship.sibling', 'nos.role.kinship.sibling');
    case 'spouse':
      return pair('nos.relationship.kinship.spouse', 'nos.role.kinship.spouse');
    case 'trust':
      return pair(
        'nos.relationship.trust.interpersonal',
        'nos.role.trust.trustor',
        'nos.role.trust.trustee',
      );
  }
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
