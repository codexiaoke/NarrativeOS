import { useEffect, useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { Icon as ShellIcon, type IconName } from '@/components/ui/icon';
import { AssetLibraryReadOutputSchema } from '@narrativeos/contracts/library';
import { api } from '@/lib/api-client';
import { libraryAssetUrl } from '@/components/media/library-asset-url';
import { navigationUrl, type Page } from './navigation';

export const pageLabels: Record<Page, string> = { projects: '作品', overview: '作品概览', world: '人物与世界', sequences: '剪辑与成片', reading: '故事与剧本', assets: '素材', production: '视频制作', tasks: '任务', settings: '设置' };

export function Shell({ page, project, onNavigate, children }: { page: Page; project?: { name: string; projectRef: string; branchRef?: string; scopeRef?: string; cover?: string } | undefined; onNavigate(page: Page): void; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('narrativeos:sidebar-collapsed') === 'true'; } catch { return false; } });
  const [cover, setCover] = useState('');
  useEffect(() => {
    setCover('');
    if (!project?.scopeRef) return;
    const request = new AbortController();
    void api('/api/assets/library/read', { scopeRef: project.scopeRef, collections: ['character', 'studio'], limit: 20 }, AssetLibraryReadOutputSchema, request.signal).then(result => {
      const images = result.assets.filter(asset => asset.mimeType.startsWith('image/'));
      const asset = images.find(asset => asset.adopted && asset.kind === 'scene') ?? images.find(asset => asset.adopted) ?? images[0];
      if (!request.signal.aborted && asset) setCover(libraryAssetUrl(asset));
    }).catch(() => { /* A missing thumbnail does not block navigation. */ });
    return () => request.abort();
  }, [project?.scopeRef]);
  const [mobileOpen, setMobileOpen] = useState(false);
  function navigate(target: Page) { setMobileOpen(false); onNavigate(target); }
  function toggle() { const next = !collapsed; setCollapsed(next); try { localStorage.setItem('narrativeos:sidebar-collapsed', String(next)); } catch { /* Storage is optional. */ } }
  const link = (target: Page, icon: IconName, label = pageLabels[target]) => <a className="shell-nav-link" href={navigationUrl(location.href, target, target === 'projects' ? undefined : project?.projectRef, project?.branchRef)} aria-current={page === target ? 'page' : undefined} title={label} onClick={event => { if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); navigate(target); }}><ShellIcon name={icon} /><span className="shell-nav-label">{label}</span></a>;
  const sidebar = <>
    <div className="shell-brand-row"><a className="shell-brand" href={navigationUrl(location.href, 'projects')} onClick={event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); navigate('projects'); }}><span className="shell-brand-mark">N</span><span className="shell-brand-name">Narrative<span>OS</span></span></a><button type="button" className="shell-icon-button shell-collapse" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!collapsed} onClick={toggle}><ShellIcon name={collapsed ? 'expand' : 'collapse'} /></button></div>
    <div className="shell-sidebar-scroll">
      {project ? <>
        <div className="shell-back">{link('projects', 'back', '全部作品')}</div>
        <div className="shell-project" title={project.name}><span className="shell-project-art">{(project.cover || cover) ? <img src={project.cover || cover} alt="" onError={() => setCover('')} /> : <ShellIcon name="reading" />}</span><span className="shell-project-name">{project.name}</span></div>
        <nav aria-label="作品内容" className="shell-nav-group"><p className="shell-nav-heading">内容</p>{link('overview', 'overview')}{link('reading', 'reading')}{link('world', 'world')}</nav>
        <nav aria-label="作品制作" className="shell-nav-group"><p className="shell-nav-heading">制作</p>{link('assets', 'assets')}{link('production', 'production')}{link('sequences', 'sequences')}</nav>
      </> : <nav aria-label="作品库" className="shell-nav-group">{link('projects', 'projects')}</nav>}
    </div>
    <nav aria-label="全局工具" className="shell-nav-group shell-nav-bottom">{link('tasks', 'tasks')}{link('settings', 'settings')}</nav>
  </>;
  return <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`}>
    <a className="shell-skip" href="#workspace-content">跳到主要内容</a>
    <aside className="shell-sidebar" aria-label="主导航">{sidebar}</aside>
    <div className="shell-body">
      <header className="shell-toolbar">
        <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <Dialog.Trigger asChild><button type="button" className="shell-icon-button shell-mobile-trigger" aria-label="打开导航菜单"><ShellIcon name="menu" /></button></Dialog.Trigger>
          <Dialog.Portal><Dialog.Overlay className="shell-drawer-overlay" /><Dialog.Content className="shell-mobile-sidebar" aria-describedby={undefined}><Dialog.Title className="sr-only">导航菜单</Dialog.Title><Dialog.Close asChild><button type="button" className="shell-icon-button shell-drawer-close" aria-label="关闭导航菜单"><ShellIcon name="close" /></button></Dialog.Close>{sidebar}</Dialog.Content></Dialog.Portal>
        </Dialog.Root>
        <div className="shell-breadcrumb">{project && <><button type="button" onClick={() => navigate('overview')}>{project.name}</button><span aria-hidden="true">/</span></>}<span aria-current="page">{pageLabels[page]}</span></div>
        <span className="shell-toolbar-note">NarrativeOS · 创作工作区</span>
      </header>
      <main id="workspace-content" className="shell-content">{children}</main>
    </div>
  </div>;
}
