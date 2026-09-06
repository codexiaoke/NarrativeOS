import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  screenplaySavedReviewSchema,
  type ScreenplayReviewIssue,
  type ScreenplaySavedReview,
  type SeriesCreativeDocumentContext,
  type TextModelSettings,
} from '@narrativeos/contracts';
import {
  screenplayEditorialReviewResultSchema,
  type ScreenplayEditorialReview,
} from './screenplay-editorial-review';

// Bump when prompts, reference selection, acceptance policy, or evidence handling change.
const REVIEW_POLICY_VERSION = 2;
const recordSchema = z
  .object({
    policyVersion: z.literal(REVIEW_POLICY_VERSION),
    contextKey: z.string().regex(/^[a-f0-9]{64}$/),
    summary: screenplaySavedReviewSchema,
    result: screenplayEditorialReviewResultSchema,
  })
  .strict();
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function screenplayReviewContextKey(
  context: SeriesCreativeDocumentContext,
  episodeNumber: number,
) {
  return hash({
    policyVersion: REVIEW_POLICY_VERSION,
    project: context.project,
    story: context.story,
    characters: context.characters,
    relationships: context.characterRelationships,
    storylines: context.storylines.filter(
      (item) => item.current.content.episodeNumber === episodeNumber,
    ),
    screenplays: context.screenplays.filter(
      (item) => item.current.content.episodeNumber === episodeNumber,
    ),
  });
}

export function locateScreenplayReviewIssue(
  context: SeriesCreativeDocumentContext,
  episodeNumber: number,
  message: string,
): ScreenplayReviewIssue['locations'] {
  const scenes =
    context.screenplays.find((item) => item.current.content.episodeNumber === episodeNumber)
      ?.current.content.scenes ?? [];
  const quotes = [...message.matchAll(/[“「]([^”」]{4,8000})[”」]/gu)].map((match) => match[1]!);
  return scenes.flatMap((scene) =>
    scene.elements.flatMap((element, elementIndex) => {
      const text = element.kind === 'performance' ? element.note : element.text;
      // Only literal saved text is an anchor; never guess a scene from model prose.
      const quote =
        text.length >= 4 && message.includes(text)
          ? text
          : quotes.find((item) => text.includes(item));
      return quote ? [{ sceneKey: scene.sceneKey, elementIndex, quote }] : [];
    }),
  );
}

export class ScreenplayReviewStore {
  private readonly memory = new Map<string, z.infer<typeof recordSchema>>();
  constructor(
    private readonly root: string,
    private readonly onCacheError: (error: unknown) => void = () => undefined,
  ) {}

  async getOrReview(
    context: SeriesCreativeDocumentContext,
    episodeNumber: number,
    request: string,
    settings: TextModelSettings,
    run: () => Promise<ScreenplayEditorialReview>,
    signal: AbortSignal,
  ): Promise<ScreenplayEditorialReview> {
    const document = context.screenplays.find(
      (item) => item.current.content.episodeNumber === episodeNumber,
    );
    if (!document) throw new Error('还没有可审读的正式剧本。');
    const contextKey = screenplayReviewContextKey(context, episodeNumber);
    const profile = settings.profiles.find((item) => item.id === settings.selection.providerId);
    const reviewId = hash({
      contextKey,
      request: request.trim(),
      selection: settings.selection,
      baseUrl: profile?.baseUrl,
      protocol: profile?.protocol,
    });
    const directory = this.directory(context.project.projectId, episodeNumber);
    const file = path.join(directory, `${reviewId}.json`);
    signal.throwIfAborted();
    const remembered = this.memory.get(reviewId);
    if (remembered) return remembered.result;
    try {
      const stored = recordSchema.parse(JSON.parse(await readFile(file, 'utf8')));
      signal.throwIfAborted();
      if (stored.contextKey === contextKey && stored.summary.reviewId === reviewId)
        return stored.result;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof z.ZodError || error instanceof SyntaxError || isMissing(error)))
        this.onCacheError(error);
    }
    signal.throwIfAborted();
    const result = await run();
    signal.throwIfAborted();
    const { dramaticDrive, characterVoice, causality, endingPayoff, pacing, specificity } = result;
    const issues = [
      ...(result.durationSupport !== 'supported'
        ? [
            {
              severity:
                result.durationSupport === 'insufficient'
                  ? ('blocking' as const)
                  : ('uncertainty' as const),
              message: `时长与剧情容量：${result.durationSupportReason}\n${result.evidence.find((item) => item.startsWith('时长与剧情容量：')) ?? ''}`,
            },
          ]
        : []),
      ...result.canonConflicts.map((message) => ({ severity: 'blocking' as const, message })),
      ...result.criticalProblems.map((message) => ({ severity: 'blocking' as const, message })),
      ...result.recommendedEdits.map((message) => ({ severity: 'suggestion' as const, message })),
      ...result.uncertainties.map((message) => ({ severity: 'uncertainty' as const, message })),
    ].map((issue) => ({
      ...issue,
      locations: locateScreenplayReviewIssue(context, episodeNumber, issue.message),
    }));
    const record = recordSchema.parse({
      policyVersion: REVIEW_POLICY_VERSION,
      contextKey,
      result,
      summary: {
        reviewId,
        projectId: context.project.projectId,
        episodeNumber,
        screenplayVersionId: document.current.versionId,
        createdAt: new Date().toISOString(),
        providerId: settings.selection.providerId,
        modelId: settings.selection.modelId,
        accepted: result.accepted,
        averageScore: result.averageScore,
        scores: { dramaticDrive, characterVoice, causality, endingPayoff, pacing, specificity },
        issues,
      },
    });
    this.memory.set(reviewId, record);
    if (this.memory.size > 64) this.memory.delete(this.memory.keys().next().value!);
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await mkdir(directory, { recursive: true });
      await writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
      await rename(temporary, file);
    } catch (error) {
      this.onCacheError(error);
    } finally {
      await rm(temporary, { force: true }).catch(this.onCacheError);
    }
    return result;
  }

  async current(context: SeriesCreativeDocumentContext): Promise<ScreenplaySavedReview[]> {
    const reviews: ScreenplaySavedReview[] = [];
    for (const document of context.screenplays) {
      const episodeNumber = document.current.content.episodeNumber;
      const contextKey = screenplayReviewContextKey(context, episodeNumber);
      const directory = this.directory(context.project.projectId, episodeNumber);
      const names = await readdir(directory).catch((error) => {
        if (!isMissing(error)) this.onCacheError(error);
        return [];
      });
      let latest: ScreenplaySavedReview | undefined = [...this.memory.values()]
        .filter((record) => record.contextKey === contextKey)
        .map((record) => record.summary)
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      for (const name of names.filter((name) => /^[a-f0-9]{64}\.json$/u.test(name))) {
        try {
          const record = recordSchema.parse(
            JSON.parse(await readFile(path.join(directory, name), 'utf8')),
          );
          if (
            record.contextKey === contextKey &&
            record.summary.projectId === context.project.projectId &&
            record.summary.screenplayVersionId === document.current.versionId &&
            (!latest || record.summary.createdAt > latest.createdAt)
          )
            latest = record.summary;
        } catch (error) {
          if (!(error instanceof z.ZodError || error instanceof SyntaxError || isMissing(error)))
            this.onCacheError(error);
        }
      }
      if (latest) reviews.push(latest);
    }
    return reviews;
  }

  private directory(projectId: string, episodeNumber: number) {
    return path.join(
      this.root,
      z.uuid().parse(projectId),
      String(z.number().int().min(1).max(1_000).parse(episodeNumber)),
    );
  }
}
function isMissing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
