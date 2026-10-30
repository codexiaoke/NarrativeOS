import { useCallback, useState, type ReactNode } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { ContentFilter } from '@/components/ui/content-filter';
import { directorPromptExcerpt, videoUrl, secondsText, shotRangeText, type DirectorSegment, type DirectorShot } from './director-model';
import { DirectorPlayer, VideoThumbnail } from './director-player';
import { BoundPrompt, ReferenceHover, useDirectorImages } from './director-references';
import { useDirectorPlan } from './use-director-plan';
import { directorPlaylist, directorPlanKey, type DirectorClip } from './director-playlist';
import { useDirectorPlaylist } from './use-director-playlist';
import { videoStatusNames } from './production-browser';

export function DirectorWorkspace({ scopeRef, data, segments, segment, sequenceTitle, onSelect, mode, locked, onViewPlan, onOpenVideo, planContent, jobControls, feedbackForm, onRecord }: {
  scopeRef: string; data: ProductionReadOutput; segments: DirectorSegment[]; segment: DirectorSegment | undefined;
  sequenceTitle: string | undefined;
  onSelect(segment: DirectorSegment): void; mode: 'director' | 'videos' | 'plan'; locked: boolean;
  onViewPlan(): void; onOpenVideo(segment: DirectorSegment): void; planContent: ReactNode; jobControls: ReactNode; feedbackForm: ReactNode;
  onRecord(segment: DirectorSegment, shot: DirectorShot | undefined, at: number): void;
}) {
  const plan = mode === 'plan' ? segment?.latestPlan : segment?.videoPlan ?? segment?.latestPlan;
  const single = useDirectorPlan(scopeRef, mode === 'plan' ? plan : undefined);
  const playlist = useDirectorPlaylist(scopeRef, segments, mode === 'director');
  const [durations, setDurations] = useState<Record<string, number>>({});
  const onDuration = useCallback((jobRef: string, duration: number) => {
    if (Number.isFinite(duration) && duration > 0) setDurations(values => values[jobRef] === duration ? values : { ...values, [jobRef]: duration });
  }, []);
  const clips = directorPlaylist(segments, playlist.plans, durations), active = clips.find(clip => clip.segment.key === segment?.key);
  const details = mode === 'plan' ? single.data : active?.details;
  const error = mode === 'plan' ? single.error : playlist.errors[directorPlanKey(plan)], reload = mode === 'plan' ? single.reload : playlist.reload;
  const references = useDirectorImages(scopeRef, plan, details);
  const [selection, setSelection] = useState({ key: '', index: 0 }), [tab, setTab] = useState('prompt'), [query, setQuery] = useState('');
  const selected = selection.key === active?.mediaKey ? selection.index : 0;
  function locate(clip: DirectorClip, index: number) { setSelection({ key: clip.mediaKey, index }); if (clip.segment.key !== segment?.key) onSelect(clip.segment); }
  const timeline = active?.shots ?? [], shot = timeline[selected], excerpt = details ? directorPromptExcerpt(details, selected) : undefined;
  const job = segment?.video, latestJob = segment?.latestJob;
  const newResultPending = !!latestJob && latestJob.jobRef !== job?.jobRef;
  const newTaskMessage = latestJob && newResultPending ? `新任务${latestJob.localClosure ? '已结束本地跟踪，云端取消未确认' : videoStatusNames[latestJob.status]}${['failed', 'cancelled'].includes(latestJob.status) ? job ? '，已有视频仍可回看。' : '，可在任务详情中检查。' : latestJob.status === 'succeeded' ? '，尚无可播放原片，请查看输出文件。' : job ? '，完成后自动更新这里。' : '，任务状态会自动更新。'}` : undefined;
  const visibleSegments = segments.filter(row => row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const feedbacks = data.videoFeedbacks?.filter(row => row.jobRef === job?.jobRef) ?? [];
  if (!segments.length) return <div className="workspace-empty"><Icon name="production" /><h2>本集还没有制作镜头</h2><p>与 AI 客户端保存本集分镜后，在这里查看方案与视频。</p></div>;
  if (mode === 'videos') return <section className="director-gallery" aria-label="本集最新视频">{segments.map(row => <button type="button" key={row.key} disabled={locked} onClick={() => onOpenVideo(row)}>
    {row.video ? <VideoThumbnail scopeRef={scopeRef} job={row.video} /> : <span className="director-gallery-empty"><Icon name="production" /><span>{row.latestJob ? videoStatusNames[row.latestJob.status] : '尚未生成'}</span></span>}
    <strong>{row.title}</strong><span>{row.video ? '最新可播放视频' : row.latestPlan ? '已有生成方案' : '待安排生成方案'}{row.video && row.latestJob?.jobRef !== row.video.jobRef && row.latestJob ? ` · 新任务${videoStatusNames[row.latestJob.status]}` : ''}</span>
  </button>)}</section>;
  return <div className={`director-workspace ${mode === 'plan' ? 'director-plan-workspace' : ''}`}>
    {mode === 'plan' && <aside className="director-media-pool" aria-label="当前片段与最新视频"><header className="director-panel-heading"><strong>当前片段</strong><span>{segments.length} 段</span></header>
      {sequenceTitle && <p className="director-arrangement-note" title={sequenceTitle}>按最新剪辑安排</p>}
      {(segments.length > 8 || query) && <label className="director-segment-search"><Icon name="search" /><input aria-label="搜索生成段" placeholder="搜索生成段" value={query} onChange={event => setQuery(event.target.value)} /></label>}
      <div className="director-segment-list">{visibleSegments.map(row => <button type="button" key={row.key} disabled={locked} aria-pressed={row.key === segment?.key} onClick={() => onSelect(row)}>
        <span><strong>{String(segments.indexOf(row) + 1).padStart(2, '0')} · {row.title}</strong><small>{row.latestJob && row.latestJob.jobRef !== row.video?.jobRef ? videoStatusNames[row.latestJob.status] : row.video ? '已生成' : row.latestPlan ? '待生成' : '待安排'}</small></span>
      </button>)}{!visibleSegments.length && <p className="director-muted">没有匹配的生成段</p>}</div>
    </aside>}
    {mode === 'plan' ? <section className="director-execution" aria-label="最新生成方案"><header className="director-panel-heading"><strong>{segment?.title}</strong><span>最新方案</span></header>{planContent}</section> : <>
      <div className="director-result-status" role="status"><div><strong>{job ? '当前显示最新可播放视频' : '视频尚未完成'}</strong><p>{newTaskMessage ?? (segment?.latestPlan && plan && segment.latestPlan.version > plan.version ? '已有新的生成方案；当前提示词与输入图对应正在播放的视频。' : '分镜、提示词与输入图随当前视频一起展示。')}</p></div><Button size="sm" variant="outline" disabled={locked} onClick={onViewPlan}>查看最新方案</Button></div>
      <div hidden aria-hidden="true">{clips.map(clip => clip.segment.video && <video key={clip.mediaKey} src={videoUrl(scopeRef, clip.segment.video.jobRef)} preload="metadata" muted onLoadedMetadata={event => onDuration(clip.segment.video!.jobRef, event.currentTarget.duration)} />)}</div>
      <div className="director-center"><DirectorPlayer scopeRef={scopeRef} clips={clips} active={active} selected={selected} onSelect={locate} onDuration={onDuration} feedbacks={feedbacks} recordDisabled={locked} onRecord={onRecord} sequenceTitle={sequenceTitle}>{feedbackForm}</DirectorPlayer></div>
      <aside className="director-inspector" aria-label="分镜与视频提示词"><header className="director-panel-heading"><strong>{job ? '当前视频的生成输入' : '已保存的生成方案'}</strong><span>{shot ? `第 ${segments.findIndex(row => row.key === segment?.key) + 1} 段 · 分镜 ${selected + 1}` : ''}</span></header>
        <ContentFilter label="分镜信息" value={tab} onChange={setTab} options={[{ value: 'prompt', label: '提示词' }, { value: 'shot', label: '分镜' }, { value: 'images', label: '输入图' }]} />
        <div key={active?.mediaKey} className="director-inspector-body">
          {error && <div role="alert" className="director-error">{error}<Button variant="outline" size="xs" onClick={reload}>重新读取</Button></div>}
          {plan && !details && !error && <p role="status">正在核对本段输入…</p>}
          {!plan && <p>与 AI 客户端确定本段画面、提示词与工作流后，这里会显示完整生成方案。</p>}
          {details && tab === 'prompt' && <>{!!references.images.length && <div className="director-bound-inputs"><p className="director-muted">本段输入图 · 悬停查看</p><div className="director-reference-strip">{references.images.map(image => <ReferenceHover key={image.slotId} image={image} thumbnail compact />)}</div></div>}
            <div className="director-inspector-label"><strong>{excerpt?.label}</strong>{shot && <small>{shotRangeText(shot)}</small>}</div>
            <BoundPrompt text={excerpt?.text || '尚无提示词'} definitions={details.promptBindings[0]?.text ?? details.prompts[0]?.positive ?? ''} images={references.images} />
            <details className="director-full-prompt"><summary>完整视频提示词</summary>{details.promptBindings.map((binding, i) => <div key={i}><small>{binding.role}</small><BoundPrompt text={binding.text} images={references.images} /></div>)}</details>
          </>}
          {details && tab === 'shot' && <>{shot?.shot ? <><h3>{shot.shot.title}</h3><small>{shotRangeText(shot)} · 计划区间</small><h4>动作与调度</h4><p>{shot.shot.action}</p><h4>摄影与运镜</h4><p>{shot.shot.camera}</p></> : <p>该分镜的历史说明暂不可用。</p>}
            <h4>本段安排</h4><p>{timeline.length} 个分镜，共 {secondsText(details.duration.requestSeconds ?? 0)} 秒。{details.plan.shotPrompts?.length ? '重新生成按工作流声明的分镜范围执行。' : '此工作流以整段生成；本镜修改会作为本段返修依据。'}</p>
          </>}
          {details && tab === 'images' && <><p className="director-muted">悬停查看完整输入图，点击可固定预览。</p><div className="director-input-grid">{references.images.map(image => <ReferenceHover key={image.slotId} image={image} thumbnail />)}</div>{!references.images.length && <p>本方案未绑定图片输入。</p>}</>}
          {references.error && <p role="alert" className="director-error">{references.error}<Button size="xs" variant="ghost" onClick={references.reload}>重试素材名称</Button></p>}
          {!!details?.unknowns.length && <details className="director-full-prompt"><summary>待核对事项 · {details.unknowns.length}</summary>{details.unknowns.map(note => <p key={note}>{note}</p>)}</details>}
        </div>
        {jobControls}
      </aside>
    </>}
  </div>;
}
