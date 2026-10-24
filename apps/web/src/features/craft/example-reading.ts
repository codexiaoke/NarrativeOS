import type { ExampleProject } from '@narrativeos/contracts/craft';

type Paragraph = { text: string; dialogue: boolean };
export type ExampleReadingSection = { key: string; title: string; paragraphs: Paragraph[] };
type Content = ExampleProject['content'];
function title(row: Content[number]): string {
  const data = row.payload.data;
  return 'name' in data ? data.name : 'title' in data ? data.title : '相关内容';
}

export function exampleReading(content: Content): ExampleReadingSection[] {
  const label = (ref: string, fallback: string) => {
    const row = content.find(item => item.localRef === ref);
    return row ? title(row) : fallback;
  };
  return content.map(row => {
    const payload = row.payload, paragraphs: Paragraph[] = [];
    const add = (value: string | undefined, prefix = '') => { if (value) paragraphs.push({ text: prefix + value, dialogue: false }); };
    if (payload.entityType === 'Scene') {
      if (payload.data.blocks) for (const block of payload.data.blocks) paragraphs.push({
        text: block.kind === 'dialogue' ? `${block.speakerRef ? label(block.speakerRef, '说话人') : '说话人'}：${block.text}` : block.text,
        dialogue: block.kind === 'dialogue',
      });
      else add(payload.data.body);
    } else if (payload.entityType === 'Source') add(payload.data.excerpt);
    else if (payload.entityType === 'AdaptationPlan') {
      add(payload.data.medium, '改编形式：'); add(payload.data.scope, '本次覆盖：'); add(payload.data.brief, '改编方向：');
      add(payload.data.retained, '保留内容：'); add(payload.data.changes, '删改与新增：');
      for (const mapping of payload.data.mappings ?? []) add(`${label(mapping.sourceRef, '原文')} → ${mapping.targetRefs.map(ref => label(ref, '改编结果')).join('、')}${mapping.approach ? '\n' + mapping.approach : ''}`, '原文对应：');
    } else if (payload.entityType === 'Episode') {
      add(payload.data.synopsis); add(payload.data.opening, '开场：'); add(payload.data.change, '变化：'); add(payload.data.ending, '收束：');
    } else if (payload.entityType === 'StoryPlan') add(payload.data.synopsis ?? payload.data.premise);
    else {
      if ('description' in payload.data) add(payload.data.description);
      if ('motivation' in payload.data) add(payload.data.motivation);
    }
    return { key: row.localRef, title: title(row), paragraphs };
  });
}
