import { describe, expect, it } from 'vitest';

import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

import { projectSpaceFocusFromTool, projectSpaceToolCallKey } from './project-space-focus';

const PROJECT_ID = 'b899d28e-e9e5-4cb8-b45e-458944fa12f2';
const RUN_ID = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
const ENTITY_ID = '735a49c2-fd8a-4648-b73d-5ce119086d95';

describe('projectSpaceFocusFromTool', () => {
  it.each([
    ['project.get_overview', undefined, 'story', 'overview', undefined],
    ['story.save_design', { changeKey: 'story-v2' }, 'story', 'overview', '完整故事设计'],
    [
      'characters.save_design',
      { changeKey: 'characters-v1' },
      'story',
      'characters',
      '完整人物设计',
    ],
    [
      'characters.revise_design',
      { changeKey: 'characters-v2' },
      'story',
      'characters',
      '完整人物设计',
    ],
    ['project.list_sources', { state: 'active' }, 'assets', 'all-assets', '项目素材'],
    ['narrative.list_characters', undefined, 'story', 'characters', '人物列表'],
    ['narrative.get_story_knowledge', undefined, 'story', 'overview', '故事知识'],
    ['plot.get_plan', undefined, 'script', 'episodes', '分集规划'],
    ['script.get_episode', { episodeNumber: 2 }, 'script', 'episodes', '第 2 集'],
    ['screenplay.get_context', { episodeNumber: 2 }, 'script', 'episodes', '第 2 集'],
    ['screenplay.save_episode', { episodeNumber: 2 }, 'script', 'episodes', '第 2 集'],
    ['script.get_scene', { sceneId: ENTITY_ID }, 'script', 'scenes', '场景'],
    [
      'script.start_episode_draft',
      { episodeNumber: 2, instruction: '继续写第二集。' },
      'production',
      'pending',
      '第 2 集分集剧本',
    ],
    [
      'script.review_episode_candidate',
      { decision: 'adopt', episodeNumber: 2 },
      'production',
      'pending',
      '第 2 集分集剧本',
    ],
    [
      'script.start_remaining_drafts',
      { instruction: '继续写完剩余分集。' },
      'production',
      'pending',
      '批量分集剧本',
    ],
    [
      'directing.get_scene',
      { episodeNumber: 1, sceneNumber: 2 },
      'storyboard',
      'board',
      '第 1 集第 2 场',
    ],
    [
      'directing.start_scene_design',
      { episodeNumber: 1, instruction: '这一场拍得更克制。', sceneNumber: 2 },
      'production',
      'pending',
      '第 1 集第 2 场',
    ],
    [
      'directing.review_scene_candidate',
      { decision: 'adopt', sceneNumber: 3 },
      'production',
      'pending',
      '第 3 场',
    ],
    [
      'storyboard.start_scene_shots',
      {
        episodeNumber: 1,
        instruction: '这场别切太碎，先跟着他走进档案室。',
        sceneNumber: 2,
      },
      'production',
      'pending',
      '第 1 集第 2 场镜头',
    ],
    [
      'storyboard.get_shot_candidate',
      { episodeNumber: 1, sceneNumber: 2 },
      'production',
      'pending',
      '第 1 集第 2 场镜头',
    ],
    [
      'storyboard.start_scene_board',
      {
        episodeNumber: 1,
        instruction: '开门、发现线索、看对方反应，各留一张关键画面。',
        sceneNumber: 2,
      },
      'production',
      'pending',
      '第 1 集第 2 场分镜板',
    ],
    [
      'storyboard.get_panel_candidate',
      { episodeNumber: 1, sceneNumber: 2 },
      'production',
      'pending',
      '第 1 集第 2 场分镜板',
    ],
    [
      'storyboard.check_scene_continuity',
      {
        episodeNumber: 1,
        instruction: '看看人物走位、视线和道具位置有没有跳。',
        sceneNumber: 2,
      },
      'storyboard',
      'continuity',
      '第 1 集第 2 场连续性',
    ],
    [
      'generation.prepare_scene',
      {
        episodeNumber: 1,
        instruction: '这场现在能出关键画面和视频了吗？还缺什么？',
        sceneNumber: 2,
      },
      'generation',
      'generation-tasks',
      '第 1 集第 2 场生成准备',
    ],
    ['workflow.get_status', undefined, 'production', 'progress', '创作进度'],
    [
      'workflow.start_story_creation',
      { instruction: '只完成故事核心，自动采用后停止。' },
      'production',
      'progress',
      '故事创作进度',
    ],
    ['workflow.get_story_creation_status', undefined, 'production', 'progress', '故事创作进度'],
    ['workflow.cancel_story_creation', undefined, 'production', 'progress', '故事创作已停止'],
    [
      'workflow.start_autonomous_creation',
      { instruction: '一条龙完成故事、剧本和分镜，不要逐步确认。' },
      'production',
      'progress',
      '一条龙创作进度',
    ],
    [
      'workflow.get_autonomous_creation_status',
      undefined,
      'production',
      'progress',
      '一条龙创作进度',
    ],
    [
      'workflow.resume_autonomous_creation',
      undefined,
      'production',
      'progress',
      '一条龙创作继续运行',
    ],
    [
      'workflow.cancel_autonomous_creation',
      undefined,
      'production',
      'progress',
      '一条龙创作已停止',
    ],
    [
      'workflow.start_current_stage',
      { instruction: '继续完善故事' },
      'production',
      'pending',
      '待确认的 AI 候选',
    ],
  ] as const)('maps %s to %s/%s', (toolName, input, moduleId, tabId, label) => {
    const event = toolEvent(toolName, input);
    expect(projectSpaceFocusFromTool(PROJECT_ID, event)).toMatchObject({
      moduleId,
      projectId: PROJECT_ID,
      requestId: projectSpaceToolCallKey(event),
      tabId,
      ...(label === undefined ? {} : { target: { label } }),
    });
  });

  it('uses bounded narrative search kinds to select the matching story view', () => {
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.search', { kinds: ['character'], query: '顾鸣' }),
      ),
    ).toMatchObject({ tabId: 'characters', target: { label: '搜索“顾鸣”' } });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.search', { kinds: ['event'], query: '沉船' }),
      ),
    ).toMatchObject({ tabId: 'storyline' });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.search', { kinds: ['location', 'prop'], query: '港口' }),
      ),
    ).toMatchObject({ tabId: 'world' });
  });

  it('opens the story view changed by an AI knowledge patch', () => {
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.apply_story_knowledge_patch', {
          events: [{ ref: 'father_moves' }],
        }),
      ),
    ).toMatchObject({ moduleId: 'story', tabId: 'storyline', target: { label: 'AI 故事修改' } });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.apply_story_knowledge_patch', {
          relationships: [{ ref: 'father_son' }],
        }),
      ),
    ).toMatchObject({ moduleId: 'story', tabId: 'characters' });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.apply_story_knowledge_patch', {
          nodes: [{ nodeTypeKey: 'nos.core.location', ref: 'warehouse' }],
        }),
      ),
    ).toMatchObject({ moduleId: 'story', tabId: 'world' });
  });

  it('normalizes the namespaced DSH tool name emitted by the real desktop runtime', () => {
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('mcp__narrativeos__narrative_list_characters_2ebbf1d6f66a', undefined),
      ),
    ).toMatchObject({
      moduleId: 'story',
      tabId: 'characters',
      toolName: 'narrative.list_characters',
    });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('mcp__narrativeos__narrative_apply_story_knowledge_patch_2ebbf1d6f66a', {
          facts: [{ ref: 'father_location' }],
        }),
      ),
    ).toMatchObject({
      moduleId: 'story',
      tabId: 'storyline',
      toolName: 'narrative.apply_story_knowledge_patch',
    });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('mcp__narrativeos__workflow_start_story_creation_2ebbf1d6f66a', {
          instruction: '只完成故事核心。',
        }),
      ),
    ).toMatchObject({
      moduleId: 'production',
      tabId: 'progress',
      toolName: 'workflow.start_story_creation',
    });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('mcp__narrativeos__workflow_get_story_creation_status_2ebbf1d6f66a', undefined),
      ),
    ).toMatchObject({
      moduleId: 'production',
      tabId: 'progress',
      toolName: 'workflow.get_story_creation_status',
    });
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('mcp__narrativeos__workflow_start_autonomous_creation_2ebbf1d6f66a', {
          instruction: '一条龙完成故事、剧本和分镜。',
        }),
      ),
    ).toMatchObject({
      moduleId: 'production',
      tabId: 'progress',
      toolName: 'workflow.start_autonomous_creation',
    });
  });

  it('keeps stable object keys for entity and episode highlighting', () => {
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.get_entity', { entityId: ENTITY_ID }),
      )?.target?.key,
    ).toBe(`entity:${ENTITY_ID}`);
    expect(
      projectSpaceFocusFromTool(PROJECT_ID, toolEvent('plot.get_plan', { episodeNumber: 8 }))
        ?.target?.key,
    ).toBe('episode:8');
  });

  it('creates exact Pending focus keys for director, shot, and panel candidates', () => {
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('directing.start_scene_design', { episodeNumber: 2, sceneNumber: 3 }),
      )?.target?.key,
    ).toBe('production:directing:2:3');
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('storyboard.start_scene_shots', { episodeNumber: 2, sceneNumber: 3 }),
      )?.target?.key,
    ).toBe('production:shots:2:3');
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('storyboard.start_scene_board', { episodeNumber: 2, sceneNumber: 3 }),
      )?.target?.key,
    ).toBe('production:panels:2:3');
  });

  it('does not attach a Pending-only key when opening an adopted directing scene', () => {
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('directing.get_scene', { episodeNumber: 2, sceneNumber: 3 }),
      )?.target,
    ).toEqual({ label: '第 2 集第 3 场' });
  });

  it('opens the scene collection without claiming which kind of scene id was supplied', () => {
    expect(
      projectSpaceFocusFromTool(PROJECT_ID, toolEvent('script.get_scene', { sceneId: ENTITY_ID })),
    ).toMatchObject({ moduleId: 'script', tabId: 'scenes', target: { label: '场景' } });
    expect(
      projectSpaceFocusFromTool(PROJECT_ID, toolEvent('script.get_scene', { sceneId: ENTITY_ID }))
        ?.target?.key,
    ).toBeUndefined();
  });

  it('ignores unknown tools and malformed object inputs', () => {
    expect(projectSpaceFocusFromTool(PROJECT_ID, toolEvent('subagent', {}))).toBeNull();
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('mcp__narrativeos__narrative_list_characters_not-a-hash', undefined),
      ),
    ).toBeNull();
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.apply_story_knowledge_patch', { events: 'not-an-array' }),
      ),
    ).toBeNull();
    expect(
      projectSpaceFocusFromTool(PROJECT_ID, toolEvent('script.get_episode', { episodeNumber: 0 })),
    ).toBeNull();
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('script.start_episode_draft', { episodeNumber: '2' }),
      ),
    ).toBeNull();
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('script.get_scene', { sceneId: '../../project.sqlite' }),
      ),
    ).toBeNull();
    expect(
      projectSpaceFocusFromTool(
        PROJECT_ID,
        toolEvent('narrative.search', { kinds: ['unknown'], query: '港口' }),
      ),
    ).toBeNull();
  });
});

function toolEvent(
  toolName: string,
  input: Readonly<Record<string, unknown>> | undefined,
): Extract<RuntimeEvent, { readonly type: 'tool.started' }> {
  return {
    callId: 'call-1',
    ...(input === undefined ? {} : { input }),
    runId: RUN_ID,
    sessionId: 'story-test',
    toolName,
    type: 'tool.started',
  };
}
