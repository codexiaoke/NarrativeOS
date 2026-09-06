import type { SceneMediaGenerationUnit } from './media-generation-handoff';
import type { ProductionReferenceSlot } from './production-prompt';
import type { WorkflowManifest } from './workflow-catalog';

type InputSlot = WorkflowManifest['inputSlots'][number];
type FrameRate = SceneMediaGenerationUnit['frameRate'];

/** Host-probed, hash-bound evidence. Model assertions are not media metadata. */
export interface ProductionInputArtifactEvidence {
  readonly artifactId: string;
  readonly sha256: string;
  readonly state: 'active' | 'trashed';
  readonly mediaType: string;
  readonly widthPixels: number | null;
  readonly heightPixels: number | null;
  readonly frameRate: FrameRate | null;
  readonly frameCount: number | null;
  readonly sourceVersionIds: readonly string[];
  readonly semanticKind: 'reference_image' | 'layout' | 'pose' | 'depth' | 'camera_path' | 'audio';
}

export interface ProductionControlBinding {
  readonly slotId: 'layout' | 'pose' | 'depth' | 'camera_path' | 'audio';
  readonly artifactId: string;
  readonly sha256: string;
  /** Static controls require an explicit, authored decision; text topology is not a control. */
  readonly temporalMode: 'static' | 'per_frame';
}

export interface ProductionInputIssue {
  readonly code: string;
  readonly slotId: string | null;
  readonly message: string;
}

export interface ProductionInputBindingPlan {
  readonly slotId: string;
  readonly required: boolean;
  readonly purpose: string;
  readonly sources: readonly { sourceVersionId: string; label: string }[];
  readonly artifacts: readonly { artifactId: string; sha256: string }[];
  readonly port: Pick<InputSlot, 'nodeId' | 'inputName' | 'valueType'> | null;
  readonly scalarValue?: string | number;
}

const slotByRole: Record<ProductionReferenceSlot['role'], string> = {
  character_look: 'character_reference',
  environment: 'location_reference',
  object: 'object_reference',
  start_frame: 'start_frame',
  end_frame: 'end_frame',
};
const controlPurposes: Record<ProductionControlBinding['slotId'], string> = {
  layout: '与正式调度一致的几何布局控制；拓扑文字尚不是控制图。',
  pose: '人物骨架与动作节拍控制；不得以人物外观图替代。',
  depth: '与机位、遮挡和空间一致的深度控制。',
  camera_path: '与正式镜头一致的相机路径及时间采样。',
  audio: '与对白、停顿及计划帧率对应的声音输入。',
};

/** Pure offline compilation: no upload, graph submission, media synthesis or guessed files. */
export function compileProductionInputPlan(input: {
  readonly unit: SceneMediaGenerationUnit;
  readonly sourceCurrent: boolean;
  readonly workflow?: Pick<WorkflowManifest, 'capability' | 'inputSlots'>;
  readonly artifactEvidence?: readonly ProductionInputArtifactEvidence[];
  readonly controlBindings?: readonly ProductionControlBinding[];
  readonly seed?: number;
}) {
  const { unit, workflow } = input;
  const specification = unit.textSpecification;
  const issues: ProductionInputIssue[] = [];
  const bindings: ProductionInputBindingPlan[] = [];
  const addIssue = (code: string, slotId: string | null, message: string) =>
    issues.push({ code, slotId, message });
  const portFor = (slotId: string) => {
    const slot = workflow?.inputSlots.find((item) => item.slotId === slotId);
    return slot
      ? { nodeId: slot.nodeId, inputName: slot.inputName, valueType: slot.valueType }
      : null;
  };
  if (!input.sourceCurrent)
    addIssue('SOURCE_STALE', null, '上游已有修改，必须重新编译当前镜头与文字规格。');
  if (!specification) addIssue('TEXT_SPECIFICATION_MISSING', null, '缺少正式文字规格。');
  if (!workflow)
    addIssue('WORKFLOW_UNSELECTED', null, '尚未选定工作流；输入要求可读，但未解析到真实图端口。');
  if (workflow) {
    for (const slotId of [
      'positive_prompt',
      ...(unit.kind === 'shot_video' ? ['duration_frames', 'frame_rate'] : []),
    ])
      if (!workflow.inputSlots.some((slot) => slot.slotId === slotId))
        addIssue(
          'INPUT_PORT_MISSING',
          slotId,
          '正式提示或镜头时钟没有对应工作流端口，不能依赖未核对的模板常量。',
        );
    const capability = workflow.capability;
    const requirement = unit.capabilityRequirement;
    if (!capability.targetMedia.includes(requirement.targetMedia))
      addIssue('TARGET_UNSUPPORTED', null, '工作流不支持此镜头的输出媒介。');
    if (
      requirement.widthPixels > capability.maximumWidthPixels ||
      requirement.heightPixels > capability.maximumHeightPixels
    )
      addIssue('RESOLUTION_UNSUPPORTED', null, '工作流分辨率上限不足。');
    if (!capability.privacyModes.includes(requirement.privacy))
      addIssue('PRIVACY_UNSUPPORTED', null, '工作流不满足项目隐私要求。');
    for (const control of requirement.controlCapabilities)
      if (!capability.controlCapabilities.includes(control))
        addIssue('CONTROL_UNSUPPORTED', control, '工作流没有声明所需控制能力。');
  }
  const groups = new Map<string, ProductionReferenceSlot[]>();
  for (const reference of specification?.referenceSlots ?? []) {
    const slotId = slotByRole[reference.role];
    groups.set(slotId, [...(groups.get(slotId) ?? []), reference]);
  }
  for (const [slotId, references] of groups) {
    const required = references.some((reference) => reference.required);
    const artifacts = references.flatMap((reference) =>
      reference.artifact ? [reference.artifact] : [],
    );
    bindings.push({
      slotId,
      required,
      purpose: references.map((reference) => reference.label).join('；'),
      sources: references.map((reference) => ({
        sourceVersionId: reference.sourceVersionId,
        label: reference.label,
      })),
      artifacts: artifacts.map(({ artifactId, sha256 }) => ({ artifactId, sha256 })),
      port: portFor(slotId),
    });
    for (const reference of references) {
      if (!reference.artifact) {
        if (reference.required)
          addIssue(
            'REFERENCE_MISSING',
            slotId,
            `${reference.label}只有文字设计，缺少已绑定的真实参考图。`,
          );
        continue;
      }
      const evidence = verifyArtifact(slotId, reference.artifact, reference.sourceVersionId);
      if (!evidence) continue;
      if (!evidence.mediaType.startsWith('image/') || evidence.semanticKind !== 'reference_image')
        addIssue(
          'REFERENCE_TYPE_MISMATCH',
          slotId,
          '参考槽需要实际参考图，不能用声音、视频或控制素材替代。',
        );
      verifyDimensions(slotId, evidence, slotId === 'start_frame' || slotId === 'end_frame');
    }
  }
  const controlIds = new Set<string>([
    ...unit.capabilityRequirement.controlCapabilities,
    ...(workflow?.inputSlots.map((slot) => slot.slotId) ?? []),
  ]);
  for (const control of unit.capabilityRequirement.controlCapabilities)
    if (Object.values(slotByRole).includes(control) && !groups.has(control))
      addIssue(
        'REFERENCE_MISSING',
        control,
        '镜头要求此参考控制，但文字规格没有对应版本化参考槽。',
      );
  for (const slotId of controlIds) {
    if (!(slotId in controlPurposes)) continue;
    const controlId = slotId as ProductionControlBinding['slotId'];
    const supplied = input.controlBindings?.filter((binding) => binding.slotId === slotId) ?? [];
    const required =
      unit.capabilityRequirement.controlCapabilities.some((control) => control === slotId) ||
      workflow?.inputSlots.some((slot) => slot.slotId === slotId && slot.required) === true;
    bindings.push({
      slotId,
      required,
      purpose: controlPurposes[controlId],
      sources: [{ sourceVersionId: unit.shotPlanVersionId, label: '正式镜头控制依据' }],
      artifacts: supplied.map(({ artifactId, sha256 }) => ({ artifactId, sha256 })),
      port: portFor(slotId),
    });
    if (required && supplied.length === 0)
      addIssue('CONTROL_MISSING', slotId, controlPurposes[controlId]);
    for (const binding of supplied) {
      const evidence = verifyArtifact(slotId, binding, unit.shotPlanVersionId);
      if (!evidence) continue;
      if (evidence.semanticKind !== controlId)
        addIssue('CONTROL_TYPE_MISMATCH', slotId, '素材的已验证控制类型与输入槽不符。');
      const mediaMatches =
        controlId === 'audio'
          ? evidence.mediaType.startsWith('audio/')
          : controlId === 'camera_path'
            ? evidence.mediaType === 'application/json'
            : /^(image|video)\//u.test(evidence.mediaType);
      if (!mediaMatches)
        addIssue('CONTROL_MEDIA_MISMATCH', slotId, '素材的实测媒体类型不适用于此控制输入。');
      if (['layout', 'pose', 'depth'].includes(slotId)) verifyDimensions(slotId, evidence, true);
      if (binding.temporalMode === 'per_frame') {
        if (!unit.durationFrames || !evidence.frameRate || !evidence.frameCount) {
          addIssue('CONTROL_TIMING_UNVERIFIED', slotId, '逐帧控制缺少目标时钟或实测帧率／帧数。');
        } else {
          if (
            evidence.frameRate.numerator * unit.frameRate.denominator !==
            unit.frameRate.numerator * evidence.frameRate.denominator
          )
            addIssue(
              'CONTROL_FRAME_RATE_MISMATCH',
              slotId,
              '控制素材帧率与镜头时钟不一致，不能隐式重采样。',
            );
          if (evidence.frameCount < unit.durationFrames)
            addIssue('CONTROL_FRAMES_INSUFFICIENT', slotId, '控制素材不足以覆盖镜头全部计划帧。');
        }
      }
    }
  }
  const values: Record<string, string | number | undefined> = {
    positive_prompt: specification?.prompts[unit.kind === 'shot_video' ? 'video' : 'image'],
    negative_prompt: specification?.prompts.negative.join(', '),
    width: unit.capabilityRequirement.widthPixels,
    height: unit.capabilityRequirement.heightPixels,
    duration_frames: unit.durationFrames ?? undefined,
    frame_rate: unit.frameRate.numerator / unit.frameRate.denominator,
    seed: input.seed,
  };
  for (const slot of workflow?.inputSlots ?? []) {
    const existing = bindings.find((binding) => binding.slotId === slot.slotId);
    if (!existing) {
      const scalarValue = values[slot.slotId];
      bindings.push({
        slotId: slot.slotId,
        required: slot.required,
        purpose: '从正式镜头及文字规格编译',
        sources: [],
        artifacts: [],
        port: portFor(slot.slotId),
        ...(scalarValue === undefined ? {} : { scalarValue }),
      });
    }
  }
  for (const binding of bindings) {
    if (!workflow) continue;
    if (!binding.port) {
      if (binding.required || binding.artifacts.length > 0)
        addIssue('INPUT_PORT_MISSING', binding.slotId, '工作流没有此参考／控制的真实输入端口。');
      continue;
    }
    if (binding.scalarValue === undefined && binding.artifacts.length === 0)
      addIssue(
        binding.required ? 'INPUT_UNBOUND' : 'OPTIONAL_INPUT_UNBOUND',
        binding.slotId,
        '此端口未绑定，不能保留模板中的旧值或旧素材。',
      );
    if (
      binding.artifacts.length > 0 &&
      !['artifact', 'artifact_list'].includes(binding.port.valueType)
    )
      addIssue('INPUT_PORT_TYPE_MISMATCH', binding.slotId, '素材无法绑定到声明的标量端口。');
    if (binding.port.valueType === 'artifact' && binding.artifacts.length > 1)
      addIssue(
        'INPUT_CARDINALITY_MISMATCH',
        binding.slotId,
        '单素材端口不能静默只取多个人物／参考中的第一张。',
      );
    if (
      binding.scalarValue !== undefined &&
      (typeof binding.scalarValue === 'string'
        ? binding.port.valueType !== 'text'
        : !['integer', 'number'].includes(binding.port.valueType))
    )
      addIssue('INPUT_PORT_TYPE_MISMATCH', binding.slotId, '编译出的标量与端口类型不符。');
  }
  const uniqueArtifacts = new Set(
    bindings.flatMap((binding) => binding.artifacts.map((artifact) => artifact.artifactId)),
  );
  if (workflow && uniqueArtifacts.size > workflow.capability.maximumReferenceCount)
    addIssue('REFERENCE_CAPACITY_EXCEEDED', null, '实际素材数超过工作流能力。');
  return {
    compilerVersion: 'nos.production-input-plan:v1' as const,
    source: {
      unitId: unit.unitId,
      shotPlanVersionId: unit.shotPlanVersionId,
      panelVersionIds: unit.panelVersionIds,
      textSource: specification?.source ?? null,
    },
    target: {
      kind: unit.kind,
      widthPixels: unit.capabilityRequirement.widthPixels,
      heightPixels: unit.capabilityRequirement.heightPixels,
      frameRate: unit.frameRate,
      durationFrames: unit.durationFrames,
      durationEvidence: 'planned' as const,
    },
    spatialRepresentation: specification?.spatialRepresentation ?? null,
    status:
      issues.length === 0 ? ('ready_for_adapter_validation' as const) : ('incomplete' as const),
    bindings,
    issues,
    mediaGenerated: false as const,
  };

  function verifyArtifact(
    slotId: string,
    artifact: { artifactId: string; sha256: string },
    sourceVersionId: string,
  ) {
    const evidence = input.artifactEvidence?.find(
      (item) => item.artifactId === artifact.artifactId,
    );
    if (!evidence) {
      addIssue('ARTIFACT_UNVERIFIED', slotId, '尚未取得宿主探测的素材元数据与来源证明。');
      return undefined;
    }
    if (evidence.state !== 'active')
      addIssue('ARTIFACT_INACTIVE', slotId, '引用素材已进入回收站。');
    if (evidence.sha256 !== artifact.sha256)
      addIssue('ARTIFACT_HASH_MISMATCH', slotId, '素材内容哈希与已锁定引用不一致。');
    if (!evidence.sourceVersionIds.includes(sourceVersionId))
      addIssue('ARTIFACT_SOURCE_STALE', slotId, '素材没有对应当前设计／镜头版本的来源证明。');
    if (
      [
        evidence.widthPixels,
        evidence.heightPixels,
        evidence.frameCount,
        evidence.frameRate?.numerator,
        evidence.frameRate?.denominator,
      ].some((value) => value != null && (!Number.isSafeInteger(value) || value <= 0))
    )
      addIssue('ARTIFACT_METADATA_INVALID', slotId, '宿主媒体元数据包含非法尺寸或时间参数。');
    return evidence;
  }
  function verifyDimensions(
    slotId: string,
    evidence: ProductionInputArtifactEvidence,
    aligned: boolean,
  ) {
    if (!evidence.widthPixels || !evidence.heightPixels)
      addIssue('DIMENSIONS_UNVERIFIED', slotId, '参考素材缺少实测宽高。');
    else if (
      aligned &&
      (evidence.widthPixels !== unit.capabilityRequirement.widthPixels ||
        evidence.heightPixels !== unit.capabilityRequirement.heightPixels)
    )
      addIssue(
        'DIMENSIONS_MISMATCH',
        slotId,
        '首尾帧／空间控制与目标画布不一致，必须明确适配，不能隐式拉伸。',
      );
  }
}
