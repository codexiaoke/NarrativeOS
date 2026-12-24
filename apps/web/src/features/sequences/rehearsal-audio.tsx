import { useEffect, useRef } from 'react';
import type { SequenceRecord } from '@narrativeos/contracts/production';
type Clip = NonNullable<SequenceRecord['rehearsal']>['audioClips'][number];
export function RehearsalAudio({ clip, scopeRef, position, playing, onError, onNode, onWaiting }: {
  clip: Clip; scopeRef: string; position: number; playing: boolean; onError(message: string): void;
  onNode(node: HTMLAudioElement | null): void; onWaiting(value: boolean): void;
}) {
  const audio = useRef<HTMLAudioElement>(null), error = useRef(onError); error.current = onError;
  const active = position >= clip.atSeconds && position < clip.atSeconds + clip.durationSeconds;
  useEffect(() => {
    const node = audio.current; if (!node || node.readyState < 1) return;
    node.volume = clip.gain;
    if (!active) { node.pause(); return; }
    const desired = clip.sourceInSeconds + position - clip.atSeconds;
    if (Math.abs(node.currentTime - desired) > 0.2) node.currentTime = desired;
    if (playing && node.paused) void node.play().catch(reason => { if (!(reason instanceof DOMException && reason.name === 'AbortError')) error.current('浏览器未能播放预演音频，请重新点击播放。'); });
    else if (!playing && !node.paused) node.pause();
  }, [active, playing, position, clip.gain, clip.sourceInSeconds, clip.atSeconds]);
  return <audio ref={node => { audio.current = node; onNode(node); }} preload="auto" className="hidden" aria-label="同步预演音频"
    src={`/api/production/reference/${encodeURIComponent(clip.assetRef)}?scopeRef=${encodeURIComponent(scopeRef)}`}
    onWaiting={() => onWaiting(true)} onCanPlay={() => onWaiting(false)}
    onLoadedMetadata={event => {
      if (clip.sourceInSeconds + clip.durationSeconds > event.currentTarget.duration + 0.05) onError('试读音频长度不足，请调整素材入点或使用时长。');
      else event.currentTarget.currentTime = clip.sourceInSeconds + Math.max(0, position - clip.atSeconds);
    }} onError={() => onError('预演音频暂时无法读取。')} />;
}
