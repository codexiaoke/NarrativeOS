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
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './app';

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
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: '5e513641-4cca-4e5b-baba-865908046714',
    storyDesignVersionId: '8dcc55f0-b6e3-47cf-9a44-c8417b92d59d',
    version: 1,
  },
  currentStoryDesign: {
    createdAt: '2026-08-23T10:00:00.000Z',
    createdBy: 'user',
    logline: '失忆的航海家寻找真相。',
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
  it('loads and opens the persisted project returned by the capability bridge', async () => {
    const bridge = installBridge({ projects: [project] });

    render(<App />);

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
    render(<App />);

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
    render(<App />);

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

  it('closes the project switcher with Escape', async () => {
    installBridge({ projects: [project] });
    render(<App />);

    await screen.findByRole('heading', { level: 2, name: project.name });
    const switcher = screen.getByRole('button', { name: '切换项目' });
    fireEvent.click(switcher);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(switcher.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(switcher);
  });

  it('imports, inspects, removes and restores a project Artifact', async () => {
    const bridge = installBridge({ projects: [project] });
    render(<App />);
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
    render(<App />);
    await screen.findByRole('heading', { level: 2, name: project.name });
    fireEvent.click(screen.getByRole('button', { name: '故事与剧本' }));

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

  it('confirms an orthogonal Target Narrative classification without inferring Visual Medium', async () => {
    const bridge = installBridge({ projects: [project] });
    bridge.narrative.initialize.mockResolvedValue(narrativeOverview);
    bridge.narrative.setClassification.mockResolvedValue(narrativeClassificationVersion);
    render(<App />);
    await screen.findByRole('heading', { level: 2, name: project.name });
    fireEvent.click(screen.getByRole('button', { name: '故事与剧本' }));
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

  it('shows creating while project storage initialization is pending', async () => {
    const bridge = installBridge({ projects: [] });
    bridge.projects.create.mockReturnValue(new Promise(() => undefined));
    render(<App />);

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
    render(<App />);

    expect((await screen.findByRole('alert')).textContent).toContain('项目不可用');
    expect(screen.queryByText(/private\/workspace/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(await screen.findByRole('heading', { name: '从一个清晰的想法开始。' })).toBeTruthy();
    expect(bridge.projects.list).toHaveBeenCalledTimes(2);
  });

  it('shows the system error only through its private status label', async () => {
    installBridge({ healthError: true, projects: [] });
    render(<App />);

    expect(await screen.findByText('需要处理')).toBeTruthy();
    expect(screen.getAllByText('需要处理')).toHaveLength(1);
    expect(screen.queryByText(/private stack and path/u)).toBeNull();
  });

  it('renders compact global landmarks and icon navigation', () => {
    installBridge({ pending: true, projects: [] });
    render(<App />);

    const navigation = screen.getByRole('navigation', { name: '主要导航' });
    expect(navigation.querySelectorAll('.nav-item svg')).toHaveLength(7);
    for (const label of ['项目', '剧本', '分镜', '设定', '素材', '生成', '版本']) {
      expect(within(navigation).getByText(label)).toBeTruthy();
    }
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
});

function installBridge(options: {
  readonly healthError?: boolean;
  readonly pending?: boolean;
  readonly projects: readonly ProjectSummary[];
}) {
  const pending = new Promise<never>(() => undefined);
  const projects = {
    create: vi.fn<(input: ProjectCreateRequest['payload']) => Promise<ProjectDetails>>(),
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
    getOntology: vi
      .fn<(projectId: string) => Promise<NarrativeOntologySnapshot>>()
      .mockResolvedValue({ projectId: project.projectId, state: 'not_initialized' }),
    getOverview: vi.fn().mockResolvedValue(null),
    initialize: vi.fn(),
    registerSourceDocument: vi.fn(),
    registerTargetRealization: vi.fn(),
    setClassification: vi.fn(),
  };
  const creativeClassification = {
    getSnapshot: vi.fn().mockResolvedValue(creativeClassificationSnapshot),
  };

  projects.create.mockResolvedValue(projectDetails);

  if (options.pending === true) {
    projects.list.mockReturnValue(pending);
  }

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      artifacts,
      creativeClassification,
      narrative,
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

  return { artifacts, creativeClassification, narrative, projects };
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

function selectMultiple(control: HTMLElement, values: readonly string[]): void {
  const select = control as HTMLSelectElement;
  for (const option of select.options) option.selected = values.includes(option.value);
  fireEvent.change(select);
}
