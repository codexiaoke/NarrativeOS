import { Film, RefreshCw, Send, ShieldAlert, Undo2, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type {
  AnimaticTimelineVersion,
  ArtifactRecord,
  ContinuityEvaluationReport,
  DirectingWorkspace,
  StoryboardReleaseWorkspace,
} from '@narrativeos/contracts';

interface StoryboardReleasePanelProps {
  readonly projectId: string;
}

const PREVIEW_MEDIA_TYPES = new Set([
  'audio/mpeg',
  'audio/wav',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
]);

export function StoryboardReleasePanel({ projectId }: StoryboardReleasePanelProps) {
  const [phase, setPhase] = useState<'error' | 'loading' | 'ready'>('loading');
  const [working, setWorking] = useState(false);
  const [scenes, setScenes] = useState<DirectingWorkspace['scenes']>([]);
  const [selectedSceneId, setSelectedSceneId] = useState('');
  const [workspace, setWorkspace] = useState<StoryboardReleaseWorkspace | null>(null);
  const [creativeIntent, setCreativeIntent] = useState('用有意的连续性变化强化戏剧转折。');
  const [deviationReason, setDeviationReason] = useState('用户确认该软连续性差异属于创作意图。');
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactRecord | null>(null);
  const [message, setMessage] = useState('');

  const readWorkspace = useCallback(
    async (scriptSceneId: string): Promise<StoryboardReleaseWorkspace> =>
      window.narrativeOS.production.getStoryboardReleaseWorkspace({
        projectId,
        scriptSceneId: scriptSceneId === '' ? null : scriptSceneId,
        storyboardReleaseId: null,
      }),
    [projectId],
  );

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setMessage('');
    try {
      const directing = await window.narrativeOS.production.getDirectingWorkspace({
        projectId,
        scriptSceneId: null,
      });
      const sceneId = directing.scenes[0]?.scene.scriptSceneId ?? '';
      setScenes(directing.scenes);
      setSelectedSceneId(sceneId);
      setWorkspace(await readWorkspace(sceneId));
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [projectId, readWorkspace]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function refresh(sceneId = selectedSceneId): Promise<void> {
    setWorkspace(await readWorkspace(sceneId));
  }

  async function selectScene(scriptSceneId: string): Promise<void> {
    setSelectedSceneId(scriptSceneId);
    setPreviewArtifact(null);
    setPhase('loading');
    try {
      setWorkspace(await readWorkspace(scriptSceneId));
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }

  async function evaluate(): Promise<void> {
    if (selectedSceneId === '' || workspace === null) return;
    await perform('连续性评估已保存。', async () => {
      await window.narrativeOS.production.evaluateStoryboardContinuity({
        expectedCurrentReportVersionId: workspace.currentContinuityReportVersionId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户从分镜发布工作台运行预生成连续性评估。',
        scriptSceneId: selectedSceneId,
      });
    });
  }

  async function recordDeviation(
    report: ContinuityEvaluationReport,
    item: ContinuityEvaluationReport['items'][number],
  ): Promise<void> {
    const obligation = report.continuityObligations.find(
      (candidate) => candidate.continuityObligationVersionId === item.continuityObligationVersionId,
    );
    const edge = report.continuityEdges.find(
      (candidate) => candidate.continuityEdgeId === item.continuityEdgeId,
    );
    if (obligation === undefined || edge === undefined) return;
    await perform('偏离已记录并完成重新评估。', async () => {
      await window.narrativeOS.production.recordContinuityDeviation({
        continuityObligationVersionId: obligation.continuityObligationVersionId,
        continuityReportVersionId: report.continuityReportVersionId,
        creativeIntent,
        evidencePanelVersionIds: [edge.fromPanelVersionId, edge.toPanelVersionId],
        expectedCurrentDeviationVersionId: null,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: deviationReason,
      });
      await window.narrativeOS.production.evaluateStoryboardContinuity({
        expectedCurrentReportVersionId: report.continuityReportVersionId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '应用用户确认的 IntentionalDeviation 后重新评估。',
        scriptSceneId: selectedSceneId,
      });
    });
  }

  async function selectPreview(): Promise<void> {
    setMessage('');
    try {
      const grant = await window.narrativeOS.artifacts.selectFile();
      if (grant === undefined) return;
      const artifact = await window.narrativeOS.artifacts.import(
        projectId,
        grant.grantId,
        crypto.randomUUID(),
      );
      if (!PREVIEW_MEDIA_TYPES.has(artifact.mediaType)) {
        setMessage('Animatic 预览只接受活动图片、音频或视频 Artifact。');
        return;
      }
      setPreviewArtifact(artifact);
      setMessage(`已选择预览 ${artifact.displayName}；结构化帧时间线仍是真源。`);
    } catch (error) {
      setMessage(errorMessage(error, 'Animatic 预览导入失败。'));
    }
  }

  async function createAnimatic(report: ContinuityEvaluationReport): Promise<void> {
    if (workspace === null) return;
    await perform('AnimaticTimelineVersion 已建立。', async () => {
      await window.narrativeOS.production.createAnimaticTimeline({
        draft: {
          expectedCurrentVersionId: workspace.currentAnimaticTimelineVersionId,
          previewArtifact:
            previewArtifact === null
              ? null
              : {
                  artifactId: previewArtifact.artifactId,
                  expectedSha256: previewArtifact.sha256,
                },
          scratchCues: [],
          timingPlanVersionId: report.timingPlanVersionId,
        },
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户确认以 current formal Timing 建立结构化 Animatic。',
        scriptSceneId: selectedSceneId,
      });
    });
  }

  async function publish(
    report: ContinuityEvaluationReport,
    animatic: AnimaticTimelineVersion,
  ): Promise<void> {
    if (workspace === null) return;
    await perform('StoryboardRelease 已发布。', async () => {
      await window.narrativeOS.production.publishStoryboardRelease({
        animaticTimelineVersionId: animatic.animaticTimelineVersionId,
        changeSummary: '用户发布 current 手工 Panel、Timing、连续性报告与 Animatic。',
        compatibilityDeclaration: '已确认 exact 剧本、视觉、导演、镜头与分镜上游版本。',
        continuityReportVersionId: report.continuityReportVersionId,
        expectedCurrentReleaseId: workspace.currentReleaseId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
      });
    });
  }

  async function revoke(): Promise<void> {
    const releaseId = workspace?.currentReleaseId;
    if (releaseId === null || releaseId === undefined) return;
    await perform('StoryboardRelease 已撤销，历史仍保留。', async () => {
      await window.narrativeOS.production.revokeStoryboardRelease({
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '用户从发布工作台显式撤销当前分镜发布。',
        storyboardReleaseId: releaseId,
      });
    });
  }

  async function perform(successMessage: string, action: () => Promise<void>): Promise<void> {
    setWorking(true);
    setMessage('');
    try {
      await action();
      await refresh();
      setMessage(successMessage);
    } catch (error) {
      setMessage(errorMessage(error, '分镜发布操作失败。'));
    } finally {
      setWorking(false);
    }
  }

  if (phase === 'loading') {
    return <section className="storyboard-release-panel">正在读取连续性账本与发布状态。</section>;
  }
  if (phase === 'error' || workspace === null) {
    return (
      <section className="storyboard-release-panel" role="alert">
        <p>分镜发布工作台暂时不可用。</p>
        <button className="secondary-button" onClick={() => void load()} type="button">
          <RefreshCw size={14} /> 重新加载
        </button>
      </section>
    );
  }

  const report = workspace.continuityReports.find(
    (item) => item.continuityReportVersionId === workspace.currentContinuityReportVersionId,
  );
  const animatic = workspace.animaticTimelineVersions.find(
    (item) => item.animaticTimelineVersionId === workspace.currentAnimaticTimelineVersionId,
  );
  const currentRelease = workspace.releases.find(
    (item) => item.storyboardReleaseId === workspace.currentReleaseId,
  );

  return (
    <section className="storyboard-release-panel" aria-labelledby="storyboard-release-title">
      <div className="section-heading">
        <div>
          <h3 id="storyboard-release-title">连续性账本、Animatic 与 StoryboardRelease</h3>
          <p>State、Obligation、Report 与 Deviation 分离；发布只锁定 exact formal 版本。</p>
        </div>
        <span className={`directing-freshness directing-freshness--${workspace.state}`}>
          {workspace.state.toUpperCase()}
        </span>
      </div>

      <div className="storyboard-release-toolbar">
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
        <button
          className="primary-button"
          disabled={working || selectedSceneId === ''}
          onClick={() => void evaluate()}
          type="button"
        >
          <ShieldAlert size={15} /> {report === undefined ? '运行连续性评估' : '重新评估'}
        </button>
        <button
          className="secondary-button"
          disabled={working}
          onClick={() => void selectPreview()}
          type="button"
        >
          <Upload size={15} /> 选择 Animatic 预览
        </button>
      </div>

      {workspace.issues.length === 0 ? null : (
        <ul className="storyboard-issues">
          {workspace.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}

      {report === undefined ? (
        <p className="narrative-empty">提交正式 Panel/Timing 后运行预生成连续性评估。</p>
      ) : (
        <>
          <div className="storyboard-release-summary">
            <article>
              <small>Continuity Report v{report.version}</small>
              <strong>{report.overallResult}</strong>
              <span>{report.ruleVersion}</span>
            </article>
            <article>
              <small>State / Edge / Obligation</small>
              <strong>
                {report.continuityStates.length} / {report.continuityEdges.length} /{' '}
                {report.continuityObligations.length}
              </strong>
              <span>{report.contentHash.slice(0, 12)}</span>
            </article>
          </div>
          <div className="continuity-ledger">
            {report.items.map((item) => {
              const obligation = report.continuityObligations.find(
                (candidate) =>
                  candidate.continuityObligationVersionId === item.continuityObligationVersionId,
              );
              const edge = report.continuityEdges.find(
                (candidate) => candidate.continuityEdgeId === item.continuityEdgeId,
              );
              return (
                <article
                  className={`continuity-ledger__item is-${item.outcome}`}
                  key={item.continuityObligationVersionId}
                >
                  <header>
                    <strong>{item.dimension}</strong>
                    <span>{item.outcome}</span>
                  </header>
                  <div className="continuity-ledger__values">
                    <span>A exit：{item.fromValue ?? 'Unknown'}</span>
                    <b>{obligation?.constraint ?? 'unknown'}</b>
                    <span>B entry：{item.toValue ?? 'Unknown'}</span>
                  </div>
                  <p>{item.message}</p>
                  {edge === undefined ? null : (
                    <small>
                      Panel evidence {edge.fromPanelVersionId.slice(0, 8)} →{' '}
                      {edge.toPanelVersionId.slice(0, 8)}
                    </small>
                  )}
                  {item.outcome !== 'warning' ||
                  obligation?.allowIntentionalDeviation !== true ? null : (
                    <div className="continuity-deviation-form">
                      <input
                        maxLength={500}
                        value={deviationReason}
                        onChange={(event) => setDeviationReason(event.target.value)}
                      />
                      <input
                        maxLength={1_000}
                        value={creativeIntent}
                        onChange={(event) => setCreativeIntent(event.target.value)}
                      />
                      <button
                        className="secondary-button"
                        disabled={working}
                        onClick={() => void recordDeviation(report, item)}
                        type="button"
                      >
                        记录有意偏离并重评
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <div className="storyboard-release-actions">
            <button
              className="secondary-button"
              disabled={working}
              onClick={() => void createAnimatic(report)}
              type="button"
            >
              <Film size={15} /> {animatic === undefined ? '建立 Animatic' : '建立下一版 Animatic'}
            </button>
            <button
              className="primary-button"
              disabled={
                working ||
                report.overallResult !== 'pass' ||
                animatic === undefined ||
                workspace.state !== 'ready'
              }
              onClick={() => animatic && void publish(report, animatic)}
              type="button"
            >
              <Send size={15} /> 发布 StoryboardRelease
            </button>
            <button
              className="secondary-button"
              disabled={working || currentRelease === undefined}
              onClick={() => void revoke()}
              type="button"
            >
              <Undo2 size={15} /> 撤销当前 Release
            </button>
          </div>
        </>
      )}

      {animatic === undefined ? null : (
        <div className="animatic-timeline" aria-label="Animatic frame timeline">
          <h4>
            Animatic v{animatic.version} · {animatic.totalDurationFrames} frames ·{' '}
            {animatic.occurrenceTransitions.length} occurrence transitions
          </h4>
          <div>
            {animatic.panelClips.map((clip) => (
              <span key={`${clip.sequenceItemId}:${clip.panelVersionId}`}>
                {clip.recordStartFrame}–{clip.recordEndFrameExclusive}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="directing-history">
        <h4>不可变历史</h4>
        <span>Report {workspace.continuityReports.length}</span>
        <span>Deviation {workspace.intentionalDeviations.length}</span>
        <span>Animatic {workspace.animaticTimelineVersions.length}</span>
        <span>Release {workspace.releases.length}</span>
      </div>
      {currentRelease === undefined ? null : (
        <p className="storyboard-release-manifest">
          Manifest {currentRelease.manifestHash.slice(0, 16)} · Release #
          {currentRelease.releaseSequence}
        </p>
      )}
      {message === '' ? null : (
        <p className="directing-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
