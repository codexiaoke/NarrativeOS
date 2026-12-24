import { BusinessError } from '@narrativeos/contracts/common';
import type { WorkflowRecord } from '@narrativeos/contracts/production';
import type { PromptBinding, WorkflowPromptValues } from '@narrativeos/contracts/production/director';

// Used by both the read-only director preview and the actual submission adapter.
// This maps declared inputs; it cannot simulate arbitrary custom nodes downstream.
export function workflowPromptBindings(workflow: Omit<WorkflowRecord, 'graph'>, values: WorkflowPromptValues): PromptBinding[] {
  const invalid = (): never => { throw new BusinessError({ code: 'INVALID_INPUT', message: '提示词与工作流声明的输入槽位不一致。', retryable: false }); };
  const rows: PromptBinding[] = [];
  const add = (role: string, port: WorkflowRecord['promptPort'], text: string, mirrors: WorkflowRecord['promptMirrors'] = []) => {
    for (const target of [port, ...mirrors]) rows.push({ role, port: target, text });
  };
  add('正文', workflow.promptPort, values.prompt, workflow.promptMirrors);
  if (workflow.shotPromptSlots?.length) {
    if (values.shotPrompts?.length !== workflow.shotPromptSlots.length) invalid();
    for (const [index, slot] of workflow.shotPromptSlots.entries()) {
      const segment = values.shotPrompts![index]!;
      if (segment.slotId !== slot.slotId) invalid();
      add(`分镜 ${slot.slotId}`, slot.port, segment.prompt, slot.mirrorPorts);
      if (slot.negativePort) add(`分镜限制 ${slot.slotId}`, slot.negativePort, segment.negativePrompt ?? '', slot.negativeMirrors);
    }
    if (workflow.shotPromptJoin) {
      const { port, separator } = workflow.shotPromptJoin;
      if (values.shotPrompts!.some(row => row.prompt.includes(separator))) invalid();
      add('分镜合并', port, values.shotPrompts!.map(row => row.prompt).join(separator));
    }
  } else if (values.shotPrompts?.length) invalid();
  if (workflow.globalPromptPort) {
    if (!values.globalPrompt) invalid();
    add('全局', workflow.globalPromptPort, values.globalPrompt!);
  }
  if (workflow.negativePort) add('限制', workflow.negativePort, values.negativePrompt ?? '', workflow.negativeMirrors);
  // A port's final value is the last declared write, including JSON paths.
  const final = new Map<string, PromptBinding>();
  for (const row of rows) final.set(JSON.stringify([row.port.nodeId, row.port.inputName, row.port.jsonPath ?? []]), row);
  return [...final.values()];
}
