const pages = ['projects', 'overview', 'reading', 'world', 'assets', 'production', 'sequences', 'tasks', 'settings', 'styles', 'craft', 'recycle'] as const;
export type Page = typeof pages[number];
export type ProjectPage = Exclude<Page, 'projects' | 'tasks' | 'settings' | 'styles' | 'craft' | 'recycle'>;
export function isProjectPage(page: Page): page is ProjectPage { return ['overview', 'reading', 'world', 'assets', 'production', 'sequences'].includes(page); }
export function readNavigation(search: string): { page: Page; projectRef?: string; branchRef?: string } {
  const params = new URLSearchParams(search), projectRef = params.get('project') || undefined, requested = params.get('page'), branchRef = projectRef ? params.get('branch') || undefined : undefined;
  const page = pages.includes(requested as Page) ? requested as Page : projectRef ? 'reading' : 'projects';
  return { page: isProjectPage(page) && !projectRef ? 'projects' : page, ...(projectRef ? { projectRef } : {}), ...(branchRef ? { branchRef } : {}) };
}
export function navigationUrl(href: string, page: Page, projectRef?: string, branchRef?: string, jobRef?: string): string {
  const url = new URL(href); url.searchParams.set('page', page);
  if (projectRef) url.searchParams.set('project', projectRef); else url.searchParams.delete('project');
  if (projectRef && branchRef) url.searchParams.set('branch', branchRef); else url.searchParams.delete('branch');
  if (page === 'production' && projectRef && jobRef) url.searchParams.set('job', jobRef); else url.searchParams.delete('job');
  return url.pathname + url.search + url.hash;
}
