import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

import type { ProjectSpaceModuleId, ProjectSpaceTabId } from './project-space-model';

type RuntimeToolStartedEvent = Extract<RuntimeEvent, { readonly type: 'tool.started' }>;

const PROJECT_TOOL_NAMES = [
  'project.get_overview',
  'project.list_sources',
  'story.save_design',
  'characters.save_design',
  'characters.revise_design',
  'narrative.list_characters',
  'narrative.get_story_knowledge',
  'narrative.apply_story_knowledge_patch',
  'narrative.search',
  'narrative.get_entity',
  'plot.get_plan',
  'script.get_episode',
  'screenplay.get_context',
  'screenplay.save_episode',
  'script.get_scene',
  'script.review_episode_candidate',
  'script.start_episode_draft',
  'script.start_remaining_drafts',
  'directing.get_scene',
  'directing.start_scene_design',
  'directing.review_scene_candidate',
  'generation.get_scene_readiness',
  'generation.prepare_scene',
  'storyboard.get_shot_candidate',
  'storyboard.get_panel_candidate',
  'storyboard.start_scene_shots',
  'storyboard.start_scene_board',
  'storyboard.review_scene_shot_candidate',
  'storyboard.review_scene_board_candidate',
  'storyboard.check_scene_continuity',
  'workflow.cancel_autonomous_creation',
  'workflow.cancel_story_creation',
  'workflow.get_autonomous_creation_status',
  'workflow.get_story_creation_status',
  'workflow.resume_autonomous_creation',
  'workflow.get_status',
  'workflow.start_autonomous_creation',
  'workflow.start_story_creation',
  'workflow.start_current_stage',
] as const;

type ProjectToolName = (typeof PROJECT_TOOL_NAMES)[number];

export interface ProjectSpaceFocusTarget {
  readonly key?: string | undefined;
  readonly label: string;
}

export interface ProjectSpaceFocusRequest {
  readonly callId: string;
  readonly moduleId: ProjectSpaceModuleId;
  readonly projectId: string;
  readonly requestId: string;
  readonly runId: string;
  readonly sessionId: string;
  readonly tabId: ProjectSpaceTabId;
  readonly target?: ProjectSpaceFocusTarget | undefined;
  readonly toolName: string;
}

const STORY_ENTITY_KINDS = new Set([
  'character',
  'concept',
  'event',
  'location',
  'organization',
  'prop',
  'world_rule',
]);

export function projectSpaceFocusFromTool(
  projectId: string,
  event: RuntimeToolStartedEvent,
): ProjectSpaceFocusRequest | null {
  const toolName = canonicalProjectToolName(event.toolName);
  if (toolName === null) return null;
  const base = {
    callId: event.callId,
    projectId,
    requestId: projectSpaceToolCallKey(event),
    runId: event.runId,
    sessionId: event.sessionId,
    toolName,
  };

  if (toolName === 'project.get_overview') {
    return { ...base, moduleId: 'story', tabId: 'overview' };
  }
  if (toolName === 'project.list_sources') {
    return {
      ...base,
      moduleId: 'assets',
      tabId: 'all-assets',
      target: { label: '项目素材' },
    };
  }
  if (toolName === 'story.save_design') {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'overview',
      target: { label: '完整故事设计' },
    };
  }
  if (toolName === 'characters.save_design' || toolName === 'characters.revise_design') {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'characters',
      target: { label: '完整人物设计' },
    };
  }
  if (toolName === 'narrative.list_characters') {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'characters',
      target: { label: '人物列表' },
    };
  }
  if (toolName === 'narrative.get_story_knowledge') {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'overview',
      target: { label: '故事知识' },
    };
  }
  if (toolName === 'narrative.apply_story_knowledge_patch') {
    const tabId = storyKnowledgePatchTab(event.input);
    if (tabId === null) return null;
    return {
      ...base,
      moduleId: 'story',
      tabId,
      target: { label: 'AI 故事修改' },
    };
  }
  if (toolName === 'narrative.search') {
    const search = parseNarrativeSearch(event.input);
    if (search === null) return null;
    return {
      ...base,
      moduleId: 'story',
      tabId: search.tabId,
      target: { label: `搜索“${truncateLabel(search.query)}”` },
    };
  }
  if (toolName === 'narrative.get_entity') {
    const entityId = uuidInput(event.input, 'entityId');
    if (entityId === null) return null;
    return {
      ...base,
      moduleId: 'story',
      tabId: 'world',
      target: { key: `entity:${entityId}`, label: '故事对象' },
    };
  }
  if (toolName === 'plot.get_plan') {
    const episodeNumber = optionalEpisodeNumber(event.input);
    if (episodeNumber === false) return null;
    return {
      ...base,
      moduleId: 'script',
      tabId: 'episodes',
      ...(episodeNumber === null
        ? { target: { label: '分集规划' } }
        : {
            target: {
              key: `episode:${String(episodeNumber)}`,
              label: `第 ${String(episodeNumber)} 集`,
            },
          }),
    };
  }
  if (
    toolName === 'script.get_episode' ||
    toolName === 'screenplay.get_context' ||
    toolName === 'screenplay.save_episode'
  ) {
    const episodeNumber = episodeNumberInput(event.input);
    if (episodeNumber === null) return null;
    return {
      ...base,
      moduleId: 'script',
      tabId: 'episodes',
      target: {
        key: `episode:${String(episodeNumber)}`,
        label: `第 ${String(episodeNumber)} 集`,
      },
    };
  }
  if (toolName === 'script.get_scene') {
    const sceneId = uuidInput(event.input, 'sceneId');
    if (sceneId === null) return null;
    return {
      ...base,
      moduleId: 'script',
      tabId: 'scenes',
      // The gateway intentionally accepts either a Script Scene id or a Scene Contract id
      // under the same argument. The input alone cannot prove which card key is safe to use.
      target: { label: '场景' },
    };
  }
  if (toolName === 'script.start_episode_draft' || toolName === 'script.review_episode_candidate') {
    const episodeNumber = episodeNumberInput(event.input);
    if (episodeNumber === null) return null;
    return {
      ...base,
      moduleId: 'production',
      tabId: 'pending',
      target: {
        key: `episode:${String(episodeNumber)}`,
        label: `第 ${String(episodeNumber)} 集分集剧本`,
      },
    };
  }
  if (toolName === 'script.start_remaining_drafts') {
    return {
      ...base,
      moduleId: 'production',
      tabId: 'pending',
      target: { label: '批量分集剧本' },
    };
  }
  if (
    toolName === 'directing.get_scene' ||
    toolName === 'directing.start_scene_design' ||
    toolName === 'directing.review_scene_candidate'
  ) {
    const scene = ordinarySceneInput(event.input);
    if (scene === null) return null;
    const target = productionSceneTarget(scene, '', 'directing');
    return toolName === 'directing.get_scene'
      ? {
          ...base,
          moduleId: 'storyboard',
          tabId: 'board',
          target: { label: target.label },
        }
      : { ...base, moduleId: 'production', tabId: 'pending', target };
  }
  if (toolName === 'storyboard.check_scene_continuity') {
    const scene = ordinarySceneInput(event.input);
    if (scene === null) return null;
    return {
      ...base,
      moduleId: 'storyboard',
      tabId: 'continuity',
      target: {
        label:
          scene.episodeNumber === null
            ? `第 ${String(scene.sceneNumber)} 场连续性`
            : `第 ${String(scene.episodeNumber)} 集第 ${String(scene.sceneNumber)} 场连续性`,
      },
    };
  }
  if (toolName === 'generation.get_scene_readiness' || toolName === 'generation.prepare_scene') {
    const scene = ordinarySceneInput(event.input);
    if (scene === null) return null;
    return {
      ...base,
      moduleId: 'generation',
      tabId: 'generation-tasks',
      target: {
        label:
          scene.episodeNumber === null
            ? `第 ${String(scene.sceneNumber)} 场生成准备`
            : `第 ${String(scene.episodeNumber)} 集第 ${String(scene.sceneNumber)} 场生成准备`,
      },
    };
  }
  if (
    toolName === 'storyboard.get_shot_candidate' ||
    toolName === 'storyboard.start_scene_shots' ||
    toolName === 'storyboard.review_scene_shot_candidate' ||
    toolName === 'storyboard.get_panel_candidate' ||
    toolName === 'storyboard.start_scene_board' ||
    toolName === 'storyboard.review_scene_board_candidate'
  ) {
    const scene = ordinarySceneInput(event.input);
    if (scene === null) return null;
    const isPanelTool =
      toolName === 'storyboard.get_panel_candidate' ||
      toolName === 'storyboard.start_scene_board' ||
      toolName === 'storyboard.review_scene_board_candidate';
    const target = productionSceneTarget(
      scene,
      isPanelTool ? '分镜板' : '镜头',
      isPanelTool ? 'panels' : 'shots',
    );
    return { ...base, moduleId: 'production', tabId: 'pending', target };
  }
  if (toolName === 'workflow.get_status') {
    return {
      ...base,
      moduleId: 'production',
      tabId: 'progress',
      target: { label: '创作进度' },
    };
  }
  if (
    toolName === 'workflow.start_autonomous_creation' ||
    toolName === 'workflow.start_story_creation' ||
    toolName === 'workflow.get_story_creation_status' ||
    toolName === 'workflow.cancel_story_creation' ||
    toolName === 'workflow.get_autonomous_creation_status' ||
    toolName === 'workflow.resume_autonomous_creation' ||
    toolName === 'workflow.cancel_autonomous_creation'
  ) {
    return {
      ...base,
      moduleId: 'production',
      tabId: 'progress',
      target: {
        label:
          toolName === 'workflow.cancel_story_creation'
            ? '故事创作已停止'
            : toolName === 'workflow.start_story_creation' ||
                toolName === 'workflow.get_story_creation_status'
              ? '故事创作进度'
              : toolName === 'workflow.cancel_autonomous_creation'
                ? '一条龙创作已停止'
                : toolName === 'workflow.resume_autonomous_creation'
                  ? '一条龙创作继续运行'
                  : '一条龙创作进度',
      },
    };
  }
  if (toolName === 'workflow.start_current_stage') {
    return {
      ...base,
      moduleId: 'production',
      tabId: 'pending',
      target: { label: '待确认的 AI 候选' },
    };
  }
  return null;
}

function productionSceneTarget(
  scene: { readonly episodeNumber: number | null; readonly sceneNumber: number },
  suffix: string,
  kind: 'directing' | 'panels' | 'shots',
): ProjectSpaceFocusTarget {
  const label =
    scene.episodeNumber === null
      ? `第 ${String(scene.sceneNumber)} 场${suffix}`
      : `第 ${String(scene.episodeNumber)} 集第 ${String(scene.sceneNumber)} 场${suffix}`;
  return scene.episodeNumber === null
    ? { label }
    : {
        key: `production:${kind}:${String(scene.episodeNumber)}:${String(scene.sceneNumber)}`,
        label,
      };
}

function canonicalProjectToolName(toolName: string): ProjectToolName | null {
  for (const candidate of PROJECT_TOOL_NAMES) {
    if (toolName === candidate) return candidate;
    const mcpPrefix = `mcp__narrativeos__${candidate.replace('.', '_')}_`;
    if (
      toolName.startsWith(mcpPrefix) &&
      MCP_TOOL_HASH_PATTERN.test(toolName.slice(mcpPrefix.length))
    ) {
      return candidate;
    }
  }
  return null;
}

export function projectSpaceToolCallKey(
  event: Pick<RuntimeToolStartedEvent, 'callId' | 'runId' | 'sessionId'>,
): string {
  return `${event.sessionId}:${event.runId}:${event.callId}`;
}

function parseNarrativeSearch(
  input: Readonly<Record<string, unknown>> | undefined,
): { readonly query: string; readonly tabId: 'characters' | 'storyline' | 'world' } | null {
  if (input === undefined || typeof input.query !== 'string') return null;
  const query = input.query.trim();
  if (query === '' || query.length > 120) return null;
  if (input.kinds === undefined) return { query, tabId: 'world' };
  if (!Array.isArray(input.kinds) || input.kinds.length > 7) return null;
  const kinds = input.kinds;
  if (kinds.some((kind) => typeof kind !== 'string' || !STORY_ENTITY_KINDS.has(kind))) {
    return null;
  }
  if (kinds.length > 0 && kinds.every((kind) => kind === 'character')) {
    return { query, tabId: 'characters' };
  }
  if (kinds.length > 0 && kinds.every((kind) => kind === 'event')) {
    return { query, tabId: 'storyline' };
  }
  return { query, tabId: 'world' };
}

function storyKnowledgePatchTab(
  input: Readonly<Record<string, unknown>> | undefined,
): 'characters' | 'storyline' | 'world' | null {
  if (input === undefined) return null;
  const nodes = optionalPatchArray(input.nodes);
  const relationships = optionalPatchArray(input.relationships);
  const events = optionalPatchArray(input.events);
  const facts = optionalPatchArray(input.facts);
  const endFacts = optionalPatchArray(input.endFacts);
  if (
    nodes === null ||
    relationships === null ||
    events === null ||
    facts === null ||
    endFacts === null
  ) {
    return null;
  }
  if (events.length > 0 || facts.length > 0 || endFacts.length > 0) return 'storyline';
  if (relationships.length > 0) return 'characters';
  if (nodes.length === 0) return null;
  return nodes.every(
    (node) =>
      typeof node === 'object' &&
      node !== null &&
      'nodeTypeKey' in node &&
      node.nodeTypeKey === 'nos.core.character',
  )
    ? 'characters'
    : 'world';
}

function optionalPatchArray(value: unknown): readonly unknown[] | null {
  return value === undefined ? [] : Array.isArray(value) ? value : null;
}

function optionalEpisodeNumber(
  input: Readonly<Record<string, unknown>> | undefined,
): number | null | false {
  if (input?.episodeNumber === undefined) return null;
  return episodeNumberInput(input) ?? false;
}

function episodeNumberInput(input: Readonly<Record<string, unknown>> | undefined): number | null {
  const value = input?.episodeNumber;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 1_000
    ? value
    : null;
}

function ordinarySceneInput(
  input: Readonly<Record<string, unknown>> | undefined,
): { readonly episodeNumber: number | null; readonly sceneNumber: number } | null {
  const sceneNumber = input?.sceneNumber;
  if (
    typeof sceneNumber !== 'number' ||
    !Number.isInteger(sceneNumber) ||
    sceneNumber < 1 ||
    sceneNumber > 10_000
  ) {
    return null;
  }
  const episodeNumber = optionalEpisodeNumber(input);
  if (episodeNumber === false) return null;
  return { episodeNumber, sceneNumber };
}

function uuidInput(
  input: Readonly<Record<string, unknown>> | undefined,
  key: string,
): string | null {
  const value = input?.[key];
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : null;
}

function truncateLabel(value: string): string {
  return value.length <= 24 ? value : `${value.slice(0, 24)}…`;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const MCP_TOOL_HASH_PATTERN = /^[0-9a-f]{12}$/u;
