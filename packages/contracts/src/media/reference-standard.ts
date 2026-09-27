import { Type, type Static } from '../common/index.js';

// Software-wide defaults, not facts or artistic styles belonging to one story.
export const ReferenceStandardSchema = Type.Object({
  version: Type.String(), character: Type.String(), scene: Type.String(), prop: Type.String(),
  storyboard: Type.String(), continuity: Type.String(), workflow: Type.String(), verification: Type.String(),
}, { additionalProperties: false });
export type ReferenceStandard = Static<typeof ReferenceStandardSchema>;

export const SceneViewsSchema = Type.Object({
  establishing: Type.String({ minLength: 1, maxLength: 1500, description: '左上：同一地点的全景与整体空间。' }),
  entrance: Type.String({ minLength: 1, maxLength: 1500, description: '右上：入口、出口及相连通道。' }),
  actionArea: Type.String({ minLength: 1, maxLength: 1500, description: '左下：无人活动区，保留站位与行动空间。' }),
  keyStructure: Type.String({ minLength: 1, maxLength: 1500, description: '右下：关键结构、家具或设备安装关系。' }),
  spatialConsistency: Type.String({ minLength: 1, maxLength: 2000, description: '四格共享的门窗、家具、设备位置及光源；只改机位，不移动结构。' }),
}, { additionalProperties: false });
export type SceneViews = Static<typeof SceneViewsSchema>;

export const ImagePreparationSchema = Type.Object({
  standardVersion: Type.String(),
  status: Type.Union([Type.Literal('draft'), Type.Literal('prepared')]),
  executionText: Type.Optional(Type.String()),
  issues: Type.Array(Type.String()),
  imageInspection: Type.Literal('not_performed'),
}, { additionalProperties: false });
export type ImagePreparation = Static<typeof ImagePreparationSchema>;
