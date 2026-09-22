import { EntityPayloadSchema, ClaimInputSchema } from '@narrativeos/contracts/changes';
import { SceneEditOperationSchema } from '@narrativeos/contracts/script';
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
  for (const [name, schema] of [['claim', ClaimInputSchema], ['scene-edit', SceneEditOperationSchema]] as const) {
    await writeFile(join(directory, `${name}.json`), JSON.stringify(schema, null, 2) + '\n');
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
    '- 场次分段修改：[scene_edit 操作](contracts/scene-edit.json)。',
    '',
  ].join('\n'));
}
