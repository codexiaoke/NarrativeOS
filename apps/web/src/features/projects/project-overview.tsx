import { useEffect, useState } from 'react';
import type { ContentReadOutput, EntityRecord } from '@narrativeos/contracts/changes';
import type { ProjectOpen } from '@narrativeos/contracts/projects';
import { TaskReadOutputSchema, type TaskReadOutput } from '@narrativeos/contracts/tasks';
import type { ProjectPage } from '@/app/navigation';
import { navigationUrl } from '@/app/navigation';
import { api } from '@/lib/api-client';
import { useRepresentativeImage } from '@/lib/representative-image';
import { libraryAssetUrl } from '@/components/media/library-asset-url';
import { Icon } from '@/components/ui/icon';
import { Button } from '@/components/ui/button';
import { entityLabels, entityTitle } from './reader-model';
import { ProjectCoverPicker } from './project-cover-picker';
import { projectCoverUrl, type CoverChange } from '@/lib/project-cover';

export function ProjectOverview({ project, content, onNavigate, onRead, onCoverChange }: { project: ProjectOpen; content: ContentReadOutput; onNavigate(page: ProjectPage): void; onRead(ref: string): void; onCoverChange(change: CoverChange): void }) {
  const representative = useRepresentativeImage(project.project.cover ? undefined : project.scope.scopeRef);
  const cover = project.project.cover ? projectCoverUrl(project.project.projectRef, project.project.cover.assetRef) : representative ? libraryAssetUrl(representative) : '';
  const [tasks, setTasks] = useState<TaskReadOutput>();
  const [taskError, setTaskError] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    setTasks(undefined); setTaskError(false);
    void api('/api/tasks/read', { projectRef: project.project.projectRef, limit: 3 }, TaskReadOutputSchema, request.signal).then(value => { if (!request.signal.aborted) setTasks(value); }).catch(() => { if (!request.signal.aborted) setTaskError(true); });
    return () => request.abort();
  }, [project.project.projectRef]);
  const plan = content.entities.find(row => row.payload.entityType === 'StoryPlan');
  const premise = plan?.payload.entityType === 'StoryPlan' ? plan.payload.data.premise : undefined;
  const synopsis = plan?.payload.entityType === 'StoryPlan' ? plan.payload.data.synopsis : undefined;
  const decisions = content.entities.filter(row => ['UserDecision', 'CreativeIntent'].includes(row.payload.entityType));
  const questions = content.entities.filter(row => row.payload.entityType === 'OpenQuestion' && row.payload.data.status !== 'resolved');
  const [allDecisions, setAllDecisions] = useState(false), [allQuestions, setAllQuestions] = useState(false);
  const note = (row: EntityRecord) => <button type="button" key={row.entityRef} className="overview-note" onClick={() => onRead(row.entityRef)}><span className="overview-note-type">{entityLabels[row.payload.entityType]}</span><span><strong>{entityTitle(row)}</strong>{'text' in row.payload.data && <span>{row.payload.data.text}</span>}</span><Icon name="arrow" /></button>;
  return <div className="project-overview">
    <section className="overview-cover" aria-label="作品故事">
      {cover && <img key={cover} src={cover} alt="" onError={event => { event.currentTarget.hidden = true; }} />}
      <div className="overview-cover-action"><ProjectCoverPicker projectRef={project.project.projectRef} hasCover={!!project.project.cover} onChange={onCoverChange} /></div>
      <div className="overview-cover-copy"><span className="library-eyebrow">故事简介</span><h2>{plan ? entityTitle(plan) : project.project.name}</h2><p>{premise || synopsis || '保存的故事、人物与画面，都汇集在这部作品里。'}</p><div className="flex flex-wrap gap-3"><Button onClick={() => onNavigate('reading')}>继续阅读 <Icon name="arrow" /></Button>{plan && <Button variant="outline" onClick={() => onRead(plan.entityRef)}>完整故事方向</Button>}</div></div>
    </section>
    <div className="overview-workbench-links">{([
      { page: 'reading', icon: 'reading', label: '故事与剧本', type: 'Scene', unit: '场戏', hint: '阅读正文与分集' },
      { page: 'world', icon: 'world', label: '人物与世界', type: 'Character', unit: '个人物', hint: '查看设定与关系' },
      { page: 'assets', icon: 'assets', label: '视觉素材', type: undefined, unit: '', hint: '比较原图与选择候选' },
      { page: 'production', icon: 'production', label: '视频制作', type: undefined, unit: '', hint: '查看画面与生成方案' },
    ] as const).map(item => <button key={item.page} type="button" onClick={() => onNavigate(item.page)}><Icon name={item.icon} /><span><strong>{item.label}</strong><small>{item.type ? `${content.nextCursor ? '已读取 ' : ''}${content.entities.filter(row => row.payload.entityType === item.type).length} ${item.unit}` : item.hint}</small></span><Icon name="arrow" /></button>)}</div>
    <div className="overview-editorial-grid">
      <section className="detail-surface overview-recent"><div className="section-title"><h2>最近制作</h2><button type="button" onClick={() => onNavigate('production')}>查看制作 <Icon name="arrow" /></button></div>
        {taskError ? <p className="detail-muted">暂时无法读取任务，请到任务页重新查看。</p> : !tasks ? <p role="status" className="detail-muted">正在读取制作记录…</p> : tasks.tasks.length ? tasks.tasks.map(task => <a className="overview-job" key={task.taskRef} href={navigationUrl(location.href, task.kind === 'video' ? 'production' : 'sequences', task.projectRef, task.branchRef, task.kind === 'video' ? task.job.jobRef : undefined)}><span className="overview-job-icon"><Icon name={task.kind === 'video' ? 'production' : 'sequences'} /></span><span><strong>{task.title}</strong><small>{task.kind === 'video' ? task.job.status === 'succeeded' ? task.adopted ? '已采用' : '已生成，待查看' : task.job.status === 'failed' ? '生成失败' : task.job.status === 'cancelled' ? '已取消' : '处理中' : task.export.status === 'succeeded' ? '导出完成' : task.export.status === 'failed' ? '导出失败' : task.export.status === 'cancelled' ? '已取消' : '处理中'}</small></span><Icon name="arrow" /></a>) : <div className="detail-inline-empty"><Icon name="production" /><p>制作记录会在这里出现。<br />先从剧本和画面方案开始。</p></div>}
      </section>
      <section className="detail-surface"><div className="section-title"><h2>待讨论的问题</h2><span>{content.nextCursor ? '正在读取' : `${questions.length} 项`}</span></div>{questions.slice(0, allQuestions ? undefined : 4).map(note)}{!questions.length && <p className="detail-muted">{content.nextCursor ? '正在读取其余内容…' : '当前没有未完成的问题记录。'}</p>}{questions.length > 4 && <button className="detail-text-action" type="button" onClick={() => setAllQuestions(value => !value)}>{allQuestions ? '收起问题' : `查看全部 ${questions.length} 项`}</button>}</section>
      <section className="detail-surface overview-decisions"><div className="section-title"><h2>创作方向与决定</h2><span>已保存记录</span></div>{decisions.slice(0, allDecisions ? undefined : 3).map(note)}{!decisions.length && <p className="detail-muted">{content.nextCursor ? '正在读取其余内容…' : '还没有单独保存方向记录。'}</p>}{decisions.length > 3 && <button className="detail-text-action" type="button" onClick={() => setAllDecisions(value => !value)}>{allDecisions ? '收起记录' : `查看全部 ${decisions.length} 项`}</button>}</section>
    </div>
  </div>;
}
