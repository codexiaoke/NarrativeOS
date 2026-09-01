import { randomUUID } from 'node:crypto';

import {
  type ScreenplayAgentProposal,
  screenplayAgentProposalSchema,
} from '@narrativeos/contracts';
import { z } from 'zod';

import { NarrativeError } from '../domain/narrative';

const id = z.uuid();
const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const optionalText = (maximum: number) => z.string().trim().max(maximum);
const eventIds = z.array(id).max(8);
const lineKey = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u);
const durationIntent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unspecified') }).strict(),
  z.object({ kind: z.literal('qualitative'), value: z.enum(['long', 'medium', 'short']) }).strict(),
  z
    .object({
      kind: z.literal('milliseconds'),
      maximum: z.number().int().min(0).max(120_000),
      minimum: z.number().int().min(0).max(120_000),
      preferred: z.number().int().min(0).max(120_000),
    })
    .strict(),
]);
const actionElement = z
  .object({ kind: z.literal('action'), referencedStoryEventIds: eventIds, text: text(8_000) })
  .strict();
const dialogueElement = z
  .object({
    communicatedPropositionIds: z.array(id).max(0),
    continuationOfLineKey: lineKey.nullable(),
    deliveryIntent: text(500),
    emotionalIntent: text(500),
    kind: z.literal('dialogue'),
    language: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/u),
    lineKey,
    referencedStoryEventIds: eventIds,
    speakerCharacterId: id,
    speechPresentationIntent: z.enum(['off_screen', 'on_screen', 'unspecified', 'voice_over']),
    targetDurationMilliseconds: z.number().int().min(100).max(120_000).nullable(),
    text: text(2_000),
  })
  .strict();
const performanceElement = z
  .object({
    audibility: z.enum(['audible', 'inaudible', 'unspecified']),
    characterIds: z.array(id).max(20),
    durationIntent,
    kind: z.literal('performance'),
    note: text(1_000),
    performanceKind: z.enum([
      'breath',
      'hesitation',
      'nonverbal_vocalization',
      'pause',
      'reaction',
      'silence',
    ]),
    targetDurationMilliseconds: z.number().int().min(0).max(120_000).nullable().optional(),
  })
  .strict();

export const screenplayModelOutputSchema = z
  .object({
    interactions: z
      .array(
        z
          .object({
            anchorLineKey: lineKey,
            entrantLineKey: lineKey,
            interactionIntent: z.enum(['chorus', 'interruption', 'neutral_overlap']),
            overlapIntent: z.discriminatedUnion('kind', [
              z.object({ kind: z.literal('unspecified') }).strict(),
              z
                .object({
                  kind: z.literal('qualitative'),
                  value: z.enum(['brief', 'partial', 'substantial']),
                })
                .strict(),
            ]),
            reason: text(500),
            timingRelation: z.enum(['overlap', 'same_start']),
          })
          .strict(),
      )
      .max(12),
    language: z.string().regex(/^[a-z]{2,3}(?:-[A-Z]{2})?$/u),
    nextScope: text(500).nullable(),
    rationale: text(2_000),
    scenes: z
      .array(
        z
          .object({
            beats: z
              .array(
                z
                  .object({
                    beatContractId: id,
                    elements: z
                      .array(
                        z.discriminatedUnion('kind', [
                          actionElement,
                          dialogueElement,
                          performanceElement,
                        ]),
                      )
                      .max(32),
                    realizationSummary: text(2_000),
                  })
                  .strict(),
              )
              .min(1)
              .max(8),
            entryText: optionalText(4_000),
            exitText: optionalText(4_000),
            heading: text(200),
            productionNotes: optionalText(4_000),
            sceneContractId: id,
            summary: text(2_000),
            title: optionalText(200).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(2),
    status: z.enum(['complete', 'in_progress']),
    summary: text(500),
    title: text(120),
  })
  .strict();

export type ScreenplayModelOutput = z.infer<typeof screenplayModelOutputSchema>;

export function normalizeScreenplayModelOutput(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || !('scenes' in input)) return input;
  const source = input as Readonly<Record<string, unknown>>;
  if (!Array.isArray(source.scenes)) return input;
  const tail = source.scenes.find(
    (item): item is Readonly<Record<string, unknown>> =>
      typeof item === 'object' &&
      item !== null &&
      !('beats' in item) &&
      'status' in item &&
      'summary' in item &&
      'title' in item,
  );
  const nextScope =
    typeof source.nextScope === 'string' && source.nextScope.trim().length === 0
      ? null
      : source.nextScope;
  return {
    ...source,
    nextScope,
    scenes: source.scenes.filter((scene) => scene !== tail),
    status: source.status ?? tail?.status,
    summary: source.summary ?? tail?.summary,
    title: source.title ?? tail?.title,
  };
}

export function compileScreenplayModelOutput(
  output: ScreenplayModelOutput,
): ScreenplayAgentProposal {
  const lineIds = new Map<string, string>();
  for (const scene of output.scenes) {
    for (const beat of scene.beats) {
      for (const element of beat.elements) {
        if (element.kind !== 'dialogue') continue;
        if (lineIds.has(element.lineKey)) invalid('Dialogue line keys must be unique.');
        lineIds.set(element.lineKey, randomUUID());
      }
    }
  }

  const scenes: ScreenplayAgentProposal['script']['scenes'] = [];
  const scriptBeats: ScreenplayAgentProposal['script']['scriptBeats'] = [];
  const actionBlocks: ScreenplayAgentProposal['script']['actionBlocks'] = [];
  const dialogueLines: ScreenplayAgentProposal['script']['dialogueLines'] = [];
  const performanceBeats: ScreenplayAgentProposal['script']['performanceBeats'] = [];
  output.scenes.forEach((scene, sceneOrder) => {
    const scriptSceneId = randomUUID();
    scenes.push({
      entryText: scene.entryText,
      exitText: scene.exitText,
      heading: scene.heading,
      order: sceneOrder,
      productionNotes: scene.productionNotes,
      sceneContractId: scene.sceneContractId,
      scriptSceneId,
      summary: scene.summary,
    });
    scene.beats.forEach((beat, beatOrder) => {
      const scriptBeatId = randomUUID();
      scriptBeats.push({
        beatContractId: beat.beatContractId,
        order: beatOrder,
        realizationSummary: beat.realizationSummary,
        scriptBeatId,
        scriptSceneId,
      });
      beat.elements.forEach((element, order) => {
        if (element.kind === 'action') {
          actionBlocks.push({
            order,
            referencedStoryEventIds: element.referencedStoryEventIds,
            scriptActionBlockId: randomUUID(),
            scriptBeatId,
            text: element.text,
          });
        } else if (element.kind === 'dialogue') {
          dialogueLines.push({
            communicatedPropositionIds: element.communicatedPropositionIds,
            continuationOfDialogueLineId:
              element.continuationOfLineKey === null
                ? null
                : requireLineId(lineIds, element.continuationOfLineKey),
            deliveryIntent: element.deliveryIntent,
            dialogueLineId: requireLineId(lineIds, element.lineKey),
            emotionalIntent: element.emotionalIntent,
            isVoiceOver: element.speechPresentationIntent === 'voice_over',
            language: element.language,
            order,
            referencedStoryEventIds: element.referencedStoryEventIds,
            scriptBeatId,
            speakerCharacterId: element.speakerCharacterId,
            speechPresentationIntent: element.speechPresentationIntent,
            targetDurationMilliseconds: element.targetDurationMilliseconds,
            text: element.text,
          });
        } else {
          performanceBeats.push({
            actionBlockId: null,
            audibility: element.audibility,
            characterIds: element.characterIds,
            durationIntent:
              element.targetDurationMilliseconds === undefined ||
              element.targetDurationMilliseconds === null
                ? element.durationIntent
                : {
                    kind: 'milliseconds',
                    maximum: element.targetDurationMilliseconds,
                    minimum: element.targetDurationMilliseconds,
                    preferred: element.targetDurationMilliseconds,
                  },
            kind: element.performanceKind,
            note: element.note,
            order,
            scriptBeatId,
            scriptPerformanceBeatId: randomUUID(),
          });
        }
      });
    });
  });
  return screenplayAgentProposalSchema.parse({
    coverage: {
      nextScope: normalizeNullableText(output.nextScope),
      sceneContractIds: output.scenes.map((scene) => scene.sceneContractId),
      status: output.status,
    },
    rationale: output.rationale,
    script: {
      actionBlocks,
      dialogueInteractions: output.interactions.map((interaction) => ({
        anchorDialogueLineId: requireLineId(lineIds, interaction.anchorLineKey),
        dialogueInteractionId: randomUUID(),
        entrantDialogueLineId: requireLineId(lineIds, interaction.entrantLineKey),
        interactionIntent: interaction.interactionIntent,
        overlapIntent: interaction.overlapIntent,
        reason: interaction.reason,
        timingRelation:
          interaction.interactionIntent === 'interruption'
            ? 'overlap'
            : interaction.timingRelation,
      })),
      dialogueLines,
      language: output.language,
      performanceBeats,
      scenes,
      scriptBeats,
      title: output.title,
    },
    summary: output.summary,
  });
}

function requireLineId(ids: ReadonlyMap<string, string>, key: string): string {
  const value = ids.get(key);
  if (value === undefined) invalid('Dialogue relation references an unknown line key.');
  return value;
}

function normalizeNullableText(value: string | null): string | null {
  if (value === null || /^(?:null|none|无)$/iu.test(value.trim())) return null;
  return value;
}

function invalid(message: string): never {
  throw new NarrativeError('VALIDATION_ERROR', message);
}
