import { z } from 'zod';
import {
  assessScreenplayDuration,
  episodeScreenplayCreativeDocumentSchema,
  seriesCreativeDocumentContextSchema,
} from '@narrativeos/contracts';

/** Recompute timing evidence when replaying immutable reports from older builds. */
export function parseScreenplayEvaluationContext(value: unknown) {
  const source = z
    .object({
      screenplays: z.array(episodeScreenplayCreativeDocumentSchema),
      screenplayQuality: z
        .object({
          episodeReports: z.array(z.object({ episodeNumber: z.number().int() }).passthrough()),
        })
        .passthrough(),
    })
    .passthrough()
    .parse(value);
  return seriesCreativeDocumentContextSchema.parse({
    ...source,
    screenplayQuality: {
      ...source.screenplayQuality,
      episodeReports: source.screenplayQuality.episodeReports.map((original) => {
        const document = source.screenplays.find(
          (item) => item.current.content.episodeNumber === original.episodeNumber,
        );
        if (!document) throw new Error('Historical quality report has no saved screenplay.');
        const report = { ...original };
        delete report.estimatedDurationSeconds;
        return {
          ...report,
          durationAssessment: assessScreenplayDuration(
            document.current.content,
            document.current.content.targetDurationSeconds,
          ),
        };
      }),
    },
  });
}
