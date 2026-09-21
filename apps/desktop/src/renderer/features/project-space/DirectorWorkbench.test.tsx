// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  DirectorWorkspace,
  DirectorShot,
  MediaGenerationWorkspace,
} from '@narrativeos/contracts';
import { DirectorWorkbench } from './DirectorWorkbench';
import { pendingFrameCandidate } from './director-frame-preview';
import type { ProjectSpaceBridge } from './project-space-model';
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function fixture() {
  const projectId = crypto.randomUUID();
  const shots = [1, 2].map((n) => ({
    plan: {
      shotId: crypto.randomUUID(),
      shotPlanVersionId: crypto.randomUUID(),
      version: 1,
      purpose: `第${n}镜动作`,
      performanceActions: ['慢慢转身'],
      timing: { frameRate: { numerator: 24, denominator: 1 } },
      camera: { lensIntent: '固定中景' },
      sound: { ambienceIntent: '雨声', soundIntents: [] },
      emotionalTarget: '犹豫',
      scriptSceneRef: { version: 1 },
    },
    item: {
      sequenceItemId: crypto.randomUUID(),
      productionCode: `SH00${n}`,
      targetDurationFrames: 120,
    },
    start: null,
    end: null,
    units: [],
    baseSchemeHash: null,
    videoPrompt: null,
    schemeHash: null,
    confirmation: null,
    confirmationValid: false,
    issues: ['需要至少两张当前人物、场景或道具的真实参考图。'],
  })) as unknown as DirectorShot[];
  const workspace = {
    projectId,
    scenes: [
      {
        directing: {
          scene: {
            scriptSceneId: crypto.randomUUID(),
            episodeNumber: 1,
            sceneNumber: 1,
            order: 0,
            heading: '雨夜车站',
            summary: '两人在站台告别',
          },
          dramaticAnalysis: null,
        },
        shots,
        issues: [],
        generationHandoffVersionId: null,
      },
    ],
  } as unknown as DirectorWorkspace;
  const bridge = {
    artifacts: { readImagePreview: vi.fn() },
    director: { getWorkspace: vi.fn(), confirmShot: vi.fn().mockResolvedValue({}) },
  } as unknown as ProjectSpaceBridge;
  const props = {
    bridge,
    workspace,
    mediaWorkspace: {
      projectId,
      jobs: [],
      assets: [],
      presets: [],
      connections: [],
      bindings: [],
      promptTemplates: [],
    } as MediaGenerationWorkspace,
    onRefresh: vi.fn(),
    onRequestAgent: vi.fn(),
  };
  return { props, shots };
}
describe('director frame review flow', () => {
  it('shows current pending frames without adopting or enabling confirmation', () => {
    const f = fixture();
    const shot = f.shots[0]!;
    shot.start = { panelVersionId: 'panel-current', artifact: null } as DirectorShot['start'];
    shot.units = [
      { unitId: 'unit-current', panelVersionIds: ['panel-current'] },
    ] as DirectorShot['units'];
    const candidate = {
      id: 'candidate',
      artifactId: 'image',
      sha256: 'a'.repeat(64),
      mediaKind: 'image',
      status: 'pending',
    };
    const job = {
      targetType: 'storyboard_panel',
      targetId: 'panel-current',
      createdAt: '2026-09-12',
      contextSnapshot: {
        storyboardBinding: {
          expectedCurrentPanelVersionId: 'panel-current',
          unitId: 'unit-current',
        },
      },
      candidates: [candidate],
    };
    f.props.mediaWorkspace.jobs = [job] as unknown as MediaGenerationWorkspace['jobs'];
    expect(pendingFrameCandidate(f.props.mediaWorkspace, shot, 'start')).toBe(candidate);
    render(<DirectorWorkbench {...f.props} />);
    expect(screen.getByText('候选 · 待选用')).toBeTruthy();
    expect(screen.getByText('已有关键画面待选用')).toBeTruthy();
    expect(f.props.bridge.director!.confirmShot).not.toHaveBeenCalled();
    expect(shot.start?.artifact).toBeNull();
    job.contextSnapshot.storyboardBinding.unitId = 'old-unit';
    expect(pendingFrameCandidate(f.props.mediaWorkspace, shot, 'start')).toBeUndefined();
    job.contextSnapshot.storyboardBinding.unitId = 'unit-current';
    candidate.status = 'rejected';
    expect(pendingFrameCandidate(f.props.mediaWorkspace, shot, 'start')).toBeUndefined();
  });

  it('opens the same shot from scene and aggregate views, blocks an incomplete reference set, and pages without leaving the dialog', () => {
    const f = fixture();
    render(<DirectorWorkbench {...f.props} />);
    fireEvent.click(screen.getByRole('button', { name: /查看 第 1 集 · 第 1 场 SH001/ }));
    let dialog = screen.getByRole('dialog');
    expect(
      (within(dialog).getByRole('button', { name: '确认本版参考与动作' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(within(dialog).getByText('第1镜动作')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '下一镜 →' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('第2镜动作')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭镜头详情' }));
    fireEvent.click(screen.getByRole('button', { name: '整集总览' }));
    expect(screen.getAllByRole('button', { name: /关键画面、参考素材与详情/ })).toHaveLength(2);
    expect(
      (screen.getByRole('button', { name: '生成所选镜头视频' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(f.props.onRequestAgent).not.toHaveBeenCalled();
  });
  it('confirms an exact displayed hash without triggering generation', async () => {
    const f = fixture();
    const shot = f.shots[0]!;
    shot.schemeHash = 'a'.repeat(64);
    shot.issues = [];
    render(<DirectorWorkbench {...f.props} />);
    fireEvent.click(screen.getByRole('button', { name: /查看 第 1 集 · 第 1 场 SH001/ }));
    fireEvent.click(screen.getByRole('button', { name: '确认本版参考与动作' }));
    await waitFor(() =>
      expect(f.props.bridge.director!.confirmShot).toHaveBeenCalledWith({
        projectId: f.props.workspace.projectId,
        shotId: shot.plan.shotId,
        expectedSchemeHash: 'a'.repeat(64),
      }),
    );
    expect(f.props.onRequestAgent).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: '生成本镜视频' })).toBeTruthy());
  });
  it('batch confirmation saves only selected displayed versions and never generates', async () => {
    const f = fixture();
    for (const [index, shot] of f.shots.entries()) {
      shot.schemeHash = String(index + 1).repeat(64);
      shot.issues = [];
    }
    render(<DirectorWorkbench {...f.props} />);
    fireEvent.click(screen.getByRole('button', { name: '整集总览' }));
    fireEvent.click(screen.getAllByRole('checkbox')[1]!);
    fireEvent.click(screen.getByRole('button', { name: '确认所选 1 镜参考与动作' }));
    await waitFor(() => expect(f.props.bridge.director!.confirmShot).toHaveBeenCalledOnce());
    expect(f.props.bridge.director!.confirmShot).toHaveBeenCalledWith({
      projectId: f.props.workspace.projectId,
      shotId: f.shots[0]!.plan.shotId,
      expectedSchemeHash: '1'.repeat(64),
    });
    expect(f.props.onRequestAgent).not.toHaveBeenCalled();
  });
  it('sends only selected confirmed shots to the existing Agent and retains selection after refresh', () => {
    const f = fixture();
    f.shots[0]!.confirmationValid = true;
    const view = render(<DirectorWorkbench {...f.props} />);
    fireEvent.click(screen.getByRole('button', { name: '整集总览' }));
    view.rerender(
      <DirectorWorkbench {...f.props} workspace={structuredClone(f.props.workspace)} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '生成所选镜头视频' }));
    expect(f.props.onRequestAgent).toHaveBeenCalledOnce();
    expect(f.props.onRequestAgent.mock.calls[0]![0]).toContain('SH001');
    expect(f.props.onRequestAgent.mock.calls[0]![0]).not.toContain('SH002');
  });
});
