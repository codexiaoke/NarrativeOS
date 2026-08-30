import { describe, expect, it } from 'vitest';

import {
  compileSceneMediaGenerationHandoff,
  type SceneMediaHandoffCompilerInput,
} from './scene-media-generation-handoff';

const id = (suffix: number) => `00000000-0000-4000-8000-${suffix.toString().padStart(12, '0')}`;

function compilerInput(): SceneMediaHandoffCompilerInput {
  return {
    continuity: {
      currentReport: {
        continuityReportVersionId: id(30),
        overallResult: 'pass' as const,
        shotSequenceVersionId: id(20),
        timingPlanVersionId: id(21),
      },
    },
    createdAt: '2026-08-30T04:00:00.000Z',
    deliveryClassification: {
      deliveryClassificationVersionId: id(1),
      privacy: 'cloud-allowed' as const,
    },
    ids: { generationHandoffId: id(2), generationHandoffVersionId: id(3) },
    parent: null,
    panels: {
      currentTiming: {
        frameRate: { denominator: 1, numerator: 24 },
        items: [
          {
            durationFrames: 72,
            panelVersionIds: [id(40), id(41)],
            recordEndFrameExclusive: 72,
            recordStartFrame: 0,
            sequenceItemId: id(22),
            shotPlanVersionId: id(10),
            transitionInFrames: 0,
            transitionOutFrames: 0,
          },
        ],
        scriptSceneRef: { scriptSceneId: id(5), version: 1 },
        shotSequenceVersionId: id(20),
        timingPlanVersionId: id(21),
      },
      panelVersions: [
        {
          actionState: '顾鸣把船票翻到背面。',
          caption: '船票背面露出父亲的签名。',
          framing: {
            angleConceptId: null,
            cameraState: '手部特写，票面占据画面中心。',
            compositionConceptIds: [],
            scaleConceptId: id(50),
          },
          panelVersionId: id(40),
          relativeFrame: 0,
          shotPlanVersionId: id(10),
        },
        {
          actionState: '顾鸣抬头看向档案室门外。',
          caption: '汽笛声中，他意识到有人靠近。',
          framing: {
            angleConceptId: null,
            cameraState: '中近景，焦点从船票转到顾鸣的眼睛。',
            compositionConceptIds: [],
            scaleConceptId: id(51),
          },
          panelVersionId: id(41),
          relativeFrame: 48,
          shotPlanVersionId: id(10),
        },
      ],
      state: 'ready' as const,
    },
    projectId: id(4),
    reason: '这场戏已经确认，准备关键画面和视频镜头。',
    shots: {
      currentSequence: {
        items: [
          {
            ordinal: 0,
            productionCode: 'SH001',
            sequenceItemId: id(22),
            shotPlanVersionId: id(10),
            targetDurationFrames: 72,
            transitionIn: 'none' as const,
            transitionOut: 'cut' as const,
          },
        ],
        scriptSceneRef: { scriptSceneId: id(5), version: 1 },
        shotSequenceVersionId: id(20),
        validationReport: { readiness: 'ready' as const },
      },
      planVersions: [
        {
          camera: {
            angleConceptId: null,
            axisStrategy: 'preserve' as const,
            cameraHeight: 'eye_level' as const,
            compositionConceptIds: [],
            depthOfFieldIntent: '浅景深，先看清票面，再拉到眼神。',
            focusTarget: { targetId: id(60), targetKind: 'story_entity' as const },
            lensIntent: '50mm 贴近人物，但不变形。',
            movementConceptIds: [],
            scaleConceptId: id(61),
            screenDirection: 'left_to_right' as const,
          },
          capabilityRequirement: {
            cancellation: 'required' as const,
            controlCapabilities: ['character_reference' as const],
            heightPixels: 1080,
            maximumReferenceCount: 5,
            privacy: 'cloud_allowed' as const,
            targetMedia: 'video' as const,
            widthPixels: 1920,
          },
          emotionalTarget: '迟疑转为警觉。',
          lockSet: {
            lockedDimensions: ['look'],
            lockedReferenceIds: [id(70)],
          },
          performanceActions: ['拇指压住票角', '听到脚步后快速抬眼'],
          purpose: '让船票从普通物件变成威胁逼近的证据。',
          shotPlanVersionId: id(10),
          sound: {
            ambienceIntent: '远处汽笛和旧风扇低鸣。',
            audiblePerspective: 'subjective' as const,
            dialogueLineIds: [],
            postLapFrames: 0,
            preLapFrames: 0,
            silenceRequired: false,
            soundIntents: ['脚步声从门外逐渐接近'],
          },
          spatialAnchorIds: [id(71)],
          subjectBindings: [
            {
              lookBindingVersionId: null,
              role: 'primary' as const,
              storyEntityId: id(60),
              visualLookVersionId: id(72),
            },
          ],
          validationReport: { readiness: 'ready' as const },
        },
      ],
      state: 'ready' as const,
    },
  };
}

describe('compileSceneMediaGenerationHandoff', () => {
  it('compiles formal panels into image units and the occurrence into a video unit', () => {
    const handoff = compileSceneMediaGenerationHandoff(compilerInput());

    expect(handoff.readiness).toBe('ready');
    expect(handoff.units.map((unit) => unit.kind)).toEqual([
      'panel_image',
      'panel_image',
      'shot_video',
    ]);
    expect(handoff.units[2]?.durationFrames).toBe(72);
    expect(handoff.units[0]?.intent.actionState).toContain('船票');
    expect(handoff.upstream.storyboardPanelVersionIds).toEqual([id(40), id(41)]);
  });

  it('produces the same content hash for the same formal creative facts', () => {
    const first = compileSceneMediaGenerationHandoff(compilerInput());
    const second = compileSceneMediaGenerationHandoff({
      ...compilerInput(),
      createdAt: '2026-08-30T05:00:00.000Z',
      ids: { generationHandoffId: id(80), generationHandoffVersionId: id(81) },
      reason: '再确认一次这场戏的生成准备。',
    });

    expect(second.contentHash).toBe(first.contentHash);
    expect(second.units.map((unit) => unit.unitId)).toEqual(first.units.map((unit) => unit.unitId));
  });

  it('keeps the handoff blocked when continuity has not been checked', () => {
    const handoff = compileSceneMediaGenerationHandoff({
      ...compilerInput(),
      continuity: { currentReport: null },
    });

    expect(handoff.readiness).toBe('blocked');
    expect(handoff.blockers.map((item) => item.code)).toContain('MISSING_CONTINUITY_REPORT');
  });

  it('tightens units to local execution and reports an inconsistent shot contract', () => {
    const base = compilerInput();
    const handoff = compileSceneMediaGenerationHandoff({
      ...base,
      deliveryClassification: { ...base.deliveryClassification, privacy: 'local-only' },
    });

    expect(handoff.readiness).toBe('blocked');
    expect(handoff.blockers.map((item) => item.code)).toContain('PRIVACY_CONFLICT');
    expect(handoff.units.every((unit) => unit.capabilityRequirement.privacy === 'local_only')).toBe(
      true,
    );
  });
});
