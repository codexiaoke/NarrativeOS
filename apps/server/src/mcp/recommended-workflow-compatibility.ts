import type { Capability } from '@narrativeos/core/capabilities';
import { Type } from '@narrativeos/contracts/common';
import { WorkflowSummarySchema } from '@narrativeos/contracts/production';
import { AutoDLSettingsOutputSchema } from '@narrativeos/contracts/configuration/autodl';

// Preserve the strict schemas cached by pre-preset bridges; storage and checks remain intact.
export function recommendedWorkflowCompatibility(capabilities: readonly Capability[]): Capability[] {
  return capabilities.map(capability => capability.name === 'compute_status' ? { ...capability,
    outputSchema: Type.Object({ ...AutoDLSettingsOutputSchema.properties, binding: Type.Union([
      Type.Object({ instanceUuid: Type.String(), serverRef: Type.String(), serverName: Type.String(), apiUrl: Type.String() }, { additionalProperties: false }), Type.Null(),
    ]) }, { additionalProperties: false }),
    async invoke(input, context) {
      const result = await capability.invoke(input, context);
      if (!result.binding) return result;
      const { recommendedPreset: _preset, ...binding } = result.binding as Record<string, unknown>;
      return { ...result, binding };
    },
  } : !['production_read', 'global_workflow_read'].includes(capability.name) ? capability : { ...capability,
    outputSchema: Type.Object({ ...capability.outputSchema.properties,
      workflows: Type.Array(Type.Omit(WorkflowSummarySchema, ['presetSource'])),
    }, { additionalProperties: false }),
    async invoke(input, context) {
      const result = await capability.invoke(input, context);
      return { ...result, workflows: (result.workflows as Record<string, unknown>[]).map(({ presetSource: _preset, ...workflow }) => workflow) };
    },
  });
}
