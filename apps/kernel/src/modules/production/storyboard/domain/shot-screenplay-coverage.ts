import type { ShotPlanDraft } from '@narrativeos/contracts';

import { ProductionShotError } from './shot-contracts';

export interface ShotCoverageReference {
  readonly actionBlockIds: readonly string[];
  readonly coverageUnitId: string;
  readonly dialogueLineIds: readonly string[];
  readonly required: boolean;
  readonly scriptBeatIds: readonly string[];
}

/** The candidate and the final write must apply the same coverage rules. */
export function assertShotScreenplayCoverage(
  shots: readonly Pick<ShotPlanDraft, 'anchors'>[],
  units: readonly ShotCoverageReference[],
  scriptElements?: readonly { readonly elementId: string }[],
): void {
  const issues: string[] = [];
  const elementLabel = (id: string): string =>
    scriptElements === undefined
      ? id
      : String(scriptElements.findIndex((element) => element.elementId === id));
  for (const [unitIndex, unit] of units.entries()) {
    const protectors = shots.flatMap((shot, shotIndex) => {
      if (!shot.anchors.coverageUnitIds.includes(unit.coverageUnitId)) return [];
      const supports =
        unit.scriptBeatIds.some((id) => shot.anchors.scriptBeatIds.includes(id)) ||
        unit.actionBlockIds.some((id) => shot.anchors.scriptActionBlockIds.includes(id)) ||
        unit.dialogueLineIds.some((id) => shot.anchors.scriptDialogueLineIds.includes(id));
      if (!supports)
        issues.push(
          `Shot index ${shotIndex} claims coverageUnit index ${unitIndex} without any of its screenplay evidence. Correct coverageUnitIndices or scriptElementIndices.`,
        );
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
    if (missing.length > 0)
      issues.push(
        `Required coverageUnit index ${unitIndex} leaves screenplay element indices [${missing.map(elementLabel).join(', ')}] unprotected. Its Shots must collectively cover these original elements.`,
      );
    else if (unit.scriptBeatIds.some((id) => !beatIds.has(id)))
      issues.push(`Required coverageUnit index ${unitIndex} leaves screenplay Beats unprotected.`);
  }
  if (issues.length > 0)
    throw new ProductionShotError('VALIDATION_ERROR', issues.slice(0, 12).join('\n'));
}
