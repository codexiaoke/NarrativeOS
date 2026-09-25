import { describe, expect, it } from 'vitest';
import { mediaGenerationExecutionInputSchema } from '@narrativeos/contracts';

import {
  compileSceneMediaGenerationHandoff,
  type SceneMediaHandoffCompilerInput,
} from './scene-media-generation-handoff';
import type { ProductionPromptSource } from './production-prompt-compiler';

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
  it('carries formal looks, staging and dialogue into separate text prompts without inventing reference images', () => {
    const input = compilerInput();
    const source = promptSource();
    const plan = input.shots.planVersions[0]!;
    const handoff = compileSceneMediaGenerationHandoff({
      ...input,
      creativeContext: source,
      shots: {
        ...input.shots,
        planVersions: [
          {
            ...plan,
            sound: { ...plan.sound, dialogueLineIds: [id(75)] },
            capabilityRequirement: { ...plan.capabilityRequirement, maximumReferenceCount: 0 },
          },
        ],
      },
    });
    expect(handoff.compilerVersion).toBe('nos.scene-media-handoff.compiler:v2');
    expect(handoff.readiness).toBe('ready');
    const image = handoff.units[0]!.textSpecification!;
    expect(image.prompts.image).toContain('窗台，手表留在此处');
    expect(image.prompts.image).toContain('蓝色油渍工装');
    expect(image.prompts.negative).toContain('不得把手表重新戴回手腕');
    expect(image.prompts.sound).toContain('顾鸣：那就把话说完。');
    expect(image.spatialLayout).toMatchObject({ spatialAxis: '门在左、窗在右，保持南侧机位。' });
    expect(image.spatialRepresentation).toBe('topological_text');
    expect(image.durationEvidence).toBe('planned');
    expect(image.referenceReadiness).toBe('needs_artifacts');
    expect(image.referenceSlots).toEqual([
      expect.objectContaining({ sourceVersionId: id(72), artifact: null, status: 'text_only' }),
    ]);
    expect(handoff.units[2]!.capabilityRequirement.controlCapabilities).not.toContain('end_frame');
    expect(handoff.units[2]!.referenceRequirement.requiredKinds).not.toContain('object');
    expect(handoff.units[2]!.textSpecification!.prompts.video).toContain('动作起止');
    expect(() =>
      mediaGenerationExecutionInputSchema.parse({
        adapter: {
          adapterId: 'test-offline',
          adapterVersion: '1',
          executionMode: 'local',
          maximumHeightPixels: 1080,
          maximumWidthPixels: 1920,
          maximumReferenceCount: 10,
          supportedControls: ['character_reference'],
          supportedTargetMedia: ['video'],
        },
        executionRequestId: id(96),
        generationHandoffContentHash: handoff.contentHash,
        generationHandoffVersionId: handoff.generationHandoffVersionId,
        projectId: input.projectId,
        unit: handoff.units[2],
      }),
    ).toThrow('Required references have text specifications but no actual artifacts.');
  });

  it('keeps character, setting and prop design in distinct prompt roles', () => {
    const input = compilerInput();
    const source = promptSource();
    const character = source.world.entities[0]!;
    const characterLook = source.visualBible.looks[0]!;
    const plan = input.shots.planVersions[0]!;
    const binding = plan.subjectBindings[0]!;
    const handoff = compileSceneMediaGenerationHandoff({
      ...input,
      creativeContext: {
        ...source,
        world: {
          ...source.world,
          entities: [
            character,
            { ...character, storyEntityId: id(61), displayName: '崖吊台' },
            { ...character, storyEntityId: id(62), displayName: '粮轮' },
          ],
        },
        visualBible: {
          ...source.visualBible,
          looks: [
            characterLook,
            {
              ...characterLook,
              storyEntityId: id(61),
              visualLookVersionId: id(73),
              kind: 'location',
              designIntent: '城墙外侧连着河谷',
            },
            {
              ...characterLook,
              storyEntityId: id(62),
              visualLookVersionId: id(74),
              kind: 'prop',
              designIntent: '木轮与单个吊钩',
            },
          ],
        },
      },
      shots: {
        ...input.shots,
        planVersions: [
          {
            ...plan,
            subjectBindings: [
              binding,
              { ...binding, storyEntityId: id(61), visualLookVersionId: id(73), role: 'secondary' },
              { ...binding, storyEntityId: id(62), visualLookVersionId: id(74), role: 'secondary' },
            ],
          },
        ],
      },
    });
    const prompt = handoff.units.find((unit) => unit.kind === 'shot_video')!.textSpecification!
      .prompts.video;
    expect(prompt).toContain('人物身份与装造：');
    expect(prompt).toContain('地点外观：\n崖吊台');
    expect(prompt).toContain('城墙外侧连着河谷');
    expect(prompt).toContain('道具形制与部件：\n粮轮');
    expect(prompt).toContain('木轮与单个吊钩');
    expect(prompt).not.toContain('人物外观约束：');
  });

  it('resolves requested first/last frame slots only from their exact formal panel artifacts', () => {
    const input = compilerInput();
    const plan = input.shots.planVersions[0]!;
    const artifact = {
      artifactId: id(90),
      mediaType: 'image/png' as const,
      sha256: 'a'.repeat(64),
      source: 'ai_generated' as const,
    };
    const handoff = compileSceneMediaGenerationHandoff({
      ...input,
      creativeContext: promptSource(),
      shots: {
        ...input.shots,
        planVersions: [
          {
            ...plan,
            capabilityRequirement: {
              ...plan.capabilityRequirement,
              controlCapabilities: ['start_frame', 'end_frame'],
            },
          },
        ],
      },
      panels: {
        ...input.panels,
        panelVersions: input.panels.panelVersions.map((panel, index) => ({
          ...panel,
          artifact: index === 0 ? artifact : null,
        })),
      },
    });
    expect(handoff.units[2]!.textSpecification!.referenceSlots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'start_frame',
          sourceVersionId: id(40),
          artifact,
          status: 'available',
        }),
        expect.objectContaining({
          role: 'end_frame',
          sourceVersionId: id(41),
          artifact: null,
          status: 'text_only',
        }),
      ]),
    );
    expect(
      handoff.units[0]!.textSpecification!.referenceSlots.some(
        (slot) => slot.role === 'start_frame',
      ),
    ).toBe(false);
  });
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

function promptSource(): ProductionPromptSource {
  return {
    currentProfile: { directingProfileVersionId: id(78) },
    upstream: {},
    scene: {
      stagingPlan: {
        stagingPlanVersionId: id(79),
        spatialAxis: '门在左、窗在右，保持南侧机位。',
        movements: [],
        spatialAnchors: [
          {
            spatialAnchorId: id(71),
            label: '窗台，手表留在此处',
            anchorKind: 'prop_position',
            storyEntityId: null,
          },
          {
            spatialAnchorId: id(73),
            label: '旧教室门口',
            anchorKind: 'entry',
            storyEntityId: null,
          },
        ],
        participants: [
          {
            storyEntityId: id(60),
            entryAnchorId: id(73),
            exitAnchorId: id(73),
            finalFacing: 'scene_front',
            initialFacing: 'camera_right',
            initialEyelineTargetEntityId: null,
          },
        ],
      },
    },
    script: {
      dialogueLines: [
        {
          dialogueLineId: id(75),
          scriptBeatId: id(76),
          order: 1,
          speakerCharacterId: id(60),
          text: '那就把话说完。',
          communicatedPropositionIds: [],
          deliveryIntent: '',
          emotionalIntent: '',
        },
      ],
    },
    world: {
      entities: [
        {
          storyEntityId: id(60),
          entityTypeId: 'nos.core.character',
          displayName: '顾鸣',
          description: '青年机工。',
          narrativeProfile: null,
        },
      ],
    },
    visualBible: {
      looks: [
        {
          storyEntityId: id(60),
          visualLookVersionId: id(72),
          kind: 'character',
          label: '下班工装',
          designIntent: '蓝色油渍工装',
          silhouette: '短发、结实体型',
          negativeConstraints: ['不得把手表重新戴回手腕'],
        },
      ],
      lookBindings: [],
      styleBible: {
        palette: [{ name: '偏暖自然色', hex: '#c2a36b', usage: '夕照墙面' }],
        compositionPrinciples: [],
        lightingPrinciples: ['窗外夕照'],
        negativeConstraints: [],
      },
    },
  };
}

it('carries reusable location design and current scene conditions into source-backed prompts', () => {
  const source = promptSource();
  const sceneDesign = {
    sourceDocumentId: id(91),
    sourceVersionId: id(92),
    stateFreshness: 'current' as const,
    unresolvedFacts: ['实际场地尺寸尚未量测'],
    props: [],
    location: {
      locationKey: 'old-classroom',
      locationName: '旧教室',
      description: '沿海废弃小学的旧教室',
      architecture: '砖墙与木屋架',
      materials: ['灰白剥落抹灰', '磨旧木板'],
      palette: ['灰蓝', '旧木褐'],
      spatialLayout: '北侧黑板、南侧入口、西侧窗台',
      entrances: ['南侧木门'],
      sightlines: ['门口可见西窗'],
      lightingRules: '西侧窗为主光入口',
      environmentRules: '盐风侵蚀窗框',
      immutableConstraints: ['入口和黑板保持南北对应'],
      unresolvedFacts: [],
    },
    sceneState: {
      sourceDocumentId: id(93),
      sourceVersionId: id(94),
      sourceSceneFingerprint: 'a'.repeat(64),
      episodeNumber: 1,
      sceneKey: 'classroom',
      locationKey: 'old-classroom',
      lighting: '傍晚逆光掠过课桌',
      weather: '雨后海风',
      setDressingChanges: ['门旁课桌移开半张桌宽'],
      characterStates: [],
      propStates: [],
      unresolvedFacts: [],
    },
  };
  const handoff = compileSceneMediaGenerationHandoff({
    ...compilerInput(),
    creativeContext: {
      ...source,
      script: {
        ...source.script,
        scenes: [
          {
            scriptSceneId: id(5),
            version: 1,
            order: 0,
            heading: '内景旧教室傍晚',
            entryText: '从门口进入',
            exitText: '仍留在教室',
            summary: '停下来把话说完',
            productionNotes: '',
            productionDesign: sceneDesign,
          },
        ],
      },
    },
  });
  for (const unit of handoff.units) {
    expect(unit.textSpecification?.sceneDesign).toEqual(sceneDesign);
    expect(unit.textSpecification?.compilerVersion).toBe('nos.production-prompt:v2');
    for (const prompt of [
      unit.textSpecification!.prompts.image,
      unit.textSpecification!.prompts.video,
    ]) {
      expect(prompt).toContain('北侧黑板、南侧入口、西侧窗台');
      expect(prompt).toContain('灰白剥落抹灰');
      expect(prompt).toContain('雨后海风');
      expect(prompt).toContain('傍晚逆光掠过课桌');
      expect(prompt).toContain('门旁课桌移开半张桌宽');
    }
    expect(unit.textSpecification?.unresolvedFacts).toContain('实际场地尺寸尚未量测');
    expect(unit.textSpecification?.referenceSlots.every((slot) => slot.artifact === null)).toBe(
      true,
    );
  }
});
