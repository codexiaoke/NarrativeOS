import { z } from 'zod';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';
import { narrativeCallableToolName } from '@narrativeos/runtime-dsh';

const qualityReceiptSchema = z.object({
  episodeAccepted: z.boolean(),
  acceptanceScope: z.literal('literary_draft'),
  editorial: z.object({ durationSupport: z.literal('supported') }),
  episodeNumber: z.number().int().positive(),
  currentEpisode: z.object({
    episodeNumber: z.number().int().positive(),
    version: z.number().int().positive(),
    versionId: z.string().min(1),
  }),
});

/** A writing case must finish by checking the exact version it leaves saved. */
export function savedEpisodeQualityAccepted(
  events: readonly RuntimeEvent[],
  current:
    | {
        readonly versionId: string;
        readonly versionNumber: number;
        readonly content: { readonly episodeNumber: number };
      }
    | undefined,
): boolean {
  if (!current) return false;
  const startIndex = events.findLastIndex(
    (event) =>
      event.type === 'tool.started' &&
      event.toolName === narrativeCallableToolName('screenplay.check_quality'),
  );
  const started = events[startIndex];
  if (started?.type !== 'tool.started') return false;
  const completed = events
    .slice(startIndex + 1)
    .findLast(
      (event) =>
        event.type === 'tool.completed' &&
        event.callId === started.callId &&
        event.runId === started.runId &&
        event.sessionId === started.sessionId,
    );
  if (completed?.type !== 'tool.completed' || completed.failed) return false;
  try {
    const receipt = qualityReceiptSchema.safeParse(JSON.parse(completed.output ?? ''));
    return (
      receipt.success &&
      receipt.data.episodeAccepted &&
      receipt.data.episodeNumber === current.content.episodeNumber &&
      receipt.data.currentEpisode.episodeNumber === current.content.episodeNumber &&
      receipt.data.currentEpisode.versionId === current.versionId &&
      receipt.data.currentEpisode.version === current.versionNumber
    );
  } catch {
    return false;
  }
}
