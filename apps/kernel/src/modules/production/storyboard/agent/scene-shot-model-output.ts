import { randomUUID } from 'node:crypto';

import {
  sceneShotAgentProposalSchema,
  sameProductionUpstream,
  type SceneShotAgentProposal,
  type ShotPlanDraft,
  type ShotPlanVersion,
  type ShotSequenceItem,
  type ShotUpstreamSnapshot,
} from '@narrativeos/contracts';
import { z } from 'zod';

import type { ShotCameraTechniqueIndices } from './shot-camera-techniques';

import { draftFromPlan, ProductionShotError } from '../domain/shot-contracts';
import { assertShotSplitConservation } from '../domain/shot-split-conservation';
import {
  assertShotScreenplayCoverage,
  ShotScreenplayCoverageError,
  type ShotCoverageReference,
} from '../domain/shot-screenplay-coverage';

const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const index = z
  .number()
  .int()
  .min(0)
  .max(9_999)
  .describe('从 0 开始的数组 index，必须引用上下文中实际存在的项。');
const uniqueIndices = (maximum: number) =>
  z
    .array(index)
    .max(maximum)
    .refine((values) => new Set(values).size === values.length, 'Indices must be unique.');

const attentionTargetSchema = z.discriminatedUnion('kind', [
  z.object({ index, kind: z.literal('proposition') }).strict(),
  z.object({ index, kind: z.literal('spatial_anchor') }).strict(),
  z.object({ index, kind: z.literal('subject') }).strict(),
]);

const eyelineSchema = z
  .object({
    fromSubjectIndex: index.describe(
      '引用 subjects.index，且该项 canOriginateEyeline 必须为 true；道具可以是被注视目标，不能充当视线发出者。',
    ),
    target: z.discriminatedUnion('kind', [
      z.object({ index, kind: z.literal('spatial_anchor') }).strict(),
      z.object({ index, kind: z.literal('subject') }).strict(),
    ]),
  })
  .strict();

const continuitySchema = z
  .object({
    dimension: z.enum([
      'action',
      'camera',
      'eyeline',
      'lighting',
      'look',
      'prop',
      'screen_direction',
      'sound',
      'spatial',
      'story_state',
    ]),
    entryState: text(500),
    exitState: text(500),
    note: text(500),
    transition: z.enum(['maintain', 'must_change', 'unconstrained']),
  })
  .strict();

const legacyContinuityRevisionSchema = z.union([
  continuitySchema,
  continuitySchema
    .omit({ entryState: true })
    .extend({
      entryFromPreviousExit: z
        .literal(true)
        .describe(
          '仅在这一切点的状态确实连续时使用：本镜入口沿用最终顺序中前一镜同维度出口，宿主标记前一切点 maintain。首镜不能使用。机位等确实变化时填写 entryState 并保留前镜 must_change，不能为了消除校验错误把跳变改成连续。不要同时填写 entryState。',
        ),
    })
    .strict(),
]);

const currentContinuityRevisionSchema = z.union([
  continuitySchema
    .omit({ transition: true })
    .extend({
      entryCut: continuitySchema.shape.transition
        .optional()
        .describe(
          '可选：前镜出口到本镜入口的切入关系，不是镜内动作变化。省略保留既有切点；确实跳变用 must_change 并明确 entryState。首镜没有前镜，不能填写。',
        ),
    })
    .strict(),
  continuitySchema
    .omit({ entryState: true, transition: true })
    .extend({
      entryFromPreviousExit: z
        .literal(true)
        .describe(
          '本镜入口连续承接前镜最终出口，宿主精确复用并标记该切点 maintain。只填写本镜 exitState 和 note；不填写 entryState、entryCut 或 transition。首镜不能使用。',
        ),
    })
    .strict(),
  continuitySchema
    .omit({ transition: true })
    .extend({
      entryFromPreviousExit: z
        .literal(true)
        .describe(
          '兼容某些模型同时重迷入口文字的输出；宿主忽略 entryState，仍以前镜最终出口为唯一入口。新输出应省略 entryState。',
        ),
    })
    .strict(),
]);
// Retain historical outputs; newly loaded tools expose only the incoming-cut form.
const continuityRevisionSchema = z.union([
  currentContinuityRevisionSchema,
  legacyContinuityRevisionSchema,
]);

const boundaryContinuityChangeSchema = z.discriminatedUnion('transition', [
  z
    .object({
      dimension: continuitySchema.shape.dimension,
      state: text(240).describe(
        '该切点左镜结束与右镜开始共用的状态。若动作已在左镜内完成，这里写动作完成后的结果。',
      ),
      transition: z.literal('maintain'),
    })
    .strict(),
  z
    .object({
      afterState: text(240).describe(
        '右镜（afterShotIndex + 1）开始时的状态。不是左镜内部动作完成后的状态。',
      ),
      beforeState: text(240).describe(
        '左镜（afterShotIndex）结束时的状态。必须包括该镜已经完成的动作结果；不是该镜开始或动作之前的状态。',
      ),
      dimension: continuitySchema.shape.dimension,
      transition: z.literal('must_change'),
    })
    .strict(),
]);

const boundaryRevisionSchema = z
  .object({
    afterShotIndex: index.describe(
      '从 0 开始：0 是第 1 镜切到第 2 镜的切点。N 镜只有 0 到 N-2 这 N-1 个切点。不是镜头内动作发生的位置。',
    ),
    dimensions: z
      .array(boundaryContinuityChangeSchema)
      .min(1)
      .max(10)
      .refine(
        (items) => new Set(items.map((item) => item.dimension)).size === items.length,
        'Continuity dimensions must be unique within one boundary change.',
      ),
  })
  .strict();

const sceneBoundaryStateSchema = z
  .object({
    dimension: continuitySchema.shape.dimension,
    state: text(240),
  })
  .strict();

const sceneBoundaryStatesSchema = z
  .array(sceneBoundaryStateSchema)
  .max(10)
  .refine(
    (items) => new Set(items.map((item) => item.dimension)).size === items.length,
    'Scene boundary continuity dimensions must be unique.',
  );

const cameraSchema = z
  .object({
    angleTechniqueIndex: index.nullable().default(null),
    axisStrategy: z.enum(['cross_with_deviation', 'neutral', 'preserve']),
    cameraHeight: z.enum(['aerial', 'eye_level', 'high', 'low', 'overhead', 'unknown']),
    compositionTechniqueIndices: uniqueIndices(10),
    depthOfFieldIntent: text(500),
    focusTarget: attentionTargetSchema,
    lensIntent: text(500),
    movementTechniqueIndices: uniqueIndices(10),
    scaleIndex: index,
    screenDirection: z.enum(['left_to_right', 'neutral', 'right_to_left', 'unknown']),
  })
  .strict();

const cameraRevisionSchema = z
  .object({
    ...cameraSchema.shape,
    angleTechniqueIndex: index.nullable(),
  })
  .strict()
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'A camera change requires explicit fields.');

const shotRevisionSchema = z
  .object({
    cameraEntryState: text(500)
      .optional()
      .describe('仅 camera_patch：修改后本镜开始时的摄影状态，不描述邻镜。'),
    cameraExitState: text(500)
      .optional()
      .describe('仅 camera_patch：修改后本镜结束时的摄影状态，静态机位通常与开始相同。'),
    shotIndex: index.describe(
      '精确使用 currentShots[].index。它从 0 开始，与 productionCode/shotNumber 对照；例如 SH006（第 6 镜）的 index 是 5。',
    ),
    camera: cameraRevisionSchema
      .optional()
      .describe(
        '只修改指定的机位、景别、运动、构图或对焦字段，其余摄影设定保留。引用使用当前词表下标。',
      ),
    targetDurationFrames: z.number().int().min(1).max(1_000_000).optional(),
    coverageUnitIndices: uniqueIndices(100)
      .min(1)
      .optional()
      .describe(
        '引用 scene.coverageUnits.index；仅当本镜正文实际支持该单元时选它。修改正文分配时同时核对本字段，required单元的全部正文须由声明该单元的镜头合计覆盖。',
      ),
    spatialAnchorIndices: uniqueIndices(100)
      .optional()
      .describe(
        '完整替换本镜实际涉及的空间位置绑定，引用当前 spatialAnchors.index。人物站位/路线修正时同时核对动作文字和这些绑定；保留仍使用的其他位置，不能只改文字。省略则保留。',
      ),
    scriptElementIndices: uniqueIndices(500).min(1).optional(),
    dialogueElementIndices: uniqueIndices(500).optional(),
    eyelines: z
      .array(eyelineSchema)
      .max(20)
      .optional()
      .describe(
        '完整替换本镜需要表达的视线绑定；省略则保留，[] 明确清空。人物与空间目标引用当前 scene 的索引，不修改摄影、主体装造或相邻镜头。连续性文字不代替实际绑定。',
      ),
    performanceActions: z.array(text(500)).max(20).optional(),
    purpose: text(1_000).optional(),
    continuityStates: z
      .array(continuityRevisionSchema)
      .min(1)
      .max(10)
      .refine(
        (items) => new Set(items.map((item) => item.dimension)).size === items.length,
        'Each shot continuity dimension may be changed once.',
      )
      .optional()
      .describe(
        '仅 revision：修改本镜开始/结束的实际状态，按 dimension 定位。entryState 是动作开始前，exitState 是本镜全部动作完成后；连续入口用 entryFromPreviousExit=true。entryCut 可选，表示前镜出口到本镜入口的关系，不是镜内变化。不要填写旧 transition 字段。只传需改的维度；未提交的维度、邻镜均保留。修改后须核对与邻镜实际入口/出口一致。boundaries 和 sceneStartStates/sceneEndStates 均填 []。',
      ),
  })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== 'shotIndex'),
    'A shot change requires at least one explicit field.',
  );

const shotSchema = z
  .object({
    alternativeCoverageBoundary: text(1_000),
    attentionTargets: z.array(attentionTargetSchema).min(1).max(20),
    camera: cameraSchema,
    controlCapabilities: z
      .array(
        z.enum([
          'camera_path',
          'character_reference',
          'depth',
          'end_frame',
          'layout',
          'location_reference',
          'pose',
          'start_frame',
        ]),
      )
      .max(8)
      .refine((values) => new Set(values).size === values.length)
      .optional()
      .describe(
        '本镜生成时需要的控制输入。建议明确填写；若整镜遗漏，宿主会根据人物、空间、动作、景深和运镜确定性补齐。',
      ),
    coverageUnitIndices: uniqueIndices(100)
      .min(1)
      .describe(
        '引用 scene.coverageUnits.index；本镜 scriptElementIndices 必须实际支持所选单元。每个required单元的scriptElementIndices，须由声明该单元的全部镜头合计覆盖，不能只选一个镜头就算完成。',
      ),
    scriptElementIndices: uniqueIndices(500)
      .min(1)
      .describe(
        '本镜实际呈现或反应的 scene.scriptElements 下标。可以只覆盖一个覆盖单元的一部分，整场合计必须完整。',
      ),
    directorRationale: text(1_000),
    editorial: z
      .object({
        cutInMotivation: text(500),
        cutOutMotivation: text(500).default('本镜动作与反应完成后切出。'),
        rhythmRole: z.enum(['acceleration', 'breath', 'emphasis', 'establish', 'transition']),
        transitionIn: z.enum(['cut', 'dissolve', 'fade', 'match_cut', 'none', 'wipe']),
        transitionOut: z.enum(['cut', 'dissolve', 'fade', 'match_cut', 'none', 'wipe']),
      })
      .strict(),
    emotionalTarget: text(1_000),
    eyelines: z
      .array(eyelineSchema)
      .max(20)
      .describe(
        '本镜明确的视线绑定。建议填写；若整镜遗漏，宿主补为空列表并交由质量检查，不猜测人物正在看谁。',
      ),
    explorationDirections: z.array(text(500)).max(10),
    handleInFrames: z.number().int().min(0).max(10_000),
    handleOutFrames: z.number().int().min(0).max(10_000),
    maximumDurationFrames: z.number().int().min(1).max(1_000_000),
    minimumDurationFrames: z.number().int().min(1).max(1_000_000),
    performanceActions: z.array(text(500)).max(20),
    propositionIndices: uniqueIndices(100).default([]),
    purpose: text(1_000),
    sound: z
      .object({
        ambienceIntent: text(500),
        audiblePerspective: z.enum(['objective', 'subjective', 'transitioning']),
        dialogueElementIndices: uniqueIndices(500).describe(
          '本镜实际发声的对白，使用 scene.scriptElements 的 dialogue 下标。无声反应镜填 []，不能把覆盖单元的全部对白重复念一遍。',
        ),
        postLapFrames: z.number().int().min(0).max(100_000),
        preLapFrames: z.number().int().min(0).max(100_000),
        silenceRequired: z
          .boolean()
          .describe('true 表示本镜要求无声，此时实际发声对白必须为空；有对白时必须为 false。'),
        soundIntents: z.array(text(500)).max(20),
      })
      .strict(),
    spatialAnchorIndices: uniqueIndices(100),
    subjectIndices: uniqueIndices(50).min(1),
    targetDurationFrames: z.number().int().min(1).max(1_000_000),
    targetMedia: z.enum(['storyboard_image', 'still_image', 'video']),
  })
  .strict()
  .refine(
    (value) =>
      value.minimumDurationFrames <= value.targetDurationFrames &&
      value.targetDurationFrames <= value.maximumDurationFrames,
    'Shot duration must satisfy min <= target <= max.',
  );

export const sceneShotModelOutputSchema = z
  .object({
    boundaries: z
      .array(boundaryRevisionSchema)
      .max(80)
      .refine(
        (items) => new Set(items.map((item) => item.afterShotIndex)).size === items.length,
        'Boundary change indices must be unique.',
      ),
    openQuestions: z.array(text(500)).max(10),
    proposalKind: z.enum(['full', 'revision', 'split', 'camera_patch']),
    splitSourceShotIndex: index
      .optional()
      .describe(
        '仅 split：拆成两镜的原 currentShots.index。新子镜头必须分配原镜头全部正文与发声，并保留合计帧数和外侧连续状态；不能顺带改别的镜头。',
      ),
    shotOrder: uniqueIndices(80)
      .min(1)
      .optional()
      .describe(
        '仅 revision：最终完整顺序，填写修改前 currentShots[].index，每镜恰好一次。shotChanges 仍引用修改前 index；boundaries.afterShotIndex 改为最终顺序的切点编号。省略则保持顺序。',
      ),
    sceneEndStates: sceneBoundaryStatesSchema,
    sceneStartStates: sceneBoundaryStatesSchema,
    shotChanges: z
      .array(shotRevisionSchema)
      .max(80)
      .refine(
        (items) => new Set(items.map((item) => item.shotIndex)).size === items.length,
        'Shot change indices must be unique.',
      )
      .describe(
        '仅 revision 使用的局部修改；full 和 split 必须为 []。这里的 dialogueElementIndices 是修改现有声音的简写，不是新镜头根字段。',
      ),
    shots: z
      .array(shotSchema)
      .max(80)
      .describe(
        'full 的完整新镜头或 split 的两个完整子镜头；revision 必须为 []。发声对白索引在每镜 sound.dialogueElementIndices 内，禁止在镜头根部添加同名字段。',
      ),
    summary: text(500),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.proposalKind === 'camera_patch') {
      if (
        value.shots.length > 0 ||
        value.shotOrder !== undefined ||
        value.boundaries.length > 0 ||
        value.sceneStartStates.length > 0 ||
        value.sceneEndStates.length > 0 ||
        value.shotChanges.length === 0 ||
        value.shotChanges.some(
          (change) =>
            change.camera === undefined ||
            change.cameraEntryState === undefined ||
            change.cameraExitState === undefined ||
            Object.keys(change).some(
              (key) =>
                !['shotIndex', 'camera', 'cameraEntryState', 'cameraExitState'].includes(key),
            ),
        )
      )
        context.addIssue({
          code: 'custom',
          message:
            'camera_patch requires only shotIndex, changed camera fields, cameraEntryState and cameraExitState in shotChanges. All other arrays must be empty; unchanged neighboring states and cut transitions are handled by the host.',
        });
    } else if (
      value.shotChanges.some(
        (change) => change.cameraEntryState !== undefined || change.cameraExitState !== undefined,
      )
    )
      context.addIssue({
        code: 'custom',
        message: 'cameraEntryState/cameraExitState are only valid in camera_patch.',
      });
    if (
      value.proposalKind === 'split'
        ? value.splitSourceShotIndex === undefined ||
          value.shots.length !== 2 ||
          value.shotChanges.length > 0 ||
          value.shotOrder !== undefined
        : value.splitSourceShotIndex !== undefined
    )
      context.addIssue({
        code: 'custom',
        message:
          'Split requires one source index and exactly two full children, without other revisions.',
      });
    if (
      value.proposalKind === 'full' &&
      (value.shots.length === 0 || value.shotChanges.length > 0 || value.shotOrder !== undefined)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'A full proposal requires Shots and cannot contain incremental timing changes.',
      });
    }
    if (
      value.proposalKind === 'revision' &&
      (value.shots.length > 0 ||
        (value.shotChanges.length === 0 &&
          value.boundaries.length === 0 &&
          value.sceneStartStates.length === 0 &&
          value.sceneEndStates.length === 0 &&
          value.shotOrder === undefined))
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'A revision proposal requires explicit shot fields or boundary changes and cannot repeat full Shots.',
      });
    }
  });

export type SceneShotModelOutput = z.infer<typeof sceneShotModelOutputSchema>;

// A full build never edits existing shot IDs or selects a revision/split branch.
// Cut order is positional; only the two authored states determine continuity.
const legacyFullSceneShotToolOutputSchema = z
  .object({
    proposalKind: z.literal('full'),
    summary: sceneShotModelOutputSchema.shape.summary,
    openQuestions: sceneShotModelOutputSchema.shape.openQuestions,
    shots: z.array(shotSchema).min(1).max(80),
    sceneConstantStates: sceneBoundaryStatesSchema
      .optional()
      .describe(
        '仅声明从首镜开始到末镜结束始终不变的完整状态，例如全场相同的灯光或装造。每个维度只写一次；该维度不得再出现在 sceneStartStates、sceneEndStates 或 boundaries。只要任何镜内或切点发生变化，就用起点、终点和全部切点明确描述该维度，不能声明为常量。省略表示没有声明常量，不会推断缺项。',
      ),
    sceneStartStates: sceneBoundaryStatesSchema,
    sceneEndStates: sceneBoundaryStatesSchema,
    boundaries: z
      .array(
        z
          .object({
            dimensions: z
              .array(
                z
                  .object({
                    dimension: continuitySchema.shape.dimension,
                    state: text(240).describe('左镜全部动作完成后的出口状态；默认也是右镜入口。'),
                    nextState: text(240)
                      .optional()
                      .describe(
                        '仅切接确实跳变时填写右镜入口状态；连续承接时省略。不是左镜动作发生前的状态。',
                      ),
                  })
                  .strict(),
              )
              .max(10),
          })
          .strict(),
      )
      .max(79)
      .describe('按播放顺序列出全部 N-1 个相邻切点，不填写编号；第 1 项连接第 1、2 镜。'),
  })
  .strict();

export const fullShotStateSchema = z.union([
  z
    .object({
      dimension: continuitySchema.shape.dimension,
      entryState: text(240).describe(
        '本镜动作开始前的状态；首镜必填。后续镜仅在切接确实跳变时填写，否则用 entryFromPreviousExit。',
      ),
      exitState: text(240).describe('仅本镜动作全部完成后的状态，不能提前完成下一镜的动作。'),
    })
    .strict(),
  z
    .object({
      dimension: continuitySchema.shape.dimension,
      entryFromPreviousExit: z
        .literal(true)
        .describe('明确继承前镜同维度出口作为本镜入口；首镜禁止使用。'),
      exitState: text(240).describe('本镜动作完成后的实际状态；即使入口继承，也必须明确本镜出口。'),
    })
    .strict(),
]);

export const fullSceneShotToolOutputSchema = z
  .object({
    proposalKind: z.literal('full'),
    summary: sceneShotModelOutputSchema.shape.summary,
    openQuestions: sceneShotModelOutputSchema.shape.openQuestions,
    sceneConstantStates: sceneBoundaryStatesSchema
      .optional()
      .describe(
        '从首镜动作前到末镜动作后始终不变的完整状态，每维度只写一次；不得在镜头 continuityStates 重复声明。有变化的维度必须在每镜写明，不能当成常量。',
      ),
    shots: z
      .array(
        shotSchema.safeExtend({
          continuityStates: z
            .array(fullShotStateSchema)
            .max(10)
            .refine(
              (items) => new Set(items.map((item) => item.dimension)).size === items.length,
              'Each shot continuity dimension must be unique.',
            )
            .describe(
              '紧贴本镜动作与对白写出所有动态维度的起止状态。首镜明确 entryState；后续连续承接用 entryFromPreviousExit=true。每镜都写 exitState。未声明的维度不能自动当成不变；全场不变的维度单独放 sceneConstantStates。',
            ),
        }),
      )
      .min(1)
      .max(80),
  })
  .strict();

/** Keep legacy durable outputs readable; new full-build tools expose per-shot states only. */
export function parseSceneShotToolOutput(
  output: unknown,
  allowExistingRevision: boolean,
): SceneShotModelOutput {
  if (allowExistingRevision) {
    const parsed = sceneShotModelOutputSchema.parse(output);
    if (parsed.proposalKind !== 'revision') return parsed;
    return sceneShotModelOutputSchema.parse({
      ...parsed,
      shotChanges: parsed.shotChanges.map((change) => ({
        ...change,
        ...(change.continuityStates === undefined
          ? {}
          : {
              continuityStates: change.continuityStates.map((state) => {
                if (!('entryFromPreviousExit' in state) || !('entryState' in state)) return state;
                return {
                  dimension: state.dimension,
                  entryFromPreviousExit: true as const,
                  exitState: state.exitState,
                  note: state.note,
                };
              }),
            }),
      })),
    });
  }
  if (
    typeof output === 'object' &&
    output !== null &&
    ('boundaries' in output || 'sceneStartStates' in output)
  )
    return parseLegacyFullSceneShotOutput(output);
  const full = fullSceneShotToolOutputSchema.parse(fillDerivableFullShotFields(output));
  const constants = full.sceneConstantStates ?? [];
  const constantStates = new Map(constants.map((state) => [state.dimension, state.state] as const));
  const repeatedConstantDimensions = new Set(
    full.shots
      .flatMap((shot) => shot.continuityStates.map((state) => state.dimension))
      .filter((dimension) => constantStates.has(dimension)),
  );
  const conflictingConstantDimensions = [...repeatedConstantDimensions].filter((dimension) => {
    const constant = constantStates.get(dimension)!;
    return full.shots.some((shot) => {
      const repeated = shot.continuityStates.find((state) => state.dimension === dimension);
      if (!repeated) return false;
      return (
        ('entryState' in repeated &&
          normalizeContinuityState(repeated.entryState) !== normalizeContinuityState(constant)) ||
        normalizeContinuityState(repeated.exitState) !== normalizeContinuityState(constant)
      );
    });
  });
  if (conflictingConstantDimensions.length > 0)
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Scene constant dimensions must not also appear in shot continuityStates with conflicting values: ${conflictingConstantDimensions.join(', ')}.`,
    );
  const normalizedShots = full.shots.map((shot) => ({
    ...shot,
    scriptElementIndices: [
      ...new Set([...shot.scriptElementIndices, ...shot.sound.dialogueElementIndices]),
    ].sort((left, right) => left - right),
    continuityStates: shot.continuityStates.filter(
      (state) => !repeatedConstantDimensions.has(state.dimension),
    ),
  }));
  const dynamicDimensions = [
    ...new Set(
      normalizedShots.flatMap((shot) => shot.continuityStates.map((state) => state.dimension)),
    ),
  ];
  type Dimension = z.infer<typeof continuitySchema>['dimension'];
  const states: Map<Dimension, { entryState: string; exitState: string }>[] = [];
  const shots = normalizedShots.map(({ continuityStates, ...shot }, shotIndex) => {
    const mapped = new Map<Dimension, { entryState: string; exitState: string }>(
      constants.map(({ dimension, state }) => [dimension, { entryState: state, exitState: state }]),
    );
    for (const dimension of dynamicDimensions) {
      const state = continuityStates.find((item) => item.dimension === dimension);
      if (!state)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          `Shot ${shotIndex} is missing dynamic continuity ${dimension}. Declare each dynamic dimension in every shot; omission does not mean unchanged.`,
        );
      const entryState =
        'entryState' in state ? state.entryState : states[shotIndex - 1]?.get(dimension)?.exitState;
      if (entryState === undefined)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          `Shot ${shotIndex} ${dimension} cannot inherit without a previous exit. The first shot requires entryState.`,
        );
      mapped.set(dimension, { entryState, exitState: state.exitState });
    }
    states.push(mapped);
    return shot;
  });
  return sceneShotModelOutputSchema.parse({
    proposalKind: 'full',
    summary: full.summary,
    openQuestions: full.openQuestions,
    shots,
    shotChanges: [],
    sceneStartStates: [...states[0]!].map(([dimension, state]) => ({
      dimension,
      state: state.entryState,
    })),
    sceneEndStates: [...states.at(-1)!].map(([dimension, state]) => ({
      dimension,
      state: state.exitState,
    })),
    boundaries: states.slice(0, -1).map((left, afterShotIndex) => ({
      afterShotIndex,
      dimensions: [...left].map(([dimension, state]) => {
        const next = states[afterShotIndex + 1]!.get(dimension)!;
        return normalizeContinuityState(state.exitState) ===
          normalizeContinuityState(next.entryState)
          ? { dimension, transition: 'maintain', state: state.exitState }
          : {
              dimension,
              transition: 'must_change',
              beforeState: state.exitState,
              afterState: next.entryState,
            };
      }),
    })),
  });
}

/** Local cut repairs operate on one expanded, legacy tool representation. */
export function fullShotOutputForCutRepair(output: unknown) {
  const parsed = parseSceneShotToolOutput(output, false);
  return {
    proposalKind: 'full' as const,
    summary: parsed.summary,
    openQuestions: parsed.openQuestions,
    shots: parsed.shots,
    sceneStartStates: parsed.sceneStartStates,
    sceneEndStates: parsed.sceneEndStates,
    boundaries: parsed.boundaries.map(({ dimensions }) => ({
      dimensions: dimensions.map((cell) =>
        cell.transition === 'maintain'
          ? { dimension: cell.dimension, state: cell.state }
          : { dimension: cell.dimension, state: cell.beforeState, nextState: cell.afterState },
      ),
    })),
  };
}

function parseLegacyFullSceneShotOutput(output: unknown): SceneShotModelOutput {
  const { sceneConstantStates = [], ...full } = legacyFullSceneShotToolOutputSchema.parse(output);
  const constantDimensions = new Set(sceneConstantStates.map((item) => item.dimension));
  const repeated = [
    ...full.sceneStartStates,
    ...full.sceneEndStates,
    ...full.boundaries.flatMap((boundary) => boundary.dimensions),
  ].filter((item) => constantDimensions.has(item.dimension));
  if (repeated.length > 0)
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Scene constant dimensions must not also appear in endpoints or cuts: ${[...new Set(repeated.map((item) => item.dimension))].join(', ')}. Use a constant only when the state is unchanged throughout; otherwise explicitly describe every endpoint and cut for that dimension.`,
    );
  return sceneShotModelOutputSchema.parse({
    ...full,
    shotChanges: [],
    sceneStartStates: [...full.sceneStartStates, ...sceneConstantStates],
    sceneEndStates: [...full.sceneEndStates, ...sceneConstantStates],
    boundaries: full.boundaries.map((boundary, afterShotIndex) => ({
      afterShotIndex,
      dimensions: [...boundary.dimensions, ...sceneConstantStates].map(
        ({ dimension, state, ...rest }) =>
          !('nextState' in rest) || rest.nextState === undefined
            ? { dimension, transition: 'maintain', state }
            : {
                dimension,
                transition: 'must_change',
                beforeState: state,
                afterState: rest.nextState,
              },
      ),
    })),
  });
}

export type SceneShotCoverageReference = ShotCoverageReference;

export interface SceneShotSubjectReference {
  readonly lookBindingVersionId: string | null;
  readonly storyEntityId: string;
  readonly visualLookVersionId: string;
}

export interface SceneShotCurrentReference {
  readonly plan: ShotPlanVersion;
  readonly sequenceItem: ShotSequenceItem;
}

export interface SceneShotReferenceContext {
  readonly spatialAnchorAliases?: Readonly<Record<string, string>>;
  readonly scriptElements: readonly {
    readonly elementId: string;
    readonly kind: 'action' | 'dialogue';
    readonly scriptBeatId: string;
  }[];
  readonly baseShotSequenceVersionId: string | null;
  readonly cinematicConceptIds: readonly string[];
  readonly cameraTechniqueIndices: ShotCameraTechniqueIndices;
  readonly coverageUnits: readonly SceneShotCoverageReference[];
  readonly currentShots: readonly SceneShotCurrentReference[] | null;
  readonly frameRate: ShotPlanDraft['timing']['frameRate'];
  readonly heightPixels: number;
  readonly privacy: 'cloud_allowed' | 'local_only';
  readonly propositionIds: readonly string[];
  readonly requiredContinuityDimensions: readonly ShotPlanDraft['continuityIntents'][number]['dimension'][];
  readonly requestedTotalDurationFrames: number | null;
  readonly scaleConceptIds: readonly string[];
  readonly sceneRef: ShotPlanDraft['scriptSceneRef'];
  readonly spatialAnchorIds: readonly string[];
  readonly subjects: readonly SceneShotSubjectReference[];
  readonly eyelineSourceSubjectIndices: readonly number[];
  readonly upstream: ShotUpstreamSnapshot;
  readonly widthPixels: number;
}

export function compileSceneShotModelOutput(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotAgentProposal {
  if (output.proposalKind === 'camera_patch') return compileCameraPatch(output, references);
  if (output.proposalKind === 'split') return compileSplit(output, references);
  if (output.proposalKind === 'revision') {
    return compileRevision(output, references);
  }
  let continuityByShot: readonly ShotPlanDraft['continuityIntents'][];
  try {
    continuityByShot = compileFullContinuity(output, references.requiredContinuityDimensions);
  } catch (error) {
    if (!(error instanceof MissingShotContinuityError)) throw error;
    // Coverage only depends on exact script anchors, not on completed state cells.
    // Check it now so one bounded repair can address both independent failures.
    try {
      assertShotScreenplayCoverage(
        output.shots.map((shot) => ({ anchors: compileShotAnchors(shot, references) })),
        references.coverageUnits,
        references.scriptElements,
      );
    } catch (coverageError) {
      if (coverageError instanceof ShotScreenplayCoverageError)
        throw new MissingShotContinuityError(
          `${error.message}\n${coverageError.message}`,
          error.targets,
          { error: coverageError, unitCount: references.coverageUnits.length },
        );
      throw coverageError;
    }
    throw error;
  }
  const compiledShots = output.shots.map((shot, shotIndex) =>
    compileShot(shot, references, at(continuityByShot, shotIndex, '镜头连续性')),
  );
  const shots = fitShotDurationsToRequestedTotal(
    compiledShots,
    references.requestedTotalDurationFrames,
  );
  assertAudibleDialogueOrder(shots, references);
  assertShotScreenplayCoverage(shots, references.coverageUnits, references.scriptElements);
  const proposal = sceneShotAgentProposalSchema.parse({
    openQuestions: output.openQuestions,
    sequence: shots.map((shot) => ({
      shotId: shot.shotId,
      targetDurationFrames: shot.timing.targetDurationFrames,
      transitionIn: shot.editorial.transitionIn,
      transitionOut: shot.editorial.transitionOut,
    })),
    shots,
    summary: output.summary,
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  assertRequestedContinuity(proposal.shots, references.requiredContinuityDimensions);
  assertContinuityChainReady(proposal.shots);
  return proposal;
}

export interface MissingShotContinuityTarget {
  readonly kind: 'scene_start' | 'scene_end' | 'boundary';
  readonly afterShotIndex: number | null;
  readonly dimension: ShotPlanDraft['continuityIntents'][number]['dimension'];
}

export class MissingShotContinuityError extends ProductionShotError {
  constructor(
    message: string,
    public readonly targets: readonly MissingShotContinuityTarget[],
    public readonly coverage: {
      readonly error: ShotScreenplayCoverageError;
      readonly unitCount: number;
    } | null = null,
  ) {
    super('VALIDATION_ERROR', message);
    this.name = 'MissingShotContinuityError';
  }
}

function compileFullContinuity(
  output: SceneShotModelOutput,
  requiredDimensions: SceneShotReferenceContext['requiredContinuityDimensions'],
): readonly ShotPlanDraft['continuityIntents'][] {
  const shotCount = output.shots.length;
  const problems: string[] = [];
  for (const boundary of output.boundaries) {
    if (boundary.afterShotIndex >= shotCount - 1)
      problems.push(
        `Scene Shot output references unknown boundary ${boundary.afterShotIndex}→${boundary.afterShotIndex + 1}; valid afterShotIndex values are 0 through ${shotCount - 2}.`,
      );
  }
  const start = new Map(
    output.sceneStartStates.map((item) => [item.dimension, item.state] as const),
  );
  const end = new Map(output.sceneEndStates.map((item) => [item.dimension, item.state] as const));
  const boundaries = new Map(
    output.boundaries.map((boundary) => [boundary.afterShotIndex, boundary] as const),
  );
  const dimensions = [
    ...new Set([
      ...start.keys(),
      ...end.keys(),
      ...output.boundaries
        .filter((boundary) => boundary.afterShotIndex < shotCount - 1)
        .flatMap((boundary) => boundary.dimensions.map((item) => item.dimension)),
    ]),
  ].sort();
  const missingRequested = requiredDimensions.filter(
    (dimension) => !dimensions.includes(dimension),
  );
  if (missingRequested.length > 0) {
    problems.push(
      `Full Shot proposal is missing creator-requested continuity dimensions: ${missingRequested.join(', ')}.`,
    );
  }
  if (dimensions.length === 0) {
    problems.push('Full Shot proposal requires at least one continuity dimension.');
  }
  for (let afterShotIndex = 0; afterShotIndex < shotCount - 1; afterShotIndex++)
    if (!boundaries.has(afterShotIndex))
      problems.push(
        `Full Shot proposal is missing canonical boundary ${afterShotIndex}→${afterShotIndex + 1}.`,
      );
  const missingTargets: MissingShotContinuityTarget[] = [];
  for (const dimension of [...new Set([...dimensions, ...missingRequested])]) {
    if (!start.has(dimension))
      missingTargets.push({ kind: 'scene_start', afterShotIndex: null, dimension });
    if (!end.has(dimension))
      missingTargets.push({ kind: 'scene_end', afterShotIndex: null, dimension });
    if (!start.has(dimension) || !end.has(dimension)) {
      problems.push(
        `Full Shot proposal must declare ${dimension} in both sceneStartStates and sceneEndStates.`,
      );
    }
    const missingAt: number[] = [];
    for (let afterShotIndex = 0; afterShotIndex < shotCount - 1; afterShotIndex += 1) {
      const boundary = boundaries.get(afterShotIndex);
      if (!boundary?.dimensions.some((item) => item.dimension === dimension)) {
        missingAt.push(afterShotIndex);
        missingTargets.push({ kind: 'boundary', afterShotIndex, dimension });
      }
    }
    if (missingAt.length)
      problems.push(
        `Missing continuity dimension ${dimension} at afterShotIndex: ${missingAt.join(', ')}.`,
      );
  }
  if (problems.length) {
    const message = `Each valid boundary and both scene endpoints must explicitly cover all dimensions: ${[...new Set([...dimensions, ...missingRequested])].join(', ')}. Fix all listed omissions together; do not infer missing states.\n${problems.join('\n')}`;
    if (
      missingTargets.length > 0 &&
      output.boundaries.every((boundary) => boundary.afterShotIndex < shotCount - 1)
    )
      throw new MissingShotContinuityError(message, missingTargets);
    throw new ProductionShotError('VALIDATION_ERROR', message);
  }
  return output.shots.map((_, shotIndex) =>
    dimensions.map((dimension) => {
      const previousBoundary = boundaries.get(shotIndex - 1);
      const nextBoundary = boundaries.get(shotIndex);
      const previousChange = previousBoundary?.dimensions.find(
        (item) => item.dimension === dimension,
      );
      const nextChange = nextBoundary?.dimensions.find((item) => item.dimension === dimension);
      const entryState =
        shotIndex === 0
          ? requiredMapValue(start, dimension, '场景起点连续性')
          : compileBoundaryStates(requiredValue(previousChange, '前一切点连续性'), shotIndex - 1)
              .afterState;
      const exitState =
        shotIndex === shotCount - 1
          ? requiredMapValue(end, dimension, '场景终点连续性')
          : compileBoundaryStates(requiredValue(nextChange, '后一切点连续性'), shotIndex)
              .beforeState;
      return {
        dimension,
        entryState,
        exitState,
        note: limitText(`AI 场景连续性 ${dimension}：${entryState} → ${exitState}`, 500),
        transition: nextChange?.transition ?? 'maintain',
      };
    }),
  );
}

function compileSplit(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotAgentProposal {
  const current = references.currentShots;
  if (
    current === null ||
    references.baseShotSequenceVersionId === null ||
    output.splitSourceShotIndex === undefined
  )
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Split requires a current source Shot and sequence.',
    );
  const sourceIndex = output.splitSourceShotIndex;
  const source = at(current, sourceIndex, '待拆分镜头');
  const continuity = compileFullContinuity(output, [
    ...new Set([
      ...references.requiredContinuityDimensions,
      ...source.plan.continuityIntents.map((item) => item.dimension),
    ]),
  ]);
  const children = output.shots.map((shot, index) =>
    compileShot(shot, references, at(continuity, index, '子镜头连续性')),
  );
  const first = at(children, 0, '首个子镜头');
  const last = at(children, 1, '末个子镜头');
  for (const intent of source.plan.continuityIntents) {
    const end = last.continuityIntents.find((item) => item.dimension === intent.dimension);
    if (end !== undefined) end.transition = intent.transition;
  }
  assertShotSplitConservation(source.plan, source.sequenceItem.targetDurationFrames, children);
  first.editorial.transitionIn = source.sequenceItem.transitionIn;
  last.editorial.transitionOut = source.sequenceItem.transitionOut;
  const finalPlans = current.flatMap<ShotPlanDraft | ShotPlanVersion>((item, index) =>
    index === sourceIndex ? children : [item.plan],
  );
  assertAudibleDialogueOrder(finalPlans, references);
  assertShotScreenplayCoverage(finalPlans, references.coverageUnits, references.scriptElements);
  assertRequestedContinuity(finalPlans, references.requiredContinuityDimensions);
  assertContinuityChainReady(finalPlans);
  const proposal = sceneShotAgentProposalSchema.parse({
    openQuestions: output.openQuestions,
    summary: output.summary,
    shots: children,
    split: {
      sourceShotId: source.plan.shotId,
      sourceShotPlanVersionId: source.plan.shotPlanVersionId,
      sourceSequenceItemId: source.sequenceItem.sequenceItemId,
      childShotIds: [first.shotId, last.shotId],
    },
    sequence: current.flatMap((item, index) =>
      index === sourceIndex
        ? children.map((child) => ({
            shotId: child.shotId,
            targetDurationFrames: child.timing.targetDurationFrames,
            transitionIn: child.editorial.transitionIn,
            transitionOut: child.editorial.transitionOut,
          }))
        : [
            {
              shotId: item.plan.shotId,
              targetDurationFrames: item.sequenceItem.targetDurationFrames,
              transitionIn: item.sequenceItem.transitionIn,
              transitionOut: item.sequenceItem.transitionOut,
            },
          ],
    ),
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  return proposal;
}

export function canReviseCurrentShotSources(references: SceneShotReferenceContext): boolean {
  return (
    references.currentShots !== null &&
    references.baseShotSequenceVersionId !== null &&
    references.currentShots.every((shot) => shotRevisionSourceIsCurrent(shot.plan, references))
  );
}

function shotRevisionSourceIsCurrent(
  plan: ShotPlanVersion,
  references: SceneShotReferenceContext,
): boolean {
  const currentDirecting = {
    ...plan.upstream,
    directingProfileVersionId: references.upstream.directingProfileVersionId,
    sceneDramaticAnalysisVersionId: references.upstream.sceneDramaticAnalysisVersionId,
    stagingPlanVersionId: references.upstream.stagingPlanVersionId,
    coveragePlanVersionId: references.upstream.coveragePlanVersionId,
  };
  return (
    plan.scriptSceneRef.scriptSceneId === references.sceneRef.scriptSceneId &&
    plan.scriptSceneRef.version === references.sceneRef.version &&
    sameProductionUpstream(currentDirecting, references.upstream, references.sceneRef.scriptSceneId)
  );
}

/** Apply verified exact identity aliases without changing any creative content. */
export function rebindShotSpatialReferences<
  T extends Pick<ShotPlanDraft, 'spatialAnchorIds' | 'eyelines' | 'attentionTargets' | 'camera'>,
>(plan: T, aliases: Readonly<Record<string, string>>): T {
  const resolve = (id: string) => aliases[id] ?? id;
  const target = (value: ShotPlanDraft['attentionTargets'][number]) =>
    value.targetKind === 'spatial_anchor' ? { ...value, targetId: resolve(value.targetId) } : value;
  return {
    ...plan,
    spatialAnchorIds: plan.spatialAnchorIds.map(resolve),
    eyelines: plan.eyelines.map((eyeline) => ({
      ...eyeline,
      targetSpatialAnchorId:
        eyeline.targetSpatialAnchorId === null ? null : resolve(eyeline.targetSpatialAnchorId),
    })),
    attentionTargets: plan.attentionTargets.map(target),
    camera: {
      ...plan.camera,
      focusTarget: plan.camera.focusTarget === null ? null : target(plan.camera.focusTarget),
    },
  };
}

function compileRevision(
  submitted: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotAgentProposal {
  if (references.currentShots === null || references.baseShotSequenceVersionId === null) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Scene Shot revision requires an existing current Shot sequence.',
    );
  }
  const originalShots = references.currentShots;
  const order = submitted.shotOrder ?? originalShots.map((_, index) => index);
  if (
    order.length !== originalShots.length ||
    new Set(order).size !== order.length ||
    order.some((index) => index < 0 || index >= originalShots.length)
  )
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'shotOrder must contain every current Shot index exactly once; it cannot add or remove Shots.',
    );
  const reordered = order.some((originalIndex, finalIndex) => originalIndex !== finalIndex);
  const currentShots = order.map((index) => {
    const current = at(originalShots, index, '现有镜头');
    return {
      ...current,
      plan: rebindShotSpatialReferences(current.plan, references.spatialAnchorAliases ?? {}),
    };
  });
  const output = {
    ...submitted,
    shotChanges: submitted.shotChanges.map((change) => {
      at(originalShots, change.shotIndex, '现有镜头');
      return { ...change, shotIndex: order.indexOf(change.shotIndex) };
    }),
  };
  const timingChanges = new Map(
    output.shotChanges.flatMap((change) =>
      change.targetDurationFrames === undefined
        ? []
        : [[change.shotIndex, change.targetDurationFrames] as const],
    ),
  );
  const contentChanges = new Map(output.shotChanges.map((change) => [change.shotIndex, change]));
  if (
    (output.boundaries.length || output.sceneStartStates.length || output.sceneEndStates.length) &&
    output.shotChanges.some((change) =>
      change.continuityStates?.some((state) => !('transition' in state)),
    )
  )
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Incoming-cut revisions cannot be mixed with legacy boundary or scene endpoint changes.',
    );
  for (const change of output.shotChanges) {
    at(currentShots, change.shotIndex, '现有镜头');
  }
  assertBoundaryIndices(output.boundaries, currentShots.length);
  const continuityByShot = currentShots.map(
    (current) =>
      new Map(
        current.plan.continuityIntents.map((intent) => [intent.dimension, { ...intent }] as const),
      ),
  );
  const changedShotIndices = new Set(
    output.shotChanges.flatMap((change) => {
      const current = at(currentShots, change.shotIndex, '现有镜头');
      return change.targetDurationFrames === undefined ||
        change.targetDurationFrames === current.sequenceItem.targetDurationFrames
        ? []
        : [change.shotIndex];
    }),
  );
  for (const [shotIndex, current] of currentShots.entries()) {
    const previous = current.plan.upstream;
    if (JSON.stringify(current.plan) !== JSON.stringify(originalShots[order[shotIndex]!]!.plan))
      changedShotIndices.add(shotIndex);
    if (!shotRevisionSourceIsCurrent(current.plan, references))
      throw new ProductionShotError(
        'DEPENDENCY_ERROR',
        `Shot index ${shotIndex} has changed screenplay, visual or delivery sources. A compact director revision cannot silently rebind those sources; redesign against the current formal context.`,
      );
    // The submitted revision reviews the whole retained sequence against current
    // directing. Even untouched designs need a version locking those exact plans;
    // adoption still validates every anchor, subject and baseline in a transaction.
    if (!sameProductionUpstream(previous, references.upstream, references.sceneRef.scriptSceneId))
      changedShotIndices.add(shotIndex);
  }
  for (const change of output.shotChanges) {
    if (Object.keys(change).some((key) => key !== 'shotIndex' && key !== 'targetDurationFrames'))
      changedShotIndices.add(change.shotIndex);
    const continuity = at(continuityByShot, change.shotIndex, '镜头连续性');
    for (const state of change.continuityStates ?? []) {
      continuity.set(state.dimension, {
        dimension: state.dimension,
        entryState: 'entryState' in state ? state.entryState : null,
        exitState: state.exitState,
        note: state.note,
        transition:
          'transition' in state
            ? state.transition
            : (continuity.get(state.dimension)?.transition ?? 'maintain'),
      });
    }
  }
  // Current-tool revisions that omit entryCut are preserving the existing cut.
  // When that cut is a maintain edge, an LLM often paraphrases the inherited
  // entry and creates a false continuity conflict. Reuse the exact final prior
  // exit deterministically; an intentional jump must be declared as must_change.
  for (const change of output.shotChanges) {
    if (change.shotIndex === 0) continue;
    for (const state of change.continuityStates ?? []) {
      if (
        !('entryState' in state) ||
        'transition' in state ||
        ('entryCut' in state && state.entryCut !== undefined)
      )
        continue;
      const previousIndex = change.shotIndex - 1;
      const previous = at(continuityByShot, previousIndex, '前镜连续状态').get(state.dimension);
      const current = at(continuityByShot, change.shotIndex, '本镜连续状态').get(state.dimension);
      if (
        previous?.transition !== 'maintain' ||
        previous.exitState === null ||
        current === undefined
      )
        continue;
      at(continuityByShot, change.shotIndex, '本镜连续状态').set(state.dimension, {
        ...current,
        entryState: previous.exitState,
      });
    }
  }
  // Resolve explicit aliases after every proposed exit is known, using final
  // sequence order. No prose similarity or creative state is inferred.
  const inheritanceIssues: string[] = [];
  for (const change of output.shotChanges) {
    for (const state of change.continuityStates ?? []) {
      if (!('entryCut' in state) || state.entryCut === undefined) continue;
      const target = `currentShots index ${order[change.shotIndex]} ${state.dimension}`;
      if (change.shotIndex === 0) {
        inheritanceIssues.push(`${target}: The first Shot has no incoming cut; omit entryCut.`);
        continue;
      }
      const previousIndex = change.shotIndex - 1;
      const previous = at(continuityByShot, previousIndex, '前镜连续状态').get(state.dimension);
      if (previous === undefined) {
        inheritanceIssues.push(
          `${target}: entryCut requires the previous Shot's ${state.dimension} state.`,
        );
        continue;
      }
      const explicitPrevious = contentChanges
        .get(previousIndex)
        ?.continuityStates?.find((item) => item.dimension === state.dimension);
      if (
        explicitPrevious !== undefined &&
        'transition' in explicitPrevious &&
        explicitPrevious.transition !== state.entryCut
      ) {
        inheritanceIssues.push(
          `${target}: entryCut conflicts with the explicit legacy transition on currentShots index ${order[previousIndex]}.`,
        );
        continue;
      }
      if (previous.transition !== state.entryCut) {
        at(continuityByShot, previousIndex, '前镜连续状态').set(state.dimension, {
          ...previous,
          transition: state.entryCut,
        });
        changedShotIndices.add(previousIndex);
      }
    }
  }
  for (const change of output.shotChanges) {
    for (const state of change.continuityStates ?? []) {
      if (!('entryFromPreviousExit' in state)) continue;
      if (
        output.boundaries.length ||
        output.sceneStartStates.length ||
        output.sceneEndStates.length
      )
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'Inherited shot entries cannot be mixed with boundary or scene endpoint changes.',
        );
      const target = `currentShots index ${order[change.shotIndex]} ${state.dimension}`;
      if (change.shotIndex === 0) {
        inheritanceIssues.push(
          `${target}: The first Shot has no previous exit; replace entryFromPreviousExit with an explicit entryState.`,
        );
        continue;
      }
      const previousIndex = change.shotIndex - 1;
      const previous = at(continuityByShot, previousIndex, '前镜连续状态').get(state.dimension);
      if (previous?.exitState == null) {
        inheritanceIssues.push(
          `${target}: cannot inherit missing ${state.dimension} exit from currentShots index ${order[previousIndex]}; explicitly supply the missing factual state.`,
        );
        continue;
      }
      const explicitPrevious = contentChanges
        .get(previousIndex)
        ?.continuityStates?.find((item) => item.dimension === state.dimension);
      if (
        explicitPrevious !== undefined &&
        'transition' in explicitPrevious &&
        explicitPrevious.transition !== 'maintain'
      ) {
        inheritanceIssues.push(
          `${target}: previous currentShots index ${order[previousIndex]} explicitly declares ${explicitPrevious.transition}. For a real cut change, replace this entryFromPreviousExit with the actual entryState and retain that transition; only for genuinely continuous states change the prior transition to maintain.`,
        );
        continue;
      }
      at(continuityByShot, change.shotIndex, '本镜连续状态').set(state.dimension, {
        dimension: state.dimension,
        entryState: previous.exitState,
        exitState: state.exitState,
        note: state.note,
        transition: at(continuityByShot, change.shotIndex, '本镜连续状态').get(state.dimension)!
          .transition,
      });
      if (previous.transition !== 'maintain') {
        at(continuityByShot, previousIndex, '前镜连续状态').set(state.dimension, {
          ...previous,
          transition: 'maintain',
        });
        changedShotIndices.add(previousIndex);
      }
    }
  }
  if (inheritanceIssues.length > 0)
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Invalid inherited entries (${inheritanceIssues.length} issues; showing ${Math.min(8, inheritanceIssues.length)}): ${inheritanceIssues.slice(0, 8).join('; ')}. Indices above refer to the original currentShots/shotChanges indices, even after reordering. Correct these together; do not rewrite unrelated camera or story states.`,
    );
  for (const boundary of output.boundaries) {
    const rightIndex = boundary.afterShotIndex + 1;
    at(currentShots, boundary.afterShotIndex, '切点前镜头');
    at(currentShots, rightIndex, '切点后镜头');
    const leftContinuity = at(continuityByShot, boundary.afterShotIndex, '切点前连续性');
    const rightContinuity = at(continuityByShot, rightIndex, '切点后连续性');
    for (const change of boundary.dimensions) {
      const states = compileBoundaryStates(change, boundary.afterShotIndex);
      assertExplicitStateAgreement(
        boundary.afterShotIndex,
        change.dimension,
        'exitState',
        states.beforeState,
      );
      assertExplicitStateAgreement(rightIndex, change.dimension, 'entryState', states.afterState);
      const leftCurrent = leftContinuity.get(change.dimension);
      leftContinuity.set(change.dimension, {
        dimension: change.dimension,
        entryState: leftCurrent?.entryState ?? states.beforeState,
        exitState: states.beforeState,
        note: limitText(
          `AI 切点修改 ${String(boundary.afterShotIndex)}→${String(rightIndex)} ${change.dimension}：${states.beforeState} → ${states.afterState}`,
          500,
        ),
        transition: change.transition,
      });
      const rightCurrent = rightContinuity.get(change.dimension);
      rightContinuity.set(change.dimension, {
        dimension: change.dimension,
        entryState: states.afterState,
        exitState: rightCurrent?.exitState ?? states.afterState,
        note:
          rightCurrent?.note ??
          limitText(
            `AI 切点承接 ${String(boundary.afterShotIndex)}→${String(rightIndex)} ${change.dimension}：${states.afterState}`,
            500,
          ),
        transition:
          rightCurrent === undefined || rightCurrent.transition === 'unknown'
            ? 'maintain'
            : rightCurrent.transition,
      });
    }
  }
  if (output.sceneStartStates.length > 0) {
    for (const change of output.sceneStartStates)
      assertExplicitStateAgreement(0, change.dimension, 'entryState', change.state);
    applySceneBoundaryStates({
      boundary: 'entry',
      changes: output.sceneStartStates,
      continuity: at(continuityByShot, 0, '首镜连续性'),
    });
  }
  const lastShotIndex = currentShots.length - 1;
  if (output.sceneEndStates.length > 0) {
    for (const change of output.sceneEndStates)
      assertExplicitStateAgreement(lastShotIndex, change.dimension, 'exitState', change.state);
    applySceneBoundaryStates({
      boundary: 'exit',
      changes: output.sceneEndStates,
      continuity: at(continuityByShot, lastShotIndex, '末镜连续性'),
    });
  }
  // A maintain cut stores the same boundary twice. A local exit correction
  // updates that dependent entry only; the neighbour's action and exit remain
  // authoritative and the resulting sequence still undergoes semantic review.
  if (
    !reordered &&
    !output.boundaries.length &&
    !output.sceneStartStates.length &&
    !output.sceneEndStates.length &&
    output.shotChanges.every((change) =>
      (change.continuityStates ?? []).every((state) => !('transition' in state)),
    )
  ) {
    for (const change of output.shotChanges) {
      const nextIndex = change.shotIndex + 1;
      const nextShot = currentShots[nextIndex];
      if (nextShot === undefined) continue;
      for (const state of change.continuityStates ?? []) {
        if ('transition' in state || ['camera', 'screen_direction'].includes(state.dimension))
          continue;
        if (
          contentChanges
            .get(nextIndex)
            ?.continuityStates?.some((item) => item.dimension === state.dimension)
        )
          continue;
        const oldExit = currentShots[change.shotIndex]!.plan.continuityIntents.find(
          (item) => item.dimension === state.dimension,
        );
        const oldEntry = nextShot.plan.continuityIntents.find(
          (item) => item.dimension === state.dimension,
        );
        const revisedExit = continuityByShot[change.shotIndex]!.get(state.dimension);
        if (
          oldExit?.transition !== 'maintain' ||
          revisedExit?.transition !== 'maintain' ||
          oldExit.exitState == null ||
          oldEntry?.entryState == null ||
          revisedExit.exitState == null ||
          normalizeContinuityState(oldEntry.entryState) !==
            normalizeContinuityState(oldExit.exitState) ||
          revisedExit.exitState === oldExit.exitState
        )
          continue;
        const generatedNote = limitText(
          `AI 场景连续性 ${oldEntry.dimension}：${oldEntry.entryState} → ${oldEntry.exitState}`,
          500,
        );
        continuityByShot[nextIndex]!.set(state.dimension, {
          ...oldEntry,
          entryState: revisedExit.exitState,
          note:
            oldEntry.note === generatedNote
              ? limitText(
                  `AI 场景连续性 ${oldEntry.dimension}：${revisedExit.exitState} → ${oldEntry.exitState}`,
                  500,
                )
              : oldEntry.note,
        });
      }
    }
  }
  const cameraOnlyRevision =
    submitted.proposalKind !== 'camera_patch' &&
    !reordered &&
    output.shotChanges.length > 0 &&
    output.shotChanges.every(
      (change) =>
        change.camera !== undefined &&
        Object.keys(change).every((key) =>
          ['shotIndex', 'camera', 'continuityStates'].includes(key),
        ) &&
        (change.continuityStates ?? []).every((state) =>
          ['camera', 'screen_direction'].includes(state.dimension),
        ),
    );
  for (const [shotIndex, current] of currentShots.entries()) {
    const continuity = at(continuityByShot, shotIndex, '镜头连续性');
    for (const existing of current.plan.continuityIntents) {
      const next = continuity.get(existing.dimension);
      if (next !== undefined && sameContinuity([existing], [next]))
        continuity.set(existing.dimension, existing);
    }
    const revised = [...continuity.values()];
    if (cameraOnlyRevision) {
      const camera = contentChanges.get(shotIndex)?.camera;
      const permitted = new Set(
        camera === undefined
          ? []
          : ['camera', ...(camera.screenDirection === undefined ? [] : ['screen_direction'])],
      );
      const unchanged = current.plan.continuityIntents.filter(
        (state) => !permitted.has(state.dimension),
      );
      const proposed = revised.filter((state) => !permitted.has(state.dimension));
      if (!sameContinuity(unchanged, proposed))
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          `Camera-only revision must preserve Shot index ${shotIndex} (${current.sequenceItem.productionCode}) unrelated continuity exactly. Keep its current entryState/exitState/transition; do not invent a new neighboring camera or rewrite action/look/prop states. Expected preserved states: ${JSON.stringify(unchanged)}.`,
        );
    }
    if (!sameContinuity(current.plan.continuityIntents, revised)) {
      changedShotIndices.add(shotIndex);
    }
  }
  if (changedShotIndices.size === 0 && !reordered) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'Scene Shot revision does not contain any actual timing or continuity change.',
    );
  }
  const shots = [...changedShotIndices]
    .sort((left, right) => left - right)
    .map((shotIndex) => {
      const current = at(currentShots, shotIndex, '现有镜头');
      const targetDurationFrames =
        timingChanges.get(shotIndex) ?? current.sequenceItem.targetDurationFrames;
      const change = contentChanges.get(shotIndex);
      const selected =
        change?.scriptElementIndices === undefined
          ? null
          : compileScriptElements(change.scriptElementIndices, references);
      const selectedDialogueLineIds =
        change?.dialogueElementIndices === undefined
          ? null
          : compileDialogueElements(change.dialogueElementIndices, references);
      const baseAnchors = {
        ...current.plan.anchors,
        ...(selected ?? {}),
        ...(change?.coverageUnitIndices === undefined
          ? {}
          : {
              coverageUnitIds: change.coverageUnitIndices.map(
                (index) => at(references.coverageUnits, index, '覆盖单元').coverageUnitId,
              ),
            }),
      };
      const anchors =
        selectedDialogueLineIds === null
          ? baseAnchors
          : {
              ...baseAnchors,
              scriptDialogueLineIds: unique([
                ...baseAnchors.scriptDialogueLineIds,
                ...selectedDialogueLineIds,
              ]),
            };
      const sound = {
        ...current.plan.sound,
        ...(selectedDialogueLineIds === null ? {} : { dialogueLineIds: selectedDialogueLineIds }),
      };
      assertShotSoundAnchors({ anchors, sound }, shotIndex, references);
      return draftFromPlan(current.plan, {
        baseSequenceVersionId: references.baseShotSequenceVersionId,
        upstream: references.upstream,
        continuityIntents: [...at(continuityByShot, shotIndex, '镜头连续性').values()],
        ...(change?.spatialAnchorIndices === undefined
          ? {}
          : {
              spatialAnchorIds: change.spatialAnchorIndices.map((index) =>
                at(references.spatialAnchorIds, index, '空间锚点'),
              ),
            }),
        ...(change?.purpose === undefined ? {} : { purpose: change.purpose }),
        ...(change?.performanceActions === undefined
          ? {}
          : { performanceActions: change.performanceActions }),
        anchors,
        sound,
        ...(change?.eyelines === undefined
          ? {}
          : { eyelines: compileEyelines(change.eyelines, references) }),
        ...(change?.camera === undefined
          ? {}
          : { camera: reviseCamera(current.plan.camera, change.camera, references) }),
        timing: {
          ...current.plan.timing,
          maximumDurationFrames: Math.max(
            current.plan.timing.maximumDurationFrames,
            targetDurationFrames,
          ),
          minimumDurationFrames: Math.min(
            current.plan.timing.minimumDurationFrames,
            targetDurationFrames,
          ),
          targetDurationFrames,
        },
      });
    });
  const proposal = sceneShotAgentProposalSchema.parse({
    openQuestions: output.openQuestions,
    sequence: currentShots.map((current, shotIndex) => ({
      shotId: current.plan.shotId,
      targetDurationFrames:
        timingChanges.get(shotIndex) ?? current.sequenceItem.targetDurationFrames,
      transitionIn: current.sequenceItem.transitionIn,
      transitionOut: current.sequenceItem.transitionOut,
    })),
    shots,
    summary: output.summary,
  });
  assertRequestedTotalDuration(proposal.sequence, references.requestedTotalDurationFrames);
  const revisedByShotId = new Map(shots.map((shot) => [shot.shotId, shot] as const));
  const finalShots = currentShots.map(
    (current) => revisedByShotId.get(current.plan.shotId) ?? current.plan,
  );
  assertRequestedContinuity(finalShots, references.requiredContinuityDimensions);
  assertAudibleDialogueOrder(finalShots, references);
  assertShotScreenplayCoverage(finalShots, references.coverageUnits, references.scriptElements);
  assertContinuityChainReady(finalShots);
  return proposal;

  function assertExplicitStateAgreement(
    shotIndex: number,
    dimension: ShotPlanDraft['continuityIntents'][number]['dimension'],
    side: 'entryState' | 'exitState',
    boundaryState: string,
  ): void {
    const explicit = contentChanges
      .get(shotIndex)
      ?.continuityStates?.find((state) => state.dimension === dimension);
    if (
      explicit !== undefined &&
      'entryState' in explicit &&
      normalizeContinuityState(explicit[side]) !== normalizeContinuityState(boundaryState)
    )
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Shot index ${shotIndex} ${dimension} ${side} conflicts with the submitted boundary state. Explicit shot state: ${JSON.stringify(explicit[side])}; boundary state: ${JSON.stringify(boundaryState)}. Submit one consistent final state or remove the redundant declaration; neither value will be silently overwritten.`,
      );
  }
}

function compileCameraPatch(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotAgentProposal {
  return compileRevision(expandCameraPatch(output, references), references);
}

/** Host expansion is shared with association-only repair; creative fields stay unchanged. */
export function expandCameraPatch(
  output: SceneShotModelOutput,
  references: SceneShotReferenceContext,
): SceneShotModelOutput {
  const current = references.currentShots;
  if (current === null || references.baseShotSequenceVersionId === null)
    throw new ProductionShotError(
      'DEPENDENCY_ERROR',
      'Camera patch requires a current shot sequence.',
    );
  const continuity = current.map(
    (shot) => new Map(shot.plan.continuityIntents.map((state) => [state.dimension, { ...state }])),
  );
  const tracksCamera = current.some((shot) =>
    shot.plan.continuityIntents.some((state) => state.dimension === 'camera'),
  );
  if (!tracksCamera && references.requiredContinuityDimensions.includes('camera'))
    throw new ProductionShotError('DEPENDENCY_ERROR', 'Required camera continuity is missing.');
  const changedDimensions = new Set<ShotPlanDraft['continuityIntents'][number]['dimension']>();
  for (const patch of output.shotChanges) {
    const original = at(current, patch.shotIndex, '摄影修改镜头');
    if (
      patch.camera === undefined ||
      patch.cameraEntryState === undefined ||
      patch.cameraExitState === undefined
    )
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Camera patch needs explicit camera fields and both camera states.',
      );
    const states = at(continuity, patch.shotIndex, '摄影连续性');
    if (tracksCamera && !states.has('camera'))
      throw new ProductionShotError(
        'DEPENDENCY_ERROR',
        'Review the missing camera continuity before using a camera-only patch.',
      );
    const camera = reviseCamera(original.plan.camera, patch.camera, references);
    if (JSON.stringify(camera) === JSON.stringify(original.plan.camera))
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Camera patch must change an actual camera field.',
      );
    // Many valid full sequences track action/spatial continuity but do not
    // duplicate camera fields as prose states. A framing edit does not require
    // inventing a new continuity dimension for every unrelated Shot.
    if (tracksCamera) {
      states.set('camera', {
        dimension: 'camera',
        entryState: patch.cameraEntryState,
        exitState: patch.cameraExitState,
        note: '按本镜摄影修改更新，邻镜状态保留。',
        transition: states.get('camera')!.transition,
      });
      changedDimensions.add('camera');
    }
    if (
      patch.camera.screenDirection !== undefined &&
      patch.camera.screenDirection !== original.plan.camera.screenDirection
    ) {
      if (!states.has('screen_direction'))
        throw new ProductionShotError(
          'DEPENDENCY_ERROR',
          'Review missing screen_direction continuity before changing screen direction.',
        );
      states.set('screen_direction', {
        dimension: 'screen_direction',
        entryState: patch.camera.screenDirection,
        exitState: patch.camera.screenDirection,
        note: '按本镜正式画面方向更新，邻镜状态保留。',
        transition: states.get('screen_direction')!.transition,
      });
      changedDimensions.add('screen_direction');
    }
  }
  const targetIndices = new Set(output.shotChanges.map((patch) => patch.shotIndex));
  for (let index = 0; index < current.length - 1; index += 1) {
    if (!targetIndices.has(index) && !targetIndices.has(index + 1)) continue;
    for (const dimension of changedDimensions) {
      const before = continuity[index]!.get(dimension);
      const after = continuity[index + 1]!.get(dimension);
      if (before?.exitState == null || after?.entryState == null)
        throw new ProductionShotError(
          'DEPENDENCY_ERROR',
          `Review missing ${dimension} continuity at cut ${index} before a camera patch.`,
        );
      before.transition = sameContinuityState(before.exitState, after.entryState)
        ? 'maintain'
        : 'must_change';
    }
  }
  const patches = new Map(output.shotChanges.map((patch) => [patch.shotIndex, patch]));
  const shotChanges = current.flatMap((shot, shotIndex) => {
    const patch = patches.get(shotIndex);
    const states = [...continuity[shotIndex]!.values()];
    const changed = states.filter((state) => {
      const old = shot.plan.continuityIntents.find(
        (candidate) => candidate.dimension === state.dimension,
      );
      return old === undefined || !sameContinuity([old], [state]);
    });
    if (patch === undefined && changed.length === 0) return [];
    return [
      {
        shotIndex,
        ...(patch?.camera === undefined ? {} : { camera: patch.camera }),
        ...(changed.length === 0
          ? {}
          : {
              continuityStates: changed.map((state) => {
                const parsed = continuitySchema.safeParse(state);
                if (!parsed.success)
                  throw new ProductionShotError(
                    'DEPENDENCY_ERROR',
                    `Review incomplete ${state.dimension} continuity on Shot index ${shotIndex} before a camera patch.`,
                  );
                return parsed.data;
              }),
            }),
      },
    ];
  });
  return { ...output, proposalKind: 'revision', shotChanges };
}

function reviseCamera(
  current: ShotPlanDraft['camera'],
  change: NonNullable<z.infer<typeof shotRevisionSchema>['camera']>,
  references: SceneShotReferenceContext,
): ShotPlanDraft['camera'] {
  const {
    angleTechniqueIndex,
    compositionTechniqueIndices,
    focusTarget,
    movementTechniqueIndices,
    scaleIndex,
    ...direct
  } = change;
  return {
    ...current,
    ...Object.fromEntries(Object.entries(direct).filter(([, value]) => value !== undefined)),
    ...(angleTechniqueIndex === undefined
      ? {}
      : {
          angleConceptId:
            angleTechniqueIndex === null
              ? null
              : cameraTechnique(references, 'angle', angleTechniqueIndex),
        }),
    ...(compositionTechniqueIndices === undefined
      ? {}
      : {
          compositionConceptIds: compositionTechniqueIndices.map((selected) =>
            cameraTechnique(references, 'composition', selected),
          ),
        }),
    ...(movementTechniqueIndices === undefined
      ? {}
      : {
          movementConceptIds: movementTechniqueIndices.map((selected) =>
            cameraTechnique(references, 'movement', selected),
          ),
        }),
    ...(focusTarget === undefined
      ? {}
      : { focusTarget: compileAttentionTarget(focusTarget, references) }),
    ...(scaleIndex === undefined
      ? {}
      : { scaleConceptId: at(references.scaleConceptIds, scaleIndex, '景别') }),
  };
}

function applySceneBoundaryStates(input: {
  readonly boundary: 'entry' | 'exit';
  readonly changes: SceneShotModelOutput['sceneStartStates'];
  readonly continuity: Map<
    ShotPlanDraft['continuityIntents'][number]['dimension'],
    ShotPlanDraft['continuityIntents'][number]
  >;
}): void {
  for (const change of input.changes) {
    const current = input.continuity.get(change.dimension);
    input.continuity.set(change.dimension, {
      dimension: change.dimension,
      entryState: input.boundary === 'entry' ? change.state : (current?.entryState ?? change.state),
      exitState: input.boundary === 'exit' ? change.state : (current?.exitState ?? change.state),
      note: limitText(
        `AI 场景${input.boundary === 'entry' ? '起点' : '终点'}修改 ${change.dimension}：${change.state}`,
        500,
      ),
      transition:
        current === undefined || current.transition === 'unknown' ? 'maintain' : current.transition,
    });
  }
}

function compileBoundaryStates(
  change: z.infer<typeof boundaryContinuityChangeSchema>,
  afterShotIndex: number,
): { readonly afterState: string; readonly beforeState: string } {
  if (change.transition === 'maintain') {
    return { afterState: change.state, beforeState: change.state };
  }
  if (
    normalizeContinuityState(change.beforeState) === normalizeContinuityState(change.afterState)
  ) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot boundary ${String(afterShotIndex)}→${String(afterShotIndex + 1)} ${change.dimension} declares must_change but both states are equal.`,
    );
  }
  return { afterState: change.afterState, beforeState: change.beforeState };
}

export function createSceneShotOutputParameters(
  currentShotCount = 1,
  allowExistingRevision = true,
  cameraTechniqueIndices?: ShotCameraTechniqueIndices,
  scriptElements?: SceneShotReferenceContext['scriptElements'],
  propositionCount?: number,
  requiredDialogueIndices?: readonly number[],
): Readonly<Record<string, unknown>> {
  const schema = z.toJSONSchema(
    allowExistingRevision ? sceneShotModelOutputSchema : fullSceneShotToolOutputSchema,
  );
  const shotItems = (
    schema.properties!.shots as {
      items: {
        properties: {
          camera: { required: string[] };
          editorial: { required: string[] };
        };
      };
    }
  ).items;
  shotItems.properties.camera.required = shotItems.properties.camera.required.filter(
    (key) => key !== 'angleTechniqueIndex',
  );
  shotItems.properties.editorial.required = shotItems.properties.editorial.required.filter(
    (key) => key !== 'cutOutMotivation',
  );
  if (!allowExistingRevision) {
    const shots = schema.properties!.shots as {
      items: { properties: Record<string, unknown>; required: string[] };
    };
    shots.items.required = shots.items.required.filter((key) => key !== 'eyelines');
  }
  // Reject this local contradiction in the output tool, before a later missing
  // continuity declaration can consume the sole grounding-repair attempt.
  const sound = (
    schema.properties!.shots as {
      items: { properties: { sound: { allOf?: unknown[] } } };
    }
  ).items.properties.sound;
  sound.allOf = [
    {
      if: {
        properties: { dialogueElementIndices: { minItems: 1 } },
        required: ['dialogueElementIndices'],
      },
      then: { properties: { silenceRequired: { const: false } } },
    },
  ];
  if (!allowExistingRevision && requiredDialogueIndices?.length) {
    const shots = schema.properties!.shots as { allOf?: unknown[]; description?: string };
    shots.description = `完整场景镜头，必须实际发声的原文对白下标：${requiredDialogueIndices.join(', ')}。不能只提交开头镜头。`;
    shots.allOf = requiredDialogueIndices.map((index) => ({
      contains: {
        type: 'object',
        required: ['sound'],
        properties: {
          sound: {
            type: 'object',
            required: ['dialogueElementIndices'],
            properties: { dialogueElementIndices: { type: 'array', contains: { const: index } } },
          },
        },
      },
    }));
  }
  if (propositionCount !== undefined) {
    if (!Number.isSafeInteger(propositionCount) || propositionCount < 0)
      throw new Error('The formal proposition count must be a nonnegative integer.');
    const shots = schema.properties!.shots as {
      items: { properties: Record<string, unknown>; required: string[] };
    };
    const indices = Array.from({ length: propositionCount }, (_, index) => index);
    shots.items.properties.propositionIndices = {
      type: 'array',
      uniqueItems: true,
      maxItems: Math.min(100, propositionCount),
      items: indices.length ? { type: 'integer', enum: indices } : { type: 'integer' },
      description: indices.length
        ? '只选本镜确实传达的 scene.propositions.index，不是正文、覆盖单元或镜头编号。'
        : '本场没有正式故事命题，省略此字段即可，宿主补为空；也可填 []，不能编造索引。',
    };
    if (propositionCount === 0)
      shots.items.required = shots.items.required.filter((key) => key !== 'propositionIndices');
  }
  if (scriptElements !== undefined) {
    const dialogueIndices = scriptElements.flatMap((element, index) =>
      element.kind === 'dialogue' ? [index] : [],
    );
    for (const name of ['shots', 'shotChanges']) {
      const shotArray = schema.properties?.[name] as
        { items?: { properties?: Record<string, unknown> } } | undefined;
      const shotProperties = shotArray?.items?.properties;
      const sound =
        name === 'shots'
          ? (shotProperties?.sound as { properties?: Record<string, unknown> } | undefined)
              ?.properties
          : shotProperties;
      if (!sound || !Object.hasOwn(sound, 'dialogueElementIndices')) continue;
      sound.dialogueElementIndices = {
        type: 'array',
        uniqueItems: true,
        maxItems: dialogueIndices.length,
        items: dialogueIndices.length
          ? { type: 'integer', enum: dialogueIndices }
          : { type: 'integer' },
        description:
          '本镜确实发声的正式对白下标；只表现动作或反应时填 []。不得填动作编号，不把相同对白重复分配给多个镜头。',
      };
    }
  }
  if (cameraTechniqueIndices !== undefined) {
    const properties = schema.properties as Record<
      string,
      {
        items: { properties: { camera: { properties: Record<string, unknown> } } };
      }
    >;
    for (const name of ['shots', 'shotChanges']) {
      const camera = properties[name]?.items.properties.camera.properties;
      if (camera === undefined) continue;
      camera.angleTechniqueIndex =
        cameraTechniqueIndices.angle.length === 0
          ? {
              type: 'null',
              description:
                '本次词库没有机位角度选项，只能填写 null。角度意图用 cameraHeight 和 lensIntent 表达。',
            }
          : {
              anyOf: [{ type: 'integer', enum: cameraTechniqueIndices.angle }, { type: 'null' }],
              description: '只选机位角度整数 index；不适用时填 null。',
            };
      for (const kind of ['composition', 'movement'] as const) {
        const allowed = cameraTechniqueIndices[kind];
        camera[`${kind}TechniqueIndices`] = {
          type: 'array',
          uniqueItems: true,
          maxItems: Math.min(10, allowed.length),
          items: allowed.length === 0 ? { type: 'integer' } : { type: 'integer', enum: allowed },
          description:
            allowed.length === 0
              ? '本次词库没有该类技法，只能填写 []。'
              : '仅可填写该字段列出的整数 index；未采用时填写 []。',
        };
      }
    }
  }
  if (!allowExistingRevision) return constrain(schema) as Readonly<Record<string, unknown>>;
  const revisions = schema.properties!.shotChanges as {
    items: { properties: { continuityStates: { items: unknown } } };
  };
  revisions.items.properties.continuityStates.items = z.toJSONSchema(
    currentContinuityRevisionSchema,
  );
  // Revision authors edit a shot's own start/end facts directly. Keep the
  // historical boundary compiler for saved outputs and full/split proposals,
  // but forbid two competing state inputs in newly loaded revision tools.
  schema.allOf = [
    {
      if: { properties: { proposalKind: { const: 'revision' } }, required: ['proposalKind'] },
      then: {
        properties: {
          boundaries: { maxItems: 0 },
          sceneStartStates: { maxItems: 0 },
          sceneEndStates: { maxItems: 0 },
        },
      },
    },
    // The final first shot cannot inherit an entry. Make this visible to the
    // output tool, including reordered baselines, before ending the Agent turn.
    ...Array.from({ length: currentShotCount }, (_, firstIndex) => ({
      if: {
        properties: { proposalKind: { const: 'revision' } },
        required: ['proposalKind'],
        anyOf: [
          ...(firstIndex === 0 ? [{ not: { required: ['shotOrder'] } }] : []),
          {
            properties: { shotOrder: { prefixItems: [{ const: firstIndex }] } },
            required: ['shotOrder'],
          },
        ],
      },
      then: {
        properties: {
          shotChanges: {
            items: {
              if: { properties: { shotIndex: { const: firstIndex } }, required: ['shotIndex'] },
              then: {
                properties: {
                  continuityStates: {
                    items: {
                      required: ['entryState'],
                      not: {
                        anyOf: [
                          { required: ['entryCut'] },
                          { required: ['entryFromPreviousExit'] },
                        ],
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    })),
  ];
  return constrain(schema) as Readonly<Record<string, unknown>>;
}

function cameraTechnique(
  references: SceneShotReferenceContext,
  kind: keyof ShotCameraTechniqueIndices,
  selected: number,
): string {
  if (!references.cameraTechniqueIndices[kind].includes(selected)) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `camera.${kind} 技法 index ${String(selected)} 不属于该字段的正式可选项；请使用 cameraTechniqueIndices.${kind}，无选项时 angle 填 null、其他填 []。`,
    );
  }
  return at(references.cinematicConceptIds, selected, `camera.${kind}`);
}

function compileEyelines(
  eyelines: readonly z.infer<typeof eyelineSchema>[],
  references: SceneShotReferenceContext,
): ShotPlanDraft['eyelines'] {
  for (const eyeline of eyelines) {
    if (!references.eyelineSourceSubjectIndices.includes(eyeline.fromSubjectIndex))
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Eyeline fromSubjectIndex ${eyeline.fromSubjectIndex} must reference a staged participant. Allowed subjects indices: [${references.eyelineSourceSubjectIndices.join(', ')}]. A spatial-anchor prop may be a gaze target, not its source.`,
      );
  }
  return eyelines.map((eyeline) => ({
    fromStoryEntityId: at(references.subjects, eyeline.fromSubjectIndex, '视线发出主体')
      .storyEntityId,
    targetSpatialAnchorId:
      eyeline.target.kind === 'spatial_anchor'
        ? at(references.spatialAnchorIds, eyeline.target.index, '视线空间目标')
        : null,
    targetStoryEntityId:
      eyeline.target.kind === 'subject'
        ? at(references.subjects, eyeline.target.index, '视线人物目标').storyEntityId
        : null,
  }));
}

function compileShotAnchors(
  output: SceneShotModelOutput['shots'][number],
  references: SceneShotReferenceContext,
): ShotPlanDraft['anchors'] {
  return {
    coverageUnitIds: output.coverageUnitIndices.map(
      (selected) => at(references.coverageUnits, selected, '覆盖单元').coverageUnitId,
    ),
    ...compileScriptElements(output.scriptElementIndices, references),
  };
}

function compileShot(
  output: SceneShotModelOutput['shots'][number],
  references: SceneShotReferenceContext,
  continuityIntents: ShotPlanDraft['continuityIntents'],
): ShotPlanDraft {
  const subjects = output.subjectIndices.map((selected) =>
    at(references.subjects, selected, '人物或主体'),
  );
  const lockedReferenceIds = unique(
    subjects.flatMap((subject) => [
      subject.visualLookVersionId,
      ...(subject.lookBindingVersionId === null ? [] : [subject.lookBindingVersionId]),
    ]),
  );
  const shotId = randomUUID();
  const { dialogueElementIndices, ...sound } = output.sound;
  return {
    alternativeCoverageBoundary: output.alternativeCoverageBoundary,
    anchors: compileShotAnchors(output, references),
    attentionTargets: output.attentionTargets.map((target) =>
      compileAttentionTarget(target, references),
    ),
    baseSequenceVersionId: references.baseShotSequenceVersionId,
    camera: {
      angleConceptId:
        output.camera.angleTechniqueIndex === null
          ? null
          : cameraTechnique(references, 'angle', output.camera.angleTechniqueIndex),
      axisStrategy: output.camera.axisStrategy,
      cameraHeight: output.camera.cameraHeight,
      compositionConceptIds: output.camera.compositionTechniqueIndices.map((selected) =>
        cameraTechnique(references, 'composition', selected),
      ),
      depthOfFieldIntent: output.camera.depthOfFieldIntent,
      focusTarget: compileAttentionTarget(output.camera.focusTarget, references),
      lensIntent: output.camera.lensIntent,
      movementConceptIds: output.camera.movementTechniqueIndices.map((selected) =>
        cameraTechnique(references, 'movement', selected),
      ),
      scaleConceptId: at(references.scaleConceptIds, output.camera.scaleIndex, '景别'),
      screenDirection: output.camera.screenDirection,
    },
    capabilityRequirement: {
      cancellation: 'preferred',
      controlCapabilities: resolveShotControlCapabilities(output),
      heightPixels: references.heightPixels,
      maximumReferenceCount: Math.min(100, Math.max(4, lockedReferenceIds.length)),
      privacy: references.privacy,
      targetMedia: output.targetMedia,
      widthPixels: references.widthPixels,
    },
    continuityIntents,
    directorRationale: output.directorRationale,
    emotionalTarget: output.emotionalTarget,
    editorial: output.editorial,
    expectedCurrentVersionId: null,
    eyelines: compileEyelines(output.eyelines, references),
    fallbackPolicy: {
      allowedDegradations: ['candidate_count', 'quality', 'resolution'],
      neverChangeDimensions: ['story', 'look', 'continuity'],
      note: '资源不足时只降低候选数量、画质或分辨率，不改变故事、装造与连续性。',
    },
    lockSet: {
      lockedDimensions: ['story', 'look', 'continuity'],
      lockedReferenceIds,
    },
    mustCommunicatePropositionIds: output.propositionIndices.map((selected) =>
      at(references.propositionIds, selected, '故事命题'),
    ),
    performanceActions: output.performanceActions,
    purpose: output.purpose,
    reviewState: 'approved',
    scriptSceneRef: references.sceneRef,
    shotId,
    sound: {
      ...sound,
      dialogueLineIds: compileDialogueElements(dialogueElementIndices, references),
    },
    spatialAnchorIds: output.spatialAnchorIndices.map((selected) =>
      at(references.spatialAnchorIds, selected, '空间位置'),
    ),
    subjectBindings: subjects.map((subject, position) => ({
      ...subject,
      role: position === 0 ? ('primary' as const) : ('secondary' as const),
    })),
    timing: {
      frameRate: references.frameRate,
      handleInFrames: output.handleInFrames,
      handleOutFrames: output.handleOutFrames,
      maximumDurationFrames: output.maximumDurationFrames,
      minimumDurationFrames: output.minimumDurationFrames,
      targetDurationFrames: output.targetDurationFrames,
    },
    upstream: references.upstream,
    variationPolicy: {
      allowedDimensions: ['camera', 'composition', 'lighting', 'sound', 'timing'],
      candidateCount: 1,
      explorationDirections: output.explorationDirections,
      forbiddenDimensions: ['story', 'look', 'continuity'],
    },
  };
}

function resolveShotControlCapabilities(
  output: SceneShotModelOutput['shots'][number],
): ShotPlanDraft['capabilityRequirement']['controlCapabilities'] {
  if (output.controlCapabilities !== undefined) return output.controlCapabilities;
  return [
    ...(output.camera.movementTechniqueIndices.length > 0 ? (['camera_path'] as const) : []),
    ...(output.subjectIndices.length > 0 ? (['character_reference'] as const) : []),
    ...(output.camera.depthOfFieldIntent.length > 0 ? (['depth'] as const) : []),
    ...(output.spatialAnchorIndices.length > 0 ? (['layout'] as const) : []),
    ...(output.spatialAnchorIndices.length > 0 ? (['location_reference'] as const) : []),
    ...(output.performanceActions.length > 0 ? (['pose'] as const) : []),
  ];
}

function fillDerivableFullShotFields(output: unknown): unknown {
  if (typeof output !== 'object' || output === null || !('shots' in output)) return output;
  const shots = (output as { readonly shots?: unknown }).shots;
  if (!Array.isArray(shots)) return output;
  const records = shots.map((shot) =>
    typeof shot === 'object' && shot !== null ? (shot as Record<string, unknown>) : null,
  );
  const constants =
    'sceneConstantStates' in output && Array.isArray(output.sceneConstantStates)
      ? output.sceneConstantStates
      : [];
  const constantScreenDirection = constants.some(
    (state) =>
      typeof state === 'object' &&
      state !== null &&
      'dimension' in state &&
      state.dimension === 'screen_direction',
  );
  const dynamicScreenDirection =
    !constantScreenDirection &&
    records.some(
      (shot) =>
        shot !== null &&
        Array.isArray(shot.continuityStates) &&
        shot.continuityStates.some(
          (state) =>
            typeof state === 'object' &&
            state !== null &&
            'dimension' in state &&
            state.dimension === 'screen_direction',
        ),
    );
  return {
    ...output,
    shots: records.map((shot) => {
      if (shot === null) return shot;
      const continuityStates = Array.isArray(shot.continuityStates) ? shot.continuityStates : [];
      const hasScreenDirection = continuityStates.some(
        (state) =>
          typeof state === 'object' &&
          state !== null &&
          'dimension' in state &&
          state.dimension === 'screen_direction',
      );
      const screenDirection =
        typeof shot.camera === 'object' &&
        shot.camera !== null &&
        'screenDirection' in shot.camera &&
        typeof shot.camera.screenDirection === 'string'
          ? shot.camera.screenDirection
          : 'unknown';
      const screenDirectionState =
        screenDirection === 'left_to_right'
          ? '画面方向由左向右。'
          : screenDirection === 'right_to_left'
            ? '画面方向由右向左。'
            : screenDirection === 'neutral'
              ? '画面方向中性。'
              : '画面方向未指定。';
      return {
        ...shot,
        ...(!Object.hasOwn(shot, 'eyelines') ? { eyelines: [] } : {}),
        ...(dynamicScreenDirection && !hasScreenDirection
          ? {
              continuityStates: [
                ...continuityStates,
                {
                  dimension: 'screen_direction',
                  entryState: screenDirectionState,
                  exitState: screenDirectionState,
                },
              ],
            }
          : {}),
      };
    }),
  };
}

function compileScriptElements(
  indices: readonly number[],
  references: SceneShotReferenceContext,
): Pick<
  ShotPlanDraft['anchors'],
  'scriptBeatIds' | 'scriptActionBlockIds' | 'scriptDialogueLineIds'
> {
  const elements = indices.map((index) => at(references.scriptElements, index, '剧本正文元素'));
  return {
    scriptBeatIds: unique(elements.map((element) => element.scriptBeatId)),
    scriptActionBlockIds: elements
      .filter((element) => element.kind === 'action')
      .map((element) => element.elementId),
    scriptDialogueLineIds: elements
      .filter((element) => element.kind === 'dialogue')
      .map((element) => element.elementId),
  };
}

function compileDialogueElements(
  indices: readonly number[],
  references: SceneShotReferenceContext,
): string[] {
  return indices.map((index) => {
    const element = at(references.scriptElements, index, '发声对白元素');
    if (element.kind !== 'dialogue')
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Script element ${index} is not dialogue; use only dialogue indices for sound.`,
      );
    return element.elementId;
  });
}

function assertShotSoundAnchors(
  shot: Pick<ShotPlanDraft, 'sound' | 'anchors'>,
  shotIndex: number,
  references: SceneShotReferenceContext,
): void {
  if (shot.sound.silenceRequired && shot.sound.dialogueLineIds.length > 0)
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot index ${shotIndex} requires silence but also assigns spoken dialogue.`,
    );
  const missing = shot.sound.dialogueLineIds.filter(
    (id) => !shot.anchors.scriptDialogueLineIds.includes(id),
  );
  if (missing.length > 0)
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot index ${shotIndex} speaks dialogue element indices [${missing.map((id) => references.scriptElements.findIndex((element) => element.elementId === id)).join(', ')}] without anchoring them. Include each spoken line in scriptElementIndices as well as dialogueElementIndices.`,
    );
}

function assertAudibleDialogueOrder(
  shots: readonly Pick<ShotPlanDraft, 'sound' | 'anchors'>[],
  references: SceneShotReferenceContext,
): void {
  const positions = new Map(
    references.scriptElements.map((element, index) => [element.elementId, index]),
  );
  const spoken = new Map<string, number>();
  let latestPosition = -1;
  for (const [shotIndex, shot] of shots.entries()) {
    assertShotSoundAnchors(shot, shotIndex, references);
    for (const id of shot.sound.dialogueLineIds) {
      const position = positions.get(id);
      if (position === undefined)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'Spoken dialogue is missing from the formal scene.',
        );
      const previous = spoken.get(id);
      const adjacentLap =
        previous === shotIndex - 1 &&
        (shot.sound.preLapFrames > 0 || (shots[previous]?.sound.postLapFrames ?? 0) > 0);
      if (previous !== undefined && !adjacentLap)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          `Shot ${shotIndex} repeats dialogue element ${position} already spoken in shot ${previous}. Reaction shots must leave sound.dialogueElementIndices empty; an actual adjacent J/L-cut requires pre/post-lap frames.`,
        );
      if (previous === undefined && position < latestPosition)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          `Shot ${shotIndex} speaks dialogue element ${position} after later screenplay dialogue. Preserve the formal dialogue order.`,
        );
      spoken.set(id, shotIndex);
      latestPosition = Math.max(latestPosition, position);
    }
  }
  const missing = unique(
    references.coverageUnits
      .filter((unit) => unit.required)
      .flatMap((unit) => unit.dialogueLineIds),
  ).filter((id) => !spoken.has(id));
  if (missing.length > 0)
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Required screenplay dialogue has not been assigned to sound: ${missing.map((id) => positions.get(id)).join(', ')}. Assign each original line once; reaction shots remain silent.`,
    );
}

function compileAttentionTarget(
  target: z.infer<typeof attentionTargetSchema>,
  references: SceneShotReferenceContext,
): ShotPlanDraft['attentionTargets'][number] {
  if (target.kind === 'subject') {
    return {
      targetId: at(references.subjects, target.index, '注意主体').storyEntityId,
      targetKind: 'story_entity',
    };
  }
  return {
    targetId:
      target.kind === 'spatial_anchor'
        ? at(references.spatialAnchorIds, target.index, '注意空间位置')
        : at(references.propositionIds, target.index, '注意故事命题'),
    targetKind: target.kind,
  };
}

function assertRequestedTotalDuration(
  sequence: SceneShotAgentProposal['sequence'],
  requestedTotalDurationFrames: number | null,
): void {
  if (requestedTotalDurationFrames === null) return;
  const actual = sequence.reduce((sum, item) => sum + item.targetDurationFrames, 0);
  if (actual !== requestedTotalDurationFrames) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot sequence totals ${String(actual)} frames, but the creator requested exactly ${String(requestedTotalDurationFrames)} frames. Revise targetDurationFrames so the sequence sum is ${String(requestedTotalDurationFrames)}.`,
    );
  }
}

function fitShotDurationsToRequestedTotal(
  shots: readonly ShotPlanDraft[],
  requestedTotalDurationFrames: number | null,
): readonly ShotPlanDraft[] {
  if (requestedTotalDurationFrames === null) return shots;
  const currentTotal = shots.reduce((sum, shot) => sum + shot.timing.targetDurationFrames, 0);
  if (requestedTotalDurationFrames === currentTotal) return shots;
  if (requestedTotalDurationFrames < shots.length) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      'The requested scene duration is shorter than one frame per Shot.',
    );
  }
  const expanding = requestedTotalDurationFrames > currentTotal;
  const maximumTotal = shots.reduce((sum, shot) => sum + shot.timing.maximumDurationFrames, 0);
  if (expanding && requestedTotalDurationFrames > maximumTotal) return shots;
  const raw = expanding
    ? shots.map(
        (shot) =>
          shot.timing.targetDurationFrames +
          ((shot.timing.maximumDurationFrames - shot.timing.targetDurationFrames) *
            (requestedTotalDurationFrames - currentTotal)) /
            (maximumTotal - currentTotal),
      )
    : shots.map(
        (shot) => (shot.timing.targetDurationFrames * requestedTotalDurationFrames) / currentTotal,
      );
  const durations = raw.map((value) => Math.max(1, Math.floor(value)));
  let remaining = requestedTotalDurationFrames - durations.reduce((sum, value) => sum + value, 0);
  const byRemainder = raw
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (let index = 0; remaining > 0; index += 1, remaining -= 1) {
    durations[byRemainder[index % byRemainder.length]!.index]! += 1;
  }
  return shots.map((shot, index) => {
    const targetDurationFrames = durations[index]!;
    return {
      ...shot,
      timing: {
        ...shot.timing,
        maximumDurationFrames: expanding
          ? shot.timing.maximumDurationFrames
          : Math.max(shot.timing.maximumDurationFrames, targetDurationFrames),
        minimumDurationFrames: expanding
          ? shot.timing.minimumDurationFrames
          : Math.min(shot.timing.minimumDurationFrames, targetDurationFrames),
        targetDurationFrames,
      },
    };
  });
}

function assertRequestedContinuity(
  shots: readonly { readonly continuityIntents: ShotPlanDraft['continuityIntents'] }[],
  requiredDimensions: SceneShotReferenceContext['requiredContinuityDimensions'],
): void {
  if (requiredDimensions.length === 0) return;
  for (const [shotIndex, shot] of shots.entries()) {
    const present = new Set(shot.continuityIntents.map((item) => item.dimension));
    const missing = requiredDimensions.filter((dimension) => !present.has(dimension));
    if (missing.length > 0) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Shot index ${String(shotIndex)} is missing creator-requested continuity dimensions: ${missing.join(', ')}. Add each missing dimension with explicit entryState and exitState.`,
      );
    }
  }
}

function assertBoundaryIndices(
  boundaries: SceneShotModelOutput['boundaries'],
  shotCount: number,
): void {
  for (const boundary of boundaries) {
    if (boundary.afterShotIndex >= shotCount - 1) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        `Scene Shot output references unknown boundary ${String(boundary.afterShotIndex)}→${String(boundary.afterShotIndex + 1)}; valid afterShotIndex values are 0 through ${String(shotCount - 2)}.`,
      );
    }
  }
}

function assertContinuityChainReady(
  shots: readonly { readonly continuityIntents: ShotPlanDraft['continuityIntents'] }[],
): void {
  const issues: string[] = [];
  for (let index = 0; index < shots.length - 1; index += 1) {
    const from = new Map(
      shots[index]!.continuityIntents.map((intent) => [intent.dimension, intent] as const),
    );
    const to = new Map(
      shots[index + 1]!.continuityIntents.map((intent) => [intent.dimension, intent] as const),
    );
    const dimensions = [...new Set([...from.keys(), ...to.keys()])].sort();
    for (const dimension of dimensions) {
      const fromIntent = from.get(dimension);
      const toIntent = to.get(dimension);
      const fromValue = fromIntent?.exitState ?? null;
      const toValue = toIntent?.entryState ?? null;
      const edge = `${String(index)}→${String(index + 1)} ${dimension}`;
      if (fromValue === null || toValue === null) {
        issues.push(`${edge} is missing an exit or entry state`);
        continue;
      }
      const equal = normalizeContinuityState(fromValue) === normalizeContinuityState(toValue);
      if (fromIntent?.transition === 'must_change') {
        if (equal) issues.push(`${edge} declares must_change but both states are equal`);
        continue;
      }
      if (fromIntent?.transition === 'unconstrained') {
        continue;
      }
      if (fromIntent?.transition === 'unknown') {
        issues.push(`${edge} has an unknown outgoing transition`);
        continue;
      }
      if (!equal) issues.push(`${edge} must use an exactly matching boundary state`);
    }
  }
  if (issues.length > 0) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Shot continuity chain is not ready (${String(issues.length)} issues): ${issues.slice(0, 8).join('; ')}. For stable continuity in revision, use entryFromPreviousExit: true instead of repeating entryState; the host reuses the prior final exit. Or copy that exit exactly and declare incoming entryCut=maintain; for a real incoming cut change, declare entryCut=must_change with different states; never use the cut to describe an action within the Shot.`,
    );
  }
}

function normalizeContinuityState(value: string): string {
  return value.trim().replaceAll(/\s+/gu, ' ').toLocaleLowerCase();
}

function sameContinuity(
  left: ShotPlanDraft['continuityIntents'],
  right: ShotPlanDraft['continuityIntents'],
): boolean {
  if (left.length !== right.length) return false;
  const rightByDimension = new Map(right.map((intent) => [intent.dimension, intent] as const));
  return left.every((intent) => {
    const other = rightByDimension.get(intent.dimension);
    return (
      other !== undefined &&
      intent.transition === other.transition &&
      sameContinuityState(intent.entryState, other.entryState) &&
      sameContinuityState(intent.exitState, other.exitState)
    );
  });
}

function sameContinuityState(left: string | null, right: string | null): boolean {
  if (left === null || right === null) return left === right;
  return normalizeContinuityState(left) === normalizeContinuityState(right);
}

function limitText(value: string, maximum: number): string {
  return value.length <= maximum ? value : `${value.slice(0, maximum - 1)}…`;
}

function at<T>(values: readonly T[], selected: number, label: string): T {
  const value = values[selected];
  if (value === undefined) {
    throw new ProductionShotError(
      'VALIDATION_ERROR',
      `Scene Shot output references unknown ${label} index ${String(selected)}; valid indices are 0 through ${String(values.length - 1)}.`,
    );
  }
  return value;
}

function requiredMapValue<K, V>(values: ReadonlyMap<K, V>, key: K, label: string): V {
  const value = values.get(key);
  if (value === undefined) {
    throw new ProductionShotError('VALIDATION_ERROR', `${label}缺少必需值。`);
  }
  return value;
}

function requiredValue<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new ProductionShotError('VALIDATION_ERROR', `${label}缺少必需值。`);
  }
  return value;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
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
