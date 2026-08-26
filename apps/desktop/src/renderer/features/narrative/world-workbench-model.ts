import type {
  CreativeDecision,
  CreativeDecisionOption,
  StoryAssertion,
  StoryEntityNarrativeProfile,
  StoryEntityVersion,
  StoryStageAgentWorkspace,
  WorldBuildingProposal,
} from '@narrativeos/contracts';

export interface WorldWorkbenchEntity {
  readonly aliases: readonly string[];
  readonly changeKind: 'created' | 'formal' | 'revised';
  readonly description: string;
  readonly displayName: string;
  readonly entityTypeId: StoryEntityVersion['entityTypeId'];
  readonly narrativeProfile: StoryEntityNarrativeProfile | null;
  readonly previousVersion?: StoryEntityVersion;
  readonly proposedEntityKey?: string;
  readonly storyEntityId?: string;
  readonly storyEntityVersionId?: string;
}

export type WorldWorkbenchAssertion = StoryAssertion | WorldBuildingProposal['assertions'][number];

export function projectWorldWorkbench(
  formalEntities: readonly StoryEntityVersion[],
  formalAssertions: readonly StoryAssertion[],
  workspace: StoryStageAgentWorkspace,
): {
  readonly assertions: readonly WorldWorkbenchAssertion[];
  readonly candidate:
    | (StoryStageAgentWorkspace['latestCandidate'] & {
        readonly content: WorldBuildingProposal;
      })
    | null;
  readonly entities: readonly WorldWorkbenchEntity[];
} {
  const latest = workspace.latestCandidate;
  const candidate =
    workspace.reviewReadiness.state === 'actionable' &&
    latest?.status === 'pending' &&
    latest.content.stageId === 'world_building'
      ? { ...latest, content: latest.content }
      : null;
  if (candidate === null) {
    return {
      assertions: formalAssertions,
      candidate: null,
      entities: formalEntities.map((entity) => ({
        ...entity,
        changeKind: 'formal' as const,
        narrativeProfile: entity.narrativeProfile ?? null,
      })),
    };
  }

  const revisions = new Map(
    (candidate.content.entityRevisions ?? []).map((revision) => [revision.storyEntityId, revision]),
  );
  const endedAssertionIds = new Set(
    (candidate.content.assertionEnds ?? []).map(({ assertionId }) => assertionId),
  );
  return {
    assertions: [
      ...formalAssertions.filter(({ assertionId }) => !endedAssertionIds.has(assertionId)),
      ...candidate.content.assertions,
    ],
    candidate,
    entities: [
      ...formalEntities.map((entity): WorldWorkbenchEntity => {
        const revision = revisions.get(entity.storyEntityId);
        return revision === undefined
          ? { ...entity, changeKind: 'formal', narrativeProfile: entity.narrativeProfile ?? null }
          : {
              ...revision,
              changeKind: 'revised',
              previousVersion: entity,
              storyEntityId: entity.storyEntityId,
              storyEntityVersionId: entity.storyEntityVersionId,
            };
      }),
      ...candidate.content.entities.map((entity): WorldWorkbenchEntity => ({
        ...entity,
        changeKind: 'created',
        narrativeProfile: entity.narrativeProfile ?? null,
      })),
    ],
  };
}

export type WorldWorkbenchSection =
  'overview' | 'characters' | 'places' | 'relations' | 'decisions' | 'history';

export function worldWorkbenchSectionLabel(section: WorldWorkbenchSection): string {
  return {
    characters: '人物',
    decisions: '创作决策',
    history: '版本历史',
    overview: '世界总览',
    places: '地点与组织',
    relations: '关系与规则',
  }[section];
}

export function createWorldDecisionSelectionInstruction(
  decision: CreativeDecision,
  option: CreativeDecisionOption,
): string {
  return [
    `我选择人物与世界决策“${decision.question}”中的方案“${option.label}”。`,
    `请按这个方向更新完整的人物与世界候选：${option.description}`,
    `需要落实的影响：${option.impact}`,
    '将这项决策视为已经回答，保留其他未要求改变的实体、关系和规则，并返回新的完整候选。',
  ].join('\n');
}

export const DEFAULT_WORLD_INSTRUCTION =
  '请根据已确认的作品设定和故事核心，生成第一版完整的人物与世界候选。主动建立推动核心冲突所需的主要人物、重要配角、地点、组织、道具、概念、世界规则与必要关系；所有类型和谓词严格使用当前本体。遇到会明显改变人物弧光、关系网络或世界运行方式的分叉，请同时生成可直接选择的决策选项。';
