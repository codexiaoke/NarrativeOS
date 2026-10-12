import type { Capability } from '@narrativeos/core/capabilities';
import { Type } from '@narrativeos/contracts/common';
import { WorkflowSummarySchema } from '@narrativeos/contracts/production';

// Preserve the strict schemas cached by pre-preset bridges; storage and checks remain intact.
export function recommendedWorkflowCompatibility(capabilities: readonly Capability[]): Capability[] {
  return capabilities.map(capability => !['production_read', 'global_workflow_read'].includes(capability.name) ? capability : { ...capability,
    outputSchema: Type.Object({ ...capability.outputSchema.properties,
      workflows: Type.Array(Type.Omit(WorkflowSummarySchema, ['presetSource'])),
    }, { additionalProperties: false }),
    async invoke(input, context) {
      const result = await capability.invoke(input, context);
      return { ...result, workflows: (result.workflows as Record<string, unknown>[]).map(({ presetSource: _preset, ...workflow }) => workflow) };
    },
  });
}
