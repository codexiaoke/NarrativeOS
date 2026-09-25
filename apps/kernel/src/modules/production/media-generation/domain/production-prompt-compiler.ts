import {
  productionPromptSpecificationSchema,
  type ProductionPromptSpecification,
  type ProductionPromptSubject,
  type ProductionReferenceSlot,
  type SceneMediaGenerationUnit,
  type ShotPlanVersion,
  type StoryboardPanelVersion,
  type StagingPlanVersion,
  type ProductionCreativeSource,
} from '@narrativeos/contracts';
import type {
  ProductionScript,
  ProductionVisuals,
  ProductionWorld,
} from '../../source/production-context';

export interface ProductionPromptSource {
  readonly currentProfile: { readonly directingProfileVersionId: string } | null;
  readonly scene: {
    readonly stagingPlan: Pick<
      StagingPlanVersion,
      'stagingPlanVersionId' | 'movements' | 'participants' | 'spatialAnchors' | 'spatialAxis'
    > | null;
  };
  readonly script: Pick<ProductionScript, 'dialogueLines'> &
    Partial<Pick<ProductionScript, 'scenes'>>;
  readonly upstream: { readonly creativeSource?: ProductionCreativeSource | undefined };
  readonly visualBible: ProductionVisuals;
  readonly world: ProductionWorld;
}

export function compileProductionPrompt(input: {
  readonly scriptSceneId: string;
  readonly source: ProductionPromptSource;
  readonly unit: SceneMediaGenerationUnit;
  readonly plan: Pick<ShotPlanVersion, 'subjectBindings' | 'sound' | 'spatialAnchorIds'> &
    Partial<Pick<ShotPlanVersion, 'anchors' | 'continuityIntents' | 'upstream'>>;
  readonly panels: readonly (Pick<StoryboardPanelVersion, 'panelVersionId' | 'relativeFrame'> &
    Partial<Pick<StoryboardPanelVersion, 'artifact'>>)[];
}): ProductionPromptSpecification {
  const { source, unit, plan } = input;
  const sceneDesign = source.script.scenes?.find(
    (scene) => scene.scriptSceneId === input.scriptSceneId,
  )?.productionDesign;
  const staging = source.scene.stagingPlan;
  if (staging === null)
    throw new Error('A source-backed prompt requires the adopted staging plan.');
  if (plan.upstream && plan.upstream.stagingPlanVersionId !== staging.stagingPlanVersionId) {
    throw new Error('Shot and prompt must reference the same adopted staging version.');
  }
  const subjects: ProductionPromptSubject[] = plan.subjectBindings.map((binding) => {
    const look = source.visualBible.looks.find(
      (item) =>
        item.visualLookVersionId === binding.visualLookVersionId &&
        item.storyEntityId === binding.storyEntityId,
    );
    const entity = source.world.entities.find(
      (item) => item.storyEntityId === binding.storyEntityId,
    );
    if (look === undefined || entity === undefined)
      throw new Error('A bound shot subject is missing from the formal visual source.');
    return {
      storyEntityId: binding.storyEntityId,
      visualLookVersionId: binding.visualLookVersionId,
      lookBindingVersionId: binding.lookBindingVersionId,
      kind: look.kind,
      name: entity.displayName,
      description: entity.description,
      label: look.label,
      designIntent: look.designIntent,
      silhouette: look.silhouette,
      negativeConstraints: look.negativeConstraints,
    };
  });
  const dialogueIds = new Set(plan.sound.dialogueLineIds);
  const dialogue = source.script.dialogueLines
    .filter((line) => dialogueIds.has(line.dialogueLineId))
    .map((line) => ({
      dialogueLineId: line.dialogueLineId,
      speakerCharacterId: line.speakerCharacterId,
      speaker:
        source.world.entities.find((entity) => entity.storyEntityId === line.speakerCharacterId)
          ?.displayName ?? '未定位人物',
      text: line.text,
    }));
  if (dialogue.length !== dialogueIds.size)
    throw new Error('A prompt dialogue anchor is missing from the formal screenplay.');
  const referenceSlots: ProductionReferenceSlot[] = subjects.map((subject) => ({
    role:
      subject.kind === 'character'
        ? 'character_look'
        : subject.kind === 'location'
          ? 'environment'
          : 'object',
    sourceVersionId: subject.visualLookVersionId,
    label: `${subject.name}：${subject.label}`,
    required: true,
    artifact: null,
    status: 'text_only',
  }));
  const panels = input.panels.toSorted((a, b) => a.relativeFrame - b.relativeFrame);
  if (unit.kind === 'shot_video') {
    for (const role of ['start_frame', 'end_frame'] as const) {
      if (!unit.capabilityRequirement.controlCapabilities.includes(role)) continue;
      const panel = role === 'start_frame' ? panels[0] : panels.at(-1);
      if (panel === undefined) throw new Error('A requested frame reference has no formal Panel.');
      referenceSlots.push({
        role,
        sourceVersionId: panel.panelVersionId,
        label: role === 'start_frame' ? '正式首帧关键画面' : '正式末帧关键画面',
        required: true,
        artifact: panel.artifact ?? null,
        status: panel.artifact ? 'available' : 'text_only',
      });
    }
  }
  const continuity = plan.continuityIntents ?? [];
  const style = source.visualBible.projectProfile ?? null;
  const negative = [
    ...new Set([
      ...source.visualBible.styleBible.negativeConstraints,
      ...subjects.flatMap((subject) => subject.negativeConstraints),
    ]),
  ];
  const visibleAnchors = staging.spatialAnchors.filter((anchor) =>
    plan.spatialAnchorIds.includes(anchor.spatialAnchorId),
  );
  const subjectText = (kind: ProductionPromptSubject['kind']) =>
    subjects
      .filter((subject) => subject.kind === kind)
      .map(
        (subject) =>
          `${subject.name}（${subject.label}）：${subject.designIntent}；${subject.silhouette}`,
      )
      .join('\n');
  const characterText = subjectText('character');
  const locationText = subjectText('location');
  const propText = subjectText('prop');
  const styleText = [
    style
      ? `${style.visualMedium}；${style.renderTechnique}；${style.styleFamily}；${style.realismLevel}；${style.paletteMood}`
      : '',
    ...source.visualBible.styleBible.palette.map(
      (color) => `${color.name} ${color.hex}：${color.usage}`,
    ),
    ...source.visualBible.styleBible.lightingPrinciples,
    ...source.visualBible.styleBible.compositionPrinciples,
  ]
    .filter(Boolean)
    .join('；');
  const layoutText = `空间轴线：${staging.spatialAxis}\n本镜空间锚点：${visibleAnchors.map((anchor) => anchor.label).join('；')}`;
  const location = sceneDesign?.location;
  const sceneState = sceneDesign?.sceneState;
  const sceneDesignText = [
    location === null || location === undefined
      ? ''
      : [
          `固定地点：${location.locationName}。${location.description}。${location.architecture}`,
          `材质与色彩：${location.materials.join('；')}；${location.palette.join('；')}`,
          `固定布局：${location.spatialLayout}；入口：${location.entrances.join('；')}；视线：${location.sightlines.join('；')}`,
          `光线与环境规则：${location.lightingRules}；${location.environmentRules}`,
          `地点不可变化约束：${location.immutableConstraints.join('；')}`,
        ].join('\n'),
    sceneState === null || sceneState === undefined
      ? ''
      : [
          `本场灯光：${sceneState.lighting}；天气：${sceneState.weather}`,
          `本场布景变化：${sceneState.setDressingChanges.join('；')}`,
        ].join('\n'),
  ]
    .filter(Boolean)
    .join('\n');
  const continuityText = continuity
    .map(
      (item) =>
        `${item.dimension}：${item.entryState ?? '未确定'} → ${item.exitState ?? '未确定'}（${item.transition}）`,
    )
    .join('\n');
  const prompts = {
    image: [
      '影视关键画面。表现当前静态状态；不要把同一镜头的多个时间状态画成拼图。',
      characterText ? `人物身份与装造：\n${characterText}` : '',
      locationText ? `地点外观：\n${locationText}` : '',
      propText ? `道具形制与部件：\n${propText}` : '',
      styleText ? `视觉风格：${styleText}` : '',
      layoutText,
      sceneDesignText,
      `画面状态：${unit.intent.actionState}`,
      `构图与摄影：${unit.intent.cameraIntent}`,
      `画面说明：${unit.intent.caption}`,
      `情绪：${unit.intent.emotionalTarget}`,
      negative.length > 0 ? `必须遵守的视觉约束：${negative.join('；')}` : '',
      '不要添加字幕、水印或界面。剧情实物上的文字依正式画面设计保留。',
    ]
      .filter(Boolean)
      .join('\n'),
    video: [
      `导演目的：${unit.intent.purpose}`,
      `动作起止：${unit.intent.actionState}`,
      `表演：${unit.intent.performanceActions.join('；')}`,
      `摄影机与焦点：${unit.intent.cameraIntent}`,
      layoutText,
      sceneDesignText,
      `连续状态：\n${continuityText}`,
      characterText ? `人物身份与装造：\n${characterText}` : '',
      locationText ? `地点外观：\n${locationText}` : '',
      propText ? `道具形制与部件：\n${propText}` : '',
      style?.motionStyle ? `运动风格：${style.motionStyle}` : '',
      '以上是文字预演设计；计划帧数不能作为已实测表演或视频时长。',
    ]
      .filter(Boolean)
      .join('\n'),
    negative,
    sound:
      [
        ...unit.intent.soundIntents,
        ...dialogue.map((line) => `${line.speaker}：${line.text}`),
      ].join('\n') || '无独立声音要求。',
  };
  return productionPromptSpecificationSchema.parse({
    compilerVersion: 'nos.production-prompt:v2',
    source: {
      creativeDocumentVersionIds:
        source.upstream.creativeSource?.documents.map((document) => document.versionId) ?? [],
      directingProfileVersionId: source.currentProfile?.directingProfileVersionId ?? null,
      stagingPlanVersionId: staging.stagingPlanVersionId,
    },
    subjects,
    visualStyle: style,
    ...(sceneDesign === undefined ? {} : { sceneDesign }),
    spatialLayout: {
      movements: staging.movements,
      participants: staging.participants,
      spatialAnchors: staging.spatialAnchors,
      spatialAxis: staging.spatialAxis,
    },
    spatialRepresentation: 'topological_text',
    continuity,
    dialogue,
    prompts,
    referenceSlots,
    referenceReadiness: referenceSlots.some((slot) => slot.required && slot.artifact === null)
      ? 'needs_artifacts'
      : 'ready',
    durationEvidence: 'planned',
    unresolvedFacts: [
      ...(sceneDesign?.unresolvedFacts ?? []),
      '空间锚点和走位是已采用的文字调度；尚不能当作量测后的几何布局、深度或姿态控制图。',
      ...(subjects.some(
        (subject) =>
          subject.kind === 'location' && subject.silhouette === '尚未建立独立地点视觉设计。',
      )
        ? ['地点尚无独立视觉设计，需要补充建筑、材质、光线、固定陈设与可复用布局。']
        : []),
    ],
  });
}
