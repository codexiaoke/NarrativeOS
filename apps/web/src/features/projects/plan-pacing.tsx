import type { VideoPacingSummary } from '@narrativeos/contracts/production';

const rangeText = (row: { startSeconds: number; durationSeconds: number }) =>
  `${row.startSeconds.toFixed(2)}–${(row.startSeconds + row.durationSeconds).toFixed(2)}秒`;
export function PlanPacing({ summary }: { summary: VideoPacingSummary | undefined }) {
  if (!summary) return <p className="text-xs text-muted-foreground">未记录内容秒点；节奏由创作 Agent 根据剧情判断。</p>;
  return <details className="rounded-md border bg-background p-2 text-xs">
    <summary className="cursor-pointer font-medium">内容秒点参考
      {summary.generationSeconds !== undefined ? ` · 片长 ${summary.generationSeconds.toFixed(2)}秒` : ''}</summary>
    <div className="mt-2 space-y-2">
      <p>已标注 {summary.annotatedSeconds.toFixed(2)}秒 · 对白 {summary.dialogueSeconds.toFixed(2)}秒 · 动作 {summary.actionSeconds.toFixed(2)}秒 · 停顿 {summary.pauseSeconds.toFixed(2)}秒。重叠部分只计一次。</p>
      {summary.unannotatedRanges.length > 0 && <p>未标注区间：{summary.unannotatedRanges.map(rangeText).join('、')}。未标注不代表没有内容。</p>}
      <p className="text-muted-foreground">节奏由创作 Agent 结合剧情、试读与实际视频判断；这些时间统计不评价质量，也不限制生成。</p>
    </div>
  </details>;
}
