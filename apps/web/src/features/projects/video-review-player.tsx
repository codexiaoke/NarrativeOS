import { useRef, useState, type RefObject } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { feedbackDimensions } from './video-feedback-labels';
type Feedback = NonNullable<ProductionReadOutput['videoFeedbacks']>[number];
export function VideoReviewPlayer({ scopeRef, jobRef, feedbacks, videoRef, muted = false, label = '视频候选', onRecord, recordDisabled = false }: {
  scopeRef: string; jobRef: string; feedbacks: readonly Feedback[]; videoRef?: RefObject<HTMLVideoElement | null>;
  muted?: boolean; label?: string; onRecord?(atSeconds: number): void; recordDisabled?: boolean;
}) {
  const internalRef = useRef<HTMLVideoElement>(null), playerRef = videoRef ?? internalRef, pendingTime = useRef<number | undefined>(undefined);
  const [ready, setReady] = useState(false), [error, setError] = useState(''), [position, setPosition] = useState<number>(), [duration, setDuration] = useState<number>();
  function seek(atSeconds: number) {
    const player = playerRef.current; if (!player) return;
    setError(''); player.pause();
    if (!Number.isFinite(atSeconds) || atSeconds < 0) { setError('问题时间无法定位，请核对记录。'); return; }
    if (player.readyState < 1) { pendingTime.current = atSeconds; player.load(); return; }
    pendingTime.current = undefined;
    if (Number.isFinite(player.duration) && atSeconds > player.duration) { setError('问题时间超过这段视频的实际长度，请核对是否记录了整片时间。'); return; }
    player.currentTime = atSeconds; setPosition(atSeconds); player.focus();
  }
  return <div className="space-y-2"><video aria-label={label} ref={playerRef} controls muted={muted} preload="metadata" className="max-h-[75dvh] w-full rounded-md bg-black"
    src={`/api/production/video/${encodeURIComponent(jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`}
    onLoadedMetadata={() => { setReady(true); if (playerRef.current && Number.isFinite(playerRef.current.duration)) setDuration(playerRef.current.duration); if (pendingTime.current !== undefined) seek(pendingTime.current); }}
    onError={() => { setReady(false); setError('视频暂不可读取，请重新核对该候选的保存状态。'); }} />
    {duration !== undefined && <p className="text-xs text-muted-foreground">实片长度{duration.toFixed(3)}秒</p>}
    {onRecord && <Button size="sm" variant="outline" disabled={!ready || recordDisabled} onClick={() => { const player = playerRef.current; if (player && Number.isFinite(player.currentTime)) { player.pause(); onRecord(Number(player.currentTime.toFixed(3))); } }}>记录当前时间的问题</Button>}
    {position !== undefined && <p role="status" className="text-xs text-muted-foreground">已定位到{position.toFixed(3)}秒</p>}{error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {feedbacks.map(feedback => <div key={feedback.feedbackRef} className="rounded-md bg-muted/50 p-2 text-xs"><p>{feedbackDimensions[feedback.dimension]} · {feedback.source.kind === 'user' ? '用户反馈' : 'AI观察'}：{feedback.description}</p>{feedback.atSeconds !== undefined && <Button size="sm" variant="outline" aria-label={`定位问题：${feedback.description}`} onClick={() => seek(feedback.atSeconds!)}>定位到{feedback.atSeconds}秒</Button>}</div>)}
  </div>;
}
