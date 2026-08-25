import type { CreativeClassificationSnapshot } from '@narrativeos/contracts';

export type CreativeSettingSection = 'document' | 'history' | 'questions' | 'research';

export function creativeSettingSectionLabel(section: CreativeSettingSection): string {
  const labels: Readonly<Record<CreativeSettingSection, string>> = {
    document: '作品设定稿',
    history: '版本历史',
    questions: '创作决策',
    research: '调研依据',
  };
  return labels[section];
}

export function hasPendingResearchTasks(
  tasks: readonly {
    readonly status: 'needs_attention' | 'queued' | 'running' | 'succeeded';
  }[],
): boolean {
  return tasks.some(({ status }) => status === 'queued' || status === 'running');
}

export function targetClassificationVersionLabel(
  snapshot: CreativeClassificationSnapshot | null,
): string {
  const current =
    snapshot?.narrative.state === 'ready'
      ? snapshot.narrative.scopes.find(({ canonScope }) => canonScope.kind === 'target')
          ?.currentClassification
      : undefined;
  return current === null || current === undefined ? '分类待确认' : `分类 v${current.version}`;
}
