import { z } from 'zod';
import { creativeSourceVersionsSchema } from './creative-source-versions';
import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const texts = (maximumItems = 30, maximumLength = 500) =>
  z.array(text(maximumLength)).max(maximumItems);

/** Stable place design. Weather, light and object placement for a particular scene live separately. */
export const productionLocationFieldsSchema = z
  .object({
    locationName: text(200).describe('正式剧本中的准确地点名称；复用同名地点，不在每个镜头重建。'),
    description: text(2_000),
    architecture: text(2_000),
    materials: texts(),
    palette: texts(20, 160),
    spatialLayout: text(3_000).describe('固定布局、方向和区域关系；尚未测量的尺寸不得写成实测。'),
    entrances: texts().describe(
      '逐个说明同一出入口从两侧的通行与开启方向，须同时符合正式正文的进入和离开动作。视觉设计不得新增与正文矛盾的门向限制。',
    ),
    sightlines: texts(),
    lightingRules: text(1_500),
    environmentRules: text(1_500),
    immutableConstraints: texts(),
    unresolvedFacts: texts(),
  })
  .strict();

export const productionPropFieldsSchema = z
  .object({
    propName: text(200),
    description: text(2_000),
    form: text(1_500),
    materials: texts(),
    palette: texts(20, 160),
    markings: texts(),
    scaleReference: text(500),
    function: text(1_000),
    defaultCondition: text(1_000),
    immutableConstraints: texts(),
    unresolvedFacts: texts(),
  })
  .strict();

export const productionSceneStateFieldsSchema = z
  .object({
    episodeNumber: z.number().int().min(1).max(9_999),
    sceneKey: text(128).describe('从正式剧本上下文读取的稳定场景标识。'),
    lighting: text(1_500),
    weather: text(1_000),
    setDressingChanges: texts(),
    characterStates: z
      .array(
        z
          .object({
            characterKey: text(128),
            costumeNotes: text(1_000),
            condition: text(1_000),
            entryPosition: text(1_000).describe('本场第一个正文动作发生之前的人物位置。'),
          })
          .strict(),
      )
      .max(100),
    propStates: z
      .array(
        z
          .object({
            propName: text(200).describe('已建立正式道具设计的名称。'),
            entryPosition: text(1_000).describe(
              '整场第一个正文动作发生之前的道具位置；不能使用本场开头动作完成后的结果。与上一场末态衔接，未交代的变化列入 unresolvedFacts。',
            ),
            entryHolderCharacterKey: text(128)
              .nullable()
              .describe('整场开始之前的持有人；无人持有为 null。'),
            entryCondition: text(1_000).describe(
              '整场开始之前的状态。例如本场才修好、合拢，则入场仍未修好、未合拢；不得把本场或下一场动作提前完成。',
            ),
            exitPosition: text(1_000).describe(
              '本场全部正文动作完成之后的最终位置，不是中间一次交接或离开某个人时的位置。',
            ),
            exitHolderCharacterKey: text(128)
              .nullable()
              .describe('本场全部动作完成之后的最终持有人；无人持有为 null。'),
            exitCondition: text(1_000).describe(
              '本场全部正文动作完成之后的最终状态。例如交接后又撑开，场末必须是撑开；下一场才发生的动作不可计入。',
            ),
            changeEvidence: text(2_000).describe(
              '按正文先后引用本场完整变化链：起始状态→每次拿取/放下/交接/形态变化→最后状态。核对本场末尾和相邻场开头，不把中间交接当作场末，不推断尚未发生的动作。',
            ),
          })
          .strict(),
      )
      .max(100),
    unresolvedFacts: texts(),
  })
  .strict();

export const productionLocationDesignSchema = productionLocationFieldsSchema.extend({
  locationKey: text(200),
});
export const productionPropDesignSchema = productionPropFieldsSchema.extend({ propKey: text(200) });
export const productionSceneStateSchema = productionSceneStateFieldsSchema.extend({
  locationKey: text(200),
  sourceDocumentId: z.uuid(),
  sourceVersionId: z.uuid(),
  sourceSceneFingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
});

export const productionDesignContentSchema = z
  .object({
    locations: z.array(productionLocationDesignSchema).max(1_000),
    props: z.array(productionPropDesignSchema).max(1_000),
    sceneStates: z.array(productionSceneStateSchema).max(10_000),
  })
  .strict()
  .superRefine((content, context) => {
    for (const [field, keys] of [
      ['locations', content.locations.map((item) => item.locationKey)],
      ['props', content.props.map((item) => item.propKey)],
      ['sceneStates', content.sceneStates.map((item) => `${item.episodeNumber}:${item.sceneKey}`)],
    ] as const) {
      if (new Set(keys).size !== keys.length)
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'Production design identities must be unique.',
        });
    }
    for (const [index, scene] of content.sceneStates.entries()) {
      if (!content.locations.some((location) => location.locationKey === scene.locationKey))
        context.addIssue({
          code: 'custom',
          path: ['sceneStates', index, 'locationKey'],
          message: 'Scene state must use a formal location design.',
        });
      if (
        new Set(scene.characterStates.map((item) => item.characterKey)).size !==
          scene.characterStates.length ||
        new Set(scene.propStates.map((item) => item.propName)).size !== scene.propStates.length
      )
        context.addIssue({
          code: 'custom',
          path: ['sceneStates', index],
          message: 'Each subject has one state per scene.',
        });
      scene.propStates.forEach((prop, propIndex) => {
        if (!content.props.some((item) => item.propName === prop.propName))
          context.addIssue({
            code: 'custom',
            path: ['sceneStates', index, 'propStates', propIndex],
            message: 'Scene state refers to an unknown formal prop.',
          });
      });
    }
  });

export const productionDesignVersionSchema = z
  .object({
    authorType: z.enum(['agent', 'system', 'user']),
    changeSet: z.record(z.string(), z.json()),
    changeSummary: text(1_000),
    content: productionDesignContentSchema,
    createdAt: z.iso.datetime(),
    dependencies: z.array(
      z
        .object({
          dependencyKind: text(128),
          targetDocumentId: z.uuid(),
          targetVersionId: z.uuid(),
        })
        .strict(),
    ),
    documentId: z.uuid(),
    modelId: textModelIdSchema.nullable(),
    parentVersionId: z.uuid().nullable(),
    providerId: aiProviderProfileIdSchema.nullable(),
    skillName: text(128).nullable(),
    skillVersion: text(128).nullable(),
    versionId: z.uuid(),
    versionNumber: z.number().int().min(1),
  })
  .strict();

export const productionDesignDocumentSchema = z
  .object({
    createdAt: z.iso.datetime(),
    current: productionDesignVersionSchema,
    documentId: z.uuid(),
    documentKey: z.literal('main'),
    documentType: z.literal('production_design'),
    projectId: projectIdSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();

/** Only designs that apply to one formal scene; stale temporary states are not reused. */
export const productionSceneDesignSchema = z
  .object({
    sourceDocumentId: z.uuid(),
    sourceVersionId: z.uuid(),
    location: productionLocationDesignSchema.nullable(),
    props: z.array(productionPropDesignSchema).max(100),
    sceneState: productionSceneStateSchema.nullable(),
    stateFreshness: z.enum(['missing', 'current', 'stale']),
    unresolvedFacts: texts(100, 1_000),
  })
  .strict();
export type ProductionSceneDesign = z.infer<typeof productionSceneDesignSchema>;

export const CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION =
  'creativeDocument.writeProductionDesign' as const;
export const CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION =
  'creativeDocument.restoreProductionDesign' as const;
export const CREATIVE_DOCUMENT_GET_PRODUCTION_DESIGN_OPERATION =
  'creativeDocument.getProductionDesign' as const;

const metadata = {
  projectId: projectIdSchema,
  expectedCurrentVersionId: z.uuid().nullable(),
  expectedSourceVersions: creativeSourceVersionsSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
  changeSummary: text(1_000),
  modelId: textModelIdSchema,
  providerId: aiProviderProfileIdSchema,
  skillName: z.literal('scene-production'),
  skillVersion: text(80),
};
export const productionDesignWriteInputSchema = z.discriminatedUnion('kind', [
  productionLocationFieldsSchema.extend({ ...metadata, kind: z.literal('location') }),
  productionPropFieldsSchema.extend({ ...metadata, kind: z.literal('prop') }),
  productionSceneStateFieldsSchema.extend({ ...metadata, kind: z.literal('scene_state') }),
]);
export const productionDesignRestoreInputSchema = z
  .object({
    ...metadata,
    sourceVersionNumber: z.number().int().min(1),
  })
  .strict();

export const productionDesignContextSchema = z
  .object({
    document: productionDesignDocumentSchema.nullable(),
    versions: z.array(
      z
        .object({
          versionId: z.uuid(),
          versionNumber: z.number().int().min(1),
          changeSummary: text(1_000),
          createdAt: z.iso.datetime(),
        })
        .strict(),
    ),
    scenes: z.array(
      z
        .object({
          episodeNumber: z.number().int().min(1),
          sceneNumber: z.number().int().min(1),
          sceneKey: text(128),
          heading: text(500),
          locationName: text(200),
          timeOfDay: text(200),
          stateFreshness: z.enum(['missing', 'current', 'stale']),
        })
        .strict(),
    ),
    characters: z.array(z.object({ characterKey: text(128), name: text(200) }).strict()),
  })
  .strict();

const request = <O extends string, S extends z.ZodType>(operation: O, payload: S) =>
  z
    .object({
      operation: z.literal(operation),
      payload,
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
const response = <O extends string, S extends z.ZodType>(operation: O, result: S) =>
  z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        result,
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
    z
      .object({
        ok: z.literal(false),
        operation: z.literal(operation),
        error: protocolErrorSchema,
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
  ]);
const commitResult = z
  .object({ document: productionDesignDocumentSchema, replayed: z.boolean(), changed: z.boolean() })
  .strict();
export const creativeDocumentWriteProductionDesignRequestSchema = request(
  CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION,
  productionDesignWriteInputSchema,
);
export const creativeDocumentWriteProductionDesignResponseSchema = response(
  CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION,
  commitResult,
);
export const creativeDocumentRestoreProductionDesignRequestSchema = request(
  CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION,
  productionDesignRestoreInputSchema,
);
export const creativeDocumentRestoreProductionDesignResponseSchema = response(
  CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION,
  commitResult,
);
export const creativeDocumentGetProductionDesignRequestSchema = request(
  CREATIVE_DOCUMENT_GET_PRODUCTION_DESIGN_OPERATION,
  z.object({ projectId: projectIdSchema }).strict(),
);
export const creativeDocumentGetProductionDesignResponseSchema = response(
  CREATIVE_DOCUMENT_GET_PRODUCTION_DESIGN_OPERATION,
  productionDesignContextSchema,
);

export type ProductionDesignContent = z.infer<typeof productionDesignContentSchema>;
export type ProductionDesignDocument = z.infer<typeof productionDesignDocumentSchema>;
export type ProductionDesignWriteInput = z.infer<typeof productionDesignWriteInputSchema>;
export type ProductionDesignRestoreInput = z.infer<typeof productionDesignRestoreInputSchema>;

export const createCreativeDocumentWriteProductionDesignRequest = (
  requestId: string,
  payload: ProductionDesignWriteInput,
) =>
  creativeDocumentWriteProductionDesignRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_WRITE_PRODUCTION_DESIGN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
export const createCreativeDocumentRestoreProductionDesignRequest = (
  requestId: string,
  payload: ProductionDesignRestoreInput,
) =>
  creativeDocumentRestoreProductionDesignRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_RESTORE_PRODUCTION_DESIGN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
export const createCreativeDocumentGetProductionDesignRequest = (
  requestId: string,
  projectId: string,
) =>
  creativeDocumentGetProductionDesignRequestSchema.parse({
    operation: CREATIVE_DOCUMENT_GET_PRODUCTION_DESIGN_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
