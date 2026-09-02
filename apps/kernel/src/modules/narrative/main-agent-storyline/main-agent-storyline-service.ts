import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  completeStoryDocumentSchema,
  mainAgentCharacterDesignContentSchema,
  mainAgentStorylineCommitResultSchema,
  mainAgentStorylineDesignContentSchema,
  mainAgentStorylineDesignSnapshotSchema,
  type MainAgentStorylineCommitResult,
  type MainAgentStorylineDesignContent,
  type MainAgentStorylineDesignSnapshot,
  type NarrativeCommitMainAgentStorylineDesignRequest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import Database from 'better-sqlite3';

import type { ProjectScopeResolver } from '../application/ports';
import { NarrativeError } from '../domain/narrative';
import { storylineDesignQualityError } from './storyline-design-quality';

const MIGRATION_ID = '0063_project_main_agent_storyline';
const STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID = 'nos.story-knowledge.core@1';

interface StorylineHeadRow {
  readonly characterDesignJson: string;
  readonly characterDesignVersionId: string;
  readonly completeStoryJson: string | null;
  readonly knowledgeBranchId: string;
  readonly knowledgeRevisionId: string;
  readonly knowledgeSequence: number;
  readonly narrativeProjectId: string;
  readonly storyDesignVersionId: string;
}

interface CommitReceiptRow {
  readonly inputHash: string;
  readonly resultJson: string;
}

interface ExistingEventRow {
  readonly eventId: string;
  readonly eventKey: string;
}

interface CharacterBindingRow {
  readonly characterKey: string;
  readonly nodeId: string;
}

export class MainAgentStorylineService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public async get(projectId: string): Promise<MainAgentStorylineDesignSnapshot | null> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const row = database
        .prepare(
          `SELECT version.storyline_design_version_id AS storylineDesignVersionId,
            version.version, version.content_json AS contentJson, version.created_at AS committedAt
          FROM narrative_storyline_design_bindings binding
          JOIN narrative_storyline_design_versions version
            ON version.storyline_design_version_id = binding.current_storyline_design_version_id
          JOIN narrative_projects project
            ON project.narrative_project_id = binding.narrative_project_id
          WHERE project.project_id = ?`,
        )
        .get(projectId) as
        | {
            readonly committedAt: string;
            readonly contentJson: string;
            readonly storylineDesignVersionId: string;
            readonly version: number;
          }
        | undefined;
      if (row === undefined) return null;
      const eventBindings = database
        .prepare(
          `SELECT event_key AS eventKey, event_id AS eventId
          FROM narrative_storyline_event_members
          WHERE storyline_design_version_id = ? ORDER BY event_key`,
        )
        .all(row.storylineDesignVersionId);
      return mainAgentStorylineDesignSnapshotSchema.parse({
        committedAt: row.committedAt,
        content: JSON.parse(row.contentJson),
        eventBindings,
        version: row.version,
      });
    } finally {
      database.close();
    }
  }

  public async commit(
    input: NarrativeCommitMainAgentStorylineDesignRequest['payload'],
  ): Promise<MainAgentStorylineCommitResult> {
    const content = mainAgentStorylineDesignContentSchema.parse(input.content);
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
        throw new NarrativeError('DEPENDENCY_ERROR', '主 Agent 故事线存储尚未就绪。');
      }
      const head = readHead(database, input.projectId);
      const story = completeStoryDocumentSchema.parse(JSON.parse(requireCompleteStory(head)));
      const characters = mainAgentCharacterDesignContentSchema.parse(
        JSON.parse(head.characterDesignJson),
      );
      const qualityError = storylineDesignQualityError(content, characters, story.episodes.length);
      if (qualityError !== null) throw new NarrativeError('VALIDATION_ERROR', qualityError);
      const result = commitStoryline(database, input, content, head);
      this.options.logger.info('narrative.main-agent-storyline-committed', {
        eventCount: result.eventCount,
        projectId: input.projectId,
        version: result.version,
      });
      return result;
    } catch (error) {
      this.options.logger.error('narrative.main-agent-storyline-failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', '主 Agent 无法保存正式故事线。', false, {
        cause: error,
      });
    } finally {
      database.close();
    }
  }
}

function readHead(database: Database.Database, projectId: string): StorylineHeadRow {
  const row = database
    .prepare(
      `SELECT project.narrative_project_id AS narrativeProjectId,
        baseline.story_design_version_id AS storyDesignVersionId,
        story.complete_story_json AS completeStoryJson,
        character.character_design_version_id AS characterDesignVersionId,
        character.content_json AS characterDesignJson,
        knowledge.branch_id AS knowledgeBranchId,
        knowledge.current_revision_id AS knowledgeRevisionId,
        revision.sequence AS knowledgeSequence
      FROM narrative_projects project
      JOIN story_baselines baseline
        ON baseline.story_baseline_id = project.current_story_baseline_id
      JOIN story_design_versions story
        ON story.story_design_version_id = baseline.story_design_version_id
      JOIN narrative_character_design_bindings character_binding
        ON character_binding.narrative_project_id = project.narrative_project_id
      JOIN narrative_character_design_versions character
        ON character.character_design_version_id = character_binding.current_character_design_version_id
      JOIN story_knowledge_project_heads knowledge
        ON knowledge.project_id = project.project_id AND knowledge.is_default = 1
      JOIN story_knowledge_canon_revisions revision
        ON revision.revision_id = knowledge.current_revision_id
      WHERE project.project_id = ?`,
    )
    .get(projectId) as StorylineHeadRow | undefined;
  if (row === undefined) {
    throw new NarrativeError('DEPENDENCY_ERROR', '请先完成正式故事和人物设计，再创建故事线。');
  }
  if (row.characterDesignVersionId.length === 0) {
    throw new NarrativeError('DEPENDENCY_ERROR', '请先完成正式人物设计。');
  }
  return row;
}

function requireCompleteStory(head: StorylineHeadRow): string {
  if (head.completeStoryJson === null) {
    throw new NarrativeError('DEPENDENCY_ERROR', '请先完成正式故事设计。');
  }
  return head.completeStoryJson;
}

function commitStoryline(
  database: Database.Database,
  input: NarrativeCommitMainAgentStorylineDesignRequest['payload'],
  content: MainAgentStorylineDesignContent,
  head: StorylineHeadRow,
): MainAgentStorylineCommitResult {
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
        FROM narrative_main_agent_storyline_commits
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(input.projectId, input.idempotencyKey) as CommitReceiptRow | undefined;
    if (receipt !== undefined) {
      if (receipt.inputHash !== inputHash) {
        throw new NarrativeError('CONFLICT', '同一个故事线修改键已用于其他内容。');
      }
      return mainAgentStorylineCommitResultSchema.parse(JSON.parse(receipt.resultJson));
    }

    const currentHead = readHead(database, input.projectId);
    if (
      currentHead.storyDesignVersionId !== head.storyDesignVersionId ||
      currentHead.characterDesignVersionId !== head.characterDesignVersionId ||
      currentHead.knowledgeRevisionId !== head.knowledgeRevisionId
    ) {
      throw new NarrativeError('CONFLICT', '故事、人物或知识图谱在故事线保存期间已更新。');
    }

    const previousVersion = database
      .prepare(
        `SELECT current_storyline_design_version_id AS storylineDesignVersionId
        FROM narrative_storyline_design_bindings WHERE narrative_project_id = ?`,
      )
      .get(head.narrativeProjectId) as { readonly storylineDesignVersionId: string } | undefined;
    const existingEvents = readExistingEvents(database, previousVersion?.storylineDesignVersionId);
    const existingByKey = new Map(existingEvents.map((event) => [event.eventKey, event.eventId]));
    const characters = readCharacterBindings(database, head.characterDesignVersionId);
    const characterNodeIds = new Map(
      characters.map((character) => [character.characterKey, character.nodeId]),
    );
    const version = (
      database
        .prepare(
          `SELECT COALESCE(MAX(version), 0) + 1 AS version
          FROM narrative_storyline_design_versions WHERE narrative_project_id = ?`,
        )
        .get(head.narrativeProjectId) as { readonly version: number }
    ).version;
    const committedAt = new Date().toISOString();
    const storylineDesignVersionId = randomUUID();
    const knowledgeRevisionId = randomUUID();
    const changeSetId = randomUUID();
    database
      .prepare(
        `INSERT INTO narrative_storyline_design_versions (
          storyline_design_version_id, narrative_project_id, story_design_version_id,
          character_design_version_id, version, content_json, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        storylineDesignVersionId,
        head.narrativeProjectId,
        head.storyDesignVersionId,
        head.characterDesignVersionId,
        version,
        JSON.stringify(content),
        committedAt,
      );
    database
      .prepare(
        `INSERT INTO story_knowledge_canon_revisions (
          revision_id, project_id, branch_id, parent_revision_id, sequence,
          status, ontology_package_id, created_at
        ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`,
      )
      .run(
        knowledgeRevisionId,
        input.projectId,
        head.knowledgeBranchId,
        head.knowledgeRevisionId,
        head.knowledgeSequence + 1,
        STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
        committedAt,
      );

    const orderedEvents = content.events.toSorted(compareEvents);
    const eventIds = new Map<string, string>();
    for (const event of orderedEvents) {
      eventIds.set(
        event.eventKey,
        existingByKey.get(event.eventKey) ??
          stableUuid(`${input.projectId}:storyline-event:${event.eventKey}`),
      );
    }
    const evidenceIds: string[] = [];
    for (const [index, event] of orderedEvents.entries()) {
      const eventId = requireMapValue(eventIds, event.eventKey, '事件');
      if (
        database.prepare('SELECT 1 FROM story_knowledge_events WHERE event_id = ?').get(eventId) ===
        undefined
      ) {
        database
          .prepare(
            `INSERT INTO story_knowledge_events (event_id, project_id, created_revision_id)
            VALUES (?, ?, ?)`,
          )
          .run(eventId, input.projectId, knowledgeRevisionId);
      }
      const eventRevisionId = randomUUID();
      const eventVersion = (
        database
          .prepare(
            `SELECT COALESCE(MAX(version), 0) + 1 AS version
            FROM story_knowledge_event_revisions WHERE event_id = ?`,
          )
          .get(eventId) as { readonly version: number }
      ).version;
      database
        .prepare(
          `INSERT INTO story_knowledge_event_revisions (
            event_revision_id, event_id, revision_id, version, event_type_key,
            ontology_package_id, title, summary, location_node_id,
            world_start_ordinal, world_end_ordinal,
            discourse_start_ordinal, discourse_end_ordinal
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        )
        .run(
          eventRevisionId,
          eventId,
          knowledgeRevisionId,
          eventVersion,
          `nos.event.${event.eventType}`,
          STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID,
          `第${String(event.episodeNumber)}集 · ${event.title}`,
          eventProjectionSummary(event),
          index,
          index + 1,
          index,
          index + 1,
        );
      const insertParticipant = database.prepare(
        `INSERT INTO story_knowledge_event_participants (
          event_revision_id, node_id, role_key, ordinal
        ) VALUES (?, ?, ?, ?)`,
      );
      event.participants.forEach((participant, ordinal) => {
        insertParticipant.run(
          eventRevisionId,
          requireMapValue(characterNodeIds, participant.characterKey, '人物'),
          `nos.role.event.${participant.role}`,
          ordinal,
        );
      });
      const insertCause = database.prepare(
        `INSERT INTO story_knowledge_event_causes (
          event_revision_id, predecessor_event_id
        ) VALUES (?, ?)`,
      );
      event.predecessorEventKeys.forEach((predecessorKey) => {
        insertCause.run(eventRevisionId, requireMapValue(eventIds, predecessorKey, '前因事件'));
      });
      const evidenceId = randomUUID();
      database
        .prepare(
          `INSERT INTO story_knowledge_evidence (
            evidence_id, project_id, kind, note, artifact_revision_id,
            content_hash, locator_label, created_revision_id
          ) VALUES (?, ?, 'author_decision', ?, NULL, NULL, NULL, ?)`,
        )
        .run(
          evidenceId,
          input.projectId,
          `主 Agent 正式故事线：${event.trigger} → ${event.outcome}`,
          knowledgeRevisionId,
        );
      database
        .prepare(
          `INSERT INTO story_knowledge_event_revision_evidence (
            event_revision_id, evidence_id
          ) VALUES (?, ?)`,
        )
        .run(eventRevisionId, evidenceId);
      database
        .prepare(
          `INSERT INTO narrative_storyline_event_members (
            storyline_design_version_id, event_key, event_id, event_revision_id
          ) VALUES (?, ?, ?, ?)`,
        )
        .run(storylineDesignVersionId, event.eventKey, eventId, eventRevisionId);
      evidenceIds.push(evidenceId);
    }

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
        head.knowledgeBranchId,
        head.knowledgeRevisionId,
        knowledgeRevisionId,
        randomUUID(),
        stableUuid(`${input.idempotencyKey}:storyline-knowledge`),
        inputHash,
        input.instruction,
        '主 Agent 正式故事线同步到知识图谱',
        JSON.stringify({
          effectIds: [],
          eventIds: [...eventIds.values()],
          evidenceIds,
          factIds: [],
          nodeIds: [],
          relationshipIds: [],
        }),
        committedAt,
      );
    const updatedKnowledge = database
      .prepare(
        `UPDATE story_knowledge_project_heads SET current_revision_id = ?, updated_at = ?
        WHERE project_id = ? AND branch_id = ? AND current_revision_id = ?`,
      )
      .run(
        knowledgeRevisionId,
        committedAt,
        input.projectId,
        head.knowledgeBranchId,
        head.knowledgeRevisionId,
      ).changes;
    if (updatedKnowledge !== 1) {
      throw new NarrativeError('CONFLICT', '知识图谱在故事线保存期间发生变化。');
    }
    database
      .prepare(
        `INSERT INTO narrative_storyline_design_bindings (
          narrative_project_id, current_storyline_design_version_id
        ) VALUES (?, ?)
        ON CONFLICT(narrative_project_id) DO UPDATE SET
          current_storyline_design_version_id = excluded.current_storyline_design_version_id`,
      )
      .run(head.narrativeProjectId, storylineDesignVersionId);

    const result = mainAgentStorylineCommitResultSchema.parse({
      committedAt,
      completionLevel: 'formal_storyline',
      episodeCount: new Set(content.events.map((event) => event.episodeNumber)).size,
      eventCount: content.events.length,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
      version,
    });
    database
      .prepare(
        `INSERT INTO narrative_main_agent_storyline_commits (
          commit_id, project_id, idempotency_key, input_hash, skill_name, skill_version,
          provider_id, model_id, from_story_knowledge_revision_id,
          to_story_knowledge_revision_id, to_storyline_design_version_id,
          result_json, committed_at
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
        head.knowledgeRevisionId,
        knowledgeRevisionId,
        storylineDesignVersionId,
        JSON.stringify(result),
        committedAt,
      );
    return result;
  })();
}

function readExistingEvents(
  database: Database.Database,
  storylineDesignVersionId: string | undefined,
): readonly ExistingEventRow[] {
  if (storylineDesignVersionId === undefined) return [];
  return database
    .prepare(
      `SELECT event_key AS eventKey, event_id AS eventId
      FROM narrative_storyline_event_members WHERE storyline_design_version_id = ?`,
    )
    .all(storylineDesignVersionId) as readonly ExistingEventRow[];
}

function readCharacterBindings(
  database: Database.Database,
  characterDesignVersionId: string,
): readonly CharacterBindingRow[] {
  return database
    .prepare(
      `SELECT character_key AS characterKey, story_entity_id AS nodeId
      FROM narrative_character_design_members WHERE character_design_version_id = ?`,
    )
    .all(characterDesignVersionId) as readonly CharacterBindingRow[];
}

function eventProjectionSummary(event: MainAgentStorylineDesignContent['events'][number]): string {
  const stateChanges = event.stateChanges
    .map((change) => `${change.kind}：${change.before ?? '未建立'} → ${change.after}`)
    .join('；');
  const knowledge = [
    event.knowledgeChange.audienceLearns.length > 0
      ? `观众得知：${event.knowledgeChange.audienceLearns.join('、')}`
      : '',
    ...event.knowledgeChange.characterUpdates.map(
      (update) =>
        `${update.characterKey}得知：${update.learns.join('、') || '无'}；放弃误判：${update.discardsBeliefs.join('、') || '无'}`,
    ),
    ...event.knowledgeChange.withheld.map(
      (item) => `仍对${item.fromCharacterKeys.join('、')}隐瞒：${item.fact}`,
    ),
  ]
    .filter((item) => item.length > 0)
    .join('；');
  return [
    `目标：${event.objective}`,
    `触发：${event.trigger}`,
    `行动：${event.action}`,
    `转折：${event.turn}`,
    `结果：${event.outcome}`,
    `风险：${event.stakes}`,
    `状态变化：${stateChanges}`,
    knowledge.length > 0 ? `信息边界：${knowledge}` : '',
    event.episodeEndHook === null ? '' : `集尾：${event.episodeEndHook}`,
  ]
    .filter((item) => item.length > 0)
    .join('\n')
    .slice(0, 2_000);
}

function compareEvents(
  left: MainAgentStorylineDesignContent['events'][number],
  right: MainAgentStorylineDesignContent['events'][number],
): number {
  return (
    left.episodeNumber - right.episodeNumber ||
    left.sequenceInEpisode - right.sequenceInEpisode ||
    left.eventKey.localeCompare(right.eventKey)
  );
}

function requireMapValue(values: ReadonlyMap<string, string>, key: string, label: string): string {
  const value = values.get(key);
  if (value === undefined) {
    throw new NarrativeError('VALIDATION_ERROR', `${label} ${key} 不存在。`);
  }
  return value;
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
