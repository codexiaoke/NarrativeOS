import { z } from 'zod';
import {
  agentProjectCreateArgumentsSchema,
  projectSettingsPatchSchema,
  projectCreativeBriefPatchSchema,
  deliveryClassificationSelectionSchema,
  DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
} from '@narrativeos/contracts';

const delivery = deliveryClassificationSelectionSchema.omit({ structure: true }).partial();
const brief = projectCreativeBriefPatchSchema;
const fields = {
  name: z.string().trim().min(1).max(80).optional(),
  ...delivery.shape,
  privacy: delivery.shape.privacy.describe(
    '只有用户明确要求本地、离线、云端或混合处理时才填写；不能把 local-only 当作谨慎默认值，用户未说明时必须省略。',
  ),
  ...brief.shape,
  genre: brief.shape.genre.describe(
    '故事题材，例如家庭、悬疑、爱情、职场；与作品形式不同，用户提到时必须保留。',
  ),
  tone: brief.shape.tone.describe('创作风格和情绪，例如克制、贴近日常生活。'),
  requirements: brief.shape.requirements.describe('用户要求创作时满足的具体条件。'),
  exclusions: brief.shape.exclusions.describe('用户明确不要的情节或套路，例如不要失忆反转。'),
  structureKind: z
    .enum(['single', 'series'])
    .optional()
    .describe('single 表示单部，series 表示系列。修改同一结构的时长或集数可省略。'),
  targetDurationSeconds: z
    .number()
    .int()
    .min(15)
    .max(14400)
    .optional()
    .describe('单部总时长，单位秒；10 分钟填写 600。'),
  targetEpisodeCount: z.number().int().min(1).max(1000).optional().describe('系列总集数。'),
  targetEpisodeDurationSeconds: z
    .number()
    .int()
    .min(15)
    .max(3600)
    .optional()
    .describe('系列每集时长，单位秒。'),
};
export const flatProjectArgumentsSchema = z.object(fields).strict();
export const flatProjectCreateArgumentsSchema = z
  .object({
    ...fields,
    structureKind: z
      .enum(['single', 'series'])
      .describe(
        '创建项目必须明确填写。用户说单部、短片或电影时填 single；用户说系列或多集时填 series；用户未说明时明确填写界面默认 series。',
      ),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.structureKind === 'single') {
      if (input.targetDurationSeconds === undefined)
        context.addIssue({
          code: 'custom',
          message:
            '创建单部项目必须填写 targetDurationSeconds。请把用户说的分钟数换算成秒；用户未说明时明确填写 90。',
          path: ['targetDurationSeconds'],
        });
      if (
        input.targetEpisodeCount !== undefined ||
        input.targetEpisodeDurationSeconds !== undefined
      )
        context.addIssue({
          code: 'custom',
          message: 'single 不能填写系列集数或单集时长。',
          path: ['structureKind'],
        });
      return;
    }
    if (input.targetEpisodeCount === undefined)
      context.addIssue({
        code: 'custom',
        message: '创建系列项目必须填写 targetEpisodeCount；用户未说明时明确填写 24。',
        path: ['targetEpisodeCount'],
      });
    if (input.targetEpisodeDurationSeconds === undefined)
      context.addIssue({
        code: 'custom',
        message:
          '创建系列项目必须填写 targetEpisodeDurationSeconds；用户未说明时明确填写 90。',
        path: ['targetEpisodeDurationSeconds'],
      });
    if (input.targetDurationSeconds !== undefined)
      context.addIssue({
        code: 'custom',
        message: 'series 不能填写单部总时长。',
        path: ['structureKind'],
      });
  });

function pick(input: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(
    keys.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]),
  );
}
function assemble(input: z.infer<typeof flatProjectArgumentsSchema>, creating: boolean) {
  const creativeBrief = pick(input, Object.keys(brief.shape));
  const classification = pick(input, Object.keys(delivery.shape));
  const structure = pick(input, [
    'targetDurationSeconds',
    'targetEpisodeCount',
    'targetEpisodeDurationSeconds',
  ]);
  if (input.structureKind) structure.kind = input.structureKind;
  if (creating && Object.keys(structure).length > 0) {
    structure.kind ??= structure.targetDurationSeconds !== undefined ? 'single' : 'series';
    if (structure.kind === 'single') structure.targetDurationSeconds ??= 90;
    else {
      const defaults = DEFAULT_PROJECT_DELIVERY_CLASSIFICATION.structure;
      structure.targetEpisodeCount ??=
        defaults.kind === 'series' ? defaults.targetEpisodeCount : 24;
      structure.targetEpisodeDurationSeconds ??=
        defaults.kind === 'series' ? defaults.targetEpisodeDurationSeconds : 90;
    }
  }
  if (Object.keys(structure).length) classification.structure = structure;
  return {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(Object.keys(creativeBrief).length ? { creativeBrief } : {}),
    ...(Object.keys(classification).length ? { deliveryClassification: classification } : {}),
  };
}
export function assembleFlatProjectCreate(raw: unknown) {
  return agentProjectCreateArgumentsSchema.parse(
    assemble(flatProjectCreateArgumentsSchema.parse(raw), true),
  );
}
export function assembleFlatProjectUpdate(raw: unknown) {
  return projectSettingsPatchSchema.parse(assemble(flatProjectArgumentsSchema.parse(raw), false));
}

export function stripUnstatedProjectCreationPrivacy(raw: unknown, userMessage?: string): unknown {
  if (
    userMessage === undefined ||
    /(?:本地|离线|不上云|不上传|云端|云服务|云模型|混合)(?:模式|处理|运行|保存|存储|上传|发送|都可以|均可)?/u.test(
      userMessage,
    ) ||
    raw === null ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  )
    return raw;
  const { privacy: _unstatedPrivacy, ...specified } = raw as Record<string, unknown>;
  return specified;
}
