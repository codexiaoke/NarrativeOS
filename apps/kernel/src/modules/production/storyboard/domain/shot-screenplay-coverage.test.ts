import { expect, it } from 'vitest';
import type { ShotPlanDraft } from '@narrativeos/contracts';

import {
  assertShotScreenplayCoverage,
  ShotScreenplayCoverageError,
} from './shot-screenplay-coverage';

it('locates existing screenplay evidence without silently changing its coverage assignment', () => {
  const shots: Pick<ShotPlanDraft, 'anchors'>[] = [
    {
      anchors: {
        coverageUnitIds: ['offer'],
        scriptActionBlockIds: ['action'],
        scriptDialogueLineIds: [],
        scriptBeatIds: ['beat'],
      },
    },
    {
      anchors: {
        coverageUnitIds: ['reaction'],
        scriptActionBlockIds: [],
        scriptDialogueLineIds: ['dialogue'],
        scriptBeatIds: ['beat'],
      },
    },
  ];
  const units = [
    {
      coverageUnitId: 'offer',
      actionBlockIds: ['action'],
      dialogueLineIds: ['dialogue'],
      scriptBeatIds: ['beat'],
      required: true,
    },
    {
      coverageUnitId: 'reaction',
      actionBlockIds: [],
      dialogueLineIds: ['dialogue'],
      scriptBeatIds: ['beat'],
      required: false,
    },
  ];
  const elements = [{ elementId: 'action' }, { elementId: 'dialogue' }];
  const original = structuredClone(shots);
  expect(() => assertShotScreenplayCoverage(shots, units, elements)).toThrow(
    /element indices \[1\] unprotected.*unit requires \[0, 1\].*Shot indices \[1\] already reference/,
  );
  expect(shots).toEqual(original);
  try {
    assertShotScreenplayCoverage(shots, units, elements);
  } catch (error) {
    expect(error).toBeInstanceOf(ShotScreenplayCoverageError);
    expect((error as ShotScreenplayCoverageError).canRepairBindings).toBe(true);
    expect((error as ShotScreenplayCoverageError).canRepairByAddingBindings).toBe(true);
  }
  const unsupported = structuredClone(shots);
  unsupported[0]!.anchors.coverageUnitIds.push('unrelated');
  let unsupportedFailure: unknown;
  try {
    assertShotScreenplayCoverage(
      unsupported,
      [
        ...units,
        {
          coverageUnitId: 'unrelated',
          actionBlockIds: [],
          dialogueLineIds: [],
          scriptBeatIds: ['other-beat'],
          required: false,
        },
      ],
      elements,
    );
  } catch (error) {
    unsupportedFailure = error;
  }
  expect(unsupportedFailure).toBeInstanceOf(ShotScreenplayCoverageError);
  expect(unsupportedFailure).toMatchObject({
    canRepairBindings: true,
    canRepairByAddingBindings: false,
  });
  const corrected = structuredClone(shots);
  corrected[1]!.anchors.coverageUnitIds.push('offer');
  expect(() => assertShotScreenplayCoverage(corrected, units, elements)).not.toThrow();
  expect(() => assertShotScreenplayCoverage(shots.slice(0, 1), units, elements)).toThrow(
    'No Shot currently references the missing elements',
  );
  try {
    assertShotScreenplayCoverage(shots.slice(0, 1), units, elements);
  } catch (error) {
    expect((error as ShotScreenplayCoverageError).canRepairBindings).toBe(false);
    expect((error as ShotScreenplayCoverageError).canRepairByAddingBindings).toBe(false);
  }
});

it('derives eligible coverage associations and exact protectors from stable references', () => {
  const shots: Pick<ShotPlanDraft, 'anchors'>[] = [
    {
      anchors: {
        coverageUnitIds: ['dialogue-unit'],
        scriptActionBlockIds: ['a'],
        scriptDialogueLineIds: [],
        scriptBeatIds: ['beat-a'],
      },
    },
    {
      anchors: {
        coverageUnitIds: ['action-unit'],
        scriptActionBlockIds: [],
        scriptDialogueLineIds: ['d'],
        scriptBeatIds: ['beat-d'],
      },
    },
  ];
  const units = [
    {
      coverageUnitId: 'action-unit',
      actionBlockIds: ['a'],
      dialogueLineIds: [],
      scriptBeatIds: ['beat-a'],
      required: true,
    },
    {
      coverageUnitId: 'dialogue-unit',
      actionBlockIds: [],
      dialogueLineIds: ['d'],
      scriptBeatIds: ['beat-d'],
      required: true,
    },
  ];
  let failure: unknown;
  try {
    assertShotScreenplayCoverage(shots, units, [{ elementId: 'a' }, { elementId: 'd' }]);
  } catch (error) {
    failure = error;
  }
  expect(failure).toMatchObject({
    canRepairBindings: true,
    repairContext: {
      shots: [
        { shotIndex: 0, eligibleUnitIndices: [0] },
        { shotIndex: 1, eligibleUnitIndices: [1] },
      ],
      requirements: [
        { unitIndex: 0, kind: 'action', elementIndex: 0, eligibleShotIndices: [0] },
        { unitIndex: 0, kind: 'beat', elementIndex: null, eligibleShotIndices: [0] },
        { unitIndex: 1, kind: 'dialogue', elementIndex: 1, eligibleShotIndices: [1] },
        { unitIndex: 1, kind: 'beat', elementIndex: null, eligibleShotIndices: [1] },
      ],
    },
  });
  expect(shots[0]!.anchors.coverageUnitIds).toEqual(['dialogue-unit']);
});
