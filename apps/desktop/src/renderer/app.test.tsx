// @vitest-environment jsdom

import {
  PROTOCOL_VERSION,
  type ArtifactRecord,
  type ClassificationDimensionId,
  type ClassificationTermDefinition,
  type CreativeClassificationSnapshot,
  type DeliveryClassificationSelection,
  type NarrativeClassificationVersion,
  type NarrativeOntologySnapshot,
  type NarrativeOverview,
  type ProjectCreateRequest,
  type ProjectDetails,
  type ProjectSummary,
  type StoryAssertion,
  type StoryDevelopmentWorkflow,
  type StoryEntityVersion,
  type StoryFactMutationResult,
  type StoryGraphBaseline,
  type VisualClassificationCollection,
  type VisualClassificationVersion,
  type VisualVocabularyRelease,
  type WorldStateSnapshot,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './app';
import { NarrativeWorkspace } from './features/narrative/narrative-workspace';

const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};
const project: ProjectSummary = {
  createdAt: '2026-08-23T10:00:00.000Z',
  formatVersion: 1,
  name: '星海计划',
  projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
  status: 'active',
};
const projectDetails: ProjectDetails = {
  ...project,
  creationSource: 'blank',
  deliveryClassification: {
    ...deliveryClassification,
    createdAt: project.createdAt,
    createdBy: 'user',
    deliveryClassificationVersionId: '919eaeef-2361-4b8f-88b4-9d6b1e8e09df',
    projectId: project.projectId,
    provenance: 'user-confirmed',
    reason: 'Initial project delivery classification.',
    reviewStatus: 'accepted',
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
};
const secondProject: ProjectSummary = {
  ...project,
  name: '远航计划',
  projectId: '025c3fa2-6c1e-47f0-9840-4ed9af088743',
};
const artifact: ArtifactRecord = {
  artifactId: '184893c1-81b6-4c46-8357-f4a1b70cfdca',
  byteSize: 9,
  displayName: '参考.txt',
  importedAt: '2026-08-23T10:00:00.000Z',
  mediaType: 'text/plain',
  sha256: 'a'.repeat(64),
  state: 'active',
  storeId: `project:${project.projectId}`,
  trashedAt: null,
};
const narrativeOverview: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
    createdAt: '2026-08-23T10:00:00.000Z',
    mainBranchId: '2bfd24c9-7ef8-4865-9a25-41959c614077',
    mainRealityFrameId: '087312ae-50cb-4a91-b9a4-cfa6f60e15a4',
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: '5e513641-4cca-4e5b-baba-865908046714',
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    version: 1,
  },
  currentStoryDesign: {
    createdAt: '2026-08-23T10:00:00.000Z',
    createdBy: 'user',
    logline: '失忆的航海家寻找真相。',
    storyCore: null,
    themeDirection: null,
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    title: '逆风之海',
    version: 1,
  },
  initializedAt: '2026-08-23T10:00:00.000Z',
  mode: 'original',
  narrativeProjectId: 'f14806ad-f17d-4384-ae18-312a6b537aa3',
  projectId: project.projectId,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: {
    canonScopeId: '9f0973b2-2c37-4d37-b5fc-b76fdc358a9f',
    kind: 'target',
    label: '目标正典',
  },
};
const emptyStoryWorkflow: StoryDevelopmentWorkflow = {
  activeStageId: 'creative_brief',
  definitionReleaseId: 'nos.workflow.story-development:v1',
  progress: { completed: 0, stale: 0, total: 8 },
  projectId: project.projectId,
  stages: (
    [
      ['creative_brief', '创作设定', '确认创作模式、目标正典与本体基线。'],
      ['story_core', '故事核心', '明确标题、核心命题与一句话故事。'],
      ['world_building', '人物与世界', '建立角色、地点和世界规则。'],
      ['storyline', '故事线', '组织正式故事事件。'],
      ['plot_structure', '剧情结构', '锁定主副线和人物弧。'],
      ['scene_planning', '场景规划', '建立场景与节拍契约。'],
      ['validation', '验证锁定', '检查事实、因果和覆盖。'],
      ['script_handoff', '剧本交接', '冻结输入并交给剧本。'],
    ] as const
  ).map(([stageId, label, description]) => ({
    completion: null,
    description,
    isActive: stageId === 'creative_brief',
    label,
    readiness: 'blocked',
    requirements: [],
    stageId,
    staleReason: null,
  })),
  status: 'active',
  updatedAt: null,
  version: 0,
  workflowRunId: null,
};
const emptyWorldState: WorldStateSnapshot = {
  assertions: [],
  baseline: {
    canonScopeId: narrativeOverview.currentStoryBaseline.canonScopeId,
    createdAt: narrativeOverview.currentStoryBaseline.createdAt,
    factChangeSetId: null,
    mainBranchId: narrativeOverview.currentStoryBaseline.mainBranchId,
    mainRealityFrameId: narrativeOverview.currentStoryBaseline.mainRealityFrameId,
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: null,
    storyBaselineId: narrativeOverview.currentStoryBaseline.storyBaselineId,
    storyDesignVersionId: narrativeOverview.currentStoryBaseline.storyDesignVersionId,
    version: 1,
  },
  conflicts: [],
  cursor: {
    branchId: narrativeOverview.currentStoryBaseline.mainBranchId,
    canonScopeId: narrativeOverview.currentStoryBaseline.canonScopeId,
    projectId: project.projectId,
    realityFrameId: narrativeOverview.currentStoryBaseline.mainRealityFrameId,
    reviewScope: 'accepted',
    storyBaselineId: narrativeOverview.currentStoryBaseline.storyBaselineId,
    worldOrdinal: 0,
  },
  entities: [],
  events: [],
  inverseRelations: [],
};
const narrativeOntology: NarrativeOntologySnapshot = {
  binding: {
    boundAt: '2026-08-23T10:00:00.000Z',
    boundBy: 'system',
    narrativeProjectId: narrativeOverview.narrativeProjectId,
    ontologyBindingVersionId: 'f42d6d71-b887-4e70-863d-52ded0cc023a',
    ontologyReleaseId: 'core:narrative:v1',
    projectId: project.projectId,
    reason: 'Initial Narrative ontology binding.',
    version: 1,
  },
  projectId: project.projectId,
  release: {
    contentHash: 'c'.repeat(64),
    fields: [],
    ontologyReleaseId: 'core:narrative:v1',
    packageId: 'core:narrative',
    publishedAt: '2026-08-23T00:00:00.000Z',
    relations: [],
    schemaVersion: 1,
    status: 'published',
    types: [],
    version: 1,
  },
  state: 'ready',
};
const classificationTerms: readonly ClassificationTermDefinition[] = [
  classificationTerm(
    'nos.delivery.form.dynamic_comic',
    'delivery.content_form',
    '动态漫画',
    'workspace-project',
  ),
  classificationTerm('nos.narrative.era.unspecified', 'narrative.story_era', '未确定'),
  classificationTerm('nos.narrative.era.ancient', 'narrative.story_era', '古代'),
  classificationTerm('nos.narrative.era.contemporary', 'narrative.story_era', '当代'),
  classificationTerm('nos.narrative.world.unspecified', 'narrative.world_mode', '未确定'),
  classificationTerm('nos.narrative.world.fantasy_world', 'narrative.world_mode', '奇幻世界'),
  classificationTerm('nos.narrative.world.real_world', 'narrative.world_mode', '现实世界'),
  classificationTerm('nos.narrative.genre.suspense', 'narrative.genre', '悬疑'),
  classificationTerm('nos.narrative.genre.political_intrigue', 'narrative.genre', '权谋'),
  classificationTerm('nos.narrative.genre.romance', 'narrative.genre', '爱情'),
  classificationTerm('nos.narrative.setting.urban', 'narrative.setting', '都市'),
  classificationTerm('nos.narrative.setting.palace', 'narrative.setting', '宫廷'),
  classificationTerm('nos.narrative.setting.jianghu', 'narrative.setting', '江湖'),
  classificationTerm('nos.narrative.tone.restrained', 'narrative.tone', '克制'),
  classificationTerm('nos.narrative.tone.dark', 'narrative.tone', '暗黑'),
];
const visualClassificationTerms: readonly ClassificationTermDefinition[] = [
  classificationTerm('nos.visual.medium.unspecified', 'visual.medium', '未确定', 'production'),
  classificationTerm('nos.visual.medium.two_d_animation', 'visual.medium', '2D 动画', 'production'),
  classificationTerm(
    'nos.visual.realism.unspecified',
    'visual.realism_level',
    '未确定',
    'production',
  ),
  classificationTerm('nos.visual.realism.stylized', 'visual.realism_level', '风格化', 'production'),
  classificationTerm(
    'nos.visual.style.anime_inspired',
    'visual.style_family',
    '动漫风格启发',
    'production',
  ),
  classificationTerm(
    'nos.visual.render.cel_shaded',
    'visual.render_technique',
    '赛璐璐着色',
    'production',
  ),
  classificationTerm(
    'nos.visual.motion.limited_animation',
    'visual.motion_style',
    '有限动画',
    'production',
  ),
  classificationTerm('nos.visual.palette.muted', 'visual.palette_mood', '低饱和', 'production'),
];
const visualVocabularyRelease: VisualVocabularyRelease = {
  contentHash: 'd'.repeat(64),
  packageId: 'nos.core.visual',
  publishedAt: '2026-08-24T00:00:00.000Z',
  schemaVersion: 1,
  status: 'published',
  terms: [...visualClassificationTerms],
  version: 1,
  vocabularyReleaseId: 'nos.core.visual:v1',
};
const visualClassificationVersion: VisualClassificationVersion = {
  changeSet: {
    changeItems: [
      {
        dimensionId: 'visual.medium',
        newTermIds: ['nos.visual.medium.two_d_animation'],
        oldTermIds: [],
      },
    ],
    changeSetId: '2d08dadc-0842-4e46-a5d6-173f28366167',
    createdAt: '2026-08-24T10:00:00.000Z',
    newVisualClassificationVersionId: 'fe24feaf-2e04-4d0f-b86b-34ae2aa66811',
    oldVisualClassificationVersionId: null,
    reason: '确认首版视觉分类。',
    visualClassificationId: '280b3b10-3b17-416b-a418-6a25cd6ccf09',
  },
  createdAt: '2026-08-24T10:00:00.000Z',
  createdBy: 'user',
  deliveryBriefReleaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
  deliveryBriefReleaseSequence: 1,
  dependencies: [
    {
      createdAt: '2026-08-24T10:00:00.000Z',
      dependencyKind: 'delivery_brief',
      releaseId: '02f01f84-0e56-47cf-adbf-e579b81fe935',
      releaseSequence: 1,
      versionDependencyId: 'a6af225b-7371-4e0b-90bf-1f0f34acf498',
    },
    {
      createdAt: '2026-08-24T10:00:00.000Z',
      dependencyKind: 'script_release',
      releaseId: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
      releaseSequence: 1,
      versionDependencyId: 'b2eedf06-df65-4f2e-b5da-067676e901c0',
    },
  ],
  impactAssessment: {
    changeSetId: '2d08dadc-0842-4e46-a5d6-173f28366167',
    createdAt: '2026-08-24T10:00:00.000Z',
    impactAssessmentId: 'fd8b34a6-d2e8-41e8-a5e2-e7048651c3f9',
    items: [
      {
        area: 'visual-bible',
        reason: '需要复核视觉圣经。',
        requiresReview: true,
        severity: 'review',
      },
    ],
    ruleVersion: 'nos.visual-classification.impact:v1',
  },
  projectId: project.projectId,
  provenance: 'user-confirmed',
  reason: '确认首版视觉分类。',
  reviewStatus: 'accepted',
  scriptReleaseId: '80b2c62f-3625-4500-9300-7a05c7b29ee9',
  scriptReleaseSequence: 1,
  selection: {
    motionStyleTermIds: ['nos.visual.motion.limited_animation'],
    paletteMoodTermIds: ['nos.visual.palette.muted'],
    realismLevelTermId: 'nos.visual.realism.stylized',
    renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
    styleFamilyTermIds: ['nos.visual.style.anime_inspired'],
    visualMediumTermId: 'nos.visual.medium.two_d_animation',
  },
  version: 1,
  visualClassificationId: '280b3b10-3b17-416b-a418-6a25cd6ccf09',
  visualClassificationVersionId: 'fe24feaf-2e04-4d0f-b86b-34ae2aa66811',
  vocabularyReleaseId: 'nos.core.visual:v1',
};
const creativeClassificationSnapshot: CreativeClassificationSnapshot = {
  composedAt: '2026-08-23T10:00:00.000Z',
  delivery: projectDetails.deliveryClassification,
  narrative: {
    scopes: [
      {
        canonScope: narrativeOverview.targetCanon,
        currentClassification: null,
      },
    ],
    state: 'ready',
  },
  projectId: project.projectId,
  schemaVersion: 1,
  snapshotHash: 'b'.repeat(64),
  visual: { state: 'not_configured' },
  vocabularyRelease: {
    contentHash: 'a'.repeat(64),
    packageId: 'nos.core.creative',
    publishedAt: '2026-08-23T00:00:00.000Z',
    schemaVersion: 1,
    status: 'published',
    terms: [...classificationTerms],
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
};
const narrativeClassificationVersion: NarrativeClassificationVersion = {
  canonKind: 'target',
  canonScopeId: narrativeOverview.targetCanon.canonScopeId,
  changeSet: {
    canonScopeId: narrativeOverview.targetCanon.canonScopeId,
    changeItems: [
      {
        dimensionId: 'narrative.story_era',
        newTermIds: ['nos.narrative.era.ancient'],
        oldTermIds: [],
      },
    ],
    changeSetId: '30f4b2af-39f5-48fb-94a8-49cb50db0567',
    createdAt: '2026-08-23T10:10:00.000Z',
    newClassificationVersionId: '8f5d80e5-a2f5-47bd-930d-8dfa3d1a9766',
    oldClassificationVersionId: null,
    reason: '确认创作分类。',
  },
  createdAt: '2026-08-23T10:10:00.000Z',
  createdBy: 'user',
  impactAssessment: {
    changeSetId: '30f4b2af-39f5-48fb-94a8-49cb50db0567',
    createdAt: '2026-08-23T10:10:00.000Z',
    impactAssessmentId: '15f7b7d9-6fdf-4c49-96cc-8b79ea3ed8b0',
    items: [
      {
        area: 'story-baseline',
        reason: '时代变化需要复核。',
        requiresReview: true,
        severity: 'review',
      },
    ],
  },
  narrativeClassificationVersionId: '8f5d80e5-a2f5-47bd-930d-8dfa3d1a9766',
  narrativeProjectId: narrativeOverview.narrativeProjectId,
  provenance: 'user-confirmed',
  reason: '确认创作分类。',
  reviewStatus: 'accepted',
  selection: {
    primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
    secondaryGenreTermIds: ['nos.narrative.genre.romance'],
    settingTermIds: ['nos.narrative.setting.palace'],
    storyEraTermId: 'nos.narrative.era.ancient',
    toneTermIds: ['nos.narrative.tone.restrained'],
    worldModeTermId: 'nos.narrative.world.fantasy_world',
  },
  version: 1,
  vocabularyReleaseId: 'nos.core.creative:v1',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('App', () => {
  it('loads the project identified by the current route', async () => {
    const bridge = installBridge({ projects: [project] });

    renderApp(`/projects/${project.projectId}`);

    expect(await screen.findByRole('heading', { level: 2, name: project.name })).toBeTruthy();
    expect(bridge.projects.list).toHaveBeenCalledOnce();
    expect(bridge.projects.open).toHaveBeenCalledWith(project.projectId);
    expect(screen.getByRole('status').textContent).toBe('系统就绪');
    expect(screen.getAllByText('动态漫').length).toBeGreaterThan(0);
    expect(screen.getAllByText('抖音').length).toBeGreaterThan(0);
    expect(screen.getByText('简体中文')).toBeTruthy();
    expect(screen.getAllByText('24 集 · 每集 1 分 30 秒').length).toBeGreaterThan(0);
    for (const obsoleteLabel of [
      'PROJECT WORKSPACE',
      'CURRENT PROJECT',
      'RECENT PROJECTS',
      'CORE WORKFLOW',
      'INSPECTOR',
    ]) {
      expect(screen.queryByText(obsoleteLabel)).toBeNull();
    }
    expect(screen.queryByText(/\.nosproj|workspace\.sqlite|\/Users\//u)).toBeNull();
  });

  it('creates the first project from the empty state', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.create.mockResolvedValue(projectDetails);
    renderApp('/projects');

    expect(await screen.findByRole('heading', { name: '从一个清晰的想法开始。' })).toBeTruthy();
    expect(screen.queryByText('LOCAL WORKSPACE')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '创建项目' }));
    const dialog = screen.getByRole('dialog', { name: '创建方式' });
    expect(within(dialog).queryByText('NEW PROJECT')).toBeNull();
    expect(
      within(dialog)
        .getByRole('button', { name: /导入小说/u })
        .hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }));

    expect(within(dialog).getByRole('heading', { name: '项目目标' })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('项目名称'), {
      target: { value: '  星海计划  ' },
    });
    fireEvent.change(within(dialog).getByLabelText('内容形态'), {
      target: { value: 'nos.delivery.form.short_drama' },
    });
    fireEvent.change(within(dialog).getByLabelText('主平台'), {
      target: { value: 'xiaohongshu' },
    });
    fireEvent.change(within(dialog).getByLabelText('主要语言'), {
      target: { value: 'zh-TW' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '上一步' }));
    expect(within(dialog).getByRole('heading', { name: '创建方式' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }));
    expect(within(dialog).getByLabelText('项目名称')).toHaveProperty('value', '  星海计划  ');
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }));

    expect(within(dialog).getByRole('heading', { name: '生产基线' })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('主画幅'), {
      target: { value: '16:9' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '单篇' }));
    fireEvent.change(within(dialog).getByLabelText('目标时长（秒）'), {
      target: { value: '240' },
    });
    fireEvent.change(within(dialog).getByLabelText('质量档位'), {
      target: { value: 'premium' },
    });
    fireEvent.change(within(dialog).getByLabelText('隐私策略'), {
      target: { value: 'hybrid' },
    });
    fireEvent.change(within(dialog).getByLabelText('权利声明'), {
      target: { value: 'authorized' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '创建项目' }));

    expect(await screen.findByRole('heading', { level: 2, name: project.name })).toBeTruthy();
    expect(bridge.projects.create).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      name: '星海计划',
      deliveryClassification: {
        aspectRatio: '16:9',
        contentFormTermId: 'nos.delivery.form.short_drama',
        language: 'zh-TW',
        primaryPlatform: 'xiaohongshu',
        privacy: 'hybrid',
        quality: 'premium',
        rights: 'authorized',
        structure: { kind: 'single', targetDurationSeconds: 240 },
      },
      creationSource: 'blank',
    });
  });

  it('opens another local project from the project switcher', async () => {
    const bridge = installBridge({ projects: [project, secondProject] });
    renderApp(`/projects/${project.projectId}`);

    expect(await screen.findByRole('heading', { level: 2, name: project.name })).toBeTruthy();
    const switcher = screen.getByRole('button', { name: '切换项目' });
    fireEvent.click(switcher);

    expect(switcher.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: `${project.name}，当前项目` })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `切换到${secondProject.name}` }));

    expect(await screen.findByRole('heading', { level: 2, name: secondProject.name })).toBeTruthy();
    expect(bridge.projects.open).toHaveBeenLastCalledWith(secondProject.projectId);
    expect(switcher.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('项目列表')).toBeNull();
  });

  it('restores a project workspace directly from its route after a refresh-equivalent remount', async () => {
    const bridge = installBridge({ projects: [project] });
    const path = `/projects/${project.projectId}/story`;
    const first = renderApp(path);

    expect(
      await screen.findByRole('heading', { name: '粘贴一个片段，或说说你想做的场景' }),
    ).toBeTruthy();
    expect(screen.getByTestId('router-path').textContent).toBe(path);
    first.unmount();

    renderApp(path);
    expect(
      await screen.findByRole('heading', { name: '粘贴一个片段，或说说你想做的场景' }),
    ).toBeTruthy();
    expect(bridge.projects.open).toHaveBeenLastCalledWith(project.projectId);
  });

  it('keeps navigation history and restores the previous workspace', async () => {
    installBridge({ projects: [project] });
    renderApp(`/projects/${project.projectId}`);
    await screen.findByRole('heading', { level: 2, name: project.name });

    fireEvent.click(screen.getByRole('button', { name: '故事工作台' }));
    expect(screen.getByTestId('router-path').textContent).toBe(
      `/projects/${project.projectId}/story`,
    );
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(await screen.findByRole('heading', { name: 'AI 模型' })).toBeTruthy();
    expect(screen.getByTestId('router-path').textContent).toBe('/settings');

    fireEvent.click(screen.getByRole('button', { name: '测试后退' }));
    expect(
      await screen.findByRole('heading', { name: '粘贴一个片段，或说说你想做的场景' }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '测试前进' }));
    expect(await screen.findByRole('heading', { name: 'AI 模型' })).toBeTruthy();
  });

  it('preserves the active workspace when switching projects', async () => {
    const bridge = installBridge({ projects: [project, secondProject] });
    renderApp(`/projects/${project.projectId}/story`);
    await screen.findByRole('heading', { name: '粘贴一个片段，或说说你想做的场景' });

    fireEvent.click(screen.getByRole('button', { name: '切换项目' }));
    fireEvent.click(screen.getByRole('button', { name: `切换到${secondProject.name}` }));

    await waitFor(() =>
      expect(screen.getByTestId('router-path').textContent).toBe(
        `/projects/${secondProject.projectId}/story/overview`,
      ),
    );
    expect(bridge.projects.open).toHaveBeenLastCalledWith(secondProject.projectId);
  });

  it('opens global settings directly without selecting a project', async () => {
    const bridge = installBridge({ projects: [project] });
    renderApp('/settings');

    expect(await screen.findByRole('heading', { name: 'AI 模型' })).toBeTruthy();
    expect(screen.getByTestId('router-path').textContent).toBe('/settings');
    expect(bridge.projects.open).not.toHaveBeenCalled();
  });

  it.each([
    ['分镜工作台', 'storyboard', '分镜工作台'],
    ['生成中心', 'generation', '生成中心'],
    ['版本与实验', 'versions', '版本与实验'],
  ] as const)('routes %s to its persistent project workspace', async (label, segment, heading) => {
    installBridge({ projects: [project] });
    renderApp(`/projects/${project.projectId}`);
    await screen.findByRole('heading', { level: 2, name: project.name });

    fireEvent.click(screen.getByRole('button', { name: label }));

    expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
    expect(screen.getByTestId('router-path').textContent).toBe(
      `/projects/${project.projectId}/${segment}`,
    );
  });

  it('redirects unknown routes to the global projects page without opening another project', async () => {
    const bridge = installBridge({ projects: [project] });
    renderApp('/unknown/workspace');

    await waitFor(() => expect(screen.getByTestId('router-path').textContent).toBe('/projects'));
    expect(bridge.projects.open).not.toHaveBeenCalled();
  });

  it('keeps a missing routed project selected and reports that it cannot be opened', async () => {
    const missingProjectId = '8e27b0e2-7c74-4af4-b334-3a3278087a72';
    const bridge = installBridge({ projects: [project] });
    renderApp(`/projects/${missingProjectId}/story`);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(bridge.projects.open).toHaveBeenCalledWith(missingProjectId);
    expect(bridge.projects.open).not.toHaveBeenCalledWith(project.projectId);
    expect(screen.getByTestId('router-path').textContent).toBe(
      `/projects/${missingProjectId}/story`,
    );
  });

  it('closes the project switcher with Escape', async () => {
    installBridge({ projects: [project] });
    renderApp(`/projects/${project.projectId}`);

    await screen.findByRole('heading', { level: 2, name: project.name });
    const switcher = screen.getByRole('button', { name: '切换项目' });
    fireEvent.click(switcher);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(switcher.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(switcher);
  });

  it('imports, inspects, removes and restores a project Artifact', async () => {
    const bridge = installBridge({ projects: [project] });
    renderApp(`/projects/${project.projectId}`);
    await screen.findByRole('heading', { level: 2, name: project.name });
    fireEvent.click(screen.getByRole('button', { name: '素材库' }));

    expect(await screen.findByRole('heading', { level: 2, name: '素材' })).toBeTruthy();
    expect(screen.getByText('还没有素材。选择本地文件即可开始。')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '导入素材' }));

    expect((await screen.findAllByText(artifact.displayName)).length).toBeGreaterThan(0);
    expect(screen.getByText(artifact.sha256)).toBeTruthy();
    expect(bridge.artifacts.import).toHaveBeenCalledWith(
      project.projectId,
      '24dc5675-ab98-44a6-a3ed-f87823fe29e0',
      expect.any(String),
    );

    fireEvent.click(screen.getByRole('button', { name: `移除${artifact.displayName}` }));
    expect(await screen.findByRole('region', { name: '已移除' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `恢复${artifact.displayName}` }));
    expect(await screen.findByRole('region', { name: '项目素材' })).toBeTruthy();
  });

  it('initializes a Narrative and registers an original target realization', async () => {
    const bridge = installBridge({ projects: [project] });
    bridge.artifacts.list.mockResolvedValue([artifact]);
    bridge.narrative.getOntology.mockResolvedValue(narrativeOntology);
    bridge.narrative.initialize.mockResolvedValue(narrativeOverview);
    bridge.narrative.registerTargetRealization.mockImplementation(async (input) => ({
      ...narrativeOverview,
      realizations: [
        {
          artifact: {
            artifactId: artifact.artifactId,
            byteSize: artifact.byteSize,
            displayName: artifact.displayName,
            mediaType: artifact.mediaType,
            sha256: artifact.sha256,
            storeId: artifact.storeId,
          },
          canonScopeId: narrativeOverview.targetCanon.canonScopeId,
          createdAt: '2026-08-23T10:05:00.000Z',
          createdBy: 'user',
          narrativeRealizationId: '97690a92-dcc8-44e9-9af8-690a1c12744a',
          narrativeRealizationVersionId: '7c7d704d-35c6-474b-b9b2-f2d09fccde8c',
          parentVersionId: null,
          realizationType: input.realizationType,
          storyBaselineId: narrativeOverview.currentStoryBaseline.storyBaselineId,
          title: input.title,
          version: 1,
        },
      ],
    }));
    render(<NarrativeWorkspace projectId={project.projectId} />);

    expect(await screen.findByRole('heading', { name: '故事与剧本' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('故事标题'), { target: { value: '逆风之海' } });
    fireEvent.change(screen.getByLabelText('一句话设计'), {
      target: { value: narrativeOverview.currentStoryDesign.logline },
    });
    fireEvent.click(screen.getByRole('button', { name: '建立故事基线' }));

    expect(await screen.findByRole('heading', { name: '逆风之海' })).toBeTruthy();
    expect(screen.getByText('实现版本归属目标正典')).toBeTruthy();
    expect(screen.getByText('core:narrative:v1')).toBeTruthy();
    expect(screen.getByText('0 类型 · 0 关系')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('版本标题'), { target: { value: '剧本第一稿' } });
    fireEvent.click(screen.getByRole('button', { name: '登记不可变版本' }));

    expect(await screen.findByText('剧本第一稿')).toBeTruthy();
    expect(bridge.narrative.initialize).toHaveBeenCalledWith({
      idempotencyKey: expect.any(String),
      logline: narrativeOverview.currentStoryDesign.logline,
      mode: 'original',
      projectId: project.projectId,
      title: '逆风之海',
    });
    expect(bridge.narrative.registerTargetRealization).toHaveBeenCalledWith({
      artifactId: artifact.artifactId,
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      realizationType: 'screenplay',
      title: '剧本第一稿',
    });
  });

  it('creates Story Bible entities and a controlled temporal relation through named capabilities', async () => {
    const bridge = installBridge({ projects: [project] });
    bridge.narrative.getOverview.mockResolvedValue(narrativeOverview);
    bridge.narrative.getOntology.mockResolvedValue(narrativeOntology);
    let baseline: StoryGraphBaseline = emptyWorldState.baseline;
    let entities: StoryEntityVersion[] = [];
    let assertions: StoryAssertion[] = [];
    let version = 1;
    const entityIds = [
      '735a49c2-fd8a-4648-b73d-5ce119086d95',
      '3cb58852-4e01-4bdb-b3b7-b786e1118a0c',
    ];
    const baselineIds = [
      'ed315ae7-0ca1-4e8b-9c3e-8295d77a701c',
      '6102b40e-d9d1-485f-a35e-80609bf6c57b',
      '34fd425a-1e60-4aa8-889b-4c77b7e967e4',
    ];
    const changeSetIds = [
      '2af99398-bb70-4efe-9243-0966e45e3c1e',
      'ebd538c0-5386-4fbd-84a6-30930cb05d9f',
      'e012fed6-fbc5-49e1-adc0-801f7ab526bd',
    ];
    const requiredId = (values: readonly string[], index: number): string => {
      const value = values[index];
      if (value === undefined) throw new Error('Test fixture ID is missing.');
      return value;
    };
    const worldSnapshot = (worldOrdinal: number): WorldStateSnapshot => ({
      assertions,
      baseline,
      conflicts: [],
      cursor: {
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        projectId: project.projectId,
        realityFrameId: baseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: baseline.storyBaselineId,
        worldOrdinal,
      },
      entities,
      events: [],
      inverseRelations: [],
    });
    bridge.narrative.getWorldState.mockImplementation(async (input) =>
      worldSnapshot(input.worldOrdinal),
    );
    bridge.narrative.createStoryEntity.mockImplementation(async (input) => {
      const index = entities.length;
      const previous = baseline;
      version += 1;
      baseline = {
        ...previous,
        factChangeSetId: requiredId(changeSetIds, index),
        parentStoryBaselineId: previous.storyBaselineId,
        storyBaselineId: requiredId(baselineIds, index),
        version,
      };
      const entity: StoryEntityVersion = {
        aliases: input.aliases,
        canonScopeId: input.canonScopeId,
        createdAt: '2026-08-23T10:11:00.000Z',
        createdBy: 'user',
        description: input.description,
        displayName: input.displayName,
        entityTypeId: input.entityTypeId,
        narrativeProfile: input.narrativeProfile ?? null,
        storyEntityId: requiredId(entityIds, index),
        storyEntityVersionId:
          index === 0
            ? '631357c8-3a45-435a-8752-f49897d44021'
            : 'ce472eee-9134-42d8-8da1-3051a946e778',
        version: 1,
      };
      entities = [...entities, entity];
      return mutationResult(previous, baseline, entity, null);
    });
    bridge.narrative.assertStoryFact.mockImplementation(async (input) => {
      const previous = baseline;
      version += 1;
      baseline = {
        ...previous,
        factChangeSetId: requiredId(changeSetIds, 2),
        parentStoryBaselineId: previous.storyBaselineId,
        storyBaselineId: requiredId(baselineIds, 2),
        version,
      };
      const assertion: StoryAssertion = {
        assertionId: 'bd0c82bf-460d-417c-bc75-4fa064426ad7',
        assertionKind: 'author_decision',
        branchId: input.branchId,
        canonScopeId: input.canonScopeId,
        confidence: input.confidence,
        createdAt: '2026-08-23T10:13:00.000Z',
        createdBy: 'user',
        discourseRange: input.discourseRange,
        endedAtWorldOrdinal: null,
        evidence: [
          {
            evidenceId: 'b3882740-9d9a-430f-8b5f-1aa5ed737448',
            kind: 'author_decision',
            note: '用户在 Story Bible 中确认。',
          },
        ],
        object:
          input.assertion.predicateKind === 'relation'
            ? input.assertion.object
            : { kind: 'entity', storyEntityId: requiredId(entityIds, 1) },
        ontologyReleaseId: 'core:narrative:v1',
        predicateDefinitionId: input.assertion.predicateDefinitionId,
        predicateKind: 'relation',
        realityFrameId: input.realityFrameId,
        reviewStatus: 'accepted',
        subject: input.subject,
        supersedesAssertionId: null,
        worldRange: input.worldRange,
      };
      assertions = [assertion];
      return mutationResult(previous, baseline, null, assertion);
    });

    render(<NarrativeWorkspace projectId={project.projectId} />);
    expect(await screen.findByRole('heading', { name: /Story Bible/u })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '剧情计划 · 戏剧义务' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '结构化剧本工作台' })).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '发布中心 · 交付与剧本锁定' })).toBeTruthy();
    expect(bridge.narrative.getPlotPlan).toHaveBeenCalledWith({
      plotPlanVersionId: null,
      projectId: project.projectId,
    });
    expect(bridge.narrative.getStructuredScript).toHaveBeenCalledWith({
      narrativeRealizationId: null,
      projectId: project.projectId,
      structuredScriptVersionId: null,
    });

    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '林舟' } });
    fireEvent.change(screen.getByLabelText('描述'), { target: { value: '失忆的航海家。' } });
    fireEvent.click(screen.getByRole('button', { name: '确认并创建' }));
    expect((await screen.findAllByText('林舟')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('实体类型'), {
      target: { value: 'nos.core.location' },
    });
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '北岸灯塔' } });
    fireEvent.change(screen.getByLabelText('描述'), { target: { value: '风暴中的灯塔。' } });
    fireEvent.click(screen.getByRole('button', { name: '确认并创建' }));
    expect((await screen.findAllByText('北岸灯塔')).length).toBeGreaterThan(0);

    const confirmFact = screen.getByRole('button', { name: '确认正式事实' });
    await waitFor(() => expect(confirmFact.hasAttribute('disabled')).toBe(false));
    fireEvent.click(confirmFact);
    await waitFor(() => expect(bridge.narrative.assertStoryFact).toHaveBeenCalledOnce());
    expect(bridge.narrative.createStoryEntity).toHaveBeenCalledTimes(2);
    expect(bridge.narrative.assertStoryFact).toHaveBeenCalledWith(
      expect.objectContaining({
        assertion: expect.objectContaining({ predicateDefinitionId: 'nos.rel.located_at' }),
        expectedStoryBaselineId: baselineIds[1],
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      }),
    );
  });

  it('confirms an orthogonal Target Narrative classification without inferring Visual Medium', async () => {
    const bridge = installBridge({ projects: [project] });
    bridge.narrative.initialize.mockResolvedValue(narrativeOverview);
    bridge.narrative.setClassification.mockResolvedValue(narrativeClassificationVersion);
    render(<NarrativeWorkspace projectId={project.projectId} />);
    fireEvent.change(await screen.findByLabelText('故事标题'), { target: { value: '逆风之海' } });
    fireEvent.change(screen.getByLabelText('一句话设计'), {
      target: { value: narrativeOverview.currentStoryDesign.logline },
    });
    fireEvent.click(screen.getByRole('button', { name: '建立故事基线' }));

    expect(await screen.findByRole('heading', { name: '创作分类档案' })).toBeTruthy();
    expect(screen.getByText('正式 Delivery v1，不推断时代、题材或视觉媒介')).toBeTruthy();
    expect(screen.getByText('动态漫画等交付值不会暗推 2D 或动漫风格')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('故事时代'), {
      target: { value: 'nos.narrative.era.ancient' },
    });
    fireEvent.change(screen.getByLabelText('世界类型'), {
      target: { value: 'nos.narrative.world.fantasy_world' },
    });
    fireEvent.change(screen.getByLabelText('主题材'), {
      target: { value: 'nos.narrative.genre.political_intrigue' },
    });
    selectMultiple(screen.getByLabelText('叙事场域（可多选）'), ['nos.narrative.setting.palace']);
    fireEvent.click(screen.getByRole('button', { name: '确认分类版本' }));

    await vi.waitFor(() => expect(bridge.narrative.setClassification).toHaveBeenCalledOnce());
    expect(bridge.narrative.setClassification).toHaveBeenCalledWith({
      canonScopeId: narrativeOverview.targetCanon.canonScopeId,
      expectedCurrentVersionId: null,
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      reason: '确认创作分类。',
      selection: {
        primaryGenreTermId: 'nos.narrative.genre.political_intrigue',
        secondaryGenreTermIds: [],
        settingTermIds: ['nos.narrative.setting.palace'],
        storyEraTermId: 'nos.narrative.era.ancient',
        toneTermIds: [],
        worldModeTermId: 'nos.narrative.world.fantasy_world',
      },
      vocabularyReleaseId: 'nos.core.creative:v1',
    });
  });

  it('confirms Visual Classification only after explicit Delivery and Script releases', async () => {
    const bridge = installBridge({ projects: [project] });
    const deliveryBriefReleaseId = '02f01f84-0e56-47cf-adbf-e579b81fe935';
    const scriptReleaseId = '80b2c62f-3625-4500-9300-7a05c7b29ee9';
    bridge.narrative.initialize.mockResolvedValue(narrativeOverview);
    bridge.projects.getDeliveryBriefs.mockResolvedValue({
      currentReleaseId: deliveryBriefReleaseId,
      items: [],
      projectId: project.projectId,
      state: 'ready',
    });
    bridge.narrative.getScriptReleases.mockResolvedValue({
      currentReleaseId: scriptReleaseId,
      impactAssessments: [],
      items: [],
      projectId: project.projectId,
      state: 'ready',
    });
    render(<NarrativeWorkspace projectId={project.projectId} />);
    fireEvent.change(await screen.findByLabelText('故事标题'), { target: { value: '逆风之海' } });
    fireEvent.change(screen.getByLabelText('一句话设计'), {
      target: { value: narrativeOverview.currentStoryDesign.logline },
    });
    fireEvent.click(screen.getByRole('button', { name: '建立故事基线' }));

    const visualButton = await screen.findByRole('button', { name: '确认首版视觉分类' });
    await waitFor(() => expect(visualButton.hasAttribute('disabled')).toBe(false));
    fireEvent.change(screen.getByLabelText('视觉媒介'), {
      target: { value: 'nos.visual.medium.two_d_animation' },
    });
    fireEvent.change(screen.getByLabelText('写实程度'), {
      target: { value: 'nos.visual.realism.stylized' },
    });
    selectMultiple(screen.getByLabelText('风格家族'), ['nos.visual.style.anime_inspired']);
    selectMultiple(screen.getByLabelText('渲染技法'), ['nos.visual.render.cel_shaded']);
    selectMultiple(screen.getByLabelText('运动风格'), ['nos.visual.motion.limited_animation']);
    selectMultiple(screen.getByLabelText('色调情绪'), ['nos.visual.palette.muted']);
    fireEvent.click(visualButton);

    await waitFor(() => expect(bridge.production.setVisualClassification).toHaveBeenCalledOnce());
    expect(bridge.production.setVisualClassification).toHaveBeenCalledWith({
      deliveryBriefReleaseId,
      expectedCurrentVersionId: null,
      idempotencyKey: expect.any(String),
      projectId: project.projectId,
      reason: '确认视觉分类方向。',
      scriptReleaseId,
      selection: {
        motionStyleTermIds: ['nos.visual.motion.limited_animation'],
        paletteMoodTermIds: ['nos.visual.palette.muted'],
        realismLevelTermId: 'nos.visual.realism.stylized',
        renderTechniqueTermIds: ['nos.visual.render.cel_shaded'],
        styleFamilyTermIds: ['nos.visual.style.anime_inspired'],
        visualMediumTermId: 'nos.visual.medium.two_d_animation',
      },
      vocabularyReleaseId: 'nos.core.visual:v1',
    });
  });

  it('shows the current Visual Classification and its version history', async () => {
    const bridge = installBridge({ projects: [project] });
    bridge.narrative.getOverview.mockResolvedValue(narrativeOverview);
    bridge.creativeClassification.getSnapshot.mockResolvedValue({
      ...creativeClassificationSnapshot,
      visual: {
        currentClassification: visualClassificationVersion,
        state: 'ready',
        vocabularyRelease: visualVocabularyRelease,
      },
    });
    bridge.production.getVisualClassification.mockResolvedValue({
      currentVersionId: visualClassificationVersion.visualClassificationVersionId,
      items: [visualClassificationVersion],
      projectId: project.projectId,
      state: 'ready',
      vocabularyRelease: visualVocabularyRelease,
    });
    render(<NarrativeWorkspace projectId={project.projectId} />);

    expect(await screen.findByText('视觉分类历史（1）')).toBeTruthy();
    expect(screen.getByText('当前正式 v1', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByText('视觉分类历史（1）'));
    expect(await screen.findByText('确认首版视觉分类。')).toBeTruthy();
  });

  it('shows creating while project storage initialization is pending', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.create.mockReturnValue(new Promise(() => undefined));
    renderApp('/projects');

    fireEvent.click(await screen.findByRole('button', { name: '创建项目' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }));
    fireEvent.change(within(dialog).getByLabelText('项目名称'), {
      target: { value: '漫游者' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '下一步' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '创建项目' }));

    expect(await screen.findByRole('heading', { name: '创建项目' })).toBeTruthy();
    expect(
      screen.getAllByRole('status').some((status) => status.textContent?.includes('创建项目')),
    ).toBe(true);
  });

  it('retries a failed project list without exposing internal errors', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.list.mockRejectedValueOnce(new Error('/private/workspace.sqlite'));
    renderApp('/projects');

    expect((await screen.findByRole('alert')).textContent).toContain('项目不可用');
    expect(screen.queryByText(/private\/workspace/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(await screen.findByRole('heading', { name: '从一个清晰的想法开始。' })).toBeTruthy();
    expect(bridge.projects.list).toHaveBeenCalledTimes(2);
  });

  it('shows the system error only through its private status label', async () => {
    installBridge({ healthError: true, projects: [] });
    renderApp('/projects');

    expect(await screen.findByText('需要处理')).toBeTruthy();
    expect(screen.getAllByText('需要处理')).toHaveLength(1);
    expect(screen.queryByText(/private stack and path/u)).toBeNull();
  });

  it('renders compact global landmarks and icon navigation', () => {
    installBridge({ pending: true, projects: [] });
    renderApp('/projects');

    const navigation = screen.getByRole('navigation', { name: '主要导航' });
    expect(navigation.querySelectorAll('.nav-item svg')).toHaveLength(7);
    for (const label of ['项目', '故事', '剧本', '分镜', '素材', '生成', '版本']) {
      expect(within(navigation).getByText(label)).toBeTruthy();
    }
    expect(within(navigation).queryByText('设定')).toBeNull();
    expect(screen.getByRole('button', { name: '切换项目' }).textContent).toContain('加载中本地');
    expect(screen.getByRole('button', { name: '设置' }).querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: '项目检查器' })).toBeTruthy();
    expect(screen.getByLabelText('生成队列')).toBeTruthy();
    expect(screen.getByRole('button', { name: '通知' }).querySelector('svg')).toBeTruthy();
    expect(document.querySelector('.wordmark')).toBeNull();
    expect(document.querySelector('.nav-item__indicator')).toBeNull();
    expect(document.querySelector('.kernel-status')).toBeNull();
    expect(screen.getByRole('button', { name: '项目总览' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('opens the screenplay as an immersive project workspace', async () => {
    installBridge({ projects: [project] });
    renderApp(`/projects/${project.projectId}`);

    await screen.findByRole('heading', { level: 2, name: project.name });
    fireEvent.click(screen.getByRole('button', { name: '剧本工作台' }));

    expect(await screen.findByRole('heading', { name: '还没有结构化剧本' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: '项目检查器' })).toBeNull();
    expect(screen.queryByLabelText('生成队列')).toBeNull();
    expect(screen.queryByRole('button', { name: '新建项目' })).toBeNull();
  });

  it('opens the story as an immersive project workspace with a unified content directory', async () => {
    installBridge({ projects: [project] });
    renderApp(`/projects/${project.projectId}`);

    await screen.findByRole('heading', { level: 2, name: project.name });
    fireEvent.click(screen.getByRole('button', { name: '故事工作台' }));

    expect(
      await screen.findByRole('heading', { name: '粘贴一个片段，或说说你想做的场景' }),
    ).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: '故事创作阶段' })).toBeNull();
    expect(screen.getByRole('navigation', { name: '故事内容' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^人物/u })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^世界/u })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^待确认/u })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: '项目检查器' })).toBeNull();
    expect(screen.queryByLabelText('生成队列')).toBeNull();
    expect(screen.queryByRole('button', { name: '新建项目' })).toBeNull();
  });
});

function renderApp(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <App />
      <RouterTestControls />
    </MemoryRouter>,
  );
}

function RouterTestControls() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div className="visually-hidden">
      <span data-testid="router-path">{location.pathname}</span>
      <button onClick={() => void navigate(-1)} type="button">
        测试后退
      </button>
      <button onClick={() => void navigate(1)} type="button">
        测试前进
      </button>
    </div>
  );
}

function installBridge(options: {
  readonly healthError?: boolean;
  readonly pending?: boolean;
  readonly projects: readonly ProjectSummary[];
}) {
  const pending = new Promise<never>(() => undefined);
  const projects = {
    create: vi.fn<(input: ProjectCreateRequest['payload']) => Promise<ProjectDetails>>(),
    getDeliveryBriefs: vi.fn().mockResolvedValue({
      currentReleaseId: null,
      items: [],
      projectId: project.projectId,
      state: 'empty',
    }),
    list: vi.fn<() => Promise<readonly ProjectSummary[]>>().mockResolvedValue(options.projects),
    open: vi
      .fn<(projectId: string) => Promise<ProjectDetails>>()
      .mockImplementation(async (projectId) => {
        const found = options.projects.find((item) => item.projectId === projectId);

        if (found === undefined) {
          throw new Error('Project not found');
        }

        return { ...projectDetails, ...found };
      }),
    publishDeliveryBrief: vi.fn(),
    revokeDeliveryBrief: vi.fn(),
  };
  const artifacts = {
    import: vi.fn().mockResolvedValue(artifact),
    list: vi.fn().mockResolvedValue([]),
    restore: vi.fn().mockResolvedValue(artifact),
    selectFile: vi.fn().mockResolvedValue({
      byteSize: artifact.byteSize,
      displayName: artifact.displayName,
      expiresAt: '2026-08-23T10:05:00.000Z',
      grantId: '24dc5675-ab98-44a6-a3ed-f87823fe29e0',
    }),
    trash: vi.fn().mockResolvedValue({
      ...artifact,
      state: 'trashed',
      trashedAt: '2026-08-23T10:03:00.000Z',
    }),
  };
  const narrative = {
    analyzePlotPlan: vi.fn(),
    analyzeStructuredScript: vi.fn(),
    assessScriptReleaseImpact: vi.fn(),
    assertStoryFact: vi.fn(),
    createProposition: vi.fn(),
    createStoryEntity: vi.fn(),
    endStoryAssertion: vi.fn(),
    getAudienceDisclosure: vi.fn().mockResolvedValue({
      baseline: emptyWorldState.baseline,
      conflicts: [],
      cursor: {
        audienceScope: 'general',
        branchId: emptyWorldState.baseline.mainBranchId,
        canonScopeId: emptyWorldState.baseline.canonScopeId,
        discourseOrdinal: 0,
        projectId: project.projectId,
        propositionIds: [],
        realityFrameId: emptyWorldState.baseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: emptyWorldState.baseline.storyBaselineId,
      },
      propositions: [],
      states: [],
    }),
    getCharacterKnowledge: vi.fn(),
    getOntology: vi
      .fn<(projectId: string) => Promise<NarrativeOntologySnapshot>>()
      .mockResolvedValue({ projectId: project.projectId, state: 'not_initialized' }),
    getOverview: vi.fn().mockResolvedValue(null),
    getPlotPlan: vi.fn().mockResolvedValue({
      currentVersion: null,
      projectId: project.projectId,
      state: 'not_initialized',
    }),
    getStructuredScript: vi.fn().mockResolvedValue({
      items: [],
      projectId: project.projectId,
      state: 'empty',
    }),
    getScriptReleases: vi.fn().mockResolvedValue({
      currentReleaseId: null,
      impactAssessments: [],
      items: [],
      projectId: project.projectId,
      state: 'empty',
    }),
    getWorldState: vi.fn().mockResolvedValue(emptyWorldState),
    getStoryWorkflow: vi.fn().mockResolvedValue(emptyStoryWorkflow),
    getCreativeBriefAgentWorkspace: vi.fn().mockResolvedValue({
      activeRun: null,
      latestCandidate: null,
    }),
    getStoryAgentWorkspace: vi.fn().mockResolvedValue({
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
    }),
    getStoryStageAgentWorkspace: vi.fn().mockResolvedValue({
      activeRun: null,
      candidateHistory: [],
      decisions: [],
      latestCandidate: null,
      messages: [],
      stageId: 'world_building',
    }),
    getStoryPlotStageAgentWorkspace: vi
      .fn()
      .mockImplementation(
        async (_projectId: string, stageId: 'plot_structure' | 'scene_planning') => ({
          activeRun: null,
          candidateHistory: [],
          decisions: [],
          latestCandidate: null,
          messages: [],
          reviewReadiness: { state: 'none' as const },
          stageId,
        }),
      ),
    initialize: vi.fn(),
    publishPlotPlan: vi.fn(),
    publishScriptRelease: vi.fn(),
    revokeScriptRelease: vi.fn(),
    saveStructuredScript: vi.fn(),
    registerSourceDocument: vi.fn(),
    registerTargetRealization: vi.fn(),
    recordStoryEvent: vi.fn(),
    setAudienceDisclosureState: vi.fn(),
    setCharacterEpistemicState: vi.fn(),
    setClassification: vi.fn(),
    startCreativeBriefAgentRun: vi.fn(),
    startStoryAgentRun: vi.fn(),
    cancelCreativeBriefAgentRun: vi.fn(),
    cancelStoryAgentRun: vi.fn(),
    adoptCreativeBriefAgentCandidate: vi.fn(),
    adoptStoryAgentCandidate: vi.fn(),
    rejectCreativeBriefAgentCandidate: vi.fn(),
    rejectStoryAgentCandidate: vi.fn(),
  };
  const creativeClassification = {
    getSnapshot: vi.fn().mockResolvedValue(creativeClassificationSnapshot),
  };
  const aiProviders = {
    deleteDeepSeekCredential: vi.fn(),
    getCatalog: vi.fn().mockResolvedValue({
      providers: [
        {
          baseUrl: 'https://api.deepseek.com',
          configured: false,
          credentialRef: 'nos.credential.ai-provider.deepseek.default',
          displayName: 'DeepSeek',
          providerId: 'deepseek',
          recommendedModels: ['deepseek-v4-flash', 'deepseek-v4-pro'],
          secureStorageAvailable: true,
        },
      ],
    }),
    getTextModelSettings: vi.fn().mockResolvedValue({
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'qwen2.5:14b',
      providerId: 'loopback_openai',
      revision: 1,
      updatedAt: '2026-08-25T03:00:00.000Z',
    }),
    saveDeepSeekCredential: vi.fn(),
    setTextModelSettings: vi.fn(),
    testDeepSeekConnection: vi.fn(),
  };
  const production = {
    getVisualClassification: vi
      .fn<
        (input: {
          readonly projectId: string;
          readonly visualClassificationVersionId: string | null;
        }) => Promise<VisualClassificationCollection>
      >()
      .mockResolvedValue({
        currentVersionId: null,
        items: [],
        projectId: project.projectId,
        state: 'empty',
        vocabularyRelease: visualVocabularyRelease,
      }),
    setVisualClassification: vi.fn().mockResolvedValue({}),
  };

  projects.create.mockResolvedValue(projectDetails);

  if (options.pending === true) {
    projects.list.mockReturnValue(pending);
  }

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      aiProviders,
      artifacts,
      creativeClassification,
      narrative,
      production,
      projects,
      system: {
        getHealth: vi.fn().mockImplementation(() => {
          if (options.pending === true) {
            return pending;
          }

          if (options.healthError === true) {
            return Promise.reject(new Error('private stack and path'));
          }

          return Promise.resolve({
            protocolVersion: PROTOCOL_VERSION,
            service: 'production-kernel',
            startedAt: '2026-08-23T10:00:00.000Z',
            status: 'ready',
          });
        }),
      },
    },
  });

  return { artifacts, creativeClassification, narrative, production, projects };
}

function classificationTerm(
  termId: string,
  dimensionId: ClassificationDimensionId,
  label: string,
  ownerContext: ClassificationTermDefinition['ownerContext'] = 'narrative',
): ClassificationTermDefinition {
  return {
    aliases: [],
    broaderTermIds: [],
    canonicalKey: termId.split('.').at(-1) ?? termId,
    description: `${label}分类。`,
    dimensionId,
    label,
    ownerContext,
    replacementTermIds: [],
    status: 'published',
    termId,
  };
}

function mutationResult(
  previous: StoryGraphBaseline,
  next: StoryGraphBaseline,
  entity: StoryEntityVersion | null,
  assertion: StoryAssertion | null,
): StoryFactMutationResult {
  if (next.factChangeSetId === null) throw new Error('Test mutation requires a FactChangeSet.');
  return {
    baseline: next,
    changeSet: {
      actor: 'user',
      createdAt: '2026-08-23T10:11:00.000Z',
      factChangeSetId: next.factChangeSetId,
      fromStoryBaselineId: previous.storyBaselineId,
      reason: 'Story Bible test mutation.',
      toStoryBaselineId: next.storyBaselineId,
    },
    changedAssertion: assertion,
    changedEntity: entity,
    changedEvent: null,
  };
}

function selectMultiple(control: HTMLElement, values: readonly string[]): void {
  const select = control as HTMLSelectElement;
  for (const option of select.options) option.selected = values.includes(option.value);
  fireEvent.change(select);
}
