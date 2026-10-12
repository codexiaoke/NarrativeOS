import type { Capability } from '@narrativeos/core/capabilities';
import { Type } from '@narrativeos/contracts/common';
import { ProductionReadOutputSchema, VideoJobRecordSchema } from '@narrativeos/contracts/production';
import { TaskReadOutputSchema, VideoTaskSchema, FilmTaskSchema } from '@narrativeos/contracts/tasks';

const legacyOutput = Type.Object({ ...ProductionReadOutputSchema.properties,
  jobs: Type.Array(Type.Omit(VideoJobRecordSchema, ['continuationDependency'])),
}, { additionalProperties: false });
const legacyTasks = Type.Object({ ...TaskReadOutputSchema.properties,
  tasks: Type.Array(Type.Union([Type.Object({ ...VideoTaskSchema.properties,
    job: Type.Omit(VideoTaskSchema.properties.job, ['continuationDependency']),
  }, { additionalProperties: false }), FilmTaskSchema])),
}, { additionalProperties: false });
const legacyJob = (job: Record<string, unknown>) => { const { continuationDependency: _dependency, ...legacy } = job; return legacy; };

// Pre-upgrade bridges keep their cached strict output schemas. Presentation only:
// queued source relationships remain persisted and enforced in the shared core.
export function continuationQueueCompatibility(capabilities: readonly Capability[]): Capability[] {
  return capabilities.map(capability => !['production_read', 'task_read'].includes(capability.name) ? capability : { ...capability,
    outputSchema: capability.name === 'production_read' ? legacyOutput : legacyTasks,
    async invoke(input, context) {
      const result = await capability.invoke(input, context);
      if (capability.name === 'production_read') return { ...result, jobs: (result.jobs as Record<string, unknown>[]).map(legacyJob) };
      return { ...result, tasks: (result.tasks as Record<string, unknown>[]).map(task => task.kind === 'video'
        ? { ...task, job: legacyJob(task.job as Record<string, unknown>) } : task) };
    },
  });
}
