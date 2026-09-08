import {
  PROJECT_SPACE_MODULES,
  type ProjectSpaceModuleId,
  type ProjectSpaceTabId,
} from './project-space-model';

type WorkbenchGroupId = 'overview' | 'writing' | 'director' | 'assets';
export interface WorkbenchDestination {
  readonly moduleId: ProjectSpaceModuleId;
  readonly tabId: ProjectSpaceTabId;
  readonly label: string;
}

/** User-facing groups sit above existing domain modules, without duplicating their data. */
export const WORKBENCH_VIEWS = [
  { id: 'overview', label: '概览', moduleId: 'production', tabId: 'progress' },
  { id: 'writing', label: '剧本', moduleId: 'script', tabId: 'episodes' },
  { id: 'director', label: '导演', moduleId: 'storyboard', tabId: 'director' },
  { id: 'assets', label: '素材', moduleId: 'assets', tabId: 'all-assets' },
] as const satisfies readonly (WorkbenchDestination & { id: WorkbenchGroupId })[];

export function activeWorkbenchView(
  moduleId: ProjectSpaceModuleId,
  tabId: ProjectSpaceTabId,
): WorkbenchGroupId {
  if (moduleId === 'production') return 'overview';
  if (moduleId === 'assets' || (moduleId === 'generation' && tabId === 'media-library'))
    return 'assets';
  if (
    moduleId === 'storyboard' ||
    moduleId === 'generation' ||
    (moduleId === 'script' && tabId === 'scenes')
  )
    return 'director';
  return 'writing';
}

const destinations: readonly WorkbenchDestination[] = PROJECT_SPACE_MODULES.flatMap((module) =>
  module.tabs.map((tab) => ({
    moduleId: module.id,
    tabId: tab.id,
    label:
      module.id === 'story' && tab.id === 'overview'
        ? '故事'
        : tab.id === 'media-library'
          ? '生成素材'
          : tab.label,
  })),
);
const order: readonly ProjectSpaceTabId[] = [
  'overview',
  'episodes',
  'characters',
  'storyline',
  'world',
  'script-quality',
  'script-versions',
  'director',
  'scenes',
  'shots',
  'board',
  'continuity',
  'generation-workbench',
  'prompt-templates',
  'generation-tasks',
  'media-library',
];

export function workbenchDestinations(groupId: WorkbenchGroupId): readonly WorkbenchDestination[] {
  const group = destinations.filter(
    (destination) => activeWorkbenchView(destination.moduleId, destination.tabId) === groupId,
  );
  if (groupId === 'assets')
    return group.toSorted(
      (left, right) =>
        Number(left.moduleId === 'generation') - Number(right.moduleId === 'generation'),
    );
  return groupId === 'writing' || groupId === 'director'
    ? group.toSorted((left, right) => order.indexOf(left.tabId) - order.indexOf(right.tabId))
    : group;
}
