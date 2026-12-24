import type { VideoJobRecord } from '@narrativeos/contracts/production';
import type { System } from '../../ports/system.js';
export const canCloseVideoJob = (job: VideoJobRecord) => !!job.cancelRequestedAt &&
  ['running', 'reconciling'].includes(job.status) && !job.output && !job.remoteVideoUrl && !job.remoteOutput && !job.remotePack && !job.localClosure;
// Polling text/timestamps and unrelated jobs do not change this action's version.
export const videoJobControlVersion = (job: VideoJobRecord, fingerprint: System['fingerprint']) => fingerprint({
  jobRef: job.jobRef, status: job.status, planRef: job.planRef, planVersion: job.planVersion,
  providerUrl: job.providerUrl, providerPromptId: job.providerPromptId, serverRef: job.serverRef,
  cancelRequestedAt: job.cancelRequestedAt, output: job.output, remoteOutput: job.remoteOutput,
  remoteVideoUrl: job.remoteVideoUrl, remotePack: job.remotePack, outputArtifacts: job.outputArtifacts, localClosure: job.localClosure,
});
