import type { VideoPacingCheck } from '@narrativeos/contracts/production';

const rangeText = (row: { startSeconds: number; durationSeconds: number }) =>
  `${row.startSeconds.toFixed(2)}–${(row.startSeconds + row.durationSeconds).toFixed(2)}秒`;
export function PlanPacing({ check }: { check: VideoPacingCheck | undefined }) {
  if (!check) return <p className="text-xs text-amber-300">尚未读取片段时序，请刷新后与创作客户端补齐。</p>;
  return <details className="rounded-md border bg-background p-2 text-xs" open={check.status !== 'timed'}>
    <summary className="cursor-pointer font-medium">{check.status === 'timed' ? '片段时序已安排' : '片段时序待补齐'}
      {check.generationSeconds !== undefined ? ` · ${check.coveredSeconds.toFixed(2)}/${check.generationSeconds.toFixed(2)}秒已安排` : ''}</summary>
    <div className="mt-2 space-y-2">
      <p>对白 {check.dialogueSeconds.toFixed(2)}秒 · 动作 {check.actionSeconds.toFixed(2)}秒 · 有用途的停顿 {check.pauseSeconds.toFixed(2)}秒。重叠部分只计一次覆盖。</p>
      {check.issues.map((issue, index) => <p key={index} className="text-amber-300">{issue.description}</p>)}
      {check.unallocatedRanges.length > 0 && <p>未安排时间：{check.unallocatedRanges.map(rangeText).join('、')}。不超过0.5秒的转场余量允许保留。</p>}
      {check.attentionRanges.map((row, index) => <p key={index}>请实看复核较长{row.kind === 'action' ? '动作' : '停顿'} {rangeText(row)}：{row.description}</p>)}
      <p className="text-muted-foreground">这是计划时序检查。动作是否拖长、对白是否自然、模型是否执行切点，仍需试读预演和生成后实看。</p>
    </div>
  </details>;
}
