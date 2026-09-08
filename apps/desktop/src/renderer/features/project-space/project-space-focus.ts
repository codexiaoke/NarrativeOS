import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

import type { ProjectSpaceModuleId, ProjectSpaceTabId } from './project-space-model';

type RuntimeToolStartedEvent = Extract<RuntimeEvent, { readonly type: 'tool.started' }>;

const PROJECT_TOOL_NAMES = [
  'project.get_overview',
  'story.save_design',
  'story.revise_design',
  'story.write',
  'story.patch',
  'characters.write',
  'characters.develop',
  'characters.save_design',
  'characters.revise_design',
  'characters.add_character',
  'characters.update_character',
  'characters.update_episode_state',
  'characters.add_relationship',
  'characters.update_relationship',
  'characters.set_relationship_change',
  'characters.update_summary',
  'characters.remove_character',
  'characters.remove_relationship',
  'character_visual.get_context',
  'character_visual.prepare_prompt',
  'character_visual.save_design',
  'character_visual.revise_prompt',
  'narrative.list_storyline',
  'storyline.get_context',
  'storyline.save_design',
  'storyline.revise_design',
  'project.list_sources',
  'narrative.list_characters',
  'narrative.get_story_knowledge',
  'narrative.apply_story_knowledge_patch',
  'narrative.search',
  'narrative.get_entity',
  'plot.get_plan',
  'script.get_episode',
  'screenplay.get_context',
  'screenplay.revise_episode',
  'screenplay.save_episode',
  'script.get_scene',
  'storyboard.get_status',
  'production.prepare_directing_prerequisites',
  'directing.get_scene',
  'director.prepare_shot_prompt',
  'directing.start_scene_design',
  'directing.review_scene_candidate',
  'generation.get_scene_readiness',
  'generation.prepare_scene',
  'storyboard.get_shot_candidate',
  'storyboard.get_scene',
  'storyboard.get_panel_candidate',
  'storyboard.start_scene_shots',
  'storyboard.autonomously_remake_scene',
  'storyboard.start_scene_board',
  'storyboard.review_scene_shot_candidate',
  'storyboard.review_scene_board_candidate',
  'storyboard.check_scene_continuity',
] as const;

type ProjectToolName =
  | (typeof PROJECT_TOOL_NAMES)[number]
  | `${'story' | 'cast' | 'storyline' | 'screenplay'}.${string}`;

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
  if (
    toolName.startsWith('story.') ||
    toolName === 'story.save_design' ||
    toolName === 'story.revise_design' ||
    toolName === 'story.write' ||
    toolName === 'story.patch'
  ) {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'overview',
      target: { label: '完整故事设计' },
    };
  }
  if (
    toolName.startsWith('cast.') ||
    toolName === 'characters.write' ||
    toolName === 'characters.save_design' ||
    toolName.startsWith('characters.')
  ) {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'characters',
      target: { label: '完整人物设计' },
    };
  }
  if (
    toolName === 'character_visual.get_context' ||
    toolName === 'character_visual.prepare_prompt' ||
    toolName === 'character_visual.save_design' ||
    toolName === 'character_visual.revise_prompt'
  ) {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'characters',
      target: {
        label: toolName.endsWith('_prompt') ? '人物图片提示词' : '人物视觉设定',
      },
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
  if (
    toolName.startsWith('storyline.') ||
    toolName === 'narrative.list_storyline' ||
    toolName === 'storyline.get_context' ||
    toolName === 'storyline.save_design' ||
    toolName === 'storyline.revise_design'
  ) {
    return {
      ...base,
      moduleId: 'story',
      tabId: 'storyline',
      target: { label: '正式故事线' },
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
    toolName.startsWith('screenplay.') ||
    toolName === 'script.get_episode' ||
    toolName === 'screenplay.get_context' ||
    toolName === 'screenplay.revise_episode' ||
    toolName === 'screenplay.save_episode'
  ) {
    const episodeNumber = episodeNumberInput(event.input);
    if (episodeNumber === null)
      return !PROJECT_TOOL_NAMES.includes(toolName as (typeof PROJECT_TOOL_NAMES)[number]) &&
        toolName.startsWith('screenplay.')
        ? { ...base, moduleId: 'script', tabId: 'episodes' }
        : null;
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
  if (toolName === 'director.prepare_shot_prompt') {
    const scene = ordinarySceneInput(event.input);
    if (scene === null) return null;
    return {
      ...base,
      moduleId: 'storyboard',
      tabId: 'board',
      target: { label: productionSceneTarget(scene, '视频提示词', 'directing').label },
    };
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
  const draft =
    /^(?:mcp__narrativeos__)?(story|cast|storyline|screenplay)[._]((?:begin|read|discard|commit)_draft|(?:set|remove|move)_[a-z_]+?)(?:_[a-f0-9]{12})?$/u.exec(
      toolName,
    );
  if (draft) return `${draft[1]}.${draft[2]}` as ProjectToolName;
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
