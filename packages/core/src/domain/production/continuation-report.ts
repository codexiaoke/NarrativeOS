import { ContinuationRuntimeReportSchema, type ContinuationRecord, type ContinuationRuntimeReport } from '@narrativeos/contracts/production';
import { Value } from '@narrativeos/contracts/common';

// Verify recorded clocks and execution mode, never the visual or sound quality.
export function continuationReportError(report: ContinuationRuntimeReport | undefined, selection: ContinuationRecord | undefined, targetSeconds: number): 'continuation_report_missing' | 'continuation_report_invalid' | undefined {
  if (!report) return 'continuation_report_missing';
  if (!Value.Check(ContinuationRuntimeReportSchema, report)) return 'continuation_report_invalid';
  if (!selection) return report.strategy === 'independent' ? undefined : 'continuation_report_invalid';
  if (report.strategy === 'independent') return 'continuation_report_invalid';
  const end = Math.round(selection.sourceEndSeconds * 24), context = Math.round(selection.contextSeconds * 24);
  const start = end - context, target = Math.round(targetSeconds * 24);
  const audioStart = Math.round(start * 40 / 24), audioEnd = Math.round(end * 40 / 24);
  if (report.strategy !== selection.strategy || report.sourceEndFrames !== end || report.contextFrames !== context ||
    report.sourceStartFrames !== start || report.contextVideoTokens !== (context - 5) / 17 * 5 + 2 ||
    report.sourceAudioStart !== audioStart || report.sourceAudioEnd !== audioEnd || report.contextAudioTokens !== audioEnd - audioStart ||
    report.targetFrameCount !== target || Math.abs(report.newContentStartSeconds - context / 24) > 1e-9 ||
    Math.abs(report.newContentDurationSeconds - (target - context) / 24) > 1e-9 ||
    report.implementation !== (selection.strategy === 'guide' ? 'native-guide' : 'native-guide-with-static-av-noise-mask') ||
    Math.abs(report.redrawStrength - (selection.strategy === 'guide_redraw' ? selection.redrawStrength ?? 0 : 0)) > 1e-9)
    return 'continuation_report_invalid';
  return undefined;
}
