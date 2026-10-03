import { BusinessError } from '@narrativeos/contracts/common';
import type { SceneData, SceneEditOperation, SceneBlock } from '@narrativeos/contracts/script';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };

export function normalizeScene(data: SceneData, previous: SceneData | undefined, resolveRef: (ref: string) => string, newBlocks: Set<string>): SceneData {
  const next = structuredClone(data);
  const existing = new Set(previous?.blocks?.map(b => b.blockRef));
  if (next.locationRef) next.locationRef = resolveRef(next.locationRef);
  if (next.episodeRef) next.episodeRef = resolveRef(next.episodeRef);
  if (next.characterRefs) next.characterRefs = next.characterRefs.map(resolveRef);
  if (next.eventRefs) next.eventRefs = next.eventRefs.map(resolveRef);
  for (const block of next.blocks ?? []) {
    block.blockRef = resolveRef(block.blockRef);
    if (!existing.has(block.blockRef) && !newBlocks.has(block.blockRef)) invalid('新增段落请使用 new:名称；已有段落只能复用当前场次中的引用。');
    if (block.kind === 'dialogue' && block.speakerRef) block.speakerRef = resolveRef(block.speakerRef);
    if (block.kind === 'action' && block.characterRefs) block.characterRefs = block.characterRefs.map(resolveRef);
  }
  return next;
}
export function editScene(data: SceneData, edits: SceneEditOperation['edits'], resolveRef: (ref: string) => string): SceneData {
  if (data.body !== undefined) invalid('该场次仍是自由文本草稿，请先用 entity_replace 明确转成结构化段落，再局部修改。');
  const next = structuredClone(data); const blocks = next.blocks ??= [];
  const indexOf = (ref: string) => {
    const index = blocks.findIndex(b => b.blockRef === resolveRef(ref));
    return index < 0 ? invalid('未找到当前场次的目标段落，请重新读取后修改。') : index;
  };
  const insert = (block: SceneBlock, afterRef: string | null | undefined) => {
    const position = afterRef === null ? 0 : afterRef === undefined ? blocks.length : indexOf(afterRef) + 1;
    blocks.splice(position, 0, block);
  };
  for (const edit of edits) {
    if (edit.action === 'insert') insert({ ...structuredClone(edit.block), blockRef: resolveRef(edit.localRef) }, edit.afterBlockRef);
    else {
      const index = indexOf(edit.blockRef); const block = blocks[index]!;
      if (edit.action === 'remove') blocks.splice(index, 1);
      else if (edit.action === 'move') {
        if (edit.afterBlockRef && resolveRef(edit.afterBlockRef) === block.blockRef) invalid('段落不能移动到自己后面。');
        blocks.splice(index, 1); insert(block, edit.afterBlockRef);
      } else if (edit.action === 'replace') blocks[index] = { ...structuredClone(edit.block), blockRef: block.blockRef };
      else {
        if (edit.changes.kind !== block.kind) invalid('update 不改变段落类型；改成另一种段落请使用 replace。');
        blocks[index] = { ...block, ...structuredClone(edit.changes) } as SceneBlock;
      }
    }
  }
  return next;
}
export function sceneCharacters(data: SceneData): Set<string> {
  const refs = new Set(data.characterRefs ?? []);
  for (const block of data.blocks ?? []) {
    if (block.kind === 'dialogue' && block.speakerRef) refs.add(block.speakerRef);
    if (block.kind === 'action') for (const ref of block.characterRefs ?? []) refs.add(ref);
  }
  return refs;
}
