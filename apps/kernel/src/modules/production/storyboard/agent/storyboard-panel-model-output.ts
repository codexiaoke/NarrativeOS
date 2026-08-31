import { randomUUID } from 'node:crypto';

import {
  storyboardPanelAgentProposalSchema,
  type ShotPlanVersion,
  type ShotSequenceVersion,
  type StoryboardPanelAgentProposal,
  type StoryboardPanelVersion,
  type StoryboardTimingPlanVersion,
} from '@narrativeos/contracts';
import { z } from 'zod';

import { ProductionStoryboardError } from '../domain/storyboard-panels';

const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const index = z.number().int().min(0).max(9_999);

const panelSchema = z
  .object({
    actionState: text(2_000),
    cameraState: text(1_000),
    caption: text(1_000),
    kind: z.enum(['camera_key', 'end', 'key_action', 'start', 'transition']),
    relativeFrame: z.number().int().min(0).max(999_999),
  })
  .strict();

const shotPanelsSchema = z
  .object({
    panels: z.array(panelSchema).min(2).max(24),
    shotIndex: index,
  })
  .strict();

export const storyboardPanelModelOutputSchema = z
  .object({
    openQuestions: z.array(text(500)).max(10),
    shots: z.array(shotPanelsSchema).min(1).max(80),
    summary: text(500),
  })
  .strict();

export type StoryboardPanelModelOutput = z.infer<typeof storyboardPanelModelOutputSchema>;

export interface StoryboardPanelPlanReference {
  readonly currentPanels: readonly StoryboardPanelVersion[];
  readonly maximumRelativeFrameExclusive: number;
  readonly plan: ShotPlanVersion;
}

export interface StoryboardPanelReferenceContext {
  readonly currentTiming: StoryboardTimingPlanVersion | null;
  readonly plans: readonly StoryboardPanelPlanReference[];
  readonly sequence: ShotSequenceVersion;
}

export function compileStoryboardPanelModelOutput(
  output: StoryboardPanelModelOutput,
  references: StoryboardPanelReferenceContext,
): StoryboardPanelAgentProposal {
  const selected = output.shots.map((item) => item.shotIndex);
  if (
    new Set(selected).size !== selected.length ||
    selected.length !== references.plans.length ||
    references.plans.some((_, position) => !selected.includes(position))
  ) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      `Storyboard Panel output must cover each locked Shot Plan index exactly once; expected 0 through ${String(references.plans.length - 1)}, received ${selected.map(String).join(', ')}.`,
    );
  }
  const panelsByPlan = new Map<string, string[]>();
  const panels = output.shots.flatMap((shotOutput) => {
    const reference = at(references.plans, shotOutput.shotIndex, '镜头');
    let previousFrame = -1;
    const compiled = shotOutput.panels.map((panelOutput) => {
      if (
        panelOutput.relativeFrame <= previousFrame ||
        panelOutput.relativeFrame >= reference.maximumRelativeFrameExclusive
      ) {
        throw new ProductionStoryboardError(
          'VALIDATION_ERROR',
          `Storyboard Panel frame ${String(panelOutput.relativeFrame)} for Shot index ${String(shotOutput.shotIndex)} must be greater than ${String(previousFrame)} and below ${String(reference.maximumRelativeFrameExclusive)}.`,
        );
      }
      previousFrame = panelOutput.relativeFrame;
      const current = reference.currentPanels.find(
        (panel) => panel.relativeFrame === panelOutput.relativeFrame,
      );
      return {
        actionState: panelOutput.actionState,
        anchors: {
          scriptActionBlockIds: reference.plan.anchors.scriptActionBlockIds,
          scriptBeatIds: reference.plan.anchors.scriptBeatIds,
          scriptDialogueLineIds: reference.plan.anchors.scriptDialogueLineIds,
          soundIntentOrdinals: reference.plan.sound.soundIntents.map((_, position) => position),
        },
        artifact: null,
        caption: panelOutput.caption,
        expectedCurrentVersionId: current?.panelVersionId ?? null,
        framing: {
          angleConceptId: reference.plan.camera.angleConceptId,
          cameraState: panelOutput.cameraState,
          compositionConceptIds: reference.plan.camera.compositionConceptIds,
          scaleConceptId: reference.plan.camera.scaleConceptId,
        },
        kind: panelOutput.kind,
        panelId: current?.panelId ?? randomUUID(),
        relativeFrame: panelOutput.relativeFrame,
        shotId: reference.plan.shotId,
        shotPlanVersionId: reference.plan.shotPlanVersionId,
      };
    });
    assertVisualCoverage(shotOutput, reference, references.sequence.frameRate);
    panelsByPlan.set(
      reference.plan.shotPlanVersionId,
      compiled.map((panel) => panel.panelId),
    );
    return compiled;
  });
  const content = {
    panels,
    timingItems: references.sequence.items.map((item) => {
      const panelIds = panelsByPlan.get(item.shotPlanVersionId);
      if (panelIds === undefined) {
        throw new ProductionStoryboardError(
          'VALIDATION_ERROR',
          'Storyboard Panel output omitted a Sequence occurrence.',
        );
      }
      const inherited =
        references.currentTiming?.shotSequenceVersionId ===
        references.sequence.shotSequenceVersionId
          ? references.currentTiming.items.find(
              (timing) => timing.sequenceItemId === item.sequenceItemId,
            )
          : undefined;
      return {
        durationFrames: inherited?.durationFrames ?? item.targetDurationFrames,
        panelIds,
        sequenceItemId: item.sequenceItemId,
        shotPlanVersionId: item.shotPlanVersionId,
        transitionInFrames: inherited?.transitionInFrames ?? 0,
        transitionOutFrames: inherited?.transitionOutFrames ?? 0,
      };
    }),
  };
  return storyboardPanelAgentProposalSchema.parse({
    content,
    openQuestions: output.openQuestions,
    summary: output.summary,
  });
}

export function minimumStoryboardPanelCount(
  durationFrames: number,
  frameRate: ShotSequenceVersion['frameRate'],
): number {
  const durationSeconds =
    (durationFrames * frameRate.denominator) / Math.max(1, frameRate.numerator);
  if (durationSeconds <= 2) return 2;
  return Math.min(24, Math.max(3, Math.ceil(durationSeconds / 4)));
}

function assertVisualCoverage(
  shotOutput: StoryboardPanelModelOutput['shots'][number],
  reference: StoryboardPanelPlanReference,
  frameRate: ShotSequenceVersion['frameRate'],
): void {
  const requiredCount = minimumStoryboardPanelCount(
    reference.maximumRelativeFrameExclusive,
    frameRate,
  );
  if (shotOutput.panels.length < requiredCount) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      `Storyboard Shot index ${String(shotOutput.shotIndex)} requires at least ${String(requiredCount)} Panels for ${String(reference.maximumRelativeFrameExclusive)} frames; received ${String(shotOutput.panels.length)}.`,
    );
  }
  const first = at(shotOutput.panels, 0, 'Panel');
  const last = at(shotOutput.panels, shotOutput.panels.length - 1, 'Panel');
  if (first.kind !== 'start' || first.relativeFrame !== 0) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      `Storyboard Shot index ${String(shotOutput.shotIndex)} must start with a start Panel at frame 0.`,
    );
  }
  const requiredEndFrame = reference.maximumRelativeFrameExclusive - 1;
  if (last.kind !== 'end' || last.relativeFrame !== requiredEndFrame) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      `Storyboard Shot index ${String(shotOutput.shotIndex)} must end with an end Panel at frame ${String(requiredEndFrame)}.`,
    );
  }
  if (
    shotOutput.panels.slice(1, -1).some((panel) => panel.kind === 'start' || panel.kind === 'end')
  ) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      `Storyboard Shot index ${String(shotOutput.shotIndex)} interior Panels must be camera_key, key_action, or transition.`,
    );
  }
}

export function createStoryboardPanelOutputParameters(): Readonly<Record<string, unknown>> {
  return constrain(z.toJSONSchema(storyboardPanelModelOutputSchema)) as Readonly<
    Record<string, unknown>
  >;
}

function at<T>(values: readonly T[], selected: number, label: string): T {
  const value = values[selected];
  if (value === undefined) {
    throw new ProductionStoryboardError(
      'VALIDATION_ERROR',
      `Storyboard Panel output references unknown ${label} index ${String(selected)}; valid indices are 0 through ${String(values.length - 1)}.`,
    );
  }
  return value;
}

function constrain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(constrain);
  if (typeof value !== 'object' || value === null) return value;
  const source = value as Readonly<Record<string, unknown>>;
  const result = Object.fromEntries(
    Object.entries(source).map(([name, item]) => [name, constrain(item)]),
  );
  if (source.type === 'string' && source.const === undefined && source.enum === undefined) {
    result.maxLength = Math.min(typeof source.maxLength === 'number' ? source.maxLength : 500, 500);
  }
  if (source.type === 'array') {
    result.maxItems = Math.min(typeof source.maxItems === 'number' ? source.maxItems : 24, 24);
  }
  return result;
}
