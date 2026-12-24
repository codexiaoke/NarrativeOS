import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import type { VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import { productionPlanHasShot } from './production-episodes.js';

export type DirectorPlanRecord = ProductionReadOutput['plans'][number];
export type DirectorJob = ProductionReadOutput['jobs'][number];
export type DirectorShot = VideoPlanReadOutput['timeline'][number];
export type DirectorSegment = {
  key: string; title: string; shotRef: string; plans: DirectorPlanRecord[];
  latestPlan: DirectorPlanRecord | undefined; videoPlan: DirectorPlanRecord | undefined;
  video: DirectorJob | undefined; latestJob: DirectorJob | undefined;
};

// Completion time does not establish intent: a late old task must not replace a newer result.
export function latestPlayableVideo(plans: readonly DirectorPlanRecord[], jobs: readonly DirectorJob[]): DirectorJob | undefined {
  return jobs.filter(job => job.status === 'succeeded' && job.output && plans.some(plan => plan.planRef === job.planRef && plan.version === job.planVersion))
    .sort((a, b) => b.planVersion - a.planVersion || b.createdAt.localeCompare(a.createdAt) || b.jobRef.localeCompare(a.jobRef))[0];
}

type DirectorData = Pick<ProductionReadOutput, 'plans' | 'jobs' | 'shots'> & Partial<Pick<ProductionReadOutput, 'sequences'>>;

export function allDirectorSegments(shots: ProductionReadOutput['shots'], data: DirectorData): DirectorSegment[] {
  const plans = data.plans.filter(plan => shots.some(shot => productionPlanHasShot(plan, shot.shotRef)));
  const refs = [...new Set(plans.map(plan => plan.planRef))];
  const segments = refs.map(key => {
    const history = plans.filter(plan => plan.planRef === key), current = [...history].sort((a, b) => b.version - a.version)[0]!;
    const jobs = data.jobs.filter(job => history.some(plan => plan.planRef === job.planRef && plan.version === job.planVersion));
    const video = latestPlayableVideo(history, jobs);
    const latestJob = [...jobs].sort((a, b) => b.planVersion - a.planVersion || b.createdAt.localeCompare(a.createdAt) || b.jobRef.localeCompare(a.jobRef))[0];
    return { key, title: data.shots.find(shot => shot.shotRef === current.shotRef && shot.version === current.shotVersion)?.title ?? '已保存生成段',
      shotRef: current.shotRef, plans: history, latestPlan: current, video,
      videoPlan: history.find(plan => plan.version === video?.planVersion), latestJob };
  });
  // Historical timeline entries remain reachable through their result, not duplicated as current work.
  const unplanned = shots.filter(shot => !plans.some(plan => productionPlanHasShot(plan, shot.shotRef))).map(shot => ({
    key: `shot:${shot.shotRef}`, title: shot.title, shotRef: shot.shotRef, plans: [], latestPlan: undefined, videoPlan: undefined, video: undefined, latestJob: undefined,
  }));
  return [...segments, ...unplanned];
}

// A saved arrangement is an explicit membership/order, not an inference from shot titles.
export function latestDirectorSequence(shots: ProductionReadOutput['shots'], data: DirectorData) {
  const refs = new Set(shots.map(shot => shot.shotRef));
  const sequences = data.sequences ?? [];
  return sequences.filter(row => !sequences.some(other => other.sequenceRef === row.sequenceRef && other.version > row.version))
    .filter(row => row.entries.some(entry => entry.kind === 'shot' && refs.has(entry.shotRef)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.sequenceRef.localeCompare(a.sequenceRef))[0];
}

export function directorSegments(shots: ProductionReadOutput['shots'], data: DirectorData): DirectorSegment[] {
  const segments = allDirectorSegments(shots, data), sequence = latestDirectorSequence(shots, data);
  if (!sequence) return segments;
  const refs = new Set(shots.map(shot => shot.shotRef)), selected = new Map<string, DirectorSegment>();
  for (const entry of sequence.entries) {
    if (entry.kind !== 'shot' || !refs.has(entry.shotRef)) continue;
    const job = entry.jobRef ? data.jobs.find(row => row.jobRef === entry.jobRef) : undefined;
    const segment = entry.jobRef
      ? segments.find(row => row.key === job?.planRef)
      : segments.filter(row => row.plans.some(plan => productionPlanHasShot(plan, entry.shotRef)))
        .sort((a, b) => (b.latestPlan?.createdAt ?? '').localeCompare(a.latestPlan?.createdAt ?? '') || b.key.localeCompare(a.key))[0]
        ?? segments.find(row => row.key === `shot:${entry.shotRef}`);
    if (segment) selected.set(segment.key, segment);
  }
  return [...selected.values()];
}

export function newestDirectorSegment(segments: readonly DirectorSegment[]): DirectorSegment | undefined {
  const requestedAt = (row: DirectorSegment) => [row.latestPlan?.createdAt ?? '', row.latestJob?.createdAt ?? ''].sort().at(-1)!;
  return [...segments].sort((a, b) => requestedAt(b).localeCompare(requestedAt(a)) || b.key.localeCompare(a.key))[0];
}

export function subjectPictureAliases(text: string): Map<number, number> {
  const definitions = text.split(/subject_definitions\s*:\s*/i)[1]?.split(/\n\s*(?:summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)\s*:/i)[0];
  const aliases = new Map<number, Set<number>>();
  if (!definitions) return new Map();
  for (const line of definitions.split('\n')) {
    const subject = /^\s*<Subject (\d+)>\s+(?:is\b|是)/i.exec(line);
    if (!subject) continue;
    const pictures = [...line.matchAll(/<Picture (\d+)>/g)];
    const numbers = aliases.get(Number(subject[1])) ?? new Set<number>();
    if (pictures.length !== 1) numbers.add(-1);
    else numbers.add(Number(pictures[0]![1]));
    aliases.set(Number(subject[1]), numbers);
  }
  return new Map([...aliases].filter(([, values]) => values.size === 1 && !values.has(-1)).map(([subject, values]) => [subject, [...values][0]!]));
}

export function directorPromptExcerpt(data: VideoPlanReadOutput, index: number): { text: string; label: string } {
  const shot = data.timeline[index];
  const binding = data.plan.shotPrompts?.find(row => row.shotRef === shot?.shotRef && row.shotVersion === shot.shotVersion);
  const prompt = binding && data.prompts.find(row => row.promptRef === binding.promptRef && row.version === binding.promptVersion);
  if (prompt) return { text: prompt.positive, label: '本镜提示词' };
  const text = data.promptBindings[0]?.text ?? data.prompts[0]?.positive ?? '';
  const detail = text.split(/detailed_description\s*:/i)[1]?.split(/overall_soundscape\s*:/i)[0];
  const parts = detail ? [...detail.matchAll(/\[Shot (\d+)\]([\s\S]*?)(?=\[Shot \d+\]|$)/g)] : [];
  if (parts.length === data.timeline.length && parts.every((row, i) => Number(row[1]) === i + 1)) return { text: parts[index]?.[2]?.trim() ?? '', label: '本镜提示词' };
  return { text, label: '共享提示词' };
}

export const videoUrl = (scopeRef: string, jobRef: string) => `/api/production/video/${encodeURIComponent(jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`;
export const secondsText = (seconds: number) => Number(seconds.toFixed(2)).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const shotRangeText = (shot: DirectorShot) => `${secondsText(shot.startSeconds)}—${secondsText(shot.startSeconds + shot.durationSeconds)} 秒`;
