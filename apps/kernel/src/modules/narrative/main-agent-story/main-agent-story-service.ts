import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  completeStoryDocumentSchema,
  mainAgentStoryCommitResultSchema,
  mainAgentStoryDesignContentSchema,
  storyCoreDocumentSchema,
  type MainAgentStoryCommitResult,
  type MainAgentStoryDesignContent,
  type NarrativeCommitMainAgentStoryCoreRequest,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import Database from 'better-sqlite3';

import type { ProjectScopeResolver } from '../application/ports';
import { storyCoreInstructionQualityErrorCode } from '../agent/story-output-contract';
import { NarrativeError } from '../domain/narrative';
import { completeStoryQualityError } from './complete-story-quality';

const MIGRATION_ID = '0061_project_complete_story_design';

interface StoryHeadRow {
  readonly canonScopeId: string;
  readonly currentStoryBaselineId: string;
  readonly mainBranchId: string;
  readonly mainRealityFrameId: string;
  readonly narrativeProjectId: string;
  readonly ontologyReleaseId: string;
}

interface CommitReceiptRow {
  readonly inputHash: string;
  readonly resultJson: string;
}

interface DeliveryTargetRow {
  readonly structureKind: 'series' | 'single';
  readonly targetEpisodeCount: number | null;
}

export class MainAgentStoryService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
    },
  ) {}

  public async commit(
    input: NarrativeCommitMainAgentStoryCoreRequest['payload'],
  ): Promise<MainAgentStoryCommitResult> {
    const content = validateContent(input.content);
    const qualityErrorCode = storyCoreInstructionQualityErrorCode(content, input.instruction);
    if (qualityErrorCode !== null) {
      throw new NarrativeError('VALIDATION_ERROR', `故事核心未满足用户约束：${qualityErrorCode}`);
    }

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
        throw new NarrativeError('DEPENDENCY_ERROR', '主 Agent 故事存储尚未就绪。');
      }
      const deliveryTarget = database
        .prepare(
          `SELECT v.structure_kind AS structureKind,
            v.target_episode_count AS targetEpisodeCount
          FROM delivery_classification_bindings b
          JOIN delivery_classification_versions v
            ON v.delivery_classification_version_id = b.current_delivery_classification_version_id
          WHERE b.project_id = ?`,
        )
        .get(input.projectId) as DeliveryTargetRow | undefined;
      if (deliveryTarget === undefined) {
        throw new NarrativeError('DEPENDENCY_ERROR', '项目体量设置不存在。');
      }
      const expectedEpisodeCount =
        deliveryTarget.structureKind === 'series' ? deliveryTarget.targetEpisodeCount : 1;
      if (expectedEpisodeCount === null) {
        throw new NarrativeError('DEPENDENCY_ERROR', '项目集数设置不完整。');
      }
      const completeStoryError = completeStoryQualityError(
        content,
        input.instruction,
        expectedEpisodeCount,
      );
      if (completeStoryError !== null) {
        throw new NarrativeError('VALIDATION_ERROR', completeStoryError);
      }
      const result = commitStory(database, input, content);
      this.options.logger.info('narrative.main-agent-story-committed', {
        projectId: input.projectId,
        skillName: input.skillName,
        version: result.version,
      });
      return result;
    } catch (error) {
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', '主 Agent 无法保存正式故事。', false, {
        cause: error,
      });
    } finally {
      database.close();
    }
  }
}

function validateContent(value: unknown): MainAgentStoryDesignContent {
  try {
    return mainAgentStoryDesignContentSchema.parse(value);
  } catch (error) {
    throw new NarrativeError('VALIDATION_ERROR', '完整故事设计不完整，请补全后重试。', false, {
      cause: error,
    });
  }
}

function commitStory(
  database: Database.Database,
  input: NarrativeCommitMainAgentStoryCoreRequest['payload'],
  content: MainAgentStoryDesignContent,
): MainAgentStoryCommitResult {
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
        FROM narrative_main_agent_story_commits
        WHERE project_id = ? AND idempotency_key = ?`,
      )
      .get(input.projectId, input.idempotencyKey) as CommitReceiptRow | undefined;
    if (receipt !== undefined) {
      if (receipt.inputHash !== inputHash) {
        throw new NarrativeError('CONFLICT', '同一个故事修改键已用于其他内容。');
      }
      return mainAgentStoryCommitResultSchema.parse(JSON.parse(receipt.resultJson) as unknown);
    }

    const head = database
      .prepare(
        `SELECT n.narrative_project_id AS narrativeProjectId,
          n.current_story_baseline_id AS currentStoryBaselineId,
          n.target_canon_scope_id AS canonScopeId,
          n.main_branch_id AS mainBranchId,
          n.ontology_version_key AS ontologyReleaseId,
          b.main_reality_frame_id AS mainRealityFrameId
        FROM narrative_projects n
        JOIN story_baselines b ON b.story_baseline_id = n.current_story_baseline_id
        WHERE n.project_id = ?`,
      )
      .get(input.projectId) as StoryHeadRow | undefined;
    if (head === undefined) {
      throw new NarrativeError('CONFLICT', '项目尚未建立正式故事。');
    }
    if (content.storyCore === undefined) {
      throw new NarrativeError('VALIDATION_ERROR', '故事核心正文不能为空。');
    }

    const versions = database
      .prepare(
        `SELECT
          COALESCE((SELECT MAX(version) FROM story_design_versions
            WHERE narrative_project_id = ?), 0) + 1 AS designVersion,
          COALESCE((SELECT MAX(version) FROM story_baselines
            WHERE narrative_project_id = ?), 0) + 1 AS baselineVersion`,
      )
      .get(head.narrativeProjectId, head.narrativeProjectId) as {
      readonly baselineVersion: number;
      readonly designVersion: number;
    };
    const storyDesignVersionId = randomUUID();
    const storyBaselineId = randomUUID();
    const committedAt = new Date().toISOString();

    database
      .prepare(
        `INSERT INTO story_design_versions (
          story_design_version_id, narrative_project_id, version, title, logline,
          theme_direction, story_core_json, complete_story_json, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'user', ?)`,
      )
      .run(
        storyDesignVersionId,
        head.narrativeProjectId,
        versions.designVersion,
        content.title,
        content.logline,
        content.themeDirection,
        JSON.stringify(storyCoreDocumentSchema.parse(content.storyCore)),
        JSON.stringify(completeStoryDocumentSchema.parse(content.completeStory)),
        committedAt,
      );
    database
      .prepare(
        `INSERT INTO story_baselines (
          story_baseline_id, narrative_project_id, canon_scope_id,
          story_design_version_id, version, main_branch_id, main_reality_frame_id,
          ontology_version_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        storyBaselineId,
        head.narrativeProjectId,
        head.canonScopeId,
        storyDesignVersionId,
        versions.baselineVersion,
        head.mainBranchId,
        head.mainRealityFrameId,
        head.ontologyReleaseId,
        committedAt,
      );
    database
      .prepare(
        `INSERT INTO story_graph_baselines (
          story_baseline_id, narrative_project_id, canon_scope_id,
          parent_story_baseline_id, fact_change_set_id, main_branch_id,
          main_reality_frame_id, ontology_release_id
        ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
      )
      .run(
        storyBaselineId,
        head.narrativeProjectId,
        head.canonScopeId,
        head.currentStoryBaselineId,
        head.mainBranchId,
        head.mainRealityFrameId,
        head.ontologyReleaseId,
      );
    copyBaselineMembership(database, head.currentStoryBaselineId, storyBaselineId);

    const updated = database
      .prepare(
        `UPDATE narrative_projects
        SET current_story_design_version_id = ?, current_story_baseline_id = ?
        WHERE narrative_project_id = ? AND current_story_baseline_id = ?`,
      )
      .run(
        storyDesignVersionId,
        storyBaselineId,
        head.narrativeProjectId,
        head.currentStoryBaselineId,
      ).changes;
    if (updated !== 1) {
      throw new NarrativeError('CONFLICT', '故事在保存期间已被其他修改更新。');
    }

    const result = mainAgentStoryCommitResultSchema.parse({
      committedAt,
      completionLevel: 'full_story_design',
      episodeCount: content.completeStory.episodes.length,
      logline: content.logline,
      skillName: input.skillName,
      skillVersion: input.skillVersion,
      themeDirection: content.themeDirection,
      title: content.title,
      version: versions.designVersion,
    });
    database
      .prepare(
        `INSERT INTO narrative_main_agent_story_commits (
          commit_id, project_id, idempotency_key, input_hash, skill_name, skill_version,
          provider_id, model_id, from_story_baseline_id, to_story_baseline_id,
          to_story_design_version_id, result_json, committed_at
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
        storyDesignVersionId,
        JSON.stringify(result),
        committedAt,
      );
    return result;
  })();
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
