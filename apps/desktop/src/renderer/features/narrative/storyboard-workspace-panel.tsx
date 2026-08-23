import { ImagePlus, Plus, Send, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  ArtifactRecord,
  DirectingWorkspace,
  StoryboardDraftContent,
  StoryboardDraftSession,
  StoryboardPanelDraft,
  StoryboardWorkspace,
} from '@narrativeos/contracts';

interface StoryboardWorkspacePanelProps {
  readonly projectId: string;
}

type Phase = 'error' | 'loading' | 'ready' | 'saving';

const IMAGE_MEDIA_TYPES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp']);

export function StoryboardWorkspacePanel({ projectId }: StoryboardWorkspacePanelProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [workspace, setWorkspace] = useState<StoryboardWorkspace | null>(null);
  const [scenes, setScenes] = useState<DirectingWorkspace['scenes']>([]);
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [draft, setDraft] = useState<StoryboardDraftSession | null>(null);
  const [content, setContent] = useState<StoryboardDraftContent | null>(null);
  const [artifacts, setArtifacts] = useState<readonly ArtifactRecord[]>([]);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const contentRef = useRef<StoryboardDraftContent | null>(null);
  const savingRef = useRef(false);

  const applyWorkspace = useCallback((next: StoryboardWorkspace): void => {
    setWorkspace(next);
    setDraft(next.currentDraft);
    setContent(next.currentDraft?.currentCheckpoint.content ?? null);
    contentRef.current = next.currentDraft?.currentCheckpoint.content ?? null;
    setDirty(false);
  }, []);

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setMessage('');
    try {
      const [directing, artifactItems] = await Promise.all([
        window.narrativeOS.production.getDirectingWorkspace({
          projectId,
          scriptSceneId: null,
        }),
        window.narrativeOS.artifacts.list(projectId, 'active'),
      ]);
      const sceneId = directing.scenes[0]?.scene.scriptSceneId ?? '';
      const next = await window.narrativeOS.production.getStoryboardWorkspace({
        projectId,
        scriptSceneId: sceneId === '' ? null : sceneId,
      });
      setScenes(directing.scenes);
      setSelectedSceneId(sceneId);
      setArtifacts(artifactItems);
      applyWorkspace(next);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [applyWorkspace, projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function selectScene(scriptSceneId: string): Promise<void> {
    if (dirty && (await persistDraft()) === null) return;
    setSelectedSceneId(scriptSceneId);
    setPhase('loading');
    try {
      const next = await window.narrativeOS.production.getStoryboardWorkspace({
        projectId,
        scriptSceneId,
      });
      applyWorkspace(next);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }

  async function createDraft(): Promise<void> {
    if (selectedSceneId === '') return;
    setPhase('saving');
    setMessage('');
    try {
      const nextDraft = await window.narrativeOS.production.createStoryboardDraft({
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户在分镜工作台开始手工 Panel 与 Timing 编辑。',
        scriptSceneId: selectedSceneId,
      });
      const nextWorkspace = await window.narrativeOS.production.getStoryboardWorkspace({
        projectId,
        scriptSceneId: selectedSceneId,
      });
      applyWorkspace(nextWorkspace);
      setDraft(nextDraft);
      setContent(nextDraft.currentCheckpoint.content);
      contentRef.current = nextDraft.currentCheckpoint.content;
      setMessage('分镜草稿已建立，可关闭页面后继续恢复。');
      setPhase('ready');
    } catch (error) {
      setMessage(errorMessage(error, '分镜草稿创建失败。'));
      setPhase('ready');
    }
  }

  function mutateContent(
    mutator: (current: StoryboardDraftContent) => StoryboardDraftContent,
  ): void {
    if (contentRef.current === null) return;
    const next = mutator(contentRef.current);
    contentRef.current = next;
    setContent(next);
    setDirty(true);
  }

  const persistDraft = useCallback(async (): Promise<StoryboardDraftSession | null> => {
    const currentDraft = draft;
    const snapshot = contentRef.current;
    if (currentDraft === null || snapshot === null) return currentDraft;
    if (!dirty) return currentDraft;
    if (savingRef.current) return null;
    savingRef.current = true;
    setPhase('saving');
    try {
      const saved = await window.narrativeOS.production.saveStoryboardDraft({
        content: snapshot,
        draftSessionId: currentDraft.draftSessionId,
        expectedRevision: currentDraft.draftRevision,
        idempotencyKey: crypto.randomUUID(),
        projectId,
      });
      setDraft(saved);
      setWorkspace((current) =>
        current === null
          ? current
          : {
              ...current,
              checkpoints: [...current.checkpoints, saved.currentCheckpoint],
              currentDraft: saved,
              draftSessions: current.draftSessions.map((item) =>
                item.draftSessionId === saved.draftSessionId ? saved : item,
              ),
            },
      );
      const unchanged = contentRef.current === snapshot;
      setDirty(!unchanged);
      setMessage(`草稿 revision ${saved.draftRevision} 已自动保存。`);
      return saved;
    } catch (error) {
      setMessage(errorMessage(error, '分镜草稿保存失败。'));
      return null;
    } finally {
      savingRef.current = false;
      setPhase('ready');
    }
  }, [dirty, draft, projectId]);

  useEffect(() => {
    if (!dirty || draft === null || phase === 'loading' || phase === 'error') return;
    const timeout = window.setTimeout(() => void persistDraft(), 700);
    return () => window.clearTimeout(timeout);
  }, [content, dirty, draft, persistDraft, phase]);

  async function submitDraft(): Promise<void> {
    let exactDraft = draft;
    if (dirty) exactDraft = await persistDraft();
    if (exactDraft === null) return;
    setPhase('saving');
    setMessage('');
    try {
      const result = await window.narrativeOS.production.submitStoryboardDraft({
        draftSessionId: exactDraft.draftSessionId,
        expectedRevision: exactDraft.draftRevision,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户确认手工分镜 Panel 与 Timing。',
      });
      const next = await window.narrativeOS.production.getStoryboardWorkspace({
        projectId,
        scriptSceneId: selectedSceneId,
      });
      applyWorkspace(next);
      setMessage(
        `已提交 ${result.panelVersions.length} 个 Panel，Timing v${result.timingPlanVersion.version}。`,
      );
      setPhase('ready');
    } catch (error) {
      setMessage(errorMessage(error, '分镜提交失败。'));
      setPhase('ready');
    }
  }

  function updatePanel(panelId: string, update: Partial<StoryboardPanelDraft>): void {
    mutateContent((current) => ({
      ...current,
      panels: current.panels.map((panel) =>
        panel.panelId === panelId ? { ...panel, ...update } : panel,
      ),
    }));
  }

  function addPanel(sequenceItemId: string): void {
    mutateContent((current) => {
      const timing = current.timingItems.find((item) => item.sequenceItemId === sequenceItemId);
      if (timing === undefined) return current;
      const siblings = timing.panelIds
        .map((panelId) => current.panels.find((panel) => panel.panelId === panelId))
        .filter((panel): panel is StoryboardPanelDraft => panel !== undefined);
      const source = siblings[0];
      if (source === undefined) return current;
      const occupied = new Set(siblings.map((panel) => panel.relativeFrame));
      let relativeFrame = Math.max(0, timing.durationFrames - 1);
      while (relativeFrame > 0 && occupied.has(relativeFrame)) relativeFrame -= 1;
      if (occupied.has(relativeFrame)) return current;
      const panel: StoryboardPanelDraft = {
        ...source,
        actionState: '补充关键动作状态。',
        artifact: null,
        caption: '新增关键分镜',
        expectedCurrentVersionId: null,
        kind: 'key_action',
        panelId: crypto.randomUUID(),
        relativeFrame,
      };
      return {
        panels: [...current.panels, panel],
        timingItems: current.timingItems.map((item) =>
          item.sequenceItemId === sequenceItemId
            ? { ...item, panelIds: [...item.panelIds, panel.panelId] }
            : item,
        ),
      };
    });
  }

  function removePanel(panelId: string): void {
    mutateContent((current) => {
      const timing = current.timingItems.find((item) => item.panelIds.includes(panelId));
      if (timing === undefined || timing.panelIds.length <= 1) return current;
      return {
        panels: current.panels.filter((panel) => panel.panelId !== panelId),
        timingItems: current.timingItems.map((item) => ({
          ...item,
          panelIds: item.panelIds.filter((id) => id !== panelId),
        })),
      };
    });
  }

  async function importPanelImage(panelId: string): Promise<void> {
    setMessage('');
    try {
      const grant = await window.narrativeOS.artifacts.selectFile();
      if (grant === undefined) return;
      const artifact = await window.narrativeOS.artifacts.import(
        projectId,
        grant.grantId,
        crypto.randomUUID(),
      );
      if (!IMAGE_MEDIA_TYPES.has(artifact.mediaType)) {
        setMessage('Panel 只接受 PNG、JPEG、WebP 或 GIF 规划图。');
        return;
      }
      setArtifacts((current) => [
        artifact,
        ...current.filter((item) => item.artifactId !== artifact.artifactId),
      ]);
      updatePanel(panelId, {
        artifact: {
          artifactId: artifact.artifactId,
          expectedSha256: artifact.sha256,
          source: 'imported',
        },
      });
    } catch (error) {
      setMessage(errorMessage(error, '规划图导入失败。'));
    }
  }

  if (phase === 'loading')
    return <section className="storyboard-workspace-panel">正在读取手工分镜。</section>;
  if (phase === 'error' || workspace === null) {
    return (
      <section className="storyboard-workspace-panel" role="alert">
        <p>手工分镜工作台暂时不可用。</p>
        <button className="secondary-button" onClick={() => void load()} type="button">
          重新加载
        </button>
      </section>
    );
  }

  return (
    <section className="storyboard-workspace-panel" aria-labelledby="storyboard-workspace-title">
      <div className="section-heading">
        <div>
          <h3 id="storyboard-workspace-title">手工分镜与整数帧 Timing</h3>
          <p>草稿自动 checkpoint；只有显式提交才推进正式 Panel/Timing 版本。</p>
        </div>
        <span className={`directing-freshness directing-freshness--${workspace.state}`}>
          {storyboardStateLabel(workspace.state)}
        </span>
      </div>

      <div className="storyboard-toolbar">
        <label className="create-control">
          <span>场景</span>
          <select
            value={selectedSceneId}
            onChange={(event) => void selectScene(event.target.value)}
          >
            {scenes.map((item) => (
              <option key={item.scene.scriptSceneId} value={item.scene.scriptSceneId}>
                {item.scene.order + 1}. {item.scene.heading}
              </option>
            ))}
          </select>
        </label>
        {draft === null ? (
          <button
            className="primary-button"
            disabled={selectedSceneId === '' || workspace.state === 'blocked'}
            onClick={() => void createDraft()}
            type="button"
          >
            建立可恢复草稿
          </button>
        ) : (
          <>
            <span className="storyboard-revision">
              Draft revision {draft.draftRevision} · {dirty ? '等待自动保存' : '已 checkpoint'}
            </span>
            <button
              className="primary-button"
              disabled={phase === 'saving'}
              onClick={() => void submitDraft()}
              type="button"
            >
              <Send aria-hidden="true" size={15} /> 显式提交
            </button>
          </>
        )}
      </div>

      {workspace.issues.length === 0 ? null : (
        <ul className="storyboard-issues">
          {workspace.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}

      {content === null ? (
        <p className="narrative-empty">尚无开放草稿。current ready Sequence 就绪后即可开始。</p>
      ) : (
        <div className="storyboard-occurrences">
          {content.timingItems.map((timing, index) => (
            <article className="storyboard-occurrence" key={timing.sequenceItemId}>
              <header>
                <div>
                  <strong>Occurrence {index + 1}</strong>
                  <small>{timing.durationFrames} record frames</small>
                </div>
                <button
                  className="secondary-button"
                  onClick={() => addPanel(timing.sequenceItemId)}
                  type="button"
                >
                  <Plus size={14} /> 添加 Panel
                </button>
              </header>
              <div className="storyboard-timing-controls">
                <NumberField
                  label="时长"
                  minimum={1}
                  value={timing.durationFrames}
                  onChange={(durationFrames) =>
                    mutateContent((current) => ({
                      ...current,
                      timingItems: current.timingItems.map((item) =>
                        item.sequenceItemId === timing.sequenceItemId
                          ? { ...item, durationFrames }
                          : item,
                      ),
                    }))
                  }
                />
                <NumberField
                  label="入转场"
                  value={timing.transitionInFrames}
                  onChange={(transitionInFrames) =>
                    mutateContent((current) => ({
                      ...current,
                      timingItems: current.timingItems.map((item) =>
                        item.sequenceItemId === timing.sequenceItemId
                          ? { ...item, transitionInFrames }
                          : item,
                      ),
                    }))
                  }
                />
                <NumberField
                  label="出转场"
                  value={timing.transitionOutFrames}
                  onChange={(transitionOutFrames) =>
                    mutateContent((current) => ({
                      ...current,
                      timingItems: current.timingItems.map((item) =>
                        item.sequenceItemId === timing.sequenceItemId
                          ? { ...item, transitionOutFrames }
                          : item,
                      ),
                    }))
                  }
                />
              </div>
              <div className="storyboard-panel-grid">
                {timing.panelIds.map((panelId) => {
                  const panel = content.panels.find((item) => item.panelId === panelId);
                  if (panel === undefined) return null;
                  const artifact = artifacts.find(
                    (item) => item.artifactId === panel.artifact?.artifactId,
                  );
                  return (
                    <section className="storyboard-panel-card" key={panel.panelId}>
                      <div className="storyboard-panel-preview">
                        <span>{artifact?.displayName ?? '无规划图'}</span>
                        <button onClick={() => void importPanelImage(panel.panelId)} type="button">
                          <ImagePlus size={16} /> 导入图片
                        </button>
                      </div>
                      <label className="create-control">
                        <span>Panel 类型</span>
                        <select
                          value={panel.kind}
                          onChange={(event) =>
                            updatePanel(panel.panelId, {
                              kind: event.target.value as StoryboardPanelDraft['kind'],
                            })
                          }
                        >
                          <option value="start">Start</option>
                          <option value="key_action">Key Action</option>
                          <option value="camera_key">Camera Key</option>
                          <option value="transition">Transition</option>
                          <option value="end">End</option>
                        </select>
                      </label>
                      <NumberField
                        label="相对帧"
                        value={panel.relativeFrame}
                        onChange={(relativeFrame) => updatePanel(panel.panelId, { relativeFrame })}
                      />
                      <label className="create-control">
                        <span>Caption</span>
                        <input
                          maxLength={1_000}
                          value={panel.caption}
                          onChange={(event) =>
                            updatePanel(panel.panelId, { caption: event.target.value })
                          }
                        />
                      </label>
                      <label className="create-control">
                        <span>动作状态</span>
                        <textarea
                          maxLength={2_000}
                          value={panel.actionState}
                          onChange={(event) =>
                            updatePanel(panel.panelId, { actionState: event.target.value })
                          }
                        />
                      </label>
                      <label className="create-control">
                        <span>摄影状态</span>
                        <textarea
                          maxLength={1_000}
                          value={panel.framing.cameraState}
                          onChange={(event) =>
                            updatePanel(panel.panelId, {
                              framing: { ...panel.framing, cameraState: event.target.value },
                            })
                          }
                        />
                      </label>
                      <button
                        className="storyboard-remove-panel"
                        disabled={timing.panelIds.length <= 1}
                        onClick={() => removePanel(panel.panelId)}
                        type="button"
                      >
                        <Trash2 size={14} /> 删除 Panel
                      </button>
                    </section>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
      )}

      {message === '' ? null : (
        <p className="directing-message" role="status">
          {message}
        </p>
      )}
      <div className="directing-history">
        <h4>持久化历史</h4>
        <span>Checkpoint {workspace.checkpoints.length}</span>
        <span>PanelVersion {workspace.panelVersions.length}</span>
        <span>TimingVersion {workspace.timingPlanVersions.length}</span>
      </div>
    </section>
  );
}

function NumberField({
  label,
  minimum = 0,
  onChange,
  value,
}: {
  readonly label: string;
  readonly minimum?: number;
  readonly onChange: (value: number) => void;
  readonly value: number;
}) {
  return (
    <label className="create-control">
      <span>{label}</span>
      <input
        min={minimum}
        step={1}
        type="number"
        value={value}
        onChange={(event) => onChange(Math.max(minimum, Number(event.target.value)))}
      />
    </label>
  );
}

function storyboardStateLabel(state: StoryboardWorkspace['state']): string {
  return { blocked: 'Blocked', empty: 'Empty', ready: 'Ready', stale: 'Stale' }[state];
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
