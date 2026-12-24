import { useEffect, useRef, useState } from 'react';
import { directorShotAt, type DirectorClip } from './director-playlist';

type Playback = { key: string; position: number; ready: boolean; playing: boolean; error: string };
export function useDirectorPlayback(clips: DirectorClip[], active: DirectorClip | undefined, selected: number,
  onSelect: (clip: DirectorClip, shotIndex: number) => void, onDuration: (jobRef: string, duration: number) => void) {
  const ref = useRef<HTMLVideoElement>(null), intent = useRef<{ key: string; time: number; play: boolean } | undefined>(undefined), attempt = useRef(0);
  const [state, setState] = useState<Playback>({ key: '', position: 0, ready: false, playing: false, error: '' });
  const [range, setRange] = useState<'all' | 'segment' | 'shot'>('all'), [muted, setMuted] = useState(false);
  const key = active?.mediaKey ?? '';
  const current: Playback = state.key === key ? state : { key, position: 0, ready: false, playing: false, error: '' };
  const update = (patch: Partial<Playback>) => setState(row => ({ ...(row.key === key ? row : current), ...patch, key }));
  function play(player: HTMLVideoElement) {
    const id = ++attempt.current;
    void player.play().catch(error => {
      if (attempt.current === id && player === ref.current && error?.name !== 'AbortError') update({ playing: false, error: '播放未能开始，请点击播放重试。' });
    });
  }
  function pause() {
    attempt.current++; intent.current = undefined; ref.current?.pause(); update({ playing: false });
  }
  function applyIntent(player: HTMLVideoElement) {
    const pending = intent.current;
    if (player !== ref.current || pending?.key !== key || player.readyState < 1) return;
    intent.current = undefined;
    player.currentTime = Math.max(0, Math.min(pending.time, player.duration));
    update({ position: player.currentTime, ready: true, playing: pending.play, error: '' });
    if (pending.play) play(player);
  }
  function navigate(clip: DirectorClip, time: number, autoplay = false, shotIndex = directorShotAt(clip, time)) {
    attempt.current++; ref.current?.pause();
    const local = Math.max(0, Math.min(time, clip.duration)), same = clip.mediaKey === key;
    intent.current = clip.segment.video ? { key: clip.mediaKey, time: local, play: autoplay } : undefined;
    setState({ key: clip.mediaKey, position: local, ready: same && current.ready, playing: !!clip.segment.video && autoplay,
      error: clip.segment.video ? '' : autoplay ? '本段尚无可播放视频，连看已停在这里。' : '' });
    onSelect(clip, shotIndex);
    if (same && ref.current) applyIntent(ref.current);
  }
  function toggle() {
    if (!active?.segment.video) return;
    if (current.playing) { pause(); return; }
    const player = ref.current, shot = active.shots[selected];
    let position = player?.currentTime ?? current.position;
    if (range === 'shot' && shot && (position < shot.startSeconds || position >= shot.startSeconds + shot.durationSeconds - .02)) position = shot.startSeconds;
    else if (position >= active.duration - .02) {
      if (range === 'all' && clips[0]) { navigate(clips[0], 0, true); return; }
      position = 0;
    }
    navigate(active, position, true, range === 'shot' ? selected : directorShotAt(active, position));
  }
  function ended(player: HTMLVideoElement) {
    if (player !== ref.current || !active) return;
    if (range === 'all') {
      const next = clips[clips.findIndex(clip => clip.segment.key === active.segment.key) + 1];
      if (next) { navigate(next, 0, true); return; }
    }
    update({ position: player.duration, playing: false });
  }
  function positionChanged(player: HTMLVideoElement) {
    if (player !== ref.current || !active) return;
    update({ position: player.currentTime });
    if (!player.paused && range !== 'shot') {
      const index = directorShotAt(active, player.currentTime);
      if (index !== selected) onSelect(active, index);
    }
  }
  useEffect(() => {
    if (!current.playing) return;
    let frame: number;
    function tick() {
      const player = ref.current;
      if (player && !player.paused) {
        const shot = active?.shots[selected];
        if (range === 'shot' && shot && player.currentTime >= Math.min(player.duration, shot.startSeconds + shot.durationSeconds) - .01) {
          const end = Math.max(shot.startSeconds, Math.min(player.duration, shot.startSeconds + shot.durationSeconds) - .01);
          pause(); player.currentTime = end; update({ position: end }); return;
        }
        update({ position: player.currentTime });
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [current.playing, key, range, selected, active?.shots[selected]?.durationSeconds]);
  return { ref, ...current, muted, setMuted, range, navigate, pause, toggle,
    fromStart: () => { setRange('all'); if (clips[0]) navigate(clips[0], 0, true); },
    changeRange: (value: typeof range) => { pause(); setRange(value); if (value === 'shot' && active?.shots[selected]) navigate(active, active.shots[selected]!.startSeconds, false, selected); },
    loaded: (player: HTMLVideoElement) => {
      if (player !== ref.current || !active?.segment.video || !Number.isFinite(player.duration) || player.duration <= 0) return;
      onDuration(active.segment.video.jobRef, player.duration);
      if (intent.current?.key === key) applyIntent(player);
      else {
        // Returning from another workspace still opens the shot shown in the inspector.
        intent.current = undefined; player.currentTime = Math.min(active.shots[selected]?.startSeconds ?? 0, player.duration);
        update({ position: player.currentTime, ready: true, playing: false, error: '' });
      }
    },
    positionChanged, ended,
    played: (player: HTMLVideoElement) => { if (player === ref.current) update({ playing: true }); },
    paused: (player: HTMLVideoElement) => { if (player === ref.current && intent.current?.play !== true) update({ playing: false }); },
    failed: (player: HTMLVideoElement) => { if (player === ref.current) { attempt.current++; intent.current = undefined; update({ ready: false, playing: false, error: '本段视频暂不可读取，连看已停止。可重试读取，或点击其他分镜检查。' }); } },
  };
}
