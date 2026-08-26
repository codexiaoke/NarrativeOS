import type { ExecutableStoryStageAgentStageId } from '@narrativeos/contracts';

export const STAGE_AGENT_RUNTIME_ADAPTER_VERSION = 'nos.runtime.pi-agent-core:v1';
export const STAGE_AGENT_TOOL_POLICY_VERSION_ID = 'nos.tool-policy.story-stage-proposal:v4';
export const STAGE_AGENT_OUTPUT_CONTRACT_VERSION_ID = 'nos.output.story-stage-proposal:v4';

export function stageAgentPreset(stageId: ExecutableStoryStageAgentStageId) {
  return stageId === 'world_building'
    ? {
        agentPresetVersionId: 'nos.agent.world-architect:v3',
        promptTemplateVersionId: 'nos.prompt.world-architect:v3',
        role: '人物与世界架构师',
      }
    : {
        agentPresetVersionId: 'nos.agent.storyline-architect:v2',
        promptTemplateVersionId: 'nos.prompt.storyline-architect:v2',
        role: '故事线架构师',
      };
}
