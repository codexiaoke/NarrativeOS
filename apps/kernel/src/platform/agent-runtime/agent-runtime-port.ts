import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResponse,
} from '@narrativeos/contracts/internal';

export interface AgentRuntimePort {
  cancel(runId: string): Promise<boolean>;
  execute(
    request: AgentRuntimeExecuteRequest,
  ): Promise<AgentRuntimeExecuteResponse>;
}
