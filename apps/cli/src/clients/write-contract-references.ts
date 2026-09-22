import { EntityPayloadSchema, ClaimInputSchema, ChangesCommitInputSchema } from '@narrativeos/contracts/changes';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Export the actual contracts, not a second hand-maintained field catalog.
export async function writeContractReferences(skillDirectory: string): Promise<void> {
  const directory = join(skillDirectory, 'references', 'contracts');
  await mkdir(directory, { recursive: true });
  const entries: string[] = [];
  for (const schema of EntityPayloadSchema.anyOf) {
    const name = schema.properties.entityType.const;
    await writeFile(join(directory, `${name}.json`), JSON.stringify(schema, null, 2) + '\n');
    entries.push(`- ${name}：[完整 payload 字段](contracts/${name}.json)`);
  }
  await writeFile(join(directory, 'claim.json'), JSON.stringify(ClaimInputSchema, null, 2) + '\n');
  const operationsDirectory = join(directory, 'operations');
  await mkdir(operationsDirectory);
  const operations: string[] = [];
  for (const schema of ChangesCommitInputSchema.properties.operations.items.anyOf) {
    const action = schema.properties.action.const;
    await writeFile(join(operationsDirectory, `${action}.json`), JSON.stringify(schema, null, 2) + '\n');
    operations.push(`- ${action}：[完整操作参数](contracts/operations/${action}.json)`);
  }
  await writeFile(join(skillDirectory, 'references', 'contracts.md'), [
    '# 保存字段参考',
    '',
    '由此接入包对应的 contracts 自动生成。宿主展示的工具 Schema 被截断时，只读取本轮需要的类型文件，无需查找应用源码。运行时工具契约及校验结果优先；版本不一致时重新导出接入包。',
    '',
    '下列文件为 entity_create / entity_replace 的完整 payload Schema，required 列出必填字段。entity_update 使用 changes，保留同一 entityType，data 只提交本轮改变的字段；不要据完整 payload 的必填项覆盖未修改内容。',
    '',
    ...entries,
    '',
    '- 图谱断言：[claim 字段](contracts/claim.json)，用于 claim_create / claim_replace。',
    '',
    '以下每个文件对应 changes_commit.operations 中的一个完整操作，包含 action、引用和 payload / changes / claim 等外层结构。不要把对象字段直接平铺到操作上；只读取本轮使用的操作。',
    '',
    ...operations,
    '',
  ].join('\n'));
}
