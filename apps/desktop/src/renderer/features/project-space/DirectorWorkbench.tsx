import { pendingFrameCandidate } from './director-frame-preview';
import { useEffect, useRef, useState } from 'react';
import type {
  DirectorWorkspace,
  DirectorScene,
  DirectorShot,
  MediaGenerationWorkspace,
} from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from './project-space-model';
import css from './DirectorWorkbench.module.css';

type Props = {
  bridge: ProjectSpaceBridge;
  workspace: DirectorWorkspace;
  mediaWorkspace: MediaGenerationWorkspace;
  onRefresh: () => void;
  onRequestAgent?: ((text: string) => boolean | void) | undefined;
  focusTargetKey?: string | undefined;
};
const number = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
const seconds = (shot: DirectorShot) =>
  (shot.item.targetDurationFrames * shot.plan.timing.frameRate.denominator) /
  shot.plan.timing.frameRate.numerator;
function directorShotStatus(shot: DirectorShot, media: MediaGenerationWorkspace) {
  if (pendingFrameCandidate(media, shot, 'start') || pendingFrameCandidate(media, shot, 'end'))
    return '已有关键画面待选用';
  if (shot.issues.some((issue) => issue.includes('参考图'))) return '待补多图参考';
  if (shot.issues.length) return '需更新方案';
  if (shot.confirmationValid) return '已确认方案';
  return shot.confirmation ? '需重新确认' : '待确认方案';
}
function sceneLabel(scene: DirectorScene) {
  const source = scene.directing.scene;
  return `第 ${source.episodeNumber ?? 1} 集 · 第 ${source.sceneNumber ?? source.order + 1} 场`;
}
function shotLabel(scene: DirectorScene, shot: DirectorShot) {
  return `${sceneLabel(scene)} ${shot.item.productionCode}`;
}
function videoJobs(media: MediaGenerationWorkspace, shot: DirectorShot) {
  return media.jobs
    .filter((j) => {
      const ref = j.contextSnapshot.directorConfirmation as { shotId?: string } | undefined;
      return ref?.shotId === shot.plan.shotId;
    })
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function adoptedVideo(media: MediaGenerationWorkspace, shot: DirectorShot) {
  if (!shot.confirmationValid) return undefined;
  const jobs = videoJobs(media, shot).filter(
    (j) =>
      (j.contextSnapshot.directorConfirmation as { schemeHash?: string })?.schemeHash ===
      shot.schemeHash,
  );
  return media.assets.find(
    (asset) =>
      asset.state === 'active' &&
      asset.mediaKind === 'video' &&
      jobs.some((j) => j.candidates.some((c) => c.id === asset.current.candidateId)),
  );
}

export function DirectorWorkbench({
  bridge,
  workspace,
  mediaWorkspace,
  onRefresh,
  onRequestAgent,
  focusTargetKey,
}: Props) {
  const [episode, setEpisode] = useState<number | null>(null);
  const [mode, setMode] = useState<'scenes' | 'overview' | 'playback'>('scenes');
  const [activeScene, setActiveScene] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('all');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState('');
  const [confirmingBatch, setConfirmingBatch] = useState(false);
  const episodes = [...new Set(workspace.scenes.map((s) => s.directing.scene.episodeNumber ?? 1))];
  const currentEpisode = episode !== null && episodes.includes(episode) ? episode : episodes[0];
  const scenes = workspace.scenes.filter(
    (s) => (s.directing.scene.episodeNumber ?? 1) === currentEpisode,
  );
  const all = scenes.flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })));
  const active = scenes.find((s) => s.directing.scene.scriptSceneId === activeScene) ?? scenes[0];
  const selectedEntry = all.find((e) => e.shot.item.sequenceItemId === selected);
  const visible = (shot: DirectorShot) =>
    filter === 'all' ||
    (filter === 'confirm' && !shot.confirmationValid) ||
    (filter === 'references' && shot.issues.some((issue) => issue.includes('参考图'))) ||
    (filter === 'video' && !adoptedVideo(mediaWorkspace, shot)) ||
    (filter === 'failed' && videoJobs(mediaWorkspace, shot).some((j) => j.status === 'failed')) ||
    (filter === 'candidates' &&
      videoJobs(mediaWorkspace, shot).some((j) =>
        j.candidates.some((c) => c.status === 'pending'),
      ));
  const confirmed = all.filter(
    (e) => e.shot.confirmationValid && !excluded.has(e.shot.item.sequenceItemId),
  );
  const confirmable = all.filter(
    (e) =>
      !e.shot.confirmationValid &&
      e.shot.schemeHash &&
      !e.shot.issues.length &&
      !excluded.has(e.shot.item.sequenceItemId),
  );
  async function confirmSelected() {
    if (!bridge.director || confirmingBatch) return;
    const selection = confirmable.map((e) => ({
      projectId: workspace.projectId,
      shotId: e.shot.plan.shotId,
      expectedSchemeHash: e.shot.schemeHash!,
    }));
    setConfirmingBatch(true);
    let saved = 0;
    const failures: string[] = [];
    for (const input of selection) {
      try {
        await bridge.director.confirmShot(input);
        saved++;
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }
    setNotice(
      `已保存 ${saved} 镜的本版确认，未生成视频。${failures.length ? ` ${failures.length} 镜未确认：${failures[0]}` : ''}`,
    );
    setConfirmingBatch(false);
    onRefresh();
  }
  const request = (text: string) => {
    const sent = onRequestAgent?.(text);
    setNotice(
      sent === false
        ? '暂未发送，请查看对话中的连接或设置提示。'
        : '已交给当前 Agent，进度和结果会回到对话。',
    );
  };
  const generate = (entries: typeof all) =>
    request(
      `生成以下已确认镜头方案的视频：${entries.map((e) => shotLabel(e.scene, e.shot)).join('、')}。先读取导演工作台，保持已确认的人物、场景、道具参考、动作、运镜和时长；如果执行提示词尚未准备，先准备并展示给我确认新版方案，不提交视频；逐镜使用已发布的云端 ComfyUI 多图参考流程。只处理当前已确认且条件就绪的镜头，保留其他候选，不自动采用、不下载模型。`,
    );

  const [appliedFocus, setAppliedFocus] = useState<string | undefined>(undefined);
  if (focusTargetKey && focusTargetKey !== appliedFocus) {
    const entry = workspace.scenes
      .flatMap((scene) => scene.shots.map((shot) => ({ scene, shot })))
      .find((e) => focusTargetKey.includes(e.shot.plan.shotId));
    if (entry) {
      setAppliedFocus(focusTargetKey);
      setEpisode(entry.scene.directing.scene.episodeNumber ?? 1);
      setActiveScene(entry.scene.directing.scene.scriptSceneId);
      setSelected(entry.shot.item.sequenceItemId);
    }
  }

  if (!scenes.length)
    return (
      <section className={css.empty}>
        <span className={css.eyebrow}>导演工作台</span>
        <h3>从第一场戏开始</h3>
        <p>先完成正式剧本，再由 Agent 把每场戏设计成镜头、关键画面和参考素材。</p>
        <button
          disabled={!onRequestAgent}
          onClick={() =>
            request(
              '查看当前正式剧本，说明进入导演设计还缺什么；已有完整场景时先设计第一场镜头，不生成图片或视频。',
            )
          }
        >
          让 Agent 准备第一场
        </button>
      </section>
    );
  return (
    <div className={css.root}>
      <header className={css.hero}>
        <div className={css.eyebrow}>DIRECTOR · 导演工作台</div>
        <div className={css.titleRow}>
          <h2>第 {currentEpisode} 集 · 导演方案</h2>
          {episodes.length > 1 && (
            <select
              aria-label="选择制作集数"
              value={currentEpisode}
              onChange={(e) => {
                setEpisode(Number(e.target.value));
                setSelected(null);
              }}
            >
              {episodes.map((n) => (
                <option key={n} value={n}>
                  第 {n} 集
                </option>
              ))}
            </select>
          )}
        </div>
        <p>先看多图参考与动作方案，确认后再生成视频。</p>
        <div className={css.stats}>
          {[
            ['场景', scenes.length],
            ['镜头', all.length],
            [
              '参考集就绪',
              all.filter((e) => !e.shot.issues.some((issue) => issue.includes('参考图'))).length,
            ],
            ['已确认', all.filter((e) => e.shot.confirmationValid).length],
            ['视频已采用', all.filter((e) => adoptedVideo(mediaWorkspace, e.shot)).length],
          ].map(([label, value]) => (
            <div key={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </header>
      <div className={css.viewBar}>
        <nav aria-label="导演观看方式">
          {(
            [
              ['scenes', '按场查看'],
              ['overview', '整集总览'],
              ['playback', '整集播放'],
            ] as const
          ).map(([key, label]) => (
            <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
              {label}
            </button>
          ))}
        </nav>
        <span>镜头计划 {number(all.reduce((n, e) => n + seconds(e.shot), 0))} 秒</span>
      </div>
      {notice && (
        <p role="status" className={css.notice}>
          {notice}
        </p>
      )}
      {mode === 'playback' ? (
        <DirectorPlayback
          key={String(currentEpisode)}
          entries={all}
          bridge={bridge}
          media={mediaWorkspace}
          projectId={workspace.projectId}
          onOpen={setSelected}
        />
      ) : (
        <>
          {mode === 'overview' && (
            <div className={css.filters}>
              <label>
                显示{' '}
                <select
                  aria-label="筛选分镜"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">全部镜头</option>
                  <option value="confirm">待确认／需更新</option>
                  <option value="references">缺少参考图</option>
                  <option value="video">未采用视频</option>
                  <option value="candidates">有视频候选</option>
                  <option value="failed">视频生成失败</option>
                </select>
              </label>
              <span>批量生成可逐镜排除</span>
            </div>
          )}
          {scenes.map((scene) => {
            const source = scene.directing.scene;
            const expanded = mode === 'overview' || scene === active;
            return (
              <section
                key={source.scriptSceneId}
                className={css.scene}
                data-active={scene === active}
              >
                <button
                  className={css.sceneHeading}
                  aria-expanded={expanded}
                  onClick={() => setActiveScene(source.scriptSceneId)}
                >
                  <span>
                    <small>{sceneLabel(scene)}</small>
                    <strong>{source.heading}</strong>
                  </span>
                  <span className={css.sceneCount}>
                    {scene.shots.length
                      ? `${scene.shots.length} 镜 · ${number(scene.shots.reduce((n, s) => n + seconds(s), 0))} 秒`
                      : '待设计'}
                    <span aria-hidden>{expanded ? '⌃' : '⌄'}</span>
                  </span>
                </button>
                {expanded && (
                  <div className={css.sceneBody}>
                    {source.summary && <p className={css.summary}>{source.summary}</p>}
                    {mode === 'scenes' && scene.directing.dramaticAnalysis && (
                      <details className={css.intent}>
                        <summary>本场导演意图</summary>
                        <p>{scene.directing.dramaticAnalysis.objective}</p>
                        <p>{scene.directing.dramaticAnalysis.conflict}</p>
                      </details>
                    )}
                    {!scene.shots.length && (
                      <div className={css.empty}>
                        <h3>这场还没有镜头</h3>
                        <p>让 Agent 根据本场剧情安排动作、镜头和节奏。</p>
                        <button
                          disabled={!onRequestAgent}
                          onClick={() =>
                            request(
                              `为${sceneLabel(scene)}「${source.heading}」完成导演意图、场面调度、镜头序列与关键画面文字设计；复用正式剧本和人物场景版本，不生成图片或视频。`,
                            )
                          }
                        >
                          让 Agent 设计本场
                        </button>
                      </div>
                    )}
                    <div className={mode === 'overview' ? css.overviewGrid : css.shots}>
                      {scene.shots.filter(visible).map((shot) => (
                        <article className={css.shot} key={shot.item.sequenceItemId}>
                          <div className={css.shotTitle}>
                            <strong>{shot.item.productionCode}</strong>
                            <span>{number(seconds(shot))} 秒</span>
                          </div>
                          <button
                            className={css.framePairButton}
                            aria-label={`查看 ${shotLabel(scene, shot)} 关键画面、参考素材与详情`}
                            onClick={() => setSelected(shot.item.sequenceItemId)}
                          >
                            <FramePair
                              bridge={bridge}
                              projectId={workspace.projectId}
                              shot={shot}
                              media={mediaWorkspace}
                            />
                          </button>
                          <h3>{shot.plan.purpose}</h3>
                          <p className={css.action}>
                            {shot.plan.performanceActions.join('；') || shot.plan.emotionalTarget}
                          </p>
                          <div className={css.shotFooter}>
                            <span data-confirmed={shot.confirmationValid} className={css.badge}>
                              {adoptedVideo(mediaWorkspace, shot)
                                ? '已采用视频'
                                : videoJobs(mediaWorkspace, shot)[0]?.status === 'running'
                                  ? '视频生成中'
                                  : directorShotStatus(shot, mediaWorkspace)}
                            </span>
                            <button onClick={() => setSelected(shot.item.sequenceItemId)}>
                              查看{shot.confirmationValid ? '详情' : '并确认'} →
                            </button>
                          </div>
                          {mode === 'overview' &&
                            (shot.confirmationValid ||
                              (shot.schemeHash && !shot.issues.length)) && (
                              <label className={css.batchChoice}>
                                <input
                                  type="checkbox"
                                  checked={!excluded.has(shot.item.sequenceItemId)}
                                  onChange={(e) =>
                                    setExcluded((current) => {
                                      const next = new Set(current);
                                      if (e.target.checked) next.delete(shot.item.sequenceItemId);
                                      else next.add(shot.item.sequenceItemId);
                                      return next;
                                    })
                                  }
                                />
                                {shot.confirmationValid
                                  ? '纳入批量生成'
                                  : `纳入本次确认 · 方案 v${shot.plan.version}`}
                              </label>
                            )}
                        </article>
                      ))}
                    </div>
                    {mode === 'scenes' && (
                      <>
                        <button
                          className={css.addShot}
                          disabled={!onRequestAgent}
                          onClick={() =>
                            request(
                              `在${sceneLabel(scene)}「${source.heading}」添加镜头：先结合现有镜头说明哪里需要补充，让我描述具体要求；保留现有镜头和图片。`,
                            )
                          }
                        >
                          ＋ 让 Agent 添加镜头
                        </button>
                        <div className={css.sceneActions}>
                          <button
                            disabled={!onRequestAgent}
                            onClick={() =>
                              request(
                                `继续完善${sceneLabel(scene)}「${source.heading}」：读取当前导演工作台，优先补齐人物、场景、道具的多图参考和缺失关键画面，保持已确认方案，使用现有云端 ComfyUI 工作流；不生成视频、不自动确认。`,
                              )
                            }
                          >
                            继续完善本场
                          </button>
                          {!scene.shots.some((s) => s.confirmationValid) && scene.shots[0] && (
                            <button
                              onClick={() => setSelected(scene.shots[0]!.item.sequenceItemId)}
                            >
                              查看待确认镜头
                            </button>
                          )}
                          <button
                            disabled={
                              !scene.shots.some((s) => s.confirmationValid) || !onRequestAgent
                            }
                            onClick={() =>
                              generate(
                                scene.shots
                                  .filter((s) => s.confirmationValid)
                                  .map((shot) => ({ scene, shot })),
                              )
                            }
                          >
                            生成已确认镜头视频 ·{' '}
                            {scene.shots.filter((s) => s.confirmationValid).length}
                          </button>
                        </div>
                        <small className={css.hint}>
                          未确认镜头不会进入视频生成。查看卡片即可确认或提出修改。
                        </small>
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })}
          {mode === 'overview' && (
            <div className={css.batchBar}>
              <span>当前集 · 已选 {confirmed.length} 镜可生成</span>
              {!!confirmable.length && (
                <button
                  disabled={confirmingBatch || !bridge.director}
                  onClick={() => void confirmSelected()}
                >
                  {confirmingBatch
                    ? '正在保存确认…'
                    : `确认所选 ${confirmable.length} 镜参考与动作`}
                </button>
              )}
              {!confirmed.length && all.some((e) => !e.shot.confirmationValid) && (
                <button
                  onClick={() =>
                    setSelected(
                      all.find((e) => !e.shot.confirmationValid)!.shot.item.sequenceItemId,
                    )
                  }
                >
                  查看待确认镜头
                </button>
              )}
              <button
                disabled={!confirmed.length || !onRequestAgent}
                onClick={() => generate(confirmed)}
              >
                生成所选镜头视频
              </button>
            </div>
          )}
        </>
      )}
      {selectedEntry && (
        <ShotDialog
          key={selectedEntry.shot.item.sequenceItemId}
          {...selectedEntry}
          all={all}
          bridge={bridge}
          projectId={workspace.projectId}
          media={mediaWorkspace}
          onClose={() => setSelected(null)}
          onSelect={setSelected}
          onRefresh={onRefresh}
          onRequest={
            onRequestAgent
              ? (text) => {
                  request(text);
                  setSelected(null);
                }
              : undefined
          }
          onGenerate={() => {
            generate([selectedEntry]);
            setSelected(null);
          }}
        />
      )}
    </div>
  );
}

function FramePair({
  media,
  bridge,
  projectId,
  shot,
}: {
  bridge: ProjectSpaceBridge;
  projectId: string;
  shot: DirectorShot;
  media: MediaGenerationWorkspace;
}) {
  return (
    <div className={css.framePair}>
      {(
        [
          ['start', '起始关键画面'],
          ['end', '结束关键画面'],
        ] as const
      ).map(([kind, label]) => (
        <figure key={kind}>
          <ArtifactPreview
            bridge={bridge}
            projectId={projectId}
            artifact={shot[kind]?.artifact ?? pendingFrameCandidate(media, shot, kind) ?? null}
            label={label}
          />
          <figcaption>
            {label}
            <span>
              {shot[kind]?.artifact
                ? ''
                : pendingFrameCandidate(media, shot, kind)
                  ? '候选 · 待选用'
                  : shot[kind]
                    ? '待生成'
                    : '待设计'}
            </span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
function ArtifactPreview({
  bridge,
  projectId,
  artifact,
  label,
  video = false,
  onEnded,
  playing,
}: {
  bridge: ProjectSpaceBridge;
  projectId: string;
  artifact: { artifactId: string; sha256: string } | null;
  label: string;
  video?: boolean;
  playing?: boolean;
  onEnded?: (() => void) | undefined;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const videoElement = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; url: string | null; error: boolean } | null>(
    null,
  );
  const key = `${projectId}:${artifact?.artifactId}:${artifact?.sha256}:${video}`;
  useEffect(() => {
    if (!anchor.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' },
    );
    observer.observe(anchor.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || !artifact) return;
    let disposed = false;
    let url: string | undefined;
    const load = video ? bridge.artifacts.readMediaPreview : bridge.artifacts.readImagePreview;
    if (!load) return;
    void load(projectId, artifact.artifactId)
      .then((result) => {
        if (result.sha256 !== artifact.sha256) throw new Error('素材版本不匹配');
        url = URL.createObjectURL(
          new Blob([Uint8Array.from(result.bytes).buffer], { type: result.mediaType }),
        );
        if (disposed) URL.revokeObjectURL(url);
        else setLoaded({ key, url, error: false });
      })
      .catch(() => {
        if (!disposed) setLoaded({ key, url: null, error: true });
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [visible, key, artifact, bridge, projectId, video]);
  const current = loaded?.key === key ? loaded : null;
  useEffect(() => {
    const element = videoElement.current;
    if (!element || playing === undefined) return;
    if (playing) void element.play().catch(() => {});
    else element.pause();
  }, [playing, current?.url]);
  return (
    <div ref={anchor} className={css.preview}>
      {current?.url ? (
        video ? (
          <video
            key={current.url}
            controls
            ref={videoElement}
            autoPlay={playing ?? true}
            playsInline
            src={current.url}
            aria-label={label}
            onEnded={onEnded}
          />
        ) : (
          <img src={current.url} alt={label} />
        )
      ) : (
        <span className={css.placeholder}>
          <span aria-hidden>▧</span>
          {!artifact ? `${label}待生成` : current?.error ? '画面未能读取，请刷新' : '正在读取画面…'}
        </span>
      )}
    </div>
  );
}

function ShotDialog({
  scene,
  shot,
  all,
  bridge,
  projectId,
  media,
  onClose,
  onSelect,
  onRefresh,
  onRequest,
  onGenerate,
}: {
  scene: DirectorScene;
  shot: DirectorShot;
  all: { scene: DirectorScene; shot: DirectorShot }[];
  bridge: ProjectSpaceBridge;
  projectId: string;
  media: MediaGenerationWorkspace;
  onClose: () => void;
  onSelect: (id: string) => void;
  onRefresh: () => void;
  onRequest?: ((text: string) => void) | undefined;
  onGenerate: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const index = all.findIndex((e) => e.shot.item.sequenceItemId === shot.item.sequenceItemId);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      previous?.focus();
    };
  }, []);
  const valid = shot.confirmationValid || (confirmed !== null && confirmed === shot.schemeHash);
  const unit = shot.units.find((u) => u.kind === 'shot_video');
  const jobs = videoJobs(media, shot);
  const candidates = jobs.flatMap((job) => job.candidates.map((candidate) => ({ job, candidate })));
  async function confirm() {
    if (!shot.schemeHash || !bridge.director) return;
    setBusy(true);
    setError('');
    try {
      await bridge.director.confirmShot({
        projectId,
        shotId: shot.plan.shotId,
        expectedSchemeHash: shot.schemeHash,
      });
      setConfirmed(shot.schemeHash);
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className={css.dialog}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-label={`${shotLabel(scene, shot)} 镜头详情`}
    >
      <header className={css.dialogHeader}>
        <div>
          <span>
            {sceneLabel(scene)} · {scene.directing.scene.heading}
          </span>
          <h2>
            {shot.item.productionCode} · 镜头方案 v{shot.plan.version}
          </h2>
        </div>
        <button aria-label="关闭镜头详情" onClick={onClose}>
          ✕
        </button>
      </header>
      <div className={css.dialogBody}>
        <FramePair bridge={bridge} projectId={projectId} shot={shot} media={media} />
        <section>
          <h3>这段怎么演 · {number(seconds(shot))} 秒</h3>
          <p>{shot.plan.purpose}</p>
          <p>{shot.plan.performanceActions.join('；')}</p>
          <div className={css.detailGrid}>
            <div>
              <strong>起始状态</strong>
              <p>{shot.start?.actionState ?? '尚未设计起始状态'}</p>
            </div>
            <div>
              <strong>结束状态</strong>
              <p>{shot.end?.actionState ?? '尚未设计结束状态'}</p>
            </div>
            <div>
              <strong>摄影机</strong>
              <p>{shot.start?.framing.cameraState ?? shot.plan.camera.lensIntent}</p>
              <p>{shot.end?.framing.cameraState}</p>
            </div>
            <div>
              <strong>表演与情绪</strong>
              <p>{shot.plan.emotionalTarget}</p>
            </div>
          </div>
        </section>
        <section>
          <h3>对白与声音</h3>
          {unit?.textSpecification?.dialogue.map((d) => (
            <p key={d.dialogueLineId}>
              <strong>{d.speaker}：</strong>
              {d.text}
            </p>
          ))}
          <p>{shot.plan.sound.ambienceIntent}</p>
          {shot.plan.sound.soundIntents.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </section>
        <details>
          <summary>人物、地点与道具参考</summary>
          {unit?.textSpecification?.subjects.map((s) => (
            <p key={s.storyEntityId}>
              <strong>{s.name}</strong> · {s.description}
            </p>
          ))}
          {!unit?.textSpecification && (
            <p>尚未编译当前镜头的生成规格；可以让 Agent 核对正式参考素材。</p>
          )}
          {unit?.textSpecification?.referenceSlots.map((s, i) => (
            <p key={i}>
              {s.label} · {s.artifact ? '已有素材' : '缺少图片参考'}
            </p>
          ))}
        </details>
        <details>
          <summary>提示词 · 关键画面／视频</summary>
          {(['start', 'end'] as const).map((kind) => {
            const frame = shot[kind];
            const spec = shot.units.find(
              (u) =>
                u.kind === 'panel_image' &&
                frame &&
                u.panelVersionIds.includes(frame.panelVersionId),
            )?.textSpecification;
            return (
              <div key={kind}>
                <h4>{kind === 'start' ? '起始关键画面' : '结束关键画面'}图片提示词</h4>
                <pre>{spec?.prompts.image ?? '尚未编译当前版本提示词。'}</pre>
              </div>
            );
          })}
          <h4>实际视频执行提示词</h4>
          <pre>
            {shot.videoPrompt?.positive ??
              '尚未准备实际执行提示词。由 Agent 根据当前镜头方案编译后，在这里核对。'}
          </pre>
          {shot.videoPrompt?.negative && (
            <>
              <h4>负向提示词</h4>
              <pre>{shot.videoPrompt.negative}</pre>
            </>
          )}
          <button
            disabled={!onRequest || !shot.baseSchemeHash || !!shot.issues.length}
            onClick={() =>
              onRequest?.(
                `为${shotLabel(scene, shot)}准备适配现有云端多图视频工作流的英文执行提示词，按顺序定义人物、场景和道具参考图，忠实保留动作、运镜、时长和声音要求，保存并展示给我核对；不替我确认，不生成视频，不下载模型。`,
              )
            }
          >
            让 Agent 准备视频提示词
          </button>
          <h4>中文导演规格</h4>
          <pre>{unit?.textSpecification?.prompts.video ?? '尚未编译当前版本提示词。'}</pre>
          <button
            disabled={!onRequest}
            onClick={() =>
              onRequest?.(
                `检查${shotLabel(scene, shot)}的多图参考与视频提示词，先说明建议修改范围，不直接改动已确认方案，不生成视频。`,
              )
            }
          >
            让 Agent 检查提示词
          </button>
        </details>
        <details>
          <summary>来源与修改影响</summary>
          <p>
            正式剧本 v{shot.plan.scriptSceneRef.version} · 镜头方案 v{shot.plan.version}
          </p>
          {shot.confirmation && (
            <p>上次用户确认：{new Date(shot.confirmation.confirmedAt).toLocaleString('zh-CN')}</p>
          )}
          <p>更换参考素材、修改动作、运镜或时长后，需要确认新版方案。旧候选保留。</p>
          {shot.issues.map((issue, i) => (
            <p key={i}>{issue}</p>
          ))}
        </details>
        {!!jobs.length && (
          <section>
            <h3>视频候选与任务</h3>
            {jobs
              .filter((j) => !j.candidates.length)
              .map((j) => (
                <div key={j.id}>
                  <p>
                    {j.status === 'failed'
                      ? '生成失败'
                      : j.status === 'completed'
                        ? '未返回视频'
                        : j.status === 'canceled'
                          ? '已取消'
                          : '视频任务处理中'}{' '}
                    · {j.attempts.at(-1)?.errorMessage}
                  </p>
                  <button
                    disabled={!onRequest}
                    onClick={() =>
                      onRequest?.(
                        `查看${shotLabel(scene, shot)}的视频任务状态，说明失败原因和可恢复方案，不重复提交。`,
                      )
                    }
                  >
                    查看任务
                  </button>
                </div>
              ))}
            {candidates.map(({ candidate, job }) => (
              <div className={css.candidate} key={candidate.id}>
                <span>
                  候选 {candidate.ordinal + 1} ·{' '}
                  {candidate.status === 'adopted' ? '已采用' : '待查看'}
                  {(job.contextSnapshot.directorConfirmation as { schemeHash?: string })
                    ?.schemeHash !== shot.schemeHash
                    ? ' · 旧方案'
                    : ''}
                </span>
                {playing === candidate.id ? (
                  <ArtifactPreview
                    bridge={bridge}
                    projectId={projectId}
                    artifact={candidate}
                    label="视频候选"
                    video
                  />
                ) : (
                  <button onClick={() => setPlaying(candidate.id)}>播放</button>
                )}
                <button
                  disabled={!onRequest || candidate.status !== 'pending'}
                  onClick={() =>
                    onRequest?.(
                      `采用${shotLabel(scene, shot)}的视频候选 ${candidate.ordinal + 1}（生成时间 ${job.createdAt}），先核对与当前确认方案一致；不匹配则保留候选并说明。`,
                    )
                  }
                >
                  让 Agent 采用
                </button>
              </div>
            ))}
          </section>
        )}
        {error && (
          <p role="alert" className={css.error}>
            {error}
          </p>
        )}
      </div>
      <footer className={css.dialogFooter}>
        <div className={css.paging}>
          <button
            disabled={index <= 0}
            onClick={() => onSelect(all[index - 1]!.shot.item.sequenceItemId)}
          >
            ← 上一镜
          </button>
          <span>
            {index + 1} / {all.length}
          </span>
          <button
            disabled={index >= all.length - 1}
            onClick={() => onSelect(all[index + 1]!.shot.item.sequenceItemId)}
          >
            下一镜 →
          </button>
        </div>
        <div className={css.primaryActions}>
          {shot.issues.some((issue) => issue.includes('参考图')) && (
            <button
              disabled={!onRequest}
              onClick={() =>
                onRequest?.(
                  `补齐${shotLabel(scene, shot)}当前缺少的人物、场景或道具参考图，只处理这一镜，使用现有云端 ComfyUI 工作流；之后准备当前方案的视频执行提示词供我核对。不要替我确认，不生成视频，不下载模型。`,
                )
              }
            >
              让 Agent 补齐本镜参考图
            </button>
          )}
          <button
            disabled={!onRequest}
            onClick={() =>
              onRequest?.(
                `我要修改${shotLabel(scene, shot)}，请先读取当前参考素材与镜头方案，结合我接下来的要求修改这一镜，保留其他镜头。`,
              )
            }
          >
            让 Agent 修改
          </button>
          {valid ? (
            <button disabled={!onRequest} onClick={onGenerate}>
              生成本镜视频
            </button>
          ) : (
            <button
              disabled={busy || !shot.schemeHash || !!shot.issues.length || !bridge.director}
              onClick={() => void confirm()}
            >
              {busy ? '正在保存…' : '确认本版参考与动作'}
            </button>
          )}
        </div>
        <small>
          {valid
            ? '本版方案已由用户确认。执行提示词变化后需重新确认，视频结果仍需查看。'
            : pendingFrameCandidate(media, shot, 'start') ||
                pendingFrameCandidate(media, shot, 'end')
              ? '已有关键画面候选，可告诉 Agent 选用哪张或需要怎么修改；它们用于分镜查看，不再作为视频的固定首尾输入。'
              : (shot.issues[0] ?? '确认只保存本版方案，不会自动生成视频。')}
        </small>
      </footer>
    </dialog>
  );
}

function DirectorPlayback({
  entries,
  bridge,
  media,
  projectId,
  onOpen,
}: {
  entries: { scene: DirectorScene; shot: DirectorShot }[];
  bridge: ProjectSpaceBridge;
  media: MediaGenerationWorkspace;
  projectId: string;
  onOpen: (id: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState<'start' | 'end'>('start');
  const entry = entries[index];
  const video = entry ? adoptedVideo(media, entry.shot) : undefined;
  const next = () => {
    setFrame('start');
    if (index < entries.length - 1) setIndex(index + 1);
    else setPlaying(false);
  };
  useEffect(() => {
    if (!playing || !entry || video) return;
    const id = window.setTimeout(
      () => {
        if (frame === 'start') setFrame('end');
        else {
          setFrame('start');
          if (index < entries.length - 1) setIndex(index + 1);
          else setPlaying(false);
        }
      },
      seconds(entry.shot) * 500,
    );
    return () => window.clearTimeout(id);
  }, [playing, entry, video, index, entries.length, frame]);
  if (!entry) return <p>当前集还没有正式镜头，先让 Agent 设计第一场。</p>;
  const candidate = media.jobs
    .flatMap((j) => j.candidates)
    .find((c) => c.id === video?.current.candidateId);
  return (
    <section className={css.playback}>
      <h3>{shotLabel(entry.scene, entry.shot)}</h3>
      <p>
        {video ? '已采用视频' : '静帧预览 · 未采用视频'} · {number(seconds(entry.shot))} 秒
      </p>
      {candidate ? (
        <ArtifactPreview
          key={candidate.id}
          bridge={bridge}
          projectId={projectId}
          artifact={candidate}
          label="已采用视频"
          video
          playing={playing}
          onEnded={playing ? next : undefined}
        />
      ) : (
        <ArtifactPreview
          bridge={bridge}
          projectId={projectId}
          artifact={entry.shot[frame]?.artifact ?? null}
          label={frame === 'start' ? '起始关键画面' : '结束关键画面'}
        />
      )}
      <div className={css.playbackControls}>
        <button
          disabled={index === 0}
          onClick={() => {
            setIndex(index - 1);
            setFrame('start');
          }}
        >
          上一镜
        </button>
        <button onClick={() => setPlaying(!playing)}>
          {playing ? '暂停连续预览' : '连续预览'}
        </button>
        <button disabled={index === entries.length - 1} onClick={next}>
          下一镜
        </button>
        <button onClick={() => onOpen(entry.shot.item.sequenceItemId)}>查看本镜</button>
      </div>
      <p className={css.hint}>
        空缺镜头不会被跳过。关键画面用于分镜预览，视频执行使用已确认的多图参考、动作与计划时长。
      </p>
      <div className={css.timeline}>
        {entries.map((e, i) => (
          <button
            key={e.shot.item.sequenceItemId}
            aria-pressed={i === index}
            onClick={() => {
              setIndex(i);
              setFrame('start');
            }}
          >
            第 {e.scene.directing.scene.sceneNumber ?? e.scene.directing.scene.order + 1} 场 ·{' '}
            {e.shot.item.productionCode}
            <small>{adoptedVideo(media, e.shot) ? '视频' : '静帧'}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
