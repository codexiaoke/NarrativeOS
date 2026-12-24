import type { ReactNode } from 'react';
import type { EntityRecord } from '@narrativeos/contracts/changes';
import type { IPBibleData } from '@narrativeos/contracts/series';
export const seriesLabels = { IPBible: 'IP 设定', Season: '季度规划', Episode: '分集', CharacterState: '人物阶段状态', StoryThread: '伏笔与承诺线' };
export const threadKinds: Record<string, string> = { foreshadowing: '伏笔', mystery: '谜团', relationship: '关系', conflict: '冲突', promise: '承诺' };
export const threadStatuses: Record<string, string> = { planned: '构思中', active: '推进中', resolved: '已解决', dropped: '已放弃' };
export const phases: Record<string, string> = { plant: '铺垫', advance: '推进', reveal: '揭示', payoff: '兑现' };
function Text({ label, value }: { label: string; value?: string | undefined }) { return value ? <p className="whitespace-pre-wrap text-sm leading-7"><strong>{label}：</strong>{value}</p> : null; }
export function SeriesRecord({ record, reference = () => '关联记录', onShared }: { record: EntityRecord; reference?: (ref: string) => ReactNode; onShared?: (link: NonNullable<IPBibleData['sharedBible']>) => void }) {
  const p = record.payload;
  return <div className="space-y-2">
    {p.entityType === 'IPBible' && <><Text label="系列前提" value={p.data.premise} /><Text label="作品气质" value={p.data.tone} /><Text label="世界设定" value={p.data.worldRules} /><Text label="持续故事机制" value={p.data.storyEngine} />
      {!!p.data.canonRefs?.length && <p className="text-sm">关联设定：{p.data.canonRefs.map(ref => <span key={ref} className="mr-3">{reference(ref)}</span>)}</p>}
      {p.data.sharedBible && <p className="text-sm">引用了另一作品固定版本的 IP 设定。{onShared && <button className="ml-2 underline" onClick={() => onShared(p.data.sharedBible!)}>读取共享设定</button>}</p>}</>}
    {p.entityType === 'Season' && <><p className="text-sm">第{p.data.number}季{p.data.ipBibleRef && <> · {reference(p.data.ipBibleRef)}</>}</p><Text label="季度概要" value={p.data.synopsis} /><Text label="发展过程" value={p.data.progression} /><Text label="结局方向" value={p.data.ending} /></>}
    {p.entityType === 'Episode' && <><p className="text-sm">第{p.data.number}集{p.data.seasonRef && <> · {reference(p.data.seasonRef)}</>}</p><Text label="本集概要" value={p.data.synopsis} /><Text label="开场" value={p.data.opening} /><Text label="局势变化" value={p.data.change} /><Text label="结尾" value={p.data.ending} />
      {!!p.data.contextRefs?.length && <p className="text-sm">续写上下文：{p.data.contextRefs.map(ref => <span key={ref} className="mr-3">{reference(ref)}</span>)}</p>}</>}
    {p.entityType === 'CharacterState' && <><p className="text-sm">人物：{reference(p.data.characterRef)}{p.data.episodeRef && <> · {reference(p.data.episodeRef)}</>}</p><Text label="故事时间" value={p.data.timeLabel} /><Text label="阶段处境" value={p.data.description} /><Text label="此时知道什么" value={p.data.knowledge} /><Text label="此时目标" value={p.data.goals} />
      {p.data.relationships?.map((r, i) => <p key={i} className="whitespace-pre-wrap text-sm">与 {reference(r.characterRef)} 的关系：{r.description}</p>)}
      {p.data.previousStateRef && <p className="text-sm">接续状态：{reference(p.data.previousStateRef)}</p>}</>}
    {p.entityType === 'StoryThread' && <><p className="text-sm">{threadKinds[p.data.kind]} · {threadStatuses[p.data.status]}{p.data.ipBibleRef && <> · {reference(p.data.ipBibleRef)}</>}</p><Text label="这条线要处理什么" value={p.data.summary} />
      <ol className="space-y-2">{p.data.milestones?.map((m, i) => <li key={i} className="whitespace-pre-wrap text-sm">{phases[m.phase]} · {reference(m.episodeRef)}{m.sceneRef && <> · {reference(m.sceneRef)}</>}{m.eventRef && <> · {reference(m.eventRef)}</>}：{m.description}</li>)}</ol></>}
    {'sourceRefs' in p.data && !!p.data.sourceRefs?.length && <p className="text-sm">来源：{p.data.sourceRefs.map(ref => <span key={ref} className="mr-3">{reference(ref)}</span>)}</p>}
  </div>;
}
