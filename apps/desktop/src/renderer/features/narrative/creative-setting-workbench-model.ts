import type { CreativeClassificationSnapshot } from '@narrativeos/contracts';

export type CreativeSettingSection = 'document' | 'history' | 'questions' | 'research';

export function creativeSettingSectionLabel(section: CreativeSettingSection): string {
  const labels: Readonly<Record<CreativeSettingSection, string>> = {
    document: '作品设定稿',
    history: '修改记录',
    questions: '待确认问题',
    research: '调研依据',
  };
  return labels[section];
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
