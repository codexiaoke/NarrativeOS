import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  MediaGenerationCreateJobRequest,
  MediaGenerationWorkspace,
  SceneMediaGenerationWorkspace,
} from '@narrativeos/contracts';
import { ComfyUiStoryboardBinding } from './comfyui-storyboard-binding';

function fixture() {
  const projectId = randomUUID(),
    panelId = randomUUID(),
    timingId = randomUUID(),
    handoffId = randomUUID(),
    sceneId = randomUUID(),
    unitId = randomUUID(),
    candidateId = randomUUID();
  const media = { getWorkspace: vi.fn(), createJob: vi.fn(), adoptCandidate: vi.fn() };
  const handoffs = { getWorkspace: vi.fn() };
  const panels = { bindGeneratedPanelArtifact: vi.fn() };
  const binding = {
    scriptSceneId: sceneId,
    generationHandoffVersionId: handoffId,
    unitId,
    expectedCurrentPanelVersionId: panelId,
    expectedCurrentTimingPlanVersionId: timingId,
  };
  const source = {
    state: 'ready',
    currentHandoff: {
      generationHandoffVersionId: handoffId,
      upstream: { timingPlanVersionId: timingId },
      units: [{ kind: 'panel_image', unitId, panelVersionIds: [panelId] }],
    },
  } as SceneMediaGenerationWorkspace;
  handoffs.getWorkspace.mockResolvedValue(source);
  const input: MediaGenerationCreateJobRequest['payload'] = {
    projectId,
    presetVersionId: randomUUID(),
    idempotencyKey: randomUUID(),
    targetId: panelId,
    targetType: 'storyboard_panel',
    role: '分镜关键帧',
    effectivePositivePrompt: 'A rainy room',
    effectiveNegativePrompt: '',
    parametersSnapshot: {},
    contextSnapshot: {
      scriptSceneId: sceneId,
      generationHandoffVersionId: handoffId,
      storyboardBinding: { unitId: 'untrusted' },
    },
  };
  media.getWorkspace.mockResolvedValue({
    assets: [],
    jobs: [
      {
        targetId: panelId,
        targetType: 'storyboard_panel',
        role: input.role,
        contextSnapshot: { storyboardBinding: binding },
        candidates: [
          {
            id: candidateId,
            status: 'pending',
            artifactId: randomUUID(),
            sha256: 'a'.repeat(64),
            mediaKind: 'image',
          },
        ],
      },
    ],
  } as unknown as MediaGenerationWorkspace);
  const adopt = {
    projectId,
    candidateId,
    targetId: panelId,
    targetType: 'storyboard_panel' as const,
    role: input.role,
    assetId: null,
    assetName: '画面',
    isPrimary: true,
  };
  return {
    service: new ComfyUiStoryboardBinding(media, handoffs, panels),
    media,
    handoffs,
    panels,
    input,
    adopt,
    binding,
    source,
  };
}
describe('ComfyUI formal storyboard binding', () => {
  it('rejects a video candidate before changing the formal panel', async () => {
    const f = fixture();
    const ws = await f.media.getWorkspace();
    ws.jobs[0].candidates[0].mediaKind = 'video';
    await expect(f.service.adoptCandidate(f.adopt)).rejects.toThrow('只能采用图片');
    expect(f.panels.bindGeneratedPanelArtifact).not.toHaveBeenCalled();
    expect(f.media.adoptCandidate).not.toHaveBeenCalled();
  });
  it('takes binding versions from current formal handoff rather than caller-supplied binding', async () => {
    const f = fixture();
    await f.service.createJob(f.input);
    expect(f.media.createJob).toHaveBeenCalledWith({
      ...f.input,
      contextSnapshot: { ...f.input.contextSnapshot, storyboardBinding: f.binding },
    });
    expect(f.panels.bindGeneratedPanelArtifact).not.toHaveBeenCalled();
  });
  it('rejects stale handoff before creating a GPU job', async () => {
    const f = fixture();
    f.handoffs.getWorkspace.mockResolvedValue({ ...f.source, state: 'outdated' });
    await expect(f.service.createJob(f.input)).rejects.toThrow('分镜或生成规格已改变');
    expect(f.media.createJob).not.toHaveBeenCalled();
  });
  it('leaves candidate pending when the formal panel version changed before adoption', async () => {
    const f = fixture();
    f.panels.bindGeneratedPanelArtifact.mockRejectedValue(new Error('Panel changed'));
    await expect(f.service.adoptCandidate(f.adopt)).rejects.toThrow('Panel changed');
    expect(f.media.adoptCandidate).not.toHaveBeenCalled();
  });
  it('binds through replayable domain command before adopting the asset', async () => {
    const f = fixture();
    await f.service.adoptCandidate(f.adopt);
    expect(f.panels.bindGeneratedPanelArtifact).toHaveBeenCalledWith(
      expect.objectContaining({
        ...f.binding,
        idempotencyKey: f.adopt.candidateId,
        generationRunId: null,
      }),
    );
    expect(f.media.adoptCandidate).toHaveBeenCalledWith(f.adopt);
  });
  it('rejects retargeting a candidate or adopting into a missing asset before binding', async () => {
    const f = fixture();
    await expect(f.service.adoptCandidate({ ...f.adopt, targetId: randomUUID() })).rejects.toThrow(
      '创作对象',
    );
    await expect(f.service.adoptCandidate({ ...f.adopt, assetId: randomUUID() })).rejects.toThrow(
      '素材不存在',
    );
    expect(f.panels.bindGeneratedPanelArtifact).not.toHaveBeenCalled();
  });
});
