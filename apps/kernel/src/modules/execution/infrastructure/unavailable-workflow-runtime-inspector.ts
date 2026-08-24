import { workflowRuntimeValidationSchema } from '@narrativeos/contracts';

import type { Clock, IdGenerator, WorkflowRuntimeInspector } from '../application/ports';

export class UnavailableWorkflowRuntimeInspector implements WorkflowRuntimeInspector {
  public constructor(
    private readonly options: { readonly clock: Clock; readonly idGenerator: IdGenerator },
  ) {}

  public inspect(): ReturnType<WorkflowRuntimeInspector['inspect']> {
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
