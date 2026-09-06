import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  productionLocationFieldsSchema,
  productionPropFieldsSchema,
  productionSceneStateFieldsSchema,
  createCreativeDocumentGetProductionDesignRequest,
  createCreativeDocumentWriteProductionDesignRequest,
  createCreativeDocumentRestoreProductionDesignRequest,
  creativeDocumentGetProductionDesignResponseSchema,
  creativeDocumentWriteProductionDesignResponseSchema,
  creativeDocumentRestoreProductionDesignResponseSchema,
  type ProductionDesignWriteInput,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { ProjectAgentToolError } from './project-agent-query-service';

const metadata = {
  changeKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z][a-z0-9._-]*$/u)
    .describe('本次修改的幂等标识；同一操作重试保持相同值，新修改使用新值。'),
  expectedVersionNumber: z
    .union([
      z.number().int().min(1),
      z
        .string()
        .regex(/^[1-9]\d{0,8}$/u)
        .describe('仅兼容模型把正整数版本号编码为数字字符串；不要使用小数、前导零或表达式。'),
    ])
    .nullable()
    .describe(
      '最近一次 get_context 或保存结果 document.current.versionNumber；每次保存后版本会增加，下一次保存使用新版本。只有尚无文档时填 null。冲突时先重新读取上下文再修正参数重试。',
    ),
  instruction: z.string().trim().min(1).max(1_000).describe('本次修改的简明说明。'),
};
export const productionLocationArgumentsSchema = productionLocationFieldsSchema.extend(metadata);
export const productionPropArgumentsSchema = productionPropFieldsSchema.extend(metadata);
export const productionSceneStateArgumentsSchema =
  productionSceneStateFieldsSchema.extend(metadata);
export const productionDesignRestoreArgumentsSchema = z
  .object({
    ...metadata,
    sourceVersionNumber: z.number().int().min(1),
  })
  .strict();

type WriteArguments =
  | ({ kind: 'location' } & z.infer<typeof productionLocationArgumentsSchema>)
  | ({ kind: 'prop' } & z.infer<typeof productionPropArgumentsSchema>)
  | ({ kind: 'scene_state' } & z.infer<typeof productionSceneStateArgumentsSchema>);

/** Only explicit fields cross the model boundary. IDs/version locks are resolved by code. */
export class ProjectProductionDesignToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly model: RuntimeModelSelection,
  ) {}

  public async getContext() {
    const response = creativeDocumentGetProductionDesignResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentGetProductionDesignRequest(randomUUID(), this.requireProject()),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return response.result;
  }

  public async write(input: WriteArguments) {
    const { changeKey, expectedVersionNumber, instruction, ...fields } = input;
    const requestMetadata = await this.metadata(changeKey, expectedVersionNumber, instruction);
    const response = creativeDocumentWriteProductionDesignResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteProductionDesignRequest(randomUUID(), {
          ...fields,
          ...requestMetadata,
        } as ProductionDesignWriteInput),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return {
      ...response.result,
      nextExpectedVersionNumber: response.result.document.current.versionNumber,
      message:
        '制作设计已保存为正式文字版本；下一次修改使用 nextExpectedVersionNumber。没有生成参考图或视频。',
    };
  }

  public async restore(input: z.infer<typeof productionDesignRestoreArgumentsSchema>) {
    const response = creativeDocumentRestoreProductionDesignResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentRestoreProductionDesignRequest(randomUUID(), {
          ...(await this.metadata(input.changeKey, input.expectedVersionNumber, input.instruction)),
          sourceVersionNumber: input.sourceVersionNumber,
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return {
      ...response.result,
      message: '历史制作设计已恢复为新版本，原有版本保留；受影响的下游需要重新核对。',
    };
  }

  private async metadata(
    changeKey: string,
    expectedInput: number | string | null,
    instruction: string,
  ) {
    // A provider may encode a nullable integer as a numeric string. Decode only
    // the explicitly allowed canonical representation; never infer a version.
    const expected = typeof expectedInput === 'string' ? Number(expectedInput) : expectedInput;
    const context = await this.getContext();
    const previous =
      expected === null
        ? undefined
        : context.versions.find((version) => version.versionNumber === expected);
    if (expected !== null && previous === undefined)
      throw new ProjectAgentToolError(
        'VERSION_CONFLICT',
        '没有找到所引用的制作设计版本，请读取当前上下文。',
      );
    const projectId = this.requireProject();
    // Resolve the original version even on replay, so a retry has the same durable intent.
    return {
      expectedCurrentVersionId: previous?.versionId ?? null,
      idempotencyKey: stableUuid(`${projectId}:production-design:${changeKey}`),
      changeSummary: instruction,
      projectId,
      modelId: this.model.modelId,
      providerId: this.model.provider,
      skillName: 'scene-production' as const,
      skillVersion: '2',
    };
  }

  private requireProject(): string {
    if (this.projectId === null)
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先创建或选择项目。');
    return this.projectId;
  }
}

function stableUuid(value: string): string {
  const hash = createHash('sha256').update(value).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
