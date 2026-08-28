// @vitest-environment jsdom

import type {
  ScreenplayAgentWorkspace,
  StoryPlotStageAgentWorkspace,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScreenplayWorkspace } from './screenplay-workspace';

const projectId = id(1);
const characterId = id(2);
const secondCharacterId = id(31);
const thirdCharacterId = id(32);
const firstSceneId = id(3);
const secondSceneId = id(4);
const firstBeatId = id(5);
const secondBeatId = id(6);
const structuredScriptVersionId = id(7);
const plotPlanVersionId = id(8);
const episodeContractId = id(60);
const secondEpisodeContractId = id(61);
const createdAt = '2026-08-24T09:00:00.000Z';

const script: StructuredScriptVersion = {
  actionBlocks: [
    {
      createdAt,
      createdBy: 'user',
      order: 0,
      referencedStoryEventIds: [],
      scriptActionBlockId: id(9),
      scriptBeatId: firstBeatId,
      text: '雨水砸在废弃的集装箱上。',
      version: 1,
    },
    {
      createdAt,
      createdBy: 'user',
      order: 0,
      referencedStoryEventIds: [],
      scriptActionBlockId: id(10),
      scriptBeatId: secondBeatId,
      text: '仓库里只剩下一盏摇晃的灯。',
      version: 1,
    },
  ],
  branchId: id(11),
  canonScopeId: id(12),
  contentHash: 'a'.repeat(64),
  createdAt,
  createdBy: 'user',
  dialogueInteractions: [
    {
      anchorDialogueLineId: id(13),
      createdAt,
      createdBy: 'user',
      dialogueInteractionId: id(35),
      entrantDialogueLineId: id(33),
      interactionIntent: 'interruption',
      overlapIntent: { kind: 'qualitative', value: 'brief' },
      reason: '沈叔抢先打断。',
      timingRelation: 'overlap',
      version: 1,
    },
    {
      anchorDialogueLineId: id(33),
      createdAt,
      createdBy: 'user',
      dialogueInteractionId: id(36),
      entrantDialogueLineId: id(34),
      interactionIntent: 'chorus',
      overlapIntent: { kind: 'unspecified' },
      reason: '两人同时回应。',
      timingRelation: 'same_start',
      version: 1,
    },
  ],
  dialogueLines: [
    {
      communicatedPropositionIds: [],
      continuationOfDialogueLineId: null,
      createdAt,
      createdBy: 'user',
      deliveryIntent: '清晰、稳定。',
      dialogueLineId: id(13),
      emotionalIntent: '克制但坚定',
      isVoiceOver: false,
      language: 'zh-CN',
      order: 1,
      referencedStoryEventIds: [],
      scriptBeatId: firstBeatId,
      speakerCharacterId: characterId,
      speechPresentationIntent: 'on_screen',
      targetDurationMilliseconds: null,
      text: '你早就知道他会来。',
      version: 1,
    },
    {
      communicatedPropositionIds: [],
      continuationOfDialogueLineId: null,
      createdAt,
      createdBy: 'user',
      deliveryIntent: '快速。',
      dialogueLineId: id(33),
      emotionalIntent: '警惕',
      isVoiceOver: false,
      language: 'zh-CN',
      order: 2,
      referencedStoryEventIds: [],
      scriptBeatId: firstBeatId,
      speakerCharacterId: secondCharacterId,
      speechPresentationIntent: 'on_screen',
      targetDurationMilliseconds: null,
      text: '这里没有你说话的份。',
      version: 1,
    },
    {
      communicatedPropositionIds: [],
      continuationOfDialogueLineId: null,
      createdAt,
      createdBy: 'user',
      deliveryIntent: '低声。',
      dialogueLineId: id(34),
      emotionalIntent: '冷静',
      isVoiceOver: false,
      language: 'zh-CN',
      order: 3,
      referencedStoryEventIds: [],
      scriptBeatId: firstBeatId,
      speakerCharacterId: thirdCharacterId,
      speechPresentationIntent: 'off_screen',
      targetDurationMilliseconds: null,
      text: '你不是记不得，你是不敢说。',
      version: 1,
    },
  ],
  language: 'zh-CN',
  narrativeRealizationId: id(14),
  performanceBeats: [
    {
      actionBlockId: null,
      audibility: 'inaudible',
      characterIds: [characterId],
      createdAt,
      createdBy: 'user',
      durationIntent: { kind: 'qualitative', value: 'short' },
      kind: 'pause',
      note: '等待对方回应',
      order: 4,
      scriptBeatId: firstBeatId,
      scriptPerformanceBeatId: id(15),
      version: 1,
    },
  ],
  plotPlanVersionId,
  projectId,
  realityFrameId: id(16),
  reason: '建立剧本工作台测试版本。',
  reviewStatus: 'draft',
  scenes: [
    {
      createdAt,
      createdBy: 'user',
      entryText: '淡入',
      exitText: '',
      heading: '外景·雨夜码头',
      order: 0,
      productionNotes: '保持雨势连续。',
      sceneContractId: id(17),
      scriptSceneId: firstSceneId,
      summary: '林夏在码头等待失踪者。',
      version: 1,
    },
    {
      createdAt,
      createdBy: 'user',
      entryText: '',
      exitText: '切至',
      heading: '内景·旧仓库',
      order: 1,
      productionNotes: '',
      sceneContractId: id(18),
      scriptSceneId: secondSceneId,
      summary: '林夏进入仓库寻找线索。',
      version: 1,
    },
  ],
  scriptBeats: [
    {
      beatContractId: id(19),
      createdAt,
      createdBy: 'user',
      order: 0,
      realizationSummary: '等待者先发制人。',
      scriptBeatId: firstBeatId,
      scriptSceneId: firstSceneId,
      version: 1,
    },
    {
      beatContractId: id(20),
      createdAt,
      createdBy: 'user',
      order: 0,
      realizationSummary: '进入危险空间。',
      scriptBeatId: secondBeatId,
      scriptSceneId: secondSceneId,
      version: 1,
    },
  ],
  scriptChangeSet: {
    actor: 'user',
    createdAt,
    fromStructuredScriptVersionId: null,
    reason: '建立首版。',
    scriptChangeSetId: id(21),
    toStructuredScriptVersionId: structuredScriptVersionId,
  },
  storyBaseline: {
    canonScopeId: id(12),
    createdAt,
    factChangeSetId: null,
    mainBranchId: id(11),
    mainRealityFrameId: id(16),
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: null,
    storyBaselineId: id(22),
    storyDesignVersionId: id(23),
    version: 1,
  },
  structuredScriptVersionId,
  title: '失踪者',
  version: 3,
};

const collection: StructuredScriptCollection = {
  items: [script],
  projectId,
  state: 'ready',
};

const analysis: StructuredScriptAnalysis = {
  diagnostics: [
    {
      code: 'SCRIPT_ALLOWED_REVEAL_UNIMPLEMENTED',
      message: '一个允许披露的信息尚未进入对白。',
      ownerId: id(24),
      ownerKind: 'proposition',
      severity: 'warning',
    },
  ],
  plotPlanVersionId,
  projectId,
  structuredScriptVersionId,
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('ScreenplayWorkspace', () => {
  it('renders real scene elements, switches scenes and shows deterministic diagnostics', async () => {
    const bridge = installBridge(collection);
    const { container } = renderScreenplayWorkspace();

    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
    expect(screen.getByText('雨水砸在废弃的集装箱上。')).toBeTruthy();
    expect(screen.getByText('林夏')).toBeTruthy();
    expect(screen.getByText('你早就知道他会来。')).toBeTruthy();
    expect(screen.getByText('等待对方回应')).toBeTruthy();
    expect(screen.getByText('打断')).toBeTruthy();
    expect(screen.getByText('同声')).toBeTruthy();
    expect(screen.getByText('画外')).toBeTruthy();
    expect(
      screen
        .getByText('这里没有你说话的份。')
        .closest('.screenplay-dialogue')
        ?.querySelector('.screenplay-dialogue__speaker')?.textContent,
    ).toBe('沈叔');
    expect(container.querySelector('.screenplay-beat__summary')).toBeNull();
    expect(screen.queryByText('只读布局预览')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /内景·旧仓库/u }));
    expect(screen.getByRole('heading', { name: '内景·旧仓库' })).toBeTruthy();
    expect(screen.getByText('仓库里只剩下一盏摇晃的灯。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '检查剧本' }));
    expect(await screen.findByText('一个允许披露的信息尚未进入对白。')).toBeTruthy();
    expect(bridge.analyzeStructuredScript).toHaveBeenCalledWith({
      projectId,
      structuredScriptVersionId,
    });
  });

  it('opens a confirmed text character dossier from a compact dialogue row', async () => {
    installBridge(collection);
    renderScreenplayWorkspace();

    fireEvent.click(await screen.findByRole('button', { name: '林夏' }));

    expect(screen.getByText('人物档案')).toBeTruthy();
    expect(screen.getByText('调查失踪案的编剧角色。')).toBeTruthy();
    expect(screen.getByText('调查者')).toBeTruthy();
    expect(screen.getByText('同伴')).toBeTruthy();
    expect(screen.getAllByText('沈叔').length).toBeGreaterThan(0);
    expect(screen.queryByText('稳定外貌')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '返回场景' }));
    expect(screen.getByPlaceholderText('搜索场景')).toBeTruthy();
  });

  it('starts focused and remembers the panel layout for this project', async () => {
    installBridge(collection);
    const firstRender = render(<ScreenplayWorkspace projectId={projectId} />);

    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: '剧本 AI 对话' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开 AI 创作伙伴' }));
    expect(screen.getByRole('complementary', { name: '剧本 AI 对话' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '收起分集目录' }));
    expect(screen.queryByRole('complementary', { name: '剧本结构' })).toBeNull();

    firstRender.unmount();
    render(<ScreenplayWorkspace projectId={projectId} />);

    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: '剧本 AI 对话' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: '剧本结构' })).toBeNull();
  });

  it('keeps the workspace structure visible when the project has no script', async () => {
    installBridge({ items: [], projectId, state: 'empty' });
    renderScreenplayWorkspace();

    expect(await screen.findByRole('heading', { name: '还没有结构化剧本' })).toBeTruthy();
    expect(screen.getByText('尚无场景')).toBeTruthy();
    expect(screen.getByText('请先在故事工作台完成验证与剧本交接。')).toBeTruthy();
    expect(screen.queryByText(structuredScriptVersionId)).toBeNull();
  });

  it('offers a retry after the script query fails', async () => {
    const bridge = installBridge(collection);
    bridge.getStructuredScript.mockRejectedValueOnce(new Error('/private/project.sqlite'));
    renderScreenplayWorkspace();

    expect((await screen.findByRole('alert')).textContent).toContain('剧本工作台暂时不可用');
    expect(screen.queryByText(/private\/project/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    await waitFor(() => expect(bridge.getStructuredScript).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
  });

  it('sends ordinary language to the grounded screenplay agent', async () => {
    const bridge = installBridge(collection);
    render(<ScreenplayWorkspace cloudAllowed projectId={projectId} />);

    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: '剧本 AI 对话' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '林夏' }));
    fireEvent.click(screen.getByRole('button', { name: '选择台词：你早就知道他会来。' }));
    fireEvent.click(screen.getByRole('button', { name: '润色台词' }));
    const input = await screen.findByRole('textbox', { name: '给剧本 AI 的消息' });
    expect((input as HTMLTextAreaElement).value).toContain('润色这句台词');
    fireEvent.change(input, { target: { value: '先把第一场写得克制一些，对白不要太多。' } });
    fireEvent.click(screen.getByRole('button', { name: '发送消息' }));

    await waitFor(() => expect(bridge.startScreenplayAgentRun).toHaveBeenCalledTimes(1));
    expect(bridge.startScreenplayAgentRun.mock.calls[0]?.[0]).toMatchObject({
      instruction:
        '我当前正在查看场景「外景·雨夜码头」、人物「林夏」、林夏的台词「你早就知道他会来。」。我的要求是：先把第一场写得克制一些，对白不要太多。',
      projectId,
      provider: { providerId: 'loopback_openai' },
    });
    expect(JSON.stringify(bridge.startScreenplayAgentRun.mock.calls[0]?.[0])).not.toContain(
      characterId,
    );
  });

  it('reviews the full compact candidate instead of scene summaries only', async () => {
    const bridge = installBridge(collection);
    bridge.getScreenplayAgentWorkspace.mockResolvedValueOnce({
      activeRun: null,
      candidateHistory: [],
      episodeContractId,
      episodes: [episodeSummary()],
      generationBatch: null,
      latestCandidate: {
        candidateId: id(43),
        content: {
          coverage: {
            nextScope: null,
            sceneContractIds: script.scenes.map((scene) => scene.sceneContractId),
            status: 'complete',
          },
          rationale: '保持动作与对白紧凑。',
          script,
          summary: '第一场剧本候选。',
        },
        createdAt,
        episodeContractId,
        runId: id(44),
        status: 'pending',
      },
      messages: [],
      projectId,
      reviewReadiness: { state: 'actionable' },
    });

    renderScreenplayWorkspace();

    expect(await screen.findByText('待你确认的剧本候选')).toBeTruthy();
    expect(screen.getByText('你早就知道他会来。')).toBeTruthy();
    expect(screen.getByRole('button', { name: '采用为剧本草稿' })).toBeTruthy();
    expect(screen.queryByText('已按当前作品资料、人物关系与剧情计划完成引用检查。')).toBeNull();
  });

  it('starts a durable background batch for the remaining planned episodes', async () => {
    const bridge = installBridge(collection);
    const episodes = [
      episodeSummary(),
      episodeSummary({
        episodeContractId: secondEpisodeContractId,
        episodeNumber: 2,
        narrativeRealizationId: null,
        sceneContractIds: [id(62)],
        state: 'planned',
        structuredScriptVersionId: null,
        title: '风暴之后',
      }),
    ];
    const initialWorkspace = {
      activeRun: null,
      candidateHistory: [],
      episodeContractId,
      episodes,
      generationBatch: null,
      latestCandidate: null,
      messages: [],
      projectId,
      reviewReadiness: { state: 'none' as const },
    };
    bridge.getScreenplayAgentWorkspace.mockImplementation(
      async (_project: string, requestedEpisodeId?: string | null) => ({
        ...initialWorkspace,
        episodeContractId: requestedEpisodeId ?? episodeContractId,
      }),
    );
    bridge.startScreenplayGenerationBatch.mockResolvedValue({
      ...initialWorkspace,
      generationBatch: {
        batchId: id(63),
        completedAt: null,
        createdAt,
        entries: [
          {
            attemptCount: 0,
            candidateId: null,
            entryId: id(64),
            episodeContractId: secondEpisodeContractId,
            errorCode: null,
            runId: null,
            status: 'queued',
          },
        ],
        status: 'queued',
      },
    });

    renderScreenplayWorkspace(true);
    const secondEpisodeButton = (await screen.findByText('风暴之后')).closest('button');
    if (secondEpisodeButton === null) throw new Error('Second episode button missing.');
    fireEvent.click(secondEpisodeButton);
    await waitFor(() =>
      expect(bridge.getScreenplayAgentWorkspace).toHaveBeenCalledWith(
        projectId,
        secondEpisodeContractId,
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: '后台创作剩余 1 集' }));

    await waitFor(() => expect(bridge.startScreenplayGenerationBatch).toHaveBeenCalledTimes(1));
    expect(bridge.startScreenplayGenerationBatch.mock.calls[0]?.[0]).toMatchObject({
      episodeContractIds: [],
      projectId,
      provider: { providerId: 'loopback_openai' },
    });
    expect(await screen.findByText('排队中')).toBeTruthy();
  });

  it('starts a bounded Episode expansion directly from the screenplay toolbar', async () => {
    const bridge = installBridge(collection);

    renderScreenplayWorkspace(true);
    await screen.findByRole('heading', { name: '外景·雨夜码头' });
    fireEvent.click(screen.getByRole('button', { name: '扩展分集' }));
    const target = screen.getByRole('spinbutton', { name: '目标总集数' });
    fireEvent.change(target, { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: '规划下一批' }));

    await waitFor(() => expect(bridge.startStoryPlotStageAgentRun).toHaveBeenCalledTimes(1));
    expect(bridge.startStoryPlotStageAgentRun.mock.calls[0]?.[0]).toMatchObject({
      intent: { kind: 'expand_episodes', targetEpisodeCount: 8 },
      projectId,
      provider: { providerId: 'loopback_openai' },
      stageId: 'plot_structure',
    });
    expect(bridge.startStoryPlotStageAgentRun.mock.calls[0]?.[0].instruction).toContain(
      '只规划下一小批连续分集',
    );
  });

  it('keeps a four-Episode review scrollable before adoption and handoff refresh', async () => {
    const bridge = installBridge(collection);
    const candidateId = id(80);
    const expansionWorkspace = episodeExpansionWorkspace(candidateId);
    bridge.getStoryPlotStageAgentWorkspace.mockImplementation(
      async (_project: string, stageId: 'plot_structure' | 'scene_planning') =>
        stageId === 'plot_structure'
          ? expansionWorkspace
          : {
              activeRun: null,
              candidateHistory: [],
              decisions: [],
              latestCandidate: null,
              messages: [],
              reviewReadiness: { state: 'none' as const },
              stageId,
            },
    );
    bridge.adoptStoryPlotStageAgentCandidate
      .mockRejectedValueOnce(
        new Error(
          'VALIDATION_ERROR: Episode expansion must match the project delivery episode duration.',
        ),
      )
      .mockResolvedValue({
        plotPlan: {
          plotPlanVersionId: id(83),
          storyBaseline: { storyBaselineId: script.storyBaseline.storyBaselineId },
        },
        workspace: { ...expansionWorkspace, latestCandidate: null },
      });
    bridge.runStoryValidation.mockResolvedValue({
      status: 'passing',
      validationReportVersionId: id(84),
    });
    bridge.createScriptHandoff.mockResolvedValue({});

    renderScreenplayWorkspace(true);
    await screen.findByRole('heading', { name: '外景·雨夜码头' });
    fireEvent.click(screen.getByRole('button', { name: '扩展分集' }));
    const reviewRegion = await screen.findByRole('region', { name: '分集候选，可滚动' });
    expect(reviewRegion.getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('heading', { name: '第 5 集计划' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '采用本批并更新交接' }));

    expect(
      await screen.findByText(
        '候选分集的单集时长与项目设置不一致，正式剧情计划没有改变。请重新规划本批分集。',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/启动失败/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '采用本批并更新交接' }));

    await waitFor(() => expect(bridge.adoptStoryPlotStageAgentCandidate).toHaveBeenCalledTimes(2));
    expect(bridge.adoptStoryPlotStageAgentCandidate).toHaveBeenNthCalledWith(2, {
      candidateId,
      idempotencyKey: expect.any(String),
      projectId,
      stageId: 'plot_structure',
    });
    await waitFor(() => expect(bridge.runStoryValidation).toHaveBeenCalledOnce());
    expect(bridge.runStoryValidation).toHaveBeenCalledWith(
      expect.objectContaining({ expectedPlotPlanVersionId: id(83), projectId }),
    );
    expect(bridge.createScriptHandoff).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedPlotPlanVersionId: id(83),
        projectId,
        validationReportVersionId: id(84),
      }),
    );
  });

  it('keeps adopted Episodes visible when automatic validation cannot refresh the handoff', async () => {
    const bridge = installBridge(collection);
    const candidateId = id(90);
    const expansionWorkspace = episodeExpansionWorkspace(candidateId);
    bridge.getStoryPlotStageAgentWorkspace.mockImplementation(
      async (_project: string, stageId: 'plot_structure' | 'scene_planning') =>
        stageId === 'plot_structure'
          ? expansionWorkspace
          : {
              activeRun: null,
              candidateHistory: [],
              decisions: [],
              latestCandidate: null,
              messages: [],
              reviewReadiness: { state: 'none' as const },
              stageId,
            },
    );
    bridge.adoptStoryPlotStageAgentCandidate.mockResolvedValue({
      plotPlan: {
        plotPlanVersionId: id(96),
        storyBaseline: { storyBaselineId: script.storyBaseline.storyBaselineId },
      },
      workspace: { ...expansionWorkspace, latestCandidate: null },
    });
    bridge.getScreenplayAgentWorkspace
      .mockResolvedValueOnce({
        activeRun: null,
        candidateHistory: [],
        episodeContractId,
        episodes: [episodeSummary()],
        generationBatch: null,
        latestCandidate: null,
        messages: [],
        projectId,
        reviewReadiness: { state: 'none' },
      })
      .mockResolvedValue({
        activeRun: null,
        candidateHistory: [],
        episodeContractId,
        episodes: [
          episodeSummary(),
          ...[2, 3, 4, 5].map((episodeNumber, index) =>
            episodeSummary({
              episodeContractId: id(91 + index),
              episodeNumber,
              narrativeRealizationId: null,
              sceneContractIds: [],
              state: 'planned',
              structuredScriptVersionId: null,
              title: `第 ${episodeNumber} 集计划`,
            }),
          ),
        ],
        generationBatch: null,
        latestCandidate: null,
        messages: [],
        projectId,
        reviewReadiness: { state: 'none' },
      });
    bridge.runStoryValidation.mockRejectedValue(
      new Error('VALIDATION_ERROR: Story validation requires the active validation stage.'),
    );

    renderScreenplayWorkspace(true);
    await screen.findByRole('heading', { name: '外景·雨夜码头' });
    fireEvent.click(screen.getByRole('button', { name: '扩展分集' }));
    await screen.findByRole('heading', { name: '第 5 集计划' });
    fireEvent.click(screen.getByRole('button', { name: '采用本批并更新交接' }));

    expect(
      await screen.findByText(
        '规划已采用，但自动故事检查与剧本交接未更新。请到故事工作台完成检查。',
      ),
    ).toBeTruthy();
    expect(screen.getByText('第 5 集计划')).toBeTruthy();
    expect(screen.queryByText(/正式剧情计划没有改变/u)).toBeNull();
    expect(bridge.createScriptHandoff).not.toHaveBeenCalled();
  });

  it('routes an empty Episode into focused first-scene planning instead of screenplay generation', async () => {
    const bridge = installBridge(collection);
    const emptyEpisode = episodeSummary({
      episodeContractId: secondEpisodeContractId,
      episodeNumber: 2,
      narrativeRealizationId: null,
      sceneContractIds: [],
      state: 'planned',
      structuredScriptVersionId: null,
      title: '风暴之后',
    });
    const episodes = [episodeSummary(), emptyEpisode];
    bridge.getScreenplayAgentWorkspace.mockImplementation(
      async (_project: string, requestedEpisodeId?: string | null) => ({
        activeRun: null,
        candidateHistory: [],
        episodeContractId: requestedEpisodeId ?? episodeContractId,
        episodes,
        generationBatch: null,
        latestCandidate: null,
        messages: [],
        projectId,
        reviewReadiness: { state: 'none' as const },
      }),
    );

    renderScreenplayWorkspace(true);
    const episodeButton = (await screen.findByText('风暴之后')).closest('button');
    if (episodeButton === null) throw new Error('Empty Episode button missing.');
    fireEvent.click(episodeButton);

    expect(await screen.findByText('待规划场景')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '第 2 集还没有场景计划' })).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: '后台创作剩余 0 集' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'AI 规划第一场' }));

    await waitFor(() => expect(bridge.startStoryPlotStageAgentRun).toHaveBeenCalledTimes(1));
    expect(bridge.startStoryPlotStageAgentRun.mock.calls[0]?.[0]).toMatchObject({
      intent: { episodeContractId: secondEpisodeContractId, kind: 'plan_episode_scene' },
      projectId,
      stageId: 'scene_planning',
    });
  });

  it('explains when returned model content fails local grounding checks', async () => {
    const bridge = installBridge(collection);
    bridge.getScreenplayAgentWorkspace.mockResolvedValueOnce({
      activeRun: {
        agentPresetVersionId: 'screenplay:v1',
        attemptCount: 1,
        basePlotPlanVersionId: plotPlanVersionId,
        baseScriptHandoffVersionId: id(27),
        baseStoryBaselineId: script.storyBaseline.storyBaselineId,
        baseStructuredScriptVersionId: structuredScriptVersionId,
        completedAt: createdAt,
        contextSnapshotId: id(29),
        createdAt,
        episodeContractId,
        errorCode: 'MODEL_OUTPUT_GROUNDING_INVALID',
        modelId: 'deepseek-chat',
        promptTemplateVersionId: 'screenplay:v1',
        providerId: 'deepseek',
        runId: id(30),
        status: 'failed',
      },
      candidateHistory: [],
      episodeContractId,
      episodes: [episodeSummary()],
      generationBatch: null,
      latestCandidate: null,
      messages: [],
      projectId,
      reviewReadiness: { state: 'none' },
    });

    renderScreenplayWorkspace(true);

    expect(
      await screen.findByText(
        'AI 已返回内容，但没有通过本地故事与剧本规则检查。请调整要求后重试。',
      ),
    ).toBeTruthy();
  });
});

function renderScreenplayWorkspace(cloudAllowed = false): ReturnType<typeof render> {
  window.localStorage.setItem(
    `narrativeos.workbench-layout.${projectId}.screenplay.assistant`,
    'open',
  );
  return render(<ScreenplayWorkspace cloudAllowed={cloudAllowed} projectId={projectId} />);
}

function installBridge(nextCollection: StructuredScriptCollection) {
  const getStructuredScript = vi.fn().mockResolvedValue(nextCollection);
  const getOverview = vi
    .fn()
    .mockResolvedValue(nextCollection.state === 'empty' ? null : { projectId });
  const analyzeStructuredScript = vi.fn().mockResolvedValue(analysis);
  const getStoryFinalizationWorkspace = vi.fn().mockResolvedValue({
    currentHandoff: {
      contentHash: 'b'.repeat(64),
      createdAt,
      ontologyReleaseId: 'core:narrative:v1',
      plotPlanVersionId,
      projectId,
      reason: '交接。',
      scriptHandoffId: id(26),
      scriptHandoffVersionId: id(27),
      status: 'ready',
      storyBaselineId: script.storyBaseline.storyBaselineId,
      targetCanonScopeId: script.canonScopeId,
      validationReportVersionId: id(28),
      version: 1,
    },
    currentReport: null,
    handoffIsCurrent: true,
    projectId,
    reportIsCurrent: true,
  });
  const getScreenplayAgentWorkspace = vi.fn().mockResolvedValue({
    activeRun: null,
    candidateHistory: [],
    episodeContractId,
    episodes: [episodeSummary()],
    generationBatch: null,
    latestCandidate: null,
    messages: [],
    projectId,
    reviewReadiness: { state: 'none' },
  });
  const startScreenplayAgentRun = vi.fn().mockResolvedValue({
    activeRun: null,
    candidateHistory: [],
    episodeContractId,
    episodes: [episodeSummary()],
    generationBatch: null,
    latestCandidate: null,
    messages: [],
    projectId,
    reviewReadiness: { state: 'none' },
  });
  const cancelScreenplayAgentRun = vi.fn();
  const adoptScreenplayAgentCandidate = vi.fn();
  const rejectScreenplayAgentCandidate = vi.fn();
  const startScreenplayGenerationBatch = vi.fn();
  const cancelScreenplayGenerationBatch = vi.fn();
  const retryScreenplayGenerationEntry = vi.fn();
  const emptyPlotWorkspace = (stageId: 'plot_structure' | 'scene_planning') => ({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    reviewReadiness: { state: 'none' as const },
    stageId,
  });
  const getStoryPlotStageAgentWorkspace = vi
    .fn()
    .mockImplementation(async (_project: string, stageId: 'plot_structure' | 'scene_planning') =>
      emptyPlotWorkspace(stageId),
    );
  const startStoryPlotStageAgentRun = vi
    .fn()
    .mockImplementation(async (input: { readonly stageId: 'plot_structure' | 'scene_planning' }) =>
      emptyPlotWorkspace(input.stageId),
    );
  const adoptStoryPlotStageAgentCandidate = vi.fn();
  const rejectStoryPlotStageAgentCandidate = vi
    .fn()
    .mockImplementation(async (input: { readonly stageId: 'plot_structure' | 'scene_planning' }) =>
      emptyPlotWorkspace(input.stageId),
    );
  const runStoryValidation = vi.fn();
  const createScriptHandoff = vi.fn();
  const getWorldState = vi.fn().mockResolvedValue({
    assertions: [
      {
        assertionId: id(37),
        assertionKind: 'author_decision',
        branchId: script.branchId,
        canonScopeId: script.canonScopeId,
        confidence: 1,
        createdAt,
        createdBy: 'user',
        discourseRange: null,
        endedAtWorldOrdinal: null,
        evidence: [{ evidenceId: id(38), kind: 'author_decision', note: '人物关系。' }],
        object: { kind: 'entity', storyEntityId: secondCharacterId },
        ontologyReleaseId: 'core:narrative:v1',
        predicateDefinitionId: 'nos.rel.related_to',
        predicateKind: 'relation',
        realityFrameId: script.realityFrameId,
        reviewStatus: 'accepted',
        subject: { kind: 'entity', storyEntityId: characterId },
        supersedesAssertionId: null,
        worldRange: { endOrdinal: null, startOrdinal: 0 },
      },
    ],
    baseline: script.storyBaseline,
    conflicts: [],
    cursor: {
      branchId: script.branchId,
      canonScopeId: script.canonScopeId,
      projectId,
      realityFrameId: script.realityFrameId,
      reviewScope: 'accepted',
      storyBaselineId: script.storyBaseline.storyBaselineId,
      worldOrdinal: 0,
    },
    entities: [
      {
        aliases: [],
        canonScopeId: script.canonScopeId,
        createdAt,
        createdBy: 'user',
        description: '调查失踪案的编剧角色。',
        displayName: '林夏',
        entityTypeId: 'nos.core.character',
        narrativeProfile: {
          appearance: {
            everydayStyle: '便于行动的日常穿着。',
            hairAndMakeup: '自然。',
            identityMarkers: ['旧笔记本'],
            stablePhysicalTraits: ['目光敏锐'],
            states: [],
          },
          arcDirection: '学会信任同伴。',
          centralConflict: '真相与亲情冲突。',
          externalGoal: '找出失踪者。',
          internalNeed: '承认自己需要帮助。',
          personalityTraits: ['谨慎'],
          profileKind: 'character',
          secrets: ['隐瞒一封信。'],
          speechStyle: '短句，先问证据。',
          storyFunction: '调查者',
        },
        storyEntityId: characterId,
        storyEntityVersionId: id(25),
        version: 1,
      },
      {
        aliases: [],
        canonScopeId: script.canonScopeId,
        createdAt,
        createdBy: 'user',
        description: '码头管理员。',
        displayName: '沈叔',
        entityTypeId: 'nos.core.character',
        narrativeProfile: null,
        storyEntityId: secondCharacterId,
        storyEntityVersionId: id(39),
        version: 1,
      },
      {
        aliases: [],
        canonScopeId: script.canonScopeId,
        createdAt,
        createdBy: 'user',
        description: '知道旧案的船长。',
        displayName: '老船长',
        entityTypeId: 'nos.core.character',
        narrativeProfile: null,
        storyEntityId: thirdCharacterId,
        storyEntityVersionId: id(40),
        version: 1,
      },
    ],
    events: [],
    inverseRelations: [],
  });
  const getOntology = vi.fn().mockResolvedValue({
    binding: {
      boundAt: createdAt,
      boundBy: 'system',
      narrativeProjectId: id(41),
      ontologyBindingVersionId: id(42),
      ontologyReleaseId: 'core:narrative:v1',
      projectId,
      reason: '测试绑定。',
      version: 1,
    },
    projectId,
    release: {
      contentHash: 'c'.repeat(64),
      fields: [],
      ontologyReleaseId: 'core:narrative:v1',
      packageId: 'core:narrative',
      publishedAt: createdAt,
      relations: [
        {
          canonicalKey: 'related_to',
          cardinality: 'many_to_many',
          conflictStrategy: 'allow_conflict_set',
          description: '人物之间已确认的关系。',
          direction: 'symmetric',
          domainTypeIds: ['nos.core.character'],
          inverseRelationId: null,
          label: '同伴',
          rangeTypeIds: ['nos.core.character'],
          relationId: 'nos.rel.related_to',
          status: 'published',
          temporal: true,
        },
      ],
      schemaVersion: 1,
      status: 'published',
      types: [],
      version: 1,
    },
    state: 'ready',
  });

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      narrative: {
        analyzeStructuredScript,
        getOverview,
        getOntology,
        getScreenplayAgentWorkspace,
        getStructuredScript,
        getStoryFinalizationWorkspace,
        getStoryPlotStageAgentWorkspace,
        getWorldState,
        startScreenplayAgentRun,
        cancelScreenplayAgentRun,
        adoptScreenplayAgentCandidate,
        rejectScreenplayAgentCandidate,
        startScreenplayGenerationBatch,
        cancelScreenplayGenerationBatch,
        retryScreenplayGenerationEntry,
        startStoryPlotStageAgentRun,
        adoptStoryPlotStageAgentCandidate,
        rejectStoryPlotStageAgentCandidate,
        runStoryValidation,
        createScriptHandoff,
      },
      aiProviders: {
        getCatalog: vi.fn().mockResolvedValue({ providers: [{ configured: false }] }),
        getTextModelSettings: vi.fn().mockResolvedValue({
          baseUrl: 'http://127.0.0.1:11434/v1',
          modelId: 'local',
          providerId: 'loopback_openai',
          revision: 1,
          updatedAt: createdAt,
        }),
      },
    },
  });

  return {
    analyzeStructuredScript,
    getOverview,
    getOntology,
    getScreenplayAgentWorkspace,
    getStoryFinalizationWorkspace,
    getStructuredScript,
    getWorldState,
    startScreenplayAgentRun,
    cancelScreenplayAgentRun,
    adoptScreenplayAgentCandidate,
    rejectScreenplayAgentCandidate,
    startScreenplayGenerationBatch,
    getStoryPlotStageAgentWorkspace,
    startStoryPlotStageAgentRun,
    adoptStoryPlotStageAgentCandidate,
    rejectStoryPlotStageAgentCandidate,
    runStoryValidation,
    createScriptHandoff,
  };
}

function episodeSummary(
  overrides: Partial<ScreenplayAgentWorkspace['episodes'][number]> = {},
): ScreenplayAgentWorkspace['episodes'][number] {
  return { ...baseEpisodeSummary(), ...overrides };
}

function episodeExpansionWorkspace(candidateId: string): StoryPlotStageAgentWorkspace {
  return {
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: {
      candidateId,
      content: {
        changeSet: {
          episodeContractUpserts: [2, 3, 4, 5].map((episodeNumber, index) => ({
            endingHook: `第 ${episodeNumber} 集以新的失踪线索收尾。`,
            episodeContractId: id(81 + index),
            episodeNumber,
            logline: `顾鸣在第 ${episodeNumber} 集继续追查被改写的返航记录。`,
            openingHook: `第 ${episodeNumber} 集开场出现一页新日志。`,
            sceneContractIds: [],
            seasonNumber: 1,
            targetDurationSeconds: 90,
            title: `第 ${episodeNumber} 集计划`,
          })),
          targetEpisodeCount: 5,
        },
        coverage: {
          fromEpisodeNumber: 2,
          nextEpisodeNumber: null,
          status: 'complete',
          throughEpisodeNumber: 5,
        },
        openQuestions: [],
        proposalKind: 'episode_expansion',
        rationale: '第二集承接旧日志，并把调查推向失踪船只。',
        stageId: 'plot_structure',
        summary: '新增第二集',
      },
      createdAt,
      runId: id(82),
      stageId: 'plot_structure',
      status: 'pending',
    },
    messages: [],
    reviewReadiness: { state: 'actionable' },
    stageId: 'plot_structure',
  };
}

function baseEpisodeSummary(): ScreenplayAgentWorkspace['episodes'][number] {
  return {
    episodeContractId,
    episodeNumber: 1,
    narrativeRealizationId: script.narrativeRealizationId,
    sceneContractIds: script.scenes.map((scene) => scene.sceneContractId),
    seasonNumber: 1,
    state: 'draft' as const,
    structuredScriptVersionId,
    title: '失踪者',
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
