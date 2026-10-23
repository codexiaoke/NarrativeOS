import { useEffect, useRef, useState, type RefObject } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { AssetAdoptionBadge } from '@/components/media/asset-adoption-badge';
import { Icon } from '@/components/ui/icon';
import { Button } from '@/components/ui/button';
import { productionPlanHasShot, type ProductionEpisode } from './production-episodes';

type Shot = ProductionReadOutput['shots'][number];
type Plan = ProductionReadOutput['plans'][number];
type Job = ProductionReadOutput['jobs'][number];
export const videoStatusNames = { queued: '等待后台处理', submitting: '正在提交', running: '云端生成中', reconciling: '正在核对云端任务', collecting: '正在保存视频', succeeded: '视频已生成', failed: '生成失败', cancelled: '已取消' };
const terminal = new Set(['succeeded', 'failed', 'cancelled']);

function useVisibleSelection(ref: RefObject<HTMLElement | null>, selection: string) {
  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const reveal = () => {
      const item = container.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');
      if (!item) return;
      const outer = container.getBoundingClientRect(), inner = item.getBoundingClientRect();
      if (inner.left < outer.left || inner.right > outer.right) container.scrollLeft += inner.left - outer.left;
      if (inner.top < outer.top || inner.bottom > outer.bottom) container.scrollTop += inner.top - outer.top;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(container);
    return () => observer.disconnect();
  }, [ref, selection]);
}

export function ProductionEpisodeCards({ groups, data, selectedKey, disabled, onSelect, onRefresh }: {
  groups: ProductionEpisode[]; data: ProductionReadOutput; selectedKey: string; disabled: boolean; onSelect(key: string): void; onRefresh(): void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useVisibleSelection(listRef, selectedKey);
  return <section className="production-episodes" aria-label="制作分集">
    <div className="production-episode-heading"><div className="production-picker-label"><h2>分集</h2><span>本集生成段与最新视频</span></div><Button variant="ghost" disabled={disabled} onClick={onRefresh}>刷新进度</Button></div>
    <div ref={listRef} className="production-episode-cards" role="group" aria-label="选择制作分集">{groups.map(group => {
      const plans = data.plans.filter(plan => group.shots.some(shot => productionPlanHasShot(plan, shot.shotRef)));
      const jobs = data.jobs.filter(job => plans.some(plan => plan.planRef === job.planRef && plan.version === job.planVersion));
      return <button type="button" key={group.key} disabled={disabled} aria-pressed={selectedKey === group.key} aria-label={`${group.label}：${group.title}`} onClick={() => onSelect(group.key)}>
        <span className="production-episode-label">{group.label}{selectedKey === group.key && <span>正在查看</span>}</span>
        <strong>{group.title}</strong><small>{new Set(plans.map(plan => plan.planRef)).size} 个生成段 · {new Set(jobs.filter(job => job.status === 'succeeded' && job.output).map(job => job.planRef)).size} 段可播放</small>
      </button>;
    })}</div>
  </section>;
}

export function ProductionShotDirectory({ shots, data, selectedRef, disabled, onSelect }: {
  shots: Shot[]; data: ProductionReadOutput; selectedRef: string; disabled: boolean; onSelect(ref: string): void;
}) {
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLElement>(null);
  useVisibleSelection(listRef, `${selectedRef}:${query}`);
  const visible = shots.filter(shot => shot.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <aside className="asset-directory production-directory" aria-label="制作镜头目录">
    <div className="asset-directory-heading"><h2>镜头</h2><span>{shots.length}</span></div>
    <label className="detail-search"><Icon name="search" /><input aria-label="搜索制作镜头" placeholder="搜索镜头" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <nav ref={listRef} className="asset-directory-list" aria-label="切换制作镜头">{visible.map(shot => {
      const plans = data.plans.filter(plan => productionPlanHasShot(plan, shot.shotRef));
      const jobs = data.jobs.filter(job => plans.some(plan => plan.planRef === job.planRef && plan.version === job.planVersion));
      const active = jobs.filter(job => !terminal.has(job.status)).length;
      const currentPlans = plans.filter(plan => !plans.some(other => other.planRef === plan.planRef && other.version > plan.version));
      const awaitingSource = currentPlans.length > 0 && currentPlans.every(plan => plan.generationMode === 'latent_continuation' && !plan.continuation);
      const adopted = currentPlans.filter(plan => data.videoAdoptions?.some(row => row.planRef === plan.planRef && row.planVersion === plan.version)).length;
      return <button type="button" key={shot.shotRef} disabled={disabled} title={shot.title} aria-label={`查看镜头：${shot.title}`} aria-current={selectedRef === shot.shotRef ? 'page' : undefined} onClick={() => onSelect(shot.shotRef)}>
        <span className="production-shot-number" aria-hidden="true">{String(shots.indexOf(shot) + 1).padStart(2, '0')}</span>
        <span><strong>{shot.title}</strong><small>约 {Number(shot.durationSeconds.toFixed(2))} 秒 · {jobs.length} 个候选</small><small>{active ? `${active} 项进行中` : !plans.length ? '尚无方案' : !jobs.length ? awaitingSource ? '待绑定来源' : '待生成' : '查看候选'}</small>{adopted > 0 && <small data-adopted="true"><Icon name="check" />已采用 {adopted} 段</small>}</span>
      </button>;
    })}</nav>
    {!visible.length && <p className="detail-muted">{shots.length ? '没有匹配的镜头。' : '镜头保存后会出现在这里。'}</p>}
  </aside>;
}

export function ProductionPlanCards({ plans, data, selected, disabled, onSelect }: {
  plans: Plan[]; data: ProductionReadOutput; selected: Plan | undefined; disabled: boolean; onSelect(key: string): void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useVisibleSelection(listRef, `${selected?.planRef}:${selected?.version}`);
  const planRefs = [...new Set(plans.map(plan => plan.planRef))];
  const planLabel = (plan: Plan) => `${planRefs.length > 1 ? `方案 ${planRefs.indexOf(plan.planRef) + 1} · ` : ''}第 ${plan.version} 版`;
  if (!plans.length) return null;
  return <div className="production-plan-picker" role="group" aria-label="切换执行方案版本">
    <p className="production-picker-label">执行方案<span>{selected ? `正在查看${planLabel(selected)} · ` : ''}{plans.length} 个保存版本</span></p>
    <div ref={listRef} className="production-plan-cards">{[...plans].reverse().map(plan => {
      const workflow = data.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion);
      const historical = plans.some(row => row.planRef === plan.planRef && row.version > plan.version);
      const jobs = data.jobs.filter(row => row.planRef === plan.planRef && row.planVersion === plan.version);
      const adopted = data.videoAdoptions?.some(row => row.planRef === plan.planRef && row.planVersion === plan.version);
      const reviewing = !historical && data.planReviews.some(row => row.ref === plan.planRef && row.reasons.length > 0);
      return <button type="button" key={`${plan.planRef}:${plan.version}`} disabled={disabled} aria-pressed={selected?.planRef === plan.planRef && selected.version === plan.version} onClick={() => onSelect(`${plan.planRef}:${plan.version}`)}>
        <span className="production-plan-title"><strong>{planLabel(plan)}</strong><small>{historical ? '历史 · 仅回看' : reviewing ? '需复核' : '最新版本'}</small></span>
        <span className="production-plan-name" title={workflow?.name}>{workflow?.name ?? '执行方案'}</span>
        <span className="production-plan-meta">{jobs.length} 个候选 · {plan.references.length} 张参考图{adopted && <AssetAdoptionBadge />}</span>
      </button>;
    })}</div>
  </div>;
}

export function VideoCandidateCards({ jobs, selectedRef, adoptedRef, disabled, onSelect }: {
  jobs: Job[]; selectedRef: string | undefined; adoptedRef: string | undefined; disabled: boolean; onSelect(ref: string): void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useVisibleSelection(listRef, selectedRef ?? '');
  if (!jobs.length) return null;
  const ordered = jobs.map((job, index) => ({ job, index })).sort((a, b) => Number(b.job.jobRef === adoptedRef) - Number(a.job.jobRef === adoptedRef));
  return <section className="production-candidates" aria-label="视频候选卡片">
    <div className="production-picker-label"><h3>视频候选 <span>{jobs.length}</span></h3><span>点击卡片预览</span></div>
    <div ref={listRef} className="video-candidate-cards">{ordered.map(({ job, index }) => {
      const adopted = adoptedRef === job.jobRef;
      const viewing = selectedRef === job.jobRef;
      return <button type="button" key={job.jobRef} disabled={disabled} data-adopted={adopted} aria-label={`查看视频候选 ${index + 1}`} aria-pressed={viewing} onClick={() => onSelect(job.jobRef)}>
        <span className="video-candidate-card-heading"><strong>候选 {index + 1}</strong>{adopted ? <AssetAdoptionBadge /> : <Icon name="production" />}</span>
        <span className="video-candidate-state" data-status={job.status}>{job.cancelRequestedAt && !terminal.has(job.status) ? '正在请求取消' : videoStatusNames[job.status]}</span>
        <span className="video-candidate-date"><time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })}</time><span>{viewing ? '正在查看' : job.output ? job.status === 'succeeded' ? '可播放' : '诊断原片' : job.status === 'succeeded' ? '仅输出文件' : '查看任务'}</span></span>
      </button>;
    })}</div>
  </section>;
}

export function ContinuationCandidateCards({ jobs, data, selectedRef, disabled, onSelect }: {
  jobs: Job[]; data: ProductionReadOutput; selectedRef: string; disabled: boolean; onSelect(ref: string): void;
}) {
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  useVisibleSelection(listRef, `${selectedRef}:${query}`);
  const rows = [...jobs].reverse().map(job => {
    const plan = data.plans.find(row => row.planRef === job.planRef && row.version === job.planVersion);
    const shot = data.shots.find(row => row.shotRef === plan?.shotRef && row.version === plan?.shotVersion);
    return { job, title: shot?.title ?? '镜头' };
  });
  const visible = rows.filter(row => row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <section className="continuation-candidate-picker" aria-label="潜空间源候选">
    <div className="production-picker-label"><h3>准确源候选 <span>{jobs.length}</span></h3><button type="button" disabled={disabled || !selectedRef} onClick={() => onSelect('')}>暂不绑定来源</button></div>
    <label className="detail-search"><Icon name="search" /><input aria-label="搜索续接来源镜头" placeholder="搜索来源镜头" value={query} disabled={disabled} onChange={event => setQuery(event.target.value)} /></label>
    <div ref={listRef} className="video-candidate-cards continuation-candidate-cards" role="group" aria-label="选择续接来源">{visible.map(({ job, title }) => <button type="button" key={job.jobRef} disabled={disabled} aria-pressed={selectedRef === job.jobRef} onClick={() => onSelect(job.jobRef)}>
      <strong>{title}</strong><span className="video-candidate-state">方案第 {job.planVersion} 版 · {job.outputArtifacts?.some(row => row.filename === 'latent.safetensors') ? '有潜空间归档' : '无潜空间归档'}</span>
      <span className="video-candidate-date"><time dateTime={job.createdAt}>{new Date(job.createdAt).toLocaleString('zh-CN')}</time>{selectedRef === job.jobRef && <span>当前来源</span>}</span>
    </button>)}</div>
    {!visible.length && <p className="detail-muted">{jobs.length ? '没有匹配的来源镜头。' : '还没有可选择的已生成视频。'}</p>}
    {selectedRef && !rows.some(row => row.job.jobRef === selectedRef) && <p role="status" className="detail-muted">已保存的来源不在当前可选列表中，请核对原方案或另选来源。</p>}
  </section>;
}
