import type { VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import type { DirectorPlanRecord, DirectorSegment, DirectorShot } from './director-model.js';

export const directorPlanKey = (plan: DirectorPlanRecord | undefined) => plan ? `${plan.planRef}:${plan.version}` : '';
export type DirectorClip = {
  segment: DirectorSegment; mediaKey: string; details: VideoPlanReadOutput | undefined;
  start: number; duration: number; measured: boolean; shots: DirectorShot[];
};

export function directorPlaylist(segments: readonly DirectorSegment[], plans: Readonly<Record<string, VideoPlanReadOutput>>, durations: Readonly<Record<string, number>>): DirectorClip[] {
  let cursor = 0;
  return segments.map(segment => {
    const plan = segment.videoPlan ?? segment.latestPlan, saved = plans[directorPlanKey(plan)];
    const details = saved?.plan.planRef === plan?.planRef && saved?.plan.version === plan?.version ? saved : undefined;
    const measured = segment.video ? durations[segment.video.jobRef] : undefined;
    const actual = measured !== undefined && Number.isFinite(measured) && measured > 0 ? measured : undefined;
    const planned = Math.max(details?.duration.requestSeconds ?? 0, ...((details?.timeline ?? []).map(shot => shot.startSeconds + shot.durationSeconds)));
    const duration = actual ?? planned, start = cursor; cursor += duration;
    return { segment, mediaKey: `${segment.key}:${segment.video?.jobRef ?? directorPlanKey(plan)}`, details, start, duration, measured: actual !== undefined,
      shots: (details?.timeline ?? []).map(shot => ({ ...shot, durationSeconds: Math.max(0, Math.min(shot.durationSeconds, duration - shot.startSeconds)) })) };
  });
}

export function directorShotAt(clip: DirectorClip, seconds: number): number {
  const index = clip.shots.findIndex(shot => seconds >= shot.startSeconds && seconds < shot.startSeconds + shot.durationSeconds);
  if (index >= 0) return index;
  return Math.max(0, clip.shots.findLastIndex(shot => shot.durationSeconds > 0 && shot.startSeconds <= seconds));
}

export function directorPositionAt(clips: readonly DirectorClip[], seconds: number): { clip: DirectorClip; time: number; shotIndex: number } | undefined {
  const time = Math.max(0, seconds);
  const clip = clips.find(row => time < row.start + row.duration || row.duration === 0 && time === row.start) ?? clips.at(-1);
  if (!clip) return;
  const local = Math.max(0, Math.min(time - clip.start, clip.duration));
  return { clip, time: local, shotIndex: directorShotAt(clip, local) };
}

export const directorClock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${(value % 60).toFixed(2).padStart(5, '0')}`;
