import { useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { navigationUrl, type Page } from './navigation';

export const pageLabels: Record<Page, string> = { projects: '作品', reading: '故事与剧本', assets: '素材', production: '视频制作', tasks: '任务', settings: '设置' };
type IconName = 'projects' | 'reading' | 'assets' | 'production' | 'tasks' | 'settings' | 'back' | 'collapse' | 'expand' | 'menu' | 'close' | 'world' | 'overview' | 'sequences' | 'arrow' | 'search';

export function ShellIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    projects: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    reading: <><path d="M12 6c-2.2-1.7-5.4-2-9-1v14c3.6-1 6.8-.7 9 1 2.2-1.7 5.4-2 9-1V5c-3.6-1-6.8-.7-9 1Z" /><path d="M12 6v14" /></>,
    assets: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m4 17 5-5 3 3 3-4 5 6" /><circle cx="8" cy="8" r="1" /></>,
    production: <><rect x="3" y="7" width="18" height="14" rx="2" /><path d="M3 7 2 4l18-3 1 6M7 3l3 4m4-5 3 5M10 11l5 3-5 3z" /></>,
    tasks: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="m7 8 1 1 2-2m-3 7 1 1 2-2M13 8h4M13 14h4" /></>,
    settings: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2" /><circle cx="16" cy="17" r="2" /></>,
    back: <path d="m10 5-7 7 7 7M3 12h18" />,
    collapse: <><path d="M4 4v16m15-15-7 7 7 7" /></>,
    expand: <><path d="M4 4v16m8-15 7 7-7 7" /></>,
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    world: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></>,
    overview: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></>,
    sequences: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16m10-16v16M3 9h4m-4 6h4m10-6h4m-4 6h4" /></>,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function Shell({ page, project, onNavigate, children }: { page: Page; project?: { name: string; projectRef: string; cover?: string } | undefined; onNavigate(page: Page): void; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('narrativeos:sidebar-collapsed') === 'true'; } catch { return false; } });
  const [mobileOpen, setMobileOpen] = useState(false);
  function navigate(target: Page) { setMobileOpen(false); onNavigate(target); }
  function toggle() { const next = !collapsed; setCollapsed(next); try { localStorage.setItem('narrativeos:sidebar-collapsed', String(next)); } catch { /* Storage is optional. */ } }
  const link = (target: Page, icon: IconName, label = pageLabels[target]) => <a className="shell-nav-link" href={navigationUrl(location.href, target, project?.projectRef)} aria-current={page === target ? 'page' : undefined} title={label} onClick={event => { if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); navigate(target); }}><ShellIcon name={icon} /><span className="shell-nav-label">{label}</span></a>;
  const sidebar = <>
    <div className="shell-brand-row"><a className="shell-brand" href={navigationUrl(location.href, 'projects', project?.projectRef)} onClick={event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); navigate('projects'); }}><span className="shell-brand-mark">N</span><span className="shell-brand-name">Narrative<span>OS</span></span></a><button type="button" className="shell-icon-button shell-collapse" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!collapsed} onClick={toggle}><ShellIcon name={collapsed ? 'expand' : 'collapse'} /></button></div>
    <div className="shell-sidebar-scroll">
      {project ? <>
        <div className="shell-back">{link('projects', 'back', '全部作品')}</div>
        <div className="shell-project" title={project.name}><span className="shell-project-art">{project.cover ? <img src={project.cover} alt="" /> : <ShellIcon name="reading" />}</span><span className="shell-project-name">{project.name}</span></div>
        <nav aria-label="作品内容" className="shell-nav-group"><p className="shell-nav-heading">内容</p>{link('reading', 'reading')}</nav>
        <nav aria-label="作品制作" className="shell-nav-group"><p className="shell-nav-heading">制作</p>{link('assets', 'assets')}{link('production', 'production')}</nav>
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
        <div className="shell-breadcrumb">{project && <><button type="button" onClick={() => navigate('reading')}>{project.name}</button><span aria-hidden="true">/</span></>}<span aria-current="page">{pageLabels[page]}</span></div>
        <span className="shell-toolbar-note">NarrativeOS · 创作工作区</span>
      </header>
      <main id="workspace-content" className="shell-content">{children}</main>
    </div>
  </div>;
}
