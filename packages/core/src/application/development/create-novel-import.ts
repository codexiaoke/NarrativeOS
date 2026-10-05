import { BusinessError, Value } from '@narrativeos/contracts/common';
import { NovelSourceImportInputSchema, type NovelSourceImportInput } from '@narrativeos/contracts/development/import';
import type { ChangesCommitInput, ChangesCommitOutput } from '@narrativeos/contracts/changes';
import type { ExecutionContext } from '../execution-context.js';
import type { System } from '../../ports/system.js';
import { authorize } from '../access/authorize.js';
import { novelSources } from '../../domain/development/novel-source.js';
export function createNovelImport(commit: (input: ChangesCommitInput, ctx: ExecutionContext) => Promise<ChangesCommitOutput>, system: System) {
  return { async novelSourceImport(input: NovelSourceImportInput, ctx: ExecutionContext): Promise<ChangesCommitOutput> {
    authorize(ctx, 'write');
    if (!Value.Check(NovelSourceImportInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '原文导入参数不符合契约；单次最多一百万字符。', retryable: false });
    // Both payload and operation identity are stable on an uncertain retry.
    const importRef = 'document_' + system.fingerprint({ clientId: ctx.clientId, input });
    return commit({ scopeRef: input.scopeRef, expectedRevision: input.expectedRevision, idempotencyKey: 'novel_' + system.fingerprint(input.idempotencyKey), summary: '导入小说原文',
      operations: novelSources(input.title, input.text, input.locator, importRef).map((payload, index) => ({ action: 'entity_create', localRef: `new:novel-${index + 1}`, payload })) }, ctx);
  } };
}
