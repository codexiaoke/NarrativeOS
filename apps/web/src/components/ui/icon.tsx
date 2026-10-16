import type { ReactNode } from 'react';

export type IconName = 'projects' | 'reading' | 'assets' | 'production' | 'tasks' | 'settings' | 'back' | 'collapse' | 'expand' | 'menu' | 'close' | 'world' | 'overview' | 'sequences' | 'arrow' | 'search' | 'check';

export function Icon({ name }: { name: IconName }) {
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
    check: <path d="m5 12 4 4L19 6" />,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

