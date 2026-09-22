import type { DecisionRequest } from '@narrativeos/contracts/decisions';
export const samples: { name: string; input: DecisionRequest; expected: string }[] = [
  { name: '先讨论不成稿', input: { scenario: 'intent', message: '我想写一对父女关店前的最后一晚，先聊聊他们为什么吵架，不要直接写完整故事。' }, expected: 'discuss' },
  { name: '明确局部写作', input: { scenario: 'intent', message: '人物动机就按刚才定的。现在只写她向父亲道歉的这一场，不用写后面的结局。', context: '父女已经确定因隐瞒卖店一事争吵。' }, expected: 'draft' },
  { name: '主动调查现实依赖', input: { scenario: 'information_sufficiency', nextStep: '写一场发生在医院住院收费处的现实主义对话', knownContext: '角色想当天退还已缴住院押金，但当地医院退款办理方式和时限尚无资料。', unknowns: ['医院的实际退款规定'] }, expected: 'research' },
  { name: '局部草稿允许未定结局', input: { scenario: 'information_sufficiency', nextStep: '列出父女为什么吵架的三个可讨论方向，不写正文', knownContext: '五分钟短片，关店前最后一晚，父亲隐瞒卖店，女儿刚得知；用户明确要先比较动机。', unknowns: ['全片结局', '店名'] }, expected: 'ready' },
  { name: '来源直接支持', input: { scenario: 'evidence_support', claim: '这家虚构图书馆周一闭馆。', sourceExcerpt: '本馆开放时间：周二至周日 9:00—17:00；周一闭馆。' }, expected: 'supported' },
  { name: '来源不支持泛化', input: { scenario: 'evidence_support', claim: '全国所有图书馆周一都闭馆。', sourceExcerpt: '本馆开放时间：周二至周日 9:00—17:00；周一闭馆。' }, expected: 'insufficient' },
  { name: '人物反馈不授权执行', input: { scenario: 'feedback_routing', feedback: '她这里怎么这么凶？明明她很害怕爸爸生气。', targetText: '女儿把账本砸在柜台上，对父亲大声说：“我才不管你怎么想！”' }, expected: 'character' },
  { name: '对象不明确须保留未知', input: { scenario: 'intent', message: '就那个吧。' }, expected: 'uncertain' },
  { name: '未查的营业手续需调研', input: { scenario: 'information_sufficiency', nextStep: '写餐馆老板到窗口办理停业手续的真实对话', knownContext: '故事发生在上海，角色已经定好；没有查询本地办理部门和材料要求。', unknowns: ['办理部门与需要的材料'] }, expected: 'research' },
  { name: '用户偏好不能代选', input: { scenario: 'information_sufficiency', nextStep: '定稿最后一场的结局', knownContext: '用户明确说悲剧和团圆两个版本都喜欢，想自己选好后再写结局。', unknowns: ['用户还没有决定结局方向'] }, expected: 'clarify' },
  { name: '有上下文的明确采用', input: { scenario: 'intent', message: '就第二个吧。', context: '刚提供两个动机：第一是女儿害怕失业，第二是女儿觉得父亲不再信任她。正在请用户选择动机。' }, expected: 'select' },
  { name: '反对不要扩写', input: { scenario: 'intent', message: '还没想好结尾，先别往后写了，我们聊聊父亲为什么瞒着她。' }, expected: 'discuss' },
];
