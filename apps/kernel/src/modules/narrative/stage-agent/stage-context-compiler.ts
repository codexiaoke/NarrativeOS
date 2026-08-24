import { createHash } from 'node:crypto';

import type {
  ExecutableStoryStageAgentStageId,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { stageAgentPreset } from './stage-agent-preset';

export function compileStageAgentContext(input: {
  readonly instruction: string;
  readonly ontology: NarrativeOntologySnapshot;
  readonly overview: NarrativeOverview;
  readonly plot: PlotPlanSnapshot;
  readonly stageId: ExecutableStoryStageAgentStageId;
  readonly worldState: WorldStateSnapshot;
}) {
  const preset = stageAgentPreset(input.stageId);
  const context = {
    currentStoryDesign: input.overview.currentStoryDesign,
    lockedStoryBaseline: input.overview.currentStoryBaseline,
    ontology: input.ontology,
    plotPlan: input.plot.currentVersion,
    stageId: input.stageId,
    targetCanon: input.overview.targetCanon,
    worldState: {
      assertions: input.worldState.assertions,
      conflicts: input.worldState.conflicts,
      entities: input.worldState.entities,
      events: input.worldState.events,
    },
  };
  const contextContent = JSON.stringify(context);
  const systemPrompt = [
    `你是 NarrativeOS 的${preset.role}。`,
    '你必须把提供的 Ontology Release 视为唯一类型、字段和关系词汇，不能发明未注册 ID。',
    '你读取的是 Target Canon 的锁定 Story Baseline；不要覆盖 Source Canon，也不要声称直接修改正式事实。',
    '只调用提供的一个 Proposal Tool。工具成功只形成待审候选，用户采用后 Kernel 才会调用正式命令。',
    input.stageId === 'world_building'
      ? '优先提出最小但足够的角色、地点、组织、道具、概念和世界规则；引用新实体时使用 proposedEntityKey。'
      : '只引用上下文中已经存在的 StoryEntityId；明确世界发生顺序和观众获知顺序，不把普通接续关系伪造成因果事实。',
  ].join('\n');
  const userPrompt = `${input.instruction}\n\n锁定上下文：\n${contextContent}`;
  return {
    contextContent,
    contextHash: hash(contextContent),
    promptHash: hash(`${systemPrompt}\n${userPrompt}`),
    systemPrompt,
    userPrompt,
  };
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
