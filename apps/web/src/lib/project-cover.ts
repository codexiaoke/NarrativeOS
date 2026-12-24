import type { Project, ProjectCoverState } from '@narrativeos/contracts/projects';

export type CoverChange = Pick<ProjectCoverState, 'projectRef' | 'cover'>;
export function withProjectCover(project: Project, change: CoverChange): Project {
  if (project.projectRef !== change.projectRef) return project;
  const { cover: _cover, ...rest } = project;
  return change.cover ? { ...rest, cover: change.cover } : rest;
}
export function projectCoverUrl(projectRef: string, assetRef: string): string {
  return `/api/projects/${encodeURIComponent(projectRef)}/cover/${encodeURIComponent(assetRef)}`;
}
