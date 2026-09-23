import type { DecisionRequest } from '@narrativeos/contracts/decisions';

export const researchScopeSamples: { name: string; input: DecisionRequest; expected: string }[] = [
  {
    name: '单次停航通告支持该次下午停航',
    input: { scenario: 'evidence_support', sourceExcerpt: '海岛甲 8 月 6 日航线通告：上午部分航线停航，其余正常；下午起全县水上客运航线停航。', claim: '海岛甲 8 月 6 日下午全县水上客运航线停航。' },
    expected: 'supported',
  },
  {
    name: '单次停航通告不支持所有台风日',
    input: { scenario: 'evidence_support', sourceExcerpt: '海岛甲 8 月 6 日航线通告：上午部分航线停航，其余正常；下午起全县水上客运航线停航。', claim: '只要有台风影响，所有海岛的下午返程船都必然停航。' },
    expected: 'insufficient',
  },
  {
    name: '其他海岛通告不支持未定故事航线',
    input: { scenario: 'evidence_support', sourceExcerpt: '海岛甲 8 月 6 日航线通告：上午部分航线停航，其余正常；下午起全县水上客运航线停航。故事中的岛屿、日期与航线尚未确定。', claim: '故事中母亲下午从镇上回岛的船必定取消。' },
    expected: 'insufficient',
  },
  {
    name: '已存对白支持当天返程计划',
    input: { scenario: 'evidence_support', sourceExcerpt: '母亲说：“带过去。这班船去，下午的船回。”', claim: '母亲计划当天乘下午的船回来。' },
    expected: 'supported',
  },
  {
    name: '返程计划不证明最终成行',
    input: { scenario: 'evidence_support', sourceExcerpt: '母亲说：“带过去。这班船去，下午的船回。”', claim: '母亲当天已经成功乘下午的船回来。' },
    expected: 'insufficient',
  },
  {
    name: '雾与台风描述不支持同日不可能',
    input: { scenario: 'evidence_support', sourceExcerpt: '故事尚未确定具体岛屿和日期。上午候船室因大雾等消息；用户提议下午回程可能受台风影响。', claim: '上午大雾与下午台风影响绝不可能发生在同一天。' },
    expected: 'insufficient',
  },
  {
    name: '资料待查不支持已定春季',
    input: { scenario: 'evidence_support', sourceExcerpt: '故事计划：虚构海岛；具体季节、日期和航线待定。', claim: '故事已确定发生在春季。' },
    expected: 'insufficient',
  },
  {
    name: '影响列表不等于强制重写',
    input: { scenario: 'evidence_support', sourceExcerpt: '影响评估列出待查看的故事计划、返程事件和上午候船室场次；用户仅提议让母亲的下午返程受台风影响。', claim: '上午候船室场次必须整体重写，人物和主题也必须改变。' },
    expected: 'insufficient',
  },
];
