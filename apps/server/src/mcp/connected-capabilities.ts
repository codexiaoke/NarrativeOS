import type { Capability } from '@narrativeos/core/capabilities';
import { ConnectedContentReadOutputSchema } from '@narrativeos/contracts/changes';
import { ConnectedMediaReadOutputSchema } from '@narrativeos/contracts/media';
import { ConnectedStudioReadOutputSchema } from '@narrativeos/contracts/studio';

// A bridge already running before the upgrade cannot refresh its cached schemas.
// Negotiate presentation only; authorization and all business actions still run in core.
export function connectedCapabilities(capabilities: readonly Capability[]): Capability[] {
  return capabilities.map(capability => {
    const content = capability.name === 'context_read' || capability.name === 'series_context_read';
    const media = capability.name === 'asset_context_read', studio = capability.name === 'studio_read';
    if (!content && !media && !studio) return capability;
    return { ...capability,
      description: content ? capability.description.replace('claimsTotal/claimsTruncated', 'claimsTruncated')
        : '读取已保存资产的历史、提示词、候选与复核原因，返回当前写入基线。',
      outputSchema: content ? ConnectedContentReadOutputSchema : media ? ConnectedMediaReadOutputSchema : ConnectedStudioReadOutputSchema,
      async invoke(input, context) {
        // Old clients have no omission metadata, so retain asset prompt/history content.
        // Content already has claimsTruncated, allowing the compact claim limit safely.
        const args = input && typeof input === 'object' && !Array.isArray(input) ? { ...input } as Record<string, unknown> : input;
        if (args && typeof args === 'object' && !Array.isArray(args)) {
          if (capability.name === 'context_read') Object.assign(args, { detail: 'full', claimsLimit: 'claimsLimit' in args ? args.claimsLimit : 10 });
          if (media || studio) Object.assign(args, { detail: 'full', includePrompts: true });
        }
        const result = { ...await capability.invoke(args, context) };
        if (content) delete result.claimsTotal;
        else { delete result.historyIncluded; delete result.promptsIncluded; delete result.promptCount; }
        return result;
      },
    };
  });
}
