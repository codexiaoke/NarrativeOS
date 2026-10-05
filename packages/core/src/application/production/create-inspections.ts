import { BusinessError, Value } from '@narrativeos/contracts/common';
import { VideoInspectInputSchema, type VideoInspectInput, type VideoInspectOutput } from '@narrativeos/contracts/production/inspection';
import type { MediaInspector } from '../../ports/media-inspector.js';
import type { Persistence } from '../../ports/persistence.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到已保存的视频候选。', retryable: false }); };
export function createInspections(ports: { persistence: Persistence; inspector: MediaInspector }) {
  function job(scopeRef: string, jobRef: string, ctx: ExecutionContext) {
    authorize(ctx, 'read'); const project = ports.persistence.read.projects.openScope(scopeRef) ?? missing();
    authorize(ctx, 'read', project.project.projectRef);
    const selected = ports.persistence.read.production.read(scopeRef)?.jobs.find(row => row.jobRef === jobRef) ?? missing();
    if (selected.status !== 'succeeded' || !selected.output) return missing(); return selected;
  }
  return {
    async videoInspect(input: VideoInspectInput, ctx: ExecutionContext): Promise<VideoInspectOutput> {
      if (!Value.Check(VideoInspectInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '视频审看参数无效。', retryable: false });
      const selected = job(input.scopeRef, input.jobRef, ctx);
      const result = await ports.inspector.inspect(selected.output!.sha256, { frameTimes: input.frameTimes, ...(input.audio ? { audio: input.audio } : {}) });
      return { ...result, scopeRef: input.scopeRef, jobRef: selected.jobRef, planRef: selected.planRef, planVersion: selected.planVersion };
    },
    async inspectionFileRead(scopeRef: string, jobRef: string, inspectionRef: string, artifactSha256: string, ctx: ExecutionContext) {
      const selected = job(scopeRef, jobRef, ctx), inspection = await ports.inspector.lookup(inspectionRef);
      if (inspection.sourceSha256 !== selected.output!.sha256) missing();
      return ports.inspector.file(inspectionRef, artifactSha256);
    },
  };
}
