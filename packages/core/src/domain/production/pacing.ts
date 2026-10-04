import type { VideoPacing, VideoPacingSummary } from '@narrativeos/contracts/production';
import type { SceneBlock } from '@narrativeos/contracts/script';

// Numerical roundoff only; there are no creative duration thresholds here.
const epsilon = 0.000001;
type Range = { startSeconds: number; durationSeconds: number };
function union(ranges: Range[]): Range[] {
  const merged: Range[] = [];
  for (const row of ranges.slice().sort((a, b) => a.startSeconds - b.startSeconds)) {
    const last = merged.at(-1), end = row.startSeconds + row.durationSeconds;
    if (last && row.startSeconds <= last.startSeconds + last.durationSeconds + epsilon)
      last.durationSeconds = Math.max(last.startSeconds + last.durationSeconds, end) - last.startSeconds;
    else merged.push({ ...row });
  }
  return merged;
}
const length = (ranges: Range[]) => union(ranges).reduce((sum, row) => sum + row.durationSeconds, 0);

// Validate record integrity when optional annotations are saved. Completeness,
// repetition and creative pacing are deliberately outside this function.
export function validateVideoPacing(pacing: VideoPacing, seconds: number | undefined, blocks: SceneBlock[]): string[] {
  const source = new Map(blocks.map(block => [block.blockRef, block]));
  const errors: string[] = [];
  for (const beat of pacing.beats) {
    if (!Number.isFinite(beat.startSeconds) || !Number.isFinite(beat.durationSeconds) || beat.startSeconds < 0 || beat.durationSeconds <= 0 ||
      (seconds !== undefined && beat.startSeconds + beat.durationSeconds > seconds + epsilon)) errors.push('秒点记录超出本次片段时长。');
    if (beat.kind !== 'pause' && source.get(beat.blockRef)?.kind !== beat.kind) errors.push('秒点记录须引用本方案镜头所关联的同类剧本段落。');
    if (beat.kind === 'pause' && !beat.reason.trim()) errors.push('停顿说明不能为空。');
    if (beat.kind === 'action' && !beat.description.trim()) errors.push('动作说明不能为空。');
  }
  return errors;
}

export function describeVideoPacing(input: { planRef: string; planVersion: number; generationSeconds?: number | undefined;
  pacing: VideoPacing }): VideoPacingSummary {
  const { pacing, generationSeconds: seconds } = input;
  const result: VideoPacingSummary = { planRef: input.planRef, planVersion: input.planVersion,
    ...(seconds !== undefined ? { generationSeconds: seconds } : {}),
    annotatedSeconds: length(pacing.beats), dialogueSeconds: length(pacing.beats.filter(beat => beat.kind === 'dialogue')),
    actionSeconds: length(pacing.beats.filter(beat => beat.kind === 'action')),
    pauseSeconds: length(pacing.beats.filter(beat => beat.kind === 'pause')), unannotatedRanges: [] };
  if (seconds !== undefined) {
    let end = 0;
    for (const row of union(pacing.beats)) {
      if (row.startSeconds > end + epsilon) result.unannotatedRanges.push({ startSeconds: end, durationSeconds: row.startSeconds - end });
      end = Math.max(end, row.startSeconds + row.durationSeconds);
    }
    if (seconds > end + epsilon) result.unannotatedRanges.push({ startSeconds: end, durationSeconds: seconds - end });
  }
  return result;
}
