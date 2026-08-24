// @vitest-environment jsdom

import type {
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryAssertion,
  StoryEntityVersion,
  StoryEventVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StoryWorkspace } from './story-workspace';

const projectId = id(1);
const characterId = id(2);
const locationId = id(3);
const eventId = id(4);
const createdAt = '2026-08-24T09:00:00.000Z';

const overview: NarrativeOverview = {
  currentStoryBaseline: {
    canonScopeId: id(5),
    createdAt,
    mainBranchId: id(6),
    mainRealityFrameId: id(7),
    ontologyVersionKey: 'core:narrative:v1',
    storyBaselineId: id(8),
    storyDesignVersionId: id(9),
    version: 3,
  },
  currentStoryDesign: {
    createdAt,
    createdBy: 'user',
    logline: '失忆的航海家必须在风暴抵达前找到被隐藏的真相。',
    storyDesignVersionId: id(9),
    title: '逆风之海',
    version: 2,
  },
  initializedAt: createdAt,
  mode: 'original',
  narrativeProjectId: id(10),
  projectId,
  realizations: [],
  sourceCanons: [],
  sources: [],
  targetCanon: { canonScopeId: id(5), kind: 'target', label: '目标正典' },
};

const entities: readonly StoryEntityVersion[] = [
  {
    aliases: [],
    canonScopeId: id(5),
    createdAt,
    createdBy: 'user',
    description: '正在寻找失踪记忆的航海家。',
    displayName: '林舟',
    entityTypeId: 'nos.core.character',
    storyEntityId: characterId,
    storyEntityVersionId: id(11),
    version: 1,
  },
  {
    aliases: [],
    canonScopeId: id(5),
    createdAt,
    createdBy: 'user',
    description: '风暴中的最后一座灯塔。',
    displayName: '北岸灯塔',
    entityTypeId: 'nos.core.location',
    storyEntityId: locationId,
    storyEntityVersionId: id(12),
    version: 1,
  },
];

const events: readonly StoryEventVersion[] = [
  {
    branchId: id(6),
    canonScopeId: id(5),
    createdAt,
    createdBy: 'user',
    discourseRange: { endOrdinal: 9, startOrdinal: 8 },
    eventType: 'discovery',
    evidence: [{ evidenceId: id(13), kind: 'author_decision', note: '用户确认。' }],
    locationEntityId: locationId,
    participants: [{ role: 'actor', storyEntityId: characterId }],
    realityFrameId: id(7),
    reviewStatus: 'accepted',
    storyEventId: eventId,
    storyEventVersionId: id(14),
    title: '林舟在灯塔找到旧航海日志',
    version: 1,
    worldRange: { endOrdinal: 5, startOrdinal: 4 },
  },
];

const relation: StoryAssertion = {
  assertionId: id(15),
  assertionKind: 'author_decision',
  branchId: id(6),
  canonScopeId: id(5),
  confidence: 1,
  createdAt,
  createdBy: 'user',
  discourseRange: null,
  endedAtWorldOrdinal: null,
  evidence: [{ evidenceId: id(16), kind: 'author_decision', note: '用户确认。' }],
  object: { kind: 'entity', storyEntityId: locationId },
  ontologyReleaseId: 'core:narrative:v1',
  predicateDefinitionId: 'nos.rel.located_at',
  predicateKind: 'relation',
  realityFrameId: id(7),
  reviewStatus: 'accepted',
  subject: { kind: 'entity', storyEntityId: characterId },
  supersedesAssertionId: null,
  worldRange: { endOrdinal: null, startOrdinal: 0 },
};

const worldState: WorldStateSnapshot = {
  assertions: [relation],
  baseline: {
    canonScopeId: id(5),
    createdAt,
    factChangeSetId: id(17),
    mainBranchId: id(6),
    mainRealityFrameId: id(7),
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: id(18),
    storyBaselineId: id(8),
    storyDesignVersionId: id(9),
    version: 3,
  },
  conflicts: [],
  cursor: {
    branchId: id(6),
    canonScopeId: id(5),
    projectId,
    realityFrameId: id(7),
    reviewScope: 'accepted',
    storyBaselineId: id(8),
    worldOrdinal: 0,
  },
  entities: [...entities],
  events: [...events],
  inverseRelations: [],
};

const emptyPlotPlan: PlotPlanSnapshot = {
  currentVersion: null,
  projectId,
  state: 'not_initialized',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('StoryWorkspace', () => {
  it('renders the real story projection and switches between stages and graph views', async () => {
    const bridge = installBridge(overview);
    render(<StoryWorkspace projectId={projectId} />);

    expect(await screen.findByRole('heading', { name: '逆风之海' })).toBeTruthy();
    expect(screen.getByText(overview.currentStoryDesign.logline)).toBeTruthy();
    expect(screen.getByRole('navigation', { name: '故事创作阶段' })).toBeTruthy();
    expect(screen.getByText('故事 Agent 尚未接入')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /人物与世界/u }));
    expect(screen.getAllByText('林舟').length).toBeGreaterThan(0);
    expect(screen.getAllByText('北岸灯塔').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: '图谱' }));
    expect(screen.getByRole('region', { name: '故事知识图谱' })).toBeTruthy();
    expect(
      screen.getByText((_, element) =>
        element?.tagName === 'SPAN' ? element.textContent === '林舟 位于 北岸灯塔' : false,
      ),
    ).toBeTruthy();
    expect(bridge.getWorldState).toHaveBeenCalledWith({
      branchId: overview.currentStoryBaseline.mainBranchId,
      canonScopeId: overview.currentStoryBaseline.canonScopeId,
      entityIds: [],
      projectId,
      realityFrameId: overview.currentStoryBaseline.mainRealityFrameId,
      reviewScope: 'accepted',
      storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
      worldOrdinal: 0,
    });
  });

  it('keeps the complete shell visible and initializes a new story baseline', async () => {
    vi.stubGlobal('crypto', { randomUUID: () => id(99) });
    const bridge = installBridge(null);
    bridge.getOverview.mockResolvedValueOnce(null).mockResolvedValue(overview);
    render(<StoryWorkspace projectId={projectId} />);

    expect(
      await screen.findByRole('heading', { name: '先写下这个故事最重要的一句话' }),
    ).toBeTruthy();
    expect(screen.getByRole('navigation', { name: '故事创作阶段' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '图谱' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('故事标题'), { target: { value: '逆风之海' } });
    fireEvent.change(screen.getByLabelText('一句话故事'), {
      target: { value: overview.currentStoryDesign.logline },
    });
    fireEvent.click(screen.getByRole('button', { name: '建立故事基线' }));

    await waitFor(() => expect(bridge.initialize).toHaveBeenCalledOnce());
    expect(bridge.initialize).toHaveBeenCalledWith({
      idempotencyKey: id(99),
      logline: overview.currentStoryDesign.logline,
      mode: 'original',
      projectId,
      title: '逆风之海',
    });
    expect(await screen.findByRole('heading', { name: '逆风之海' })).toBeTruthy();
  });

  it('offers a retry without exposing internal errors', async () => {
    const bridge = installBridge(overview);
    bridge.getOverview.mockRejectedValueOnce(new Error('/private/project.sqlite'));
    render(<StoryWorkspace projectId={projectId} />);

    expect((await screen.findByRole('alert')).textContent).toContain('故事工作台暂时不可用');
    expect(screen.queryByText(/private\/project/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    expect(await screen.findByRole('heading', { name: '逆风之海' })).toBeTruthy();
  });
});

function installBridge(initialOverview: NarrativeOverview | null) {
  const getOverview = vi.fn().mockResolvedValue(initialOverview);
  const getWorldState = vi.fn().mockResolvedValue(worldState);
  const getPlotPlan = vi.fn().mockResolvedValue(emptyPlotPlan);
  const initialize = vi.fn().mockResolvedValue(overview);

  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      narrative: { getOverview, getPlotPlan, getWorldState, initialize },
    },
  });

  return { getOverview, getPlotPlan, getWorldState, initialize };
}

function id(value: number): string {
  return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
