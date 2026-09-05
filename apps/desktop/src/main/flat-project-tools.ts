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
    assemble(flatProjectArgumentsSchema.parse(raw), true),
  );
}
export function assembleFlatProjectUpdate(raw: unknown) {
  return projectSettingsPatchSchema.parse(assemble(flatProjectArgumentsSchema.parse(raw), false));
}
