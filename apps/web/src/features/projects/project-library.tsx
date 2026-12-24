import { useEffect, useState } from 'react';
import type { Project } from '@narrativeos/contracts/projects';
import { type LibraryAsset } from '@narrativeos/contracts/library';
import { TaskReadOutputSchema, type Task } from '@narrativeos/contracts/tasks';
import { readRepresentativeImage } from '@/lib/representative-image';
import { api } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from '@/components/ui/icon';
import { libraryAssetUrl } from '@/components/media/library-asset-url';
import { projectCoverUrl } from '@/lib/project-cover';

export type LibraryDestination = 'overview' | 'production' | 'sequences';
type Props = { projects: Project[]; hasMore: boolean; busy: boolean; onRefresh(): void; onMore(): void; onOpen(ref: string, page?: LibraryDestination, branchRef?: string, jobRef?: string): void };
function lastProject() { try { return localStorage.getItem('narrativeos:last-project'); } catch { return null; } }

export function ProjectLibrary({ projects, hasMore, busy, onRefresh, onMore, onOpen }: Props) {
  const [query, setQuery] = useState('');
  const [covers, setCovers] = useState<Record<string, LibraryAsset>>({});
  const [tasks, setTasks] = useState<Task[]>();
  const [mediaError, setMediaError] = useState(false);
  const [taskError, setTaskError] = useState(false);
  const [recent] = useState(lastProject);
  useEffect(() => {
    const request = new AbortController(); setMediaError(false); setTaskError(false);
    void Promise.allSettled(projects.map(async project => {
      if (project.cover) return undefined;
      const cover = await readRepresentativeImage({ projectRef: project.projectRef }, request.signal);
      return cover ? [project.projectRef, cover] as const : undefined;
    })).then(results => {
      if (request.signal.aborted) return;
      setCovers(Object.fromEntries(results.flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : [])));
      setMediaError(results.some(result => result.status === 'rejected'));
    });
    void api('/api/tasks/read', { statuses: ['succeeded', 'failed'], limit: 6 }, TaskReadOutputSchema, request.signal)
      .then(result => { if (!request.signal.aborted) setTasks(result.tasks.filter(task => task.kind === 'film' || !task.adopted).slice(0, 3)); })
      .catch(() => { if (!request.signal.aborted) setTaskError(true); });
    return () => request.abort();
  }, [projects]);
  const featured = projects.find(project => project.projectRef === recent) ?? projects.find(project => project.projectRef === tasks?.[0]?.projectRef) ?? [...projects].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const filtered = projects.filter(project => project.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  function artwork(project: Project, hero = false) {
    const cover = covers[project.projectRef];
    const url = project.cover ? projectCoverUrl(project.projectRef, project.cover.assetRef) : cover ? libraryAssetUrl(cover) : '';
    return url ? <img key={url} src={url} alt="" loading={hero ? 'eager' : 'lazy'} onError={event => { event.currentTarget.hidden = true; }} /> : <span className="project-artwork-fallback" aria-hidden="true"><Icon name="reading" /><span>{project.name.slice(0, 1)}</span></span>;
  }
  return <section className="project-library" aria-label="作品列表">
    <div className="view-heading"><div><h1>作品</h1><p className="view-description">继续创作，查看已经保存的故事与画面。</p></div><div className="library-toolbar"><label className="library-search"><Icon name="search" /><Input aria-label="搜索已加载作品" placeholder="搜索作品" value={query} onChange={event => setQuery(event.target.value)} /></label><Button variant="outline" disabled={busy} onClick={onRefresh}>刷新</Button></div></div>
    {!projects.length ? <div className="workspace-empty"><Icon name="reading" /><h2>从一个想法开始</h2><p>在 AI 客户端开始讨论并保存作品，这里会同步展示剧本、素材和制作进度。</p></div> : <>
      {!query.trim() && featured && <div className="library-featured-row"><button type="button" className="library-hero" disabled={busy} onClick={() => onOpen(featured.projectRef)} aria-label={`继续${featured.name}`}><span className="library-hero-art">{artwork(featured, true)}</span><span className="library-hero-copy"><span className="library-eyebrow">{featured.projectRef === recent ? '最近打开' : featured.projectRef === tasks?.[0]?.projectRef ? '最近有新结果' : '从这里开始'}</span><span className="library-hero-title">{featured.name}</span><span className="library-hero-description">查看故事与剧本，接续素材和制作。</span><span className="library-resume">继续这部作品 <Icon name="arrow" /></span></span></button>
        <aside className="library-results" aria-label="最近任务结果"><h2>最近结果</h2>{taskError ? <p className="text-sm text-muted-foreground">任务结果暂时无法读取，可前往任务中心重新查看。</p> : !tasks ? <p role="status" className="text-sm text-muted-foreground">正在读取结果…</p> : tasks.length ? tasks.map(task => <button type="button" className="library-result" key={task.taskRef} disabled={busy} onClick={() => onOpen(task.projectRef, task.kind === 'film' ? 'sequences' : 'production', task.branchRef, task.kind === 'video' ? task.job.jobRef : undefined)}><span className="library-result-icon"><Icon name={task.kind === 'film' ? 'sequences' : 'production'} /></span><span><strong>{task.title}</strong><span>{task.projectName} · {task.kind === 'video' ? task.job.status === 'succeeded' ? '已生成，待查看' : '生成失败' : task.export.status === 'succeeded' ? '导出已完成' : '导出失败'}</span></span><Icon name="arrow" /></button>) : <p className="library-no-results">生成与导出后，最近的任务结果会显示在这里。</p>}</aside>
      </div>}
      <div className="library-section-heading"><h2>{query.trim() ? '搜索结果' : '全部作品'}</h2><span>已加载 {projects.length} 部{hasMore ? ' · 还有更多作品' : ''}</span></div>
      {mediaError && <p className="text-xs text-muted-foreground">部分素材预览暂时不可用，作品仍可正常打开。</p>}
      <div className="project-grid">{filtered.map(project => <button type="button" className="project-card" key={project.projectRef} disabled={busy} aria-label={`查看${project.name}`} onClick={() => onOpen(project.projectRef)}><span className="project-card-art">{artwork(project)}</span><span className="project-card-copy"><strong>{project.name}</strong><Icon name="arrow" /></span><time dateTime={project.createdAt}>创建于 {new Date(project.createdAt).toLocaleDateString('zh-CN')}</time></button>)}</div>
      {!filtered.length && <p className="text-sm text-muted-foreground">已加载作品中没有匹配项。{hasMore ? '可以继续加载更多作品。' : ''}</p>}
      {hasMore && <Button variant="outline" disabled={busy} onClick={onMore}>加载更多作品</Button>}
    </>}
  </section>;
}
