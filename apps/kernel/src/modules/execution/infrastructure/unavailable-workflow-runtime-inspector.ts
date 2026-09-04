import { workflowRuntimeValidationSchema } from '@narrativeos/contracts';

import type { Clock, IdGenerator, WorkflowRuntimeInspector } from '../application/ports';

export class UnavailableWorkflowRuntimeInspector implements WorkflowRuntimeInspector {
  public constructor(
    private readonly options: { readonly clock: Clock; readonly idGenerator: IdGenerator },
  ) {}

  public inspect(
    input: Parameters<WorkflowRuntimeInspector['inspect']>[0],
  ): ReturnType<WorkflowRuntimeInspector['inspect']> {
    if (input.runtimeSnapshot !== undefined) {
      const availableNodeTypes = new Set(input.runtimeSnapshot.availableNodeTypes);
      const availableModels = new Set(input.runtimeSnapshot.availableModels);
      const findings = [
        ...input.nodeTypes
          .filter((nodeType) => !availableNodeTypes.has(nodeType))
          .map((nodeType) => ({
            code: 'DEPENDENCY_UNAVAILABLE' as const,
            dependencyId: null,
            message: `当前 ComfyUI 缺少节点：${nodeType}`,
            nodeId: null,
            severity: 'blocking' as const,
          })),
        ...input.manifest.dependencies
          .filter(
            (dependency) =>
              dependency.kind === 'model' && !availableModels.has(dependency.packageName),
          )
          .map((dependency) => ({
            code: 'DEPENDENCY_UNAVAILABLE' as const,
            dependencyId: dependency.dependencyId,
            message: `当前 ComfyUI 缺少模型：${dependency.packageName}`,
            nodeId: null,
            severity: 'blocking' as const,
          })),
      ];
      return Promise.resolve({
        findings,
        runtime: workflowRuntimeValidationSchema.parse({
          adapterContractVersion: 1,
          dryRunPassed: input.runtimeSnapshot.dryRunPassed,
          runtimeKind: 'comfyui',
          runtimeSnapshotId: this.options.idGenerator.generate(),
          runtimeVersion: input.runtimeSnapshot.runtimeVersion,
          status: findings.length === 0 ? 'compatible' : 'incompatible',
          validatedAt: input.runtimeSnapshot.checkedAt,
        }),
      });
    }
    return Promise.resolve({
      findings: [
        {
          code: 'RUNTIME_UNAVAILABLE',
          dependencyId: null,
          message: 'No trusted Workflow Runtime Inspector is configured.',
          nodeId: null,
          severity: 'blocking',
        },
      ],
      runtime: workflowRuntimeValidationSchema.parse({
        adapterContractVersion: 1,
        dryRunPassed: false,
        runtimeKind: 'comfyui',
        runtimeSnapshotId: this.options.idGenerator.generate(),
        runtimeVersion: 'unavailable',
        status: 'unavailable',
        validatedAt: this.options.clock.now(),
      }),
    });
  }
}
