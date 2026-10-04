import type { VideoPacing, VideoPacingCheck } from '@narrativeos/contracts/production';
import type { SceneBlock } from '@narrativeos/contracts/script';

// Transition tolerance is not a shot length or a quality/genre rule. Longer
// intended pauses belong in the evidence with their purpose, not in blank time.
const transitionTolerance = 0.5;
const epsilon = 0.000001;
export const pacingRuleVersion = 'timing-coverage/1';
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

export function checkVideoPacing(input: { planRef: string; planVersion: number; generationSeconds?: number | undefined;
  pacing?: VideoPacing | undefined; blocks: SceneBlock[] }): VideoPacingCheck {
  const { pacing, generationSeconds: seconds } = input;
  const result: VideoPacingCheck = { planRef: input.planRef, planVersion: input.planVersion, ruleVersion: pacingRuleVersion,
    status: pacing ? 'incomplete' : 'missing', ...(seconds !== undefined ? { generationSeconds: seconds } : {}),
    coveredSeconds: 0, dialogueSeconds: 0, actionSeconds: 0, pauseSeconds: 0,
    unallocatedRanges: [], issues: [], attentionRanges: [] };
  if (!pacing) result.issues.push({ kind: 'missing_timing', description: '尚未安排对白、动作与有用途的停顿，请先补齐片段时序。' });
  if (seconds === undefined) result.issues.push({ kind: 'duration_unavailable', description: '工作流片长不可核对，请先复核原始 API 图和时长。' });
  const blocks = new Map(input.blocks.map(block => [block.blockRef, block]));
  const dialogueRefs = new Set<string>();
  const valid: NonNullable<VideoPacing['beats']> = [];
  for (const beat of pacing?.beats ?? []) {
    const block = beat.kind === 'pause' ? undefined : blocks.get(beat.blockRef);
    let error: string | undefined;
    if (!Number.isFinite(beat.startSeconds) || !Number.isFinite(beat.durationSeconds) || beat.startSeconds < 0 || beat.durationSeconds <= 0 ||
      (seconds !== undefined && beat.startSeconds + beat.durationSeconds > seconds + epsilon)) error = '节拍超出本次片段时长。';
    else if (beat.kind !== 'pause' && (!block || block.kind !== beat.kind)) error = '节拍须引用本方案镜头所关联的同类剧本段落。';
    else if (beat.kind === 'dialogue' && dialogueRefs.has(beat.blockRef)) error = '同一句对白在本次片段只能安排一次；跨切点仍使用一条连续记录。';
    else if (beat.kind === 'pause' && !beat.reason.trim()) error = '请说明这次停顿的剧情用途。';
    else if (beat.kind === 'action' && !beat.description.trim()) error = '请说明动作的起点与完成结果。';
    if (error) { result.issues.push({ kind: 'invalid_timing', description: error,
      ...(beat.kind !== 'pause' ? { blockRef: beat.blockRef } : {}) }); continue; }
    valid.push(beat);
    if (beat.kind === 'dialogue') dialogueRefs.add(beat.blockRef);
    // These are review prompts only: a long action or a purposeful pause can
    // be correct. No model is called and no creative quality is inferred.
    if (beat.kind !== 'dialogue' && (beat.kind === 'action' ? beat.durationSeconds > 4 : beat.durationSeconds > 1.5))
      result.attentionRanges.push({ kind: beat.kind, startSeconds: beat.startSeconds,
        durationSeconds: beat.durationSeconds, description: beat.kind === 'action' ? beat.description : beat.reason });
  }
  if (pacing) for (const block of blocks.values()) if (block.kind === 'dialogue' && !dialogueRefs.has(block.blockRef))
    result.issues.push({ kind: 'dialogue_untimed', blockRef: block.blockRef, description: `对白尚未安排时间：${block.text}` });
  result.coveredSeconds = length(valid);
  result.dialogueSeconds = length(valid.filter(beat => beat.kind === 'dialogue'));
  result.actionSeconds = length(valid.filter(beat => beat.kind === 'action'));
  result.pauseSeconds = length(valid.filter(beat => beat.kind === 'pause'));
  if (seconds !== undefined) {
    let end = 0;
    for (const row of union(valid)) {
      if (row.startSeconds > end + epsilon) result.unallocatedRanges.push({ startSeconds: end, durationSeconds: row.startSeconds - end });
      end = row.startSeconds + row.durationSeconds;
    }
    if (seconds > end + epsilon) result.unallocatedRanges.push({ startSeconds: end, durationSeconds: seconds - end });
    if (pacing && result.unallocatedRanges.some(row => row.durationSeconds > transitionTolerance + epsilon))
      result.issues.push({ kind: 'unallocated_time', description: '存在超过0.5秒的未安排空档；缩短片长、安排真实动作，或说明有用途的停顿。' });
  }
  if (pacing && !result.issues.length) result.status = 'timed';
  return result;
}
