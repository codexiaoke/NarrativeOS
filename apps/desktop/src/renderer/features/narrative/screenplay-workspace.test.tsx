// @vitest-environment jsdom

import type {
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScreenplayWorkspace } from './screenplay-workspace';

const projectId = id(1);
const characterId = id(2);
const firstSceneId = id(3);
const secondSceneId = id(4);
const firstBeatId = id(5);
const secondBeatId = id(6);
const structuredScriptVersionId = id(7);
const plotPlanVersionId = id(8);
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
  dialogueInteractions: [],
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
      order: 2,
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
  vi.restoreAllMocks();
});

describe('ScreenplayWorkspace', () => {
  it('renders real scene elements, switches scenes and shows deterministic diagnostics', async () => {
    const bridge = installBridge(collection);
    render(<ScreenplayWorkspace projectId={projectId} />);

    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
    expect(screen.getByText('雨水砸在废弃的集装箱上。')).toBeTruthy();
    expect(screen.getByText('林夏')).toBeTruthy();
    expect(screen.getByText('你早就知道他会来。')).toBeTruthy();
    expect(screen.getByText(/停顿 · 等待对方回应/u)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /内景·旧仓库/u }));
    expect(screen.getByRole('heading', { name: '内景·旧仓库' })).toBeTruthy();
    expect(screen.getByText('仓库里只剩下一盏摇晃的灯。')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '诊断' }));
    expect(await screen.findByText('一个允许披露的信息尚未进入对白。')).toBeTruthy();
    expect(bridge.analyzeStructuredScript).toHaveBeenCalledWith({
      projectId,
      structuredScriptVersionId,
    });
  });

  it('keeps the workspace structure visible when the project has no script', async () => {
    installBridge({ items: [], projectId, state: 'empty' });
    render(<ScreenplayWorkspace projectId={projectId} />);

    expect(await screen.findByRole('heading', { name: '还没有结构化剧本' })).toBeTruthy();
    expect(screen.getByText('尚无场景')).toBeTruthy();
    expect(screen.getByText('等待明确的 Script Handoff')).toBeTruthy();
    expect(screen.queryByText(structuredScriptVersionId)).toBeNull();
  });

  it('offers a retry after the script query fails', async () => {
    const bridge = installBridge(collection);
    bridge.getStructuredScript.mockRejectedValueOnce(new Error('/private/project.sqlite'));
    render(<ScreenplayWorkspace projectId={projectId} />);

    expect((await screen.findByRole('alert')).textContent).toContain('剧本工作台暂时不可用');
    expect(screen.queryByText(/private\/project/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    await waitFor(() => expect(bridge.getStructuredScript).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('heading', { name: '外景·雨夜码头' })).toBeTruthy();
  });
});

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
  const getWorldState = vi.fn().mockResolvedValue({
    assertions: [],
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
        storyEntityId: characterId,
        storyEntityVersionId: id(25),
        version: 1,
      },
    ],
    events: [],
    inverseRelations: [],
  });

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      narrative: {
        analyzeStructuredScript,
        getOverview,
        getStructuredScript,
        getStoryFinalizationWorkspace,
        getWorldState,
      },
    },
  });

  return {
    analyzeStructuredScript,
    getOverview,
    getStoryFinalizationWorkspace,
    getStructuredScript,
    getWorldState,
  };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
