import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  completeStoryDocumentSchema,
  mainAgentCharacterDesignContentSchema,
  mainAgentScreenplayCommitResultSchema,
  mainAgentScreenplayEpisodeDraftSchema,
  mainAgentScreenplayEpisodeContentSchema,
  mainAgentStorylineDesignContentSchema,
  plotPlanDraftSchema,
  structuredScriptDraftSchema,
  type MainAgentCharacterDesignContent,
  type MainAgentScreenplayCommitResult,
  type MainAgentScreenplayEpisodeContent,
  type MainAgentStorylineDesignContent,
  type NarrativeCommitMainAgentScreenplayEpisodeRequest,
  type PlotPlanDraft,
  type PlotPlanVersion,
  type StructuredScriptDraft,
  type StructuredScriptVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';
import Database from 'better-sqlite3';

import type { NarrativePlotService } from '../application/narrative-plot-service';
import type { ProjectScopeResolver } from '../application/ports';
import type { StructuredScriptService } from '../application/structured-script-service';
import { NarrativeError } from '../domain/narrative';

interface ScreenplayHead {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly characterDesign: MainAgentCharacterDesignContent;
  readonly characterIds: ReadonlyMap<string, string>;
  readonly completeStory: ReturnType<typeof completeStoryDocumentSchema.parse>;
  readonly narrativeProjectId: string;
  readonly realityFrameId: string;
  readonly storyBaselineId: string;
  readonly storyline: MainAgentStorylineDesignContent;
  readonly storylineDesignVersionId: string;
  readonly targetEpisodeDurationSeconds: number;
  readonly themeDirection: string;
}

interface ScriptSaveTarget {
  readonly expectedCurrentStructuredScriptVersionId: string | null;
  readonly narrativeRealizationId: string | null;
}

interface CompatibleEpisodeMapping {
  readonly beatContractIds: ReadonlyMap<string, string>;
  readonly currentEpisodeContractId: string;
  readonly episodeNumber: number;
  readonly previousEpisodeContractId: string;
  readonly sceneContractIds: ReadonlyMap<string, string>;
}

interface CarryForwardSource {
  readonly narrativeRealizationId: string;
  readonly structuredScriptVersionId: string;
}

const SCREENPLAY_BRIDGE_CONTRACT_VERSION = 2;

export class MainAgentScreenplayService {
  public constructor(
    private readonly options: {
      readonly logger: Logger;
      readonly plots: NarrativePlotService;
      readonly projectScopes: ProjectScopeResolver;
      readonly scripts: StructuredScriptService;
    },
  ) {}

  public async commit(
    input: NarrativeCommitMainAgentScreenplayEpisodeRequest['payload'],
  ): Promise<MainAgentScreenplayCommitResult> {
    const draft = mainAgentScreenplayEpisodeDraftSchema.parse(input.content);
    try {
      const head = await this.#readHead(input.projectId);
      const storyEpisode = head.completeStory.episodes.find(
        (episode) => episode.episodeNumber === draft.episodeNumber,
      );
      if (storyEpisode === undefined) {
        throw new NarrativeError(
          'VALIDATION_ERROR',
          `正式故事中没有第 ${String(draft.episodeNumber)} 集。`,
        );
      }
      const content = mainAgentScreenplayEpisodeContentSchema.parse({
        ...draft,
        title: storyEpisode.title,
      });
      validateEpisodeContent(content, head);
      const plot = await this.#ensurePlot(input.projectId, head);
      const episode = plot.episodeContracts.find(
        (candidate) => candidate.episodeNumber === content.episodeNumber,
      );
      if (episode === undefined) {
        throw new NarrativeError(
          'DEPENDENCY_ERROR',
          `正式剧情规划中没有第 ${String(content.episodeNumber)} 集。`,
        );
      }
      const target = await this.#readScriptTarget(
        input.projectId,
        episode.episodeContractId,
        input.idempotencyKey,
      );
      const script = await this.options.scripts.save({
        branchId: head.branchId,
        canonScopeId: head.canonScopeId,
        expectedCurrentStructuredScriptVersionId: target.expectedCurrentStructuredScriptVersionId,
        idempotencyKey: input.idempotencyKey,
        narrativeRealizationId: target.narrativeRealizationId,
        plotPlanVersionId: plot.plotPlanVersionId,
        projectId: input.projectId,
        realityFrameId: head.realityFrameId,
        reason: clipReason(input.instruction),
        script: compileScript(input, content, head, plot),
        storyBaselineId: head.storyBaselineId,
      });
      await this.#bindEpisode(
        input.projectId,
        episode.episodeContractId,
        script.narrativeRealizationId,
        script.createdAt,
      );
      const result = mainAgentScreenplayCommitResultSchema.parse({
        actionBlockCount: script.actionBlocks.length,
        committedAt: script.createdAt,
        completionLevel: 'formal_episode_script',
        dialogueLineCount: script.dialogueLines.length,
        episodeNumber: content.episodeNumber,
        performanceBeatCount: script.performanceBeats.length,
        sceneCount: script.scenes.length,
        skillName: input.skillName,
        skillVersion: input.skillVersion,
        version: script.version,
      });
      this.options.logger.info('narrative.main-agent-screenplay-episode-committed', {
        episodeNumber: content.episodeNumber,
        projectId: input.projectId,
        sceneCount: result.sceneCount,
        version: result.version,
      });
      return result;
    } catch (error) {
      this.options.logger.error('narrative.main-agent-screenplay-episode-failed', {
        episodeNumber: draft.episodeNumber,
        message: error instanceof Error ? error.message : String(error),
        projectId: input.projectId,
      });
      if (error instanceof NarrativeError) throw error;
      throw new NarrativeError('INTERNAL_ERROR', '主 Agent 无法保存正式分集剧本。', false, {
        cause: error,
      });
    }
  }

  async #readHead(projectId: string): Promise<ScreenplayHead> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const row = database
        .prepare(
          `SELECT narrative.narrative_project_id AS narrativeProjectId,
            narrative.current_story_baseline_id AS storyBaselineId,
            narrative.target_canon_scope_id AS canonScopeId,
            baseline.main_branch_id AS branchId,
            baseline.main_reality_frame_id AS realityFrameId,
            story.complete_story_json AS completeStoryJson,
            COALESCE(story.theme_direction, story.logline) AS themeDirection,
            character.character_design_version_id AS characterDesignVersionId,
            character.content_json AS characterDesignJson,
            storyline.storyline_design_version_id AS storylineDesignVersionId,
            storyline.content_json AS storylineJson,
            COALESCE(classification.target_episode_duration_seconds, 60)
              AS targetEpisodeDurationSeconds
          FROM narrative_projects narrative
          JOIN story_baselines baseline
            ON baseline.story_baseline_id = narrative.current_story_baseline_id
          JOIN story_design_versions story
            ON story.story_design_version_id = baseline.story_design_version_id
          JOIN narrative_character_design_bindings character_binding
            ON character_binding.narrative_project_id = narrative.narrative_project_id
          JOIN narrative_character_design_versions character
            ON character.character_design_version_id =
              character_binding.current_character_design_version_id
          JOIN narrative_storyline_design_bindings storyline_binding
            ON storyline_binding.narrative_project_id = narrative.narrative_project_id
          JOIN narrative_storyline_design_versions storyline
            ON storyline.storyline_design_version_id =
              storyline_binding.current_storyline_design_version_id
          JOIN delivery_classification_bindings classification_binding
            ON classification_binding.project_id = narrative.project_id
          JOIN delivery_classification_versions classification
            ON classification.delivery_classification_version_id =
              classification_binding.current_delivery_classification_version_id
          WHERE narrative.project_id = ?`,
        )
        .get(projectId) as
        | {
            readonly branchId: string;
            readonly canonScopeId: string;
            readonly characterDesignJson: string;
            readonly characterDesignVersionId: string;
            readonly completeStoryJson: string | null;
            readonly narrativeProjectId: string;
            readonly realityFrameId: string;
            readonly storyBaselineId: string;
            readonly storylineDesignVersionId: string;
            readonly storylineJson: string;
            readonly targetEpisodeDurationSeconds: number;
            readonly themeDirection: string;
          }
        | undefined;
      if (row === undefined || row.completeStoryJson === null) {
        throw new NarrativeError(
          'DEPENDENCY_ERROR',
          '请先完成正式故事、人物和故事线，再写分集剧本。',
        );
      }
      const characterRows = database
        .prepare(
          `SELECT character_key AS characterKey, story_entity_id AS storyEntityId
          FROM narrative_character_design_members WHERE character_design_version_id = ?`,
        )
        .all(row.characterDesignVersionId) as readonly {
        readonly characterKey: string;
        readonly storyEntityId: string;
      }[];
      return {
        branchId: row.branchId,
        canonScopeId: row.canonScopeId,
        characterDesign: mainAgentCharacterDesignContentSchema.parse(
          JSON.parse(row.characterDesignJson),
        ),
        characterIds: new Map(
          characterRows.map((character) => [character.characterKey, character.storyEntityId]),
        ),
        completeStory: completeStoryDocumentSchema.parse(JSON.parse(row.completeStoryJson)),
        narrativeProjectId: row.narrativeProjectId,
        realityFrameId: row.realityFrameId,
        storyBaselineId: row.storyBaselineId,
        storyline: mainAgentStorylineDesignContentSchema.parse(JSON.parse(row.storylineJson)),
        storylineDesignVersionId: row.storylineDesignVersionId,
        targetEpisodeDurationSeconds: row.targetEpisodeDurationSeconds,
        themeDirection: row.themeDirection,
      };
    } finally {
      database.close();
    }
  }

  async #ensurePlot(projectId: string, head: ScreenplayHead): Promise<PlotPlanVersion> {
    const current = await this.options.plots.get({ plotPlanVersionId: null, projectId });
    if (
      current.currentVersion !== null &&
      isCurrentBridge(current.currentVersion, projectId, head)
    ) {
      const previous = await this.#readPreviousPlot(projectId, current.currentVersion);
      await this.#carryForwardCompatibleEpisodes(projectId, previous, current.currentVersion);
      return current.currentVersion;
    }
    const published = await this.options.plots.publish({
      branchId: head.branchId,
      canonScopeId: head.canonScopeId,
      expectedCurrentPlotPlanVersionId: current.currentVersion?.plotPlanVersionId ?? null,
      idempotencyKey: stableUuid(
        `${projectId}:main-agent-screenplay-plot:v${String(SCREENPLAY_BRIDGE_CONTRACT_VERSION)}:${head.storylineDesignVersionId}:${head.storyBaselineId}`,
      ),
      plan: buildBridgePlot(projectId, head),
      projectId,
      realityFrameId: head.realityFrameId,
      reason: '由正式故事线建立主 Agent 分集剧本契约。',
      storyBaselineId: head.storyBaselineId,
    });
    await this.#carryForwardCompatibleEpisodes(projectId, current.currentVersion, published);
    return published;
  }

  async #readPreviousPlot(
    projectId: string,
    current: PlotPlanVersion,
  ): Promise<PlotPlanVersion | null> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const previousId = database
        .prepare(
          `SELECT from_plot_plan_version_id
          FROM narrative_plot_change_sets WHERE to_plot_plan_version_id = ?`,
        )
        .pluck()
        .get(current.plotPlanVersionId) as string | null | undefined;
      if (previousId === null || previousId === undefined) return null;
      return (await this.options.plots.get({ plotPlanVersionId: previousId, projectId }))
        .currentVersion;
    } finally {
      database.close();
    }
  }

  async #carryForwardCompatibleEpisodes(
    projectId: string,
    previous: PlotPlanVersion | null,
    current: PlotPlanVersion,
  ): Promise<void> {
    if (previous === null || previous.plotPlanVersionId === current.plotPlanVersionId) return;
    for (const episode of current.episodeContracts) {
      const mapping = compatibleEpisodeMapping(previous, current, episode.episodeNumber);
      if (mapping === null) continue;
      const source = await this.#readCarryForwardSource(projectId, mapping);
      if (source === null) continue;
      const collection = await this.options.scripts.get({
        narrativeRealizationId: source.narrativeRealizationId,
        projectId,
        structuredScriptVersionId: null,
      });
      const script = collection.items[0];
      if (script === undefined) continue;
      const carried = await this.options.scripts.save({
        branchId: current.branchId,
        canonScopeId: current.canonScopeId,
        expectedCurrentStructuredScriptVersionId: source.structuredScriptVersionId,
        idempotencyKey: stableUuid(
          `${projectId}:screenplay-carry:${script.structuredScriptVersionId}:${current.plotPlanVersionId}`,
        ),
        narrativeRealizationId: source.narrativeRealizationId,
        plotPlanVersionId: current.plotPlanVersionId,
        projectId,
        realityFrameId: current.realityFrameId,
        reason: `故事线本次修改未影响第 ${String(mapping.episodeNumber)} 集，自动沿用已确认的正式剧本。`,
        script: remapScriptToCurrentPlot(script, mapping),
        storyBaselineId: current.storyBaseline.storyBaselineId,
      });
      await this.#moveEpisodeBinding(
        projectId,
        mapping,
        source.narrativeRealizationId,
        carried.createdAt,
      );
      this.options.logger.info('narrative.main-agent-screenplay-episode-carried-forward', {
        episodeNumber: mapping.episodeNumber,
        fromPlotPlanVersionId: previous.plotPlanVersionId,
        projectId,
        toPlotPlanVersionId: current.plotPlanVersionId,
      });
    }
  }

  async #readCarryForwardSource(
    projectId: string,
    mapping: CompatibleEpisodeMapping,
  ): Promise<CarryForwardSource | null> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const currentBinding = database
        .prepare(
          `SELECT 1 FROM narrative_screenplay_episode_bindings
          WHERE project_id = ? AND episode_contract_id = ?`,
        )
        .get(projectId, mapping.currentEpisodeContractId);
      if (currentBinding !== undefined) return null;
      return (
        (database
          .prepare(
            `SELECT binding.narrative_realization_id AS narrativeRealizationId,
              script.current_structured_script_version_id AS structuredScriptVersionId
            FROM narrative_screenplay_episode_bindings binding
            JOIN narrative_structured_scripts script
              ON script.narrative_realization_id = binding.narrative_realization_id
            WHERE binding.project_id = ? AND binding.episode_contract_id = ?`,
          )
          .get(projectId, mapping.previousEpisodeContractId) as CarryForwardSource | undefined) ??
        null
      );
    } finally {
      database.close();
    }
  }

  async #moveEpisodeBinding(
    projectId: string,
    mapping: CompatibleEpisodeMapping,
    narrativeRealizationId: string,
    at: string,
  ): Promise<void> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    try {
      const moved = database
        .prepare(
          `UPDATE narrative_screenplay_episode_bindings
          SET episode_contract_id = ?, updated_at = ?
          WHERE project_id = ? AND episode_contract_id = ? AND narrative_realization_id = ?
            AND NOT EXISTS (
              SELECT 1 FROM narrative_screenplay_episode_bindings current
              WHERE current.project_id = ? AND current.episode_contract_id = ?
            )`,
        )
        .run(
          mapping.currentEpisodeContractId,
          at,
          projectId,
          mapping.previousEpisodeContractId,
          narrativeRealizationId,
          projectId,
          mapping.currentEpisodeContractId,
        );
      if (moved.changes !== 1) {
        throw new NarrativeError('CONFLICT', '分集剧本绑定已被并发修改，请重试。');
      }
    } finally {
      database.close();
    }
  }

  async #readScriptTarget(
    projectId: string,
    episodeContractId: string,
    idempotencyKey: string,
  ): Promise<ScriptSaveTarget> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'), {
      readonly: true,
    });
    try {
      const receipt = database
        .prepare(
          `SELECT version.narrative_realization_id AS narrativeRealizationId,
            changes.from_structured_script_version_id AS expectedCurrentStructuredScriptVersionId
          FROM narrative_script_commands command
          JOIN narrative_structured_script_versions version
            ON version.structured_script_version_id = command.result_structured_script_version_id
          JOIN narrative_script_change_sets changes
            ON changes.to_structured_script_version_id = command.result_structured_script_version_id
          WHERE command.idempotency_key = ?`,
        )
        .get(idempotencyKey) as
        | {
            readonly expectedCurrentStructuredScriptVersionId: string | null;
            readonly narrativeRealizationId: string;
          }
        | undefined;
      if (receipt !== undefined) {
        return {
          expectedCurrentStructuredScriptVersionId:
            receipt.expectedCurrentStructuredScriptVersionId,
          narrativeRealizationId:
            receipt.expectedCurrentStructuredScriptVersionId === null
              ? null
              : receipt.narrativeRealizationId,
        };
      }
      const binding = database
        .prepare(
          `SELECT binding.narrative_realization_id AS narrativeRealizationId,
            script.current_structured_script_version_id AS expectedCurrentStructuredScriptVersionId
          FROM narrative_screenplay_episode_bindings binding
          JOIN narrative_structured_scripts script
            ON script.narrative_realization_id = binding.narrative_realization_id
          WHERE binding.project_id = ? AND binding.episode_contract_id = ?`,
        )
        .get(projectId, episodeContractId) as ScriptSaveTarget | undefined;
      return (
        binding ?? {
          expectedCurrentStructuredScriptVersionId: null,
          narrativeRealizationId: null,
        }
      );
    } finally {
      database.close();
    }
  }

  async #bindEpisode(
    projectId: string,
    episodeContractId: string,
    narrativeRealizationId: string,
    at: string,
  ): Promise<void> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    const database = new Database(path.join(scope.projectRoot, 'project.sqlite'));
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    try {
      database
        .prepare(
          `INSERT INTO narrative_screenplay_episode_bindings (
            project_id, episode_contract_id, narrative_realization_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(project_id, episode_contract_id) DO UPDATE SET
            narrative_realization_id = excluded.narrative_realization_id,
            updated_at = excluded.updated_at`,
        )
        .run(projectId, episodeContractId, narrativeRealizationId, at, at);
    } finally {
      database.close();
    }
  }
}

function validateEpisodeContent(
  content: MainAgentScreenplayEpisodeContent,
  head: ScreenplayHead,
): void {
  const storyEpisode = head.completeStory.episodes.find(
    (episode) => episode.episodeNumber === content.episodeNumber,
  );
  if (storyEpisode === undefined) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      `正式故事中没有第 ${String(content.episodeNumber)} 集。`,
    );
  }
  const events = episodeEvents(head.storyline, content.episodeNumber);
  const receivedKeys = content.scenes.map(legacyStorylineEventKey);
  const expectedKeys = events.map((event) => event.eventKey);
  if (
    receivedKeys.length !== expectedKeys.length ||
    receivedKeys.some((eventKey, index) => eventKey !== expectedKeys[index])
  ) {
    throw new NarrativeError(
      'VALIDATION_ERROR',
      `第 ${String(content.episodeNumber)} 集必须按正式故事线顺序逐事件落成场景：${expectedKeys.join('、')}。`,
    );
  }
  let hasDialogue = false;
  content.scenes.forEach((scene, sceneIndex) => {
    if (!scene.elements.some((element) => element.kind === 'action')) {
      throw new NarrativeError(
        'VALIDATION_ERROR',
        `第 ${String(sceneIndex + 1)} 场必须包含可见动作。`,
      );
    }
    const participants = new Set(events[sceneIndex]!.participants.map((item) => item.characterKey));
    for (const element of scene.elements) {
      const characterKeys =
        element.kind === 'dialogue'
          ? [element.characterKey]
          : element.kind === 'performance'
            ? element.characterKeys
            : [];
      if (element.kind === 'dialogue') hasDialogue = true;
      for (const characterKey of characterKeys) {
        if (!head.characterIds.has(characterKey)) {
          throw new NarrativeError(
            'VALIDATION_ERROR',
            `剧本引用了正式人物设计中不存在的人物 ${characterKey}。`,
          );
        }
        if (!participants.has(characterKey)) {
          throw new NarrativeError(
            'VALIDATION_ERROR',
            `人物 ${characterKey} 不在场景 ${legacyStorylineEventKey(scene)} 的正式参与名单中。`,
          );
        }
      }
    }
  });
  if (!hasDialogue) {
    throw new NarrativeError('VALIDATION_ERROR', '完整分集剧本至少需要一句可表演对白。');
  }
}

function legacyStorylineEventKey(
  scene: MainAgentScreenplayEpisodeContent['scenes'][number],
): string {
  const eventKey = scene.storylineEventKey ?? scene.storylineEventKeys?.[0];
  if (eventKey === undefined) {
    throw new NarrativeError('VALIDATION_ERROR', '剧本场景缺少正式故事线事件引用。');
  }
  return eventKey;
}

function buildBridgePlot(projectId: string, head: ScreenplayHead): PlotPlanDraft {
  const orderedEvents = [...head.storyline.events].sort(compareStorylineEvents);
  const eventIds = new Map(
    orderedEvents.map((event) => [
      event.eventKey,
      {
        beatContractId: bridgeId(projectId, head, `beat:${event.eventKey}`),
        sceneContractId: bridgeId(projectId, head, `scene:${event.eventKey}`),
      },
    ]),
  );
  const threadId = bridgeId(projectId, head, 'thread:primary');
  const obligationId = bridgeId(projectId, head, 'obligation:central-question');
  const first = orderedEvents[0];
  const last = orderedEvents.at(-1);
  if (first === undefined || last === undefined) {
    throw new NarrativeError('DEPENDENCY_ERROR', '正式故事线没有可写成剧本的事件。');
  }
  const protagonist =
    head.characterDesign.characters.find((character) => character.role === 'protagonist') ??
    head.characterDesign.characters[0];
  if (protagonist === undefined) {
    throw new NarrativeError('DEPENDENCY_ERROR', '正式人物设计中缺少主角。');
  }
  const protagonistId = requireCharacterId(head, protagonist.characterKey);
  const firstSceneId = eventIds.get(first.eventKey)!.sceneContractId;
  const lastSceneId = eventIds.get(last.eventKey)!.sceneContractId;
  const lastOrdinal = orderedEvents.length * 10;
  return plotPlanDraftSchema.parse({
    arcContracts: [],
    beatContracts: orderedEvents.map((event) => {
      const ids = eventIds.get(event.eventKey)!;
      return {
        action: event.action,
        beatContractId: ids.beatContractId,
        goal: event.objective,
        informationChange:
          event.knowledgeChange.audienceLearns.join('；') || '本事件不新增观众信息。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: event.outcome,
        referencedStoryEventIds: [],
        sceneContractId: ids.sceneContractId,
        stateDeltaRequirements: [],
      };
    }),
    climaxContract: {
      activeChoice: head.completeStory.ending.protagonistChoice,
      aftermath: head.completeStory.ending.relationshipOutcome,
      allowedUnresolvedObligationIds: [],
      climaxContractId: bridgeId(projectId, head, 'climax'),
      cost: head.completeStory.ending.cost,
      failureRisk: last.stakes,
      finalCharacterState: head.completeStory.ending.finalState,
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [obligationId],
      opposingForce: protagonist.centralConflict,
      predecessorStoryEventIds: [],
      primaryPlotThreadId: threadId,
      protagonistCharacterId: protagonistId,
      requiredSetupObligationIds: [obligationId],
      themeQuestion: head.themeDirection,
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: lastSceneId,
        authorReason: null,
        dramaticObligationId: obligationId,
        expectedPayoff: head.completeStory.ending.centralQuestionAnswer,
        importance: 5,
        kind: 'question',
        lifecycleState: 'fulfilled',
        payoffDiscourseRange: { endOrdinal: lastOrdinal, startOrdinal: lastOrdinal - 10 },
        plotThreadId: threadId,
        setupSceneContractId: firstSceneId,
        title: '兑现全剧核心问题',
      },
    ],
    episodeContracts: head.completeStory.episodes.map((episode) => ({
      endingHook: episode.closingHook,
      episodeContractId: bridgeId(projectId, head, `episode:${String(episode.episodeNumber)}`),
      episodeNumber: episode.episodeNumber,
      logline: episode.synopsis,
      openingHook: episode.openingHook,
      sceneContractIds: orderedEvents
        .filter((event) => event.episodeNumber === episode.episodeNumber)
        .map((event) => eventIds.get(event.eventKey)!.sceneContractId),
      seasonNumber: 1,
      targetDurationSeconds: head.targetEpisodeDurationSeconds,
      title: episode.title,
    })),
    plotThreads: [
      {
        arcContractIds: [],
        conflict: protagonist.centralConflict,
        endSceneContractId: lastSceneId,
        endingRequirement: head.completeStory.ending.finalState,
        goal: head.completeStory.ending.centralQuestionAnswer,
        kind: 'primary',
        participantCharacterIds: head.characterDesign.characters.map((character) =>
          requireCharacterId(head, character.characterKey),
        ),
        phase: 'resolution',
        plotThreadId: threadId,
        startSceneContractId: firstSceneId,
        title: '正式故事线主线',
      },
    ],
    sceneContracts: orderedEvents.map((event, index) => {
      const range = { endOrdinal: (index + 1) * 10, startOrdinal: index * 10 };
      const ids = eventIds.get(event.eventKey)!;
      const presentCharacterIds = [
        ...new Set(
          event.participants.map((participant) =>
            requireCharacterId(head, participant.characterKey),
          ),
        ),
      ];
      return {
        advancesObligationIds: index === orderedEvents.length - 1 ? [] : [obligationId],
        closesObligationIds: index === orderedEvents.length - 1 ? [obligationId] : [],
        disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
        discourseRange: range,
        exitState: event.outcome,
        forbiddenStoryEventIds: [],
        goal: event.objective,
        hook: event.trigger,
        locationStoryEntityId: null,
        nextPreconditions: [event.outcome],
        obstacle: event.stakes,
        plotThreadIds: [threadId],
        povCharacterId: presentCharacterIds[0]!,
        preconditions: event.predecessorEventKeys.map(
          (key) =>
            head.storyline.events.find((candidate) => candidate.eventKey === key)?.outcome ?? key,
        ),
        presentCharacterIds,
        productionNotes: '由当前可见主 Agent 按正式故事线直接写成分集剧本。',
        realizationConstraints: event.knowledgeChange.withheld.map(
          (item) => `不得提前揭示：${item.fact}`,
        ),
        requiredActions: [event.action],
        requiredChoices: event.stateChanges
          .filter((change) => change.kind === 'decision')
          .map((change) => change.after),
        requiredStoryEventIds: [],
        sceneContractId: ids.sceneContractId,
        stateDeltaRequirements: [],
        title: event.title,
        turn: event.turn,
        worldRange: range,
      };
    }),
    sceneTreatments: [],
    themeStatement: head.themeDirection,
  });
}

function compileScript(
  input: NarrativeCommitMainAgentScreenplayEpisodeRequest['payload'],
  content: MainAgentScreenplayEpisodeContent,
  head: ScreenplayHead,
  plot: PlotPlanVersion,
): StructuredScriptDraft {
  const scenes: StructuredScriptDraft['scenes'] = [];
  const scriptBeats: StructuredScriptDraft['scriptBeats'] = [];
  const actionBlocks: StructuredScriptDraft['actionBlocks'] = [];
  const dialogueLines: StructuredScriptDraft['dialogueLines'] = [];
  const performanceBeats: StructuredScriptDraft['performanceBeats'] = [];
  content.scenes.forEach((scene, sceneOrder) => {
    const eventKey = legacyStorylineEventKey(scene);
    const sceneContractId = bridgeId(input.projectId, head, `scene:${eventKey}`);
    const beatContractId = bridgeId(input.projectId, head, `beat:${eventKey}`);
    if (!plot.sceneContracts.some((contract) => contract.sceneContractId === sceneContractId)) {
      throw new NarrativeError('CONFLICT', '正式故事线与当前剧情规划已不一致，请重试。');
    }
    const scriptSceneId = stableUuid(
      `${input.projectId}:screenplay:${String(content.episodeNumber)}:${eventKey}:scene`,
    );
    const scriptBeatId = stableUuid(
      `${input.projectId}:screenplay:${String(content.episodeNumber)}:${eventKey}:beat`,
    );
    scenes.push({
      entryText: scene.entryText,
      exitText: scene.exitText,
      heading: scene.heading,
      order: sceneOrder,
      productionNotes: scene.productionNotes,
      sceneContractId,
      scriptSceneId,
      summary: scene.summary,
    });
    scriptBeats.push({
      beatContractId,
      order: 0,
      realizationSummary: scene.summary,
      scriptBeatId,
      scriptSceneId,
    });
    scene.elements.forEach((element, elementOrder) => {
      const elementId = stableUuid(
        `${input.idempotencyKey}:${eventKey}:element:${String(elementOrder)}`,
      );
      if (element.kind === 'action') {
        actionBlocks.push({
          order: elementOrder,
          referencedStoryEventIds: [],
          scriptActionBlockId: elementId,
          scriptBeatId,
          text: element.text,
        });
      } else if (element.kind === 'dialogue') {
        dialogueLines.push({
          communicatedPropositionIds: [],
          continuationOfDialogueLineId: null,
          deliveryIntent: element.deliveryIntent,
          dialogueLineId: elementId,
          emotionalIntent: element.emotionalIntent,
          isVoiceOver: element.presentation === 'voice_over',
          language: 'zh-CN',
          order: elementOrder,
          referencedStoryEventIds: [],
          scriptBeatId,
          speakerCharacterId: requireCharacterId(head, element.characterKey),
          speechPresentationIntent: element.presentation,
          targetDurationMilliseconds: element.targetDurationMilliseconds,
          text: element.text,
        });
      } else {
        performanceBeats.push({
          actionBlockId: null,
          audibility: element.audibility,
          characterIds: element.characterKeys.map((key) => requireCharacterId(head, key)),
          durationIntent: { kind: 'qualitative', value: element.duration },
          kind: element.performanceKind,
          note: element.note,
          order: elementOrder,
          scriptBeatId,
          scriptPerformanceBeatId: elementId,
        });
      }
    });
  });
  return structuredScriptDraftSchema.parse({
    actionBlocks,
    dialogueInteractions: [],
    dialogueLines,
    language: 'zh-CN',
    performanceBeats,
    scenes,
    scriptBeats,
    title: `第 ${String(content.episodeNumber)} 集《${content.title}》`,
  });
}

function isCurrentBridge(
  version: PlotPlanVersion,
  projectId: string,
  head: ScreenplayHead,
): boolean {
  if (version.storyBaseline.storyBaselineId !== head.storyBaselineId) return false;
  const episodes = head.completeStory.episodes;
  if (version.episodeContracts.length !== episodes.length) return false;
  return episodes.every((episode) =>
    version.episodeContracts.some(
      (candidate) =>
        candidate.episodeNumber === episode.episodeNumber &&
        candidate.episodeContractId ===
          bridgeId(projectId, head, `episode:${String(episode.episodeNumber)}`),
    ),
  );
}

function episodeEvents(storyline: MainAgentStorylineDesignContent, episodeNumber: number) {
  return storyline.events
    .filter((event) => event.episodeNumber === episodeNumber)
    .sort((left, right) => left.sequenceInEpisode - right.sequenceInEpisode);
}

function compareStorylineEvents(
  left: MainAgentStorylineDesignContent['events'][number],
  right: MainAgentStorylineDesignContent['events'][number],
): number {
  return (
    left.episodeNumber - right.episodeNumber ||
    left.sequenceInEpisode - right.sequenceInEpisode ||
    left.eventKey.localeCompare(right.eventKey)
  );
}

function compatibleEpisodeMapping(
  previous: PlotPlanVersion,
  current: PlotPlanVersion,
  episodeNumber: number,
): CompatibleEpisodeMapping | null {
  const previousEpisode = previous.episodeContracts.find(
    (episode) => episode.episodeNumber === episodeNumber,
  );
  const currentEpisode = current.episodeContracts.find(
    (episode) => episode.episodeNumber === episodeNumber,
  );
  if (previousEpisode === undefined || currentEpisode === undefined) return null;
  if (
    JSON.stringify(episodeSemantics(previousEpisode)) !==
      JSON.stringify(episodeSemantics(currentEpisode)) ||
    previousEpisode.sceneContractIds.length !== currentEpisode.sceneContractIds.length
  ) {
    return null;
  }
  const sceneContractIds = new Map<string, string>();
  const beatContractIds = new Map<string, string>();
  for (const [index, previousSceneId] of previousEpisode.sceneContractIds.entries()) {
    const currentSceneId = currentEpisode.sceneContractIds[index];
    const previousScene = previous.sceneContracts.find(
      (scene) => scene.sceneContractId === previousSceneId,
    );
    const currentScene = current.sceneContracts.find(
      (scene) => scene.sceneContractId === currentSceneId,
    );
    if (
      currentSceneId === undefined ||
      previousScene === undefined ||
      currentScene === undefined ||
      JSON.stringify(sceneSemantics(previousScene)) !== JSON.stringify(sceneSemantics(currentScene))
    ) {
      return null;
    }
    sceneContractIds.set(previousSceneId, currentSceneId);
    const previousBeats = previous.beatContracts
      .filter((beat) => beat.sceneContractId === previousSceneId)
      .sort((left, right) => left.order - right.order);
    const currentBeats = current.beatContracts
      .filter((beat) => beat.sceneContractId === currentSceneId)
      .sort((left, right) => left.order - right.order);
    if (previousBeats.length !== currentBeats.length) return null;
    for (const [beatIndex, previousBeat] of previousBeats.entries()) {
      const currentBeat = currentBeats[beatIndex];
      if (
        currentBeat === undefined ||
        JSON.stringify(beatSemantics(previousBeat)) !== JSON.stringify(beatSemantics(currentBeat))
      ) {
        return null;
      }
      beatContractIds.set(previousBeat.beatContractId, currentBeat.beatContractId);
    }
  }
  return {
    beatContractIds,
    currentEpisodeContractId: currentEpisode.episodeContractId,
    episodeNumber,
    previousEpisodeContractId: previousEpisode.episodeContractId,
    sceneContractIds,
  };
}

function episodeSemantics(episode: PlotPlanVersion['episodeContracts'][number]) {
  return {
    endingHook: episode.endingHook,
    episodeNumber: episode.episodeNumber,
    logline: episode.logline,
    openingHook: episode.openingHook,
    seasonNumber: episode.seasonNumber,
    targetDurationSeconds: episode.targetDurationSeconds,
    title: episode.title,
  };
}

function sceneSemantics(scene: PlotPlanVersion['sceneContracts'][number]) {
  return {
    disclosureContract: scene.disclosureContract,
    exitState: scene.exitState,
    goal: scene.goal,
    hook: scene.hook,
    locationStoryEntityId: scene.locationStoryEntityId,
    nextPreconditions: scene.nextPreconditions,
    obstacle: scene.obstacle,
    preconditions: scene.preconditions,
    presentCharacterIds: scene.presentCharacterIds,
    productionNotes: scene.productionNotes,
    requiredActions: scene.requiredActions,
    requiredChoices: scene.requiredChoices,
    realizationConstraints: scene.realizationConstraints,
    stateDeltaRequirements: scene.stateDeltaRequirements,
    title: scene.title,
    turn: scene.turn,
  };
}

function beatSemantics(beat: PlotPlanVersion['beatContracts'][number]) {
  return {
    action: beat.action,
    goal: beat.goal,
    informationChange: beat.informationChange,
    order: beat.order,
    reaction: beat.reaction,
    stateDeltaRequirements: beat.stateDeltaRequirements,
  };
}

function remapScriptToCurrentPlot(
  source: StructuredScriptVersion,
  mapping: CompatibleEpisodeMapping,
): StructuredScriptDraft {
  return structuredScriptDraftSchema.parse({
    actionBlocks: source.actionBlocks.map((item) => ({
      order: item.order,
      referencedStoryEventIds: item.referencedStoryEventIds,
      scriptActionBlockId: item.scriptActionBlockId,
      scriptBeatId: item.scriptBeatId,
      text: item.text,
    })),
    dialogueInteractions: source.dialogueInteractions.map((item) => ({
      anchorDialogueLineId: item.anchorDialogueLineId,
      dialogueInteractionId: item.dialogueInteractionId,
      entrantDialogueLineId: item.entrantDialogueLineId,
      interactionIntent: item.interactionIntent,
      overlapIntent: item.overlapIntent,
      reason: item.reason,
      timingRelation: item.timingRelation,
    })),
    dialogueLines: source.dialogueLines.map((item) => ({
      communicatedPropositionIds: item.communicatedPropositionIds,
      continuationOfDialogueLineId: item.continuationOfDialogueLineId,
      deliveryIntent: item.deliveryIntent,
      dialogueLineId: item.dialogueLineId,
      emotionalIntent: item.emotionalIntent,
      isVoiceOver: item.isVoiceOver,
      language: item.language,
      order: item.order,
      referencedStoryEventIds: item.referencedStoryEventIds,
      scriptBeatId: item.scriptBeatId,
      speakerCharacterId: item.speakerCharacterId,
      speechPresentationIntent: item.speechPresentationIntent,
      targetDurationMilliseconds: item.targetDurationMilliseconds,
      text: item.text,
    })),
    language: source.language,
    performanceBeats: source.performanceBeats.map((item) => ({
      actionBlockId: item.actionBlockId,
      audibility: item.audibility,
      characterIds: item.characterIds,
      durationIntent: item.durationIntent,
      kind: item.kind,
      note: item.note,
      order: item.order,
      scriptBeatId: item.scriptBeatId,
      scriptPerformanceBeatId: item.scriptPerformanceBeatId,
    })),
    scenes: source.scenes.map((item) => ({
      entryText: item.entryText,
      exitText: item.exitText,
      heading: item.heading,
      order: item.order,
      productionNotes: item.productionNotes,
      sceneContractId: requireMappedId(mapping.sceneContractIds, item.sceneContractId, '场景'),
      scriptSceneId: item.scriptSceneId,
      summary: item.summary,
    })),
    scriptBeats: source.scriptBeats.map((item) => ({
      beatContractId: requireMappedId(mapping.beatContractIds, item.beatContractId, '节拍'),
      order: item.order,
      realizationSummary: item.realizationSummary,
      scriptBeatId: item.scriptBeatId,
      scriptSceneId: item.scriptSceneId,
    })),
    title: source.title,
  });
}

function requireMappedId(
  ids: ReadonlyMap<string, string>,
  sourceId: string,
  label: string,
): string {
  const targetId = ids.get(sourceId);
  if (targetId === undefined) {
    throw new NarrativeError('CONFLICT', `无法将旧${label}映射到当前故事线。`);
  }
  return targetId;
}

function bridgeId(projectId: string, head: ScreenplayHead, suffix: string): string {
  return stableUuid(
    `${projectId}:screenplay-bridge:v${String(SCREENPLAY_BRIDGE_CONTRACT_VERSION)}:story:${head.storyBaselineId}:storyline:${head.storylineDesignVersionId}:${suffix}`,
  );
}

function requireCharacterId(head: ScreenplayHead, characterKey: string): string {
  const id = head.characterIds.get(characterKey);
  if (id === undefined) {
    throw new NarrativeError('DEPENDENCY_ERROR', `人物 ${characterKey} 尚未绑定到正式故事实体。`);
  }
  return id;
}

function clipReason(value: string): string {
  const normalized = value.trim();
  return normalized.length <= 500 ? normalized : normalized.slice(0, 500);
}

function stableUuid(value: string): string {
  const bytes = createHash('sha256').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
