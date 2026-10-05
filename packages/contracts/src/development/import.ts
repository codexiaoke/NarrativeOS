import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { ChangesCommitOutputSchema } from '../changes/index.js';
export const NovelSourceImportInputSchema = Type.Object({
  scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  title: Type.String({ minLength: 1, maxLength: 200 }), text: Type.String({ minLength: 1, maxLength: 1_000_000 }),
  locator: Type.Optional(Type.String({ minLength: 1, maxLength: 800 })),
}, { additionalProperties: false, description: '将已取得的小说纯文本原样导入为 document 来源；容量分段保存并返回稳定引用，不读取网址、不生成摘要或剧本。' });
export const NovelSourceImportOutputSchema = ChangesCommitOutputSchema;
export type NovelSourceImportInput = Static<typeof NovelSourceImportInputSchema>;
