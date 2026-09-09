import { describe, expect, it } from 'vitest';
import { compileShotStagingContext } from './shot-staging-context';
import { collectSceneShotSubjectEntityIds } from '../domain/shot-subjects';

function fixture(): Parameters<typeof compileShotStagingContext>[0] {
  return {
    subjects: [
      { storyEntityId: 'actor', name: '小林' },
      { storyEntityId: 'shop', name: '修伞铺' },
      { storyEntityId: 'key', name: '黄铜钥匙' },
    ],
    beatIds: ['arrival', 'return-key'],
    elements: [
      { elementId: 'enter', kind: 'action', text: '小林推门进来。', scriptBeatId: 'arrival' },
      {
        elementId: 'place',
        kind: 'action',
        text: '小林走到柜台，将钥匙放上。',
        scriptBeatId: 'return-key',
      },
    ],
    staging: {
      spatialAxis: '门口到柜台构成主轴，摄影位于轴线同侧。',
      spatialAnchors: [
        { spatialAnchorId: 'door', storyEntityId: 'shop', label: '门槛外', anchorKind: 'entry' },
        { spatialAnchorId: 'counter', storyEntityId: 'shop', label: '柜台前', anchorKind: 'zone' },
      ],
      participants: [
        {
          storyEntityId: 'actor',
          entryAnchorId: 'door',
          exitAnchorId: 'counter',
          initialFacing: 'scene_back',
          finalFacing: 'camera_left',
          initialEyelineTargetEntityId: 'key',
        },
      ],
      movements: [
        {
          movementId: 'second',
          storyEntityId: 'actor',
          fromAnchorId: 'door',
          toAnchorId: 'counter',
          order: 20,
          scriptBeatId: 'return-key',
          scriptActionBlockId: 'place',
          description: '走向柜台后放钥匙',
          interactionEntityId: 'key',
        },
        {
          movementId: 'first',
          storyEntityId: 'actor',
          fromAnchorId: 'door',
          toAnchorId: 'door',
          order: 0,
          scriptBeatId: 'arrival',
          scriptActionBlockId: 'enter',
          description: '推开门',
          interactionEntityId: null,
        },
      ],
    },
  };
}

describe('formal staging projection for shot creation', () => {
  it('retains authored order, axis, facing, gaze and exact source action with stable source indices', () => {
    const input = fixture();
    const before = structuredClone(input);
    const result = compileShotStagingContext(input);
    expect(result.spatialAxis).toBe(input.staging.spatialAxis);
    expect(result.movements.map((item) => [item.index, item.order, item.beatIndex])).toEqual([
      [1, 0, 0],
      [0, 20, 1],
    ]);
    expect(result.movements[0]).toMatchObject({
      sourceAction: { index: 0, text: '小林推门进来。' },
      subjectName: '小林',
      fromAnchor: { index: 0, label: '门槛外', subjectName: '修伞铺' },
    });
    expect(result.movements[1]).toMatchObject({
      sourceAction: { index: 1, text: '小林走到柜台，将钥匙放上。' },
      interactionSubjectIndex: 2,
      toSpatialAnchorIndex: 1,
    });
    expect(result.participants[0]).toMatchObject({
      initialFacing: 'scene_back',
      finalFacing: 'camera_left',
      initialEyelineSubjectIndex: 2,
      entrySpatialAnchorIndex: 0,
      exitSpatialAnchorIndex: 1,
    });
    expect(input).toEqual(before);
  });

  it('keeps gaze and interaction entities after existing subjects without duplicating or losing references', () => {
    const staging = fixture().staging;
    expect(collectSceneShotSubjectEntityIds(staging)).toEqual(['actor', 'shop', 'key']);
    staging.movements[0]!.interactionEntityId = 'another-prop';
    expect(collectSceneShotSubjectEntityIds(staging)).toEqual([
      'actor',
      'shop',
      'key',
      'another-prop',
    ]);
  });

  it('rejects missing or wrong-kind formal references instead of providing misleading context', () => {
    const wrongBeat = fixture();
    wrongBeat.staging.movements[0]!.scriptBeatId = 'arrival';
    expect(() => compileShotStagingContext(wrongBeat)).toThrow('action in its stated beat');
    const wrongKind = fixture();
    wrongKind.elements = wrongKind.elements.map((item) => ({ ...item, kind: 'dialogue' }));
    expect(() => compileShotStagingContext(wrongKind)).toThrow('action in its stated beat');
    const missingGaze = fixture();
    missingGaze.staging.participants[0]!.initialEyelineTargetEntityId = 'missing';
    expect(() => compileShotStagingContext(missingGaze)).toThrow('initial eyeline target');
    const missingInteraction = fixture();
    missingInteraction.staging.movements[0]!.interactionEntityId = 'missing';
    expect(() => compileShotStagingContext(missingInteraction)).toThrow('interaction target');
  });
});
