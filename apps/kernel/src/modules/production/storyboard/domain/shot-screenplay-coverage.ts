import type { ShotPlanDraft } from '@narrativeos/contracts';

import { ProductionShotError } from './shot-contracts';

export interface ShotCoverageReference {
  readonly actionBlockIds: readonly string[];
  readonly coverageUnitId: string;
  readonly dialogueLineIds: readonly string[];
  readonly required: boolean;
  readonly scriptBeatIds: readonly string[];
}

export interface ShotCoverageRepairContext {
  readonly shots: readonly {
    readonly shotIndex: number;
    readonly eligibleUnitIndices: readonly number[];
  }[];
  readonly requirements: readonly {
    readonly unitIndex: number;
    readonly kind: 'action' | 'dialogue' | 'beat';
    readonly elementIndex: number | null;
    readonly eligibleShotIndices: readonly number[];
  }[];
}

function supportsCoverage(
  shot: Pick<ShotPlanDraft, 'anchors'>,
  unit: ShotCoverageReference,
): boolean {
  return (
    unit.scriptBeatIds.some((id) => shot.anchors.scriptBeatIds.includes(id)) ||
    unit.actionBlockIds.some((id) => shot.anchors.scriptActionBlockIds.includes(id)) ||
    unit.dialogueLineIds.some((id) => shot.anchors.scriptDialogueLineIds.includes(id))
  );
}

export class ShotScreenplayCoverageError extends ProductionShotError {
  public constructor(
    message: string,
    public readonly canRepairBindings: boolean,
    public readonly canRepairByAddingBindings = false,
    public readonly repairContext: ShotCoverageRepairContext | null = null,
  ) {
    super('VALIDATION_ERROR', message);
    this.name = 'ShotScreenplayCoverageError';
  }
}

/** The candidate and the final write must apply the same coverage rules. */
export function assertShotScreenplayCoverage(
  shots: readonly Pick<ShotPlanDraft, 'anchors'>[],
  units: readonly ShotCoverageReference[],
  scriptElements?: readonly { readonly elementId: string }[],
): void {
  const issues: string[] = [];
  let hasUnsupportedClaim = false;
  const elementLabel = (id: string): string =>
    scriptElements === undefined
      ? id
      : String(scriptElements.findIndex((element) => element.elementId === id));
  for (const [unitIndex, unit] of units.entries()) {
    const requiredElementIds = [...unit.actionBlockIds, ...unit.dialogueLineIds];
    const protectors = shots.flatMap((shot, shotIndex) => {
      if (!shot.anchors.coverageUnitIds.includes(unit.coverageUnitId)) return [];
      const supports = supportsCoverage(shot, unit);
      if (!supports) {
        hasUnsupportedClaim = true;
        issues.push(
          `Shot index ${shotIndex} claims coverageUnit index ${unitIndex} without any of its screenplay evidence. Correct coverageUnitIndices or scriptElementIndices. This unit's screenplay element indices are [${requiredElementIds.map(elementLabel).join(', ')}].`,
        );
      }
      return [shot];
    });
    if (!unit.required) continue;
    if (protectors.length === 0) {
      issues.push(`Required coverageUnit index ${unitIndex} has no Shot.`);
      continue;
    }
    const actionIds = new Set(protectors.flatMap((shot) => shot.anchors.scriptActionBlockIds));
    const dialogueIds = new Set(protectors.flatMap((shot) => shot.anchors.scriptDialogueLineIds));
    const beatIds = new Set(protectors.flatMap((shot) => shot.anchors.scriptBeatIds));
    const missing = [
      ...unit.actionBlockIds.filter((id) => !actionIds.has(id)),
      ...unit.dialogueLineIds.filter((id) => !dialogueIds.has(id)),
    ];
    if (missing.length > 0) {
      const existingEvidenceShots = shots.flatMap((shot, index) =>
        missing.some(
          (id) =>
            shot.anchors.scriptActionBlockIds.includes(id) ||
            shot.anchors.scriptDialogueLineIds.includes(id),
        )
          ? [index]
          : [],
      );
      issues.push(
        `Required coverageUnit index ${unitIndex} leaves screenplay element indices [${missing.map(elementLabel).join(', ')}] unprotected. Its Shots must collectively cover these original elements. The unit requires [${requiredElementIds.map(elementLabel).join(', ')}]. ${existingEvidenceShots.length > 0 ? `Shot indices [${existingEvidenceShots.join(', ')}] already reference missing elements; verify their coverageUnitIndices against scene.coverageUnits, preserving the actual action and dialogue allocation.` : 'No Shot currently references the missing elements; cover the original screenplay without inventing substitute content.'}`,
      );
    } else if (unit.scriptBeatIds.some((id) => !beatIds.has(id)))
      issues.push(`Required coverageUnit index ${unitIndex} leaves screenplay Beats unprotected.`);
  }
  if (issues.length > 0) {
    // This indicates that changing associations may suffice. It does not infer
    // which shots fulfill a director's intent or waive the final coverage check.
    const canRepairBindings = units
      .filter((unit) => unit.required)
      .every(
        (unit) =>
          unit.actionBlockIds.every((id) =>
            shots.some((shot) => shot.anchors.scriptActionBlockIds.includes(id)),
          ) &&
          unit.dialogueLineIds.every((id) =>
            shots.some((shot) => shot.anchors.scriptDialogueLineIds.includes(id)),
          ) &&
          unit.scriptBeatIds.every((id) =>
            shots.some((shot) => shot.anchors.scriptBeatIds.includes(id)),
          ),
      );
    throw new ShotScreenplayCoverageError(
      issues.slice(0, 12).join('\n'),
      canRepairBindings,
      canRepairBindings && !hasUnsupportedClaim,
      {
        shots: shots.map((shot, shotIndex) => ({
          shotIndex,
          eligibleUnitIndices: units.flatMap((unit, index) =>
            supportsCoverage(shot, unit) ? [index] : [],
          ),
        })),
        requirements: units.flatMap((unit, unitIndex) =>
          !unit.required
            ? []
            : [
                ...unit.actionBlockIds.map((id) => ({
                  kind: 'action' as const,
                  id,
                  field: 'scriptActionBlockIds' as const,
                })),
                ...unit.dialogueLineIds.map((id) => ({
                  kind: 'dialogue' as const,
                  id,
                  field: 'scriptDialogueLineIds' as const,
                })),
                ...unit.scriptBeatIds.map((id) => ({
                  kind: 'beat' as const,
                  id,
                  field: 'scriptBeatIds' as const,
                })),
              ].map(({ kind, id, field }) => ({
                unitIndex,
                kind,
                elementIndex: scriptElements?.some((element) => element.elementId === id)
                  ? scriptElements.findIndex((element) => element.elementId === id)
                  : null,
                eligibleShotIndices: shots.flatMap((shot, index) =>
                  shot.anchors[field].includes(id) ? [index] : [],
                ),
              })),
        ),
      },
    );
  }
}
