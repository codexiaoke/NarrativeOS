const pages = ['projects', 'reading', 'assets', 'production', 'tasks', 'settings'] as const;
export type Page = typeof pages[number];
export function isProjectPage(page: Page): page is Extract<Page, 'reading' | 'assets' | 'production'> { return ['reading', 'assets', 'production'].includes(page); }
export function readNavigation(search: string): { page: Page; projectRef?: string } {
  const params = new URLSearchParams(search), projectRef = params.get('project') || undefined, requested = params.get('page');
  const page = pages.includes(requested as Page) ? requested as Page : projectRef ? 'reading' : 'projects';
  return { page: isProjectPage(page) && !projectRef ? 'projects' : page, ...(projectRef ? { projectRef } : {}) };
}
export function navigationUrl(href: string, page: Page, projectRef?: string): string {
  const url = new URL(href); url.searchParams.set('page', page);
  if (projectRef) url.searchParams.set('project', projectRef); else url.searchParams.delete('project');
  return url.pathname + url.search + url.hash;
}
