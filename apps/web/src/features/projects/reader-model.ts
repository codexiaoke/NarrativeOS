import type { EntityRecord } from '@narrativeos/contracts/changes';
export const entityLabels = { AdaptationPlan: '小说改编方案', DevelopmentProposal: '剧情研发候选', IPBible: 'IP 设定', Season: '季度规划', CharacterState: '人物阶段状态', StoryThread: '伏笔与承诺线', StoryPlan: '故事方向', Character: '人物', Location: '地点', Plotline: '故事线', Event: '剧情事件', Scene: '场次', Episode: '分集', Source: '来源', CreativeIntent: '创作意图', UserDecision: '用户决定', OpenQuestion: '待定问题' };
export function entityTitle(entity: EntityRecord): string {
  const data = entity.payload.data;
  return 'title' in data ? data.title : 'name' in data ? data.name : data.question;
}
export function sourceLink(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined; }
  catch { return undefined; }
}
