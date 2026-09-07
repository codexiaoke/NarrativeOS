import type { ProjectSpaceModuleId, ProjectSpaceTabId } from './project-space-model';

/** Navigation destinations reuse the same formal-data views and Agent focus state. */
export const WORKBENCH_VIEWS = [
  { id: 'production', label: '制作', moduleId: 'storyboard', tabId: 'shots' },
  { id: 'writing', label: '剧本', moduleId: 'script', tabId: 'episodes' },
  { id: 'characters', label: '人物', moduleId: 'story', tabId: 'characters' },
  { id: 'locations', label: '场景', moduleId: 'script', tabId: 'scenes' },
  { id: 'storyboard', label: '分镜', moduleId: 'storyboard', tabId: 'board' },
  { id: 'prompts', label: '提示词', moduleId: 'generation', tabId: 'prompt-templates' },
  { id: 'assets', label: '素材', moduleId: 'assets', tabId: 'all-assets' },
] as const satisfies readonly {
  id: string;
  label: string;
  moduleId: ProjectSpaceModuleId;
  tabId: ProjectSpaceTabId;
}[];

export function activeWorkbenchView(
  moduleId: ProjectSpaceModuleId,
  tabId: ProjectSpaceTabId,
): string | null {
  if (moduleId === 'script') return tabId === 'scenes' ? 'locations' : 'writing';
  if (moduleId === 'story') return tabId === 'characters' ? 'characters' : null;
  if (moduleId === 'generation') return tabId === 'prompt-templates' ? 'prompts' : 'production';
  if (moduleId === 'production') return 'production';
  if (moduleId === 'storyboard') return tabId === 'board' ? 'storyboard' : 'production';
  return moduleId;
}
