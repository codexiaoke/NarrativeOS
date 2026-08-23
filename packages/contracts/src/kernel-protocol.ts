import { z } from 'zod';

import {
  artifactListRequestSchema,
  artifactListResponseSchema,
  artifactRestoreRequestSchema,
  artifactRestoreResponseSchema,
  artifactTrashRequestSchema,
  artifactTrashResponseSchema,
} from './artifact';
import {
  creativeClassificationGetSnapshotRequestSchema,
  creativeClassificationGetSnapshotResponseSchema,
  narrativeSetClassificationRequestSchema,
  narrativeSetClassificationResponseSchema,
} from './creative-classification';
import {
  narrativeGetOverviewRequestSchema,
  narrativeGetOverviewResponseSchema,
  narrativeInitializeRequestSchema,
  narrativeInitializeResponseSchema,
  narrativeRegisterSourceDocumentRequestSchema,
  narrativeRegisterSourceDocumentResponseSchema,
  narrativeRegisterTargetRealizationRequestSchema,
  narrativeRegisterTargetRealizationResponseSchema,
} from './narrative';
import {
  narrativeCreatePropositionRequestSchema,
  narrativeCreatePropositionResponseSchema,
  narrativeGetAudienceDisclosureRequestSchema,
  narrativeGetAudienceDisclosureResponseSchema,
  narrativeGetCharacterKnowledgeRequestSchema,
  narrativeGetCharacterKnowledgeResponseSchema,
  narrativeSetAudienceDisclosureStateRequestSchema,
  narrativeSetAudienceDisclosureStateResponseSchema,
  narrativeSetCharacterEpistemicStateRequestSchema,
  narrativeSetCharacterEpistemicStateResponseSchema,
} from './narrative-cognition';
import {
  narrativeAssertStoryFactRequestSchema,
  narrativeAssertStoryFactResponseSchema,
  narrativeCreateStoryEntityRequestSchema,
  narrativeCreateStoryEntityResponseSchema,
  narrativeEndStoryAssertionRequestSchema,
  narrativeEndStoryAssertionResponseSchema,
  narrativeGetWorldStateRequestSchema,
  narrativeGetWorldStateResponseSchema,
  narrativeRecordStoryEventRequestSchema,
  narrativeRecordStoryEventResponseSchema,
} from './narrative-graph';
import {
  narrativeGetOntologyRequestSchema,
  narrativeGetOntologyResponseSchema,
} from './narrative-ontology';
import {
  narrativeAnalyzePlotPlanRequestSchema,
  narrativeAnalyzePlotPlanResponseSchema,
  narrativeGetPlotPlanRequestSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativePublishPlotPlanRequestSchema,
  narrativePublishPlotPlanResponseSchema,
} from './narrative-plot';
import {
  narrativeAnalyzeStructuredScriptRequestSchema,
  narrativeAnalyzeStructuredScriptResponseSchema,
  narrativeGetStructuredScriptRequestSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativeSaveStructuredScriptRequestSchema,
  narrativeSaveStructuredScriptResponseSchema,
} from './narrative-script';
import {
  narrativeAssessScriptReleaseImpactRequestSchema,
  narrativeAssessScriptReleaseImpactResponseSchema,
  narrativeGetScriptReleasesRequestSchema,
  narrativeGetScriptReleasesResponseSchema,
  narrativePublishScriptReleaseRequestSchema,
  narrativePublishScriptReleaseResponseSchema,
  narrativeRevokeScriptReleaseRequestSchema,
  narrativeRevokeScriptReleaseResponseSchema,
  projectGetDeliveryBriefsRequestSchema,
  projectGetDeliveryBriefsResponseSchema,
  projectPublishDeliveryBriefRequestSchema,
  projectPublishDeliveryBriefResponseSchema,
  projectRevokeDeliveryBriefRequestSchema,
  projectRevokeDeliveryBriefResponseSchema,
} from './release';
import {
  projectCreateRequestSchema,
  projectCreateResponseSchema,
  projectListRequestSchema,
  projectListResponseSchema,
  projectOpenRequestSchema,
  projectOpenResponseSchema,
} from './project';
import { type ProtocolError, protocolErrorSchema } from './protocol';
import { systemHealthRequestSchema, systemHealthResponseSchema } from './system-health';
import {
  productionGetVisualClassificationRequestSchema,
  productionGetVisualClassificationResponseSchema,
  productionSetVisualClassificationRequestSchema,
  productionSetVisualClassificationResponseSchema,
} from './visual-classification';

export const kernelRequestSchema = z.union([
  systemHealthRequestSchema,
  projectCreateRequestSchema,
  projectListRequestSchema,
  projectOpenRequestSchema,
  projectPublishDeliveryBriefRequestSchema,
  projectGetDeliveryBriefsRequestSchema,
  projectRevokeDeliveryBriefRequestSchema,
  artifactListRequestSchema,
  artifactTrashRequestSchema,
  artifactRestoreRequestSchema,
  narrativeInitializeRequestSchema,
  narrativeGetOverviewRequestSchema,
  narrativeGetOntologyRequestSchema,
  narrativeCreateStoryEntityRequestSchema,
  narrativeRecordStoryEventRequestSchema,
  narrativeAssertStoryFactRequestSchema,
  narrativeEndStoryAssertionRequestSchema,
  narrativeGetWorldStateRequestSchema,
  narrativeCreatePropositionRequestSchema,
  narrativeSetCharacterEpistemicStateRequestSchema,
  narrativeSetAudienceDisclosureStateRequestSchema,
  narrativeGetCharacterKnowledgeRequestSchema,
  narrativeGetAudienceDisclosureRequestSchema,
  narrativePublishPlotPlanRequestSchema,
  narrativeGetPlotPlanRequestSchema,
  narrativeAnalyzePlotPlanRequestSchema,
  narrativeSaveStructuredScriptRequestSchema,
  narrativeGetStructuredScriptRequestSchema,
  narrativeAnalyzeStructuredScriptRequestSchema,
  narrativePublishScriptReleaseRequestSchema,
  narrativeGetScriptReleasesRequestSchema,
  narrativeRevokeScriptReleaseRequestSchema,
  narrativeAssessScriptReleaseImpactRequestSchema,
  narrativeRegisterSourceDocumentRequestSchema,
  narrativeRegisterTargetRealizationRequestSchema,
  creativeClassificationGetSnapshotRequestSchema,
  narrativeSetClassificationRequestSchema,
  productionSetVisualClassificationRequestSchema,
  productionGetVisualClassificationRequestSchema,
]);

export const kernelResponseSchema = z.union([
  systemHealthResponseSchema,
  projectCreateResponseSchema,
  projectListResponseSchema,
  projectOpenResponseSchema,
  projectPublishDeliveryBriefResponseSchema,
  projectGetDeliveryBriefsResponseSchema,
  projectRevokeDeliveryBriefResponseSchema,
  artifactListResponseSchema,
  artifactTrashResponseSchema,
  artifactRestoreResponseSchema,
  narrativeInitializeResponseSchema,
  narrativeGetOverviewResponseSchema,
  narrativeGetOntologyResponseSchema,
  narrativeCreateStoryEntityResponseSchema,
  narrativeRecordStoryEventResponseSchema,
  narrativeAssertStoryFactResponseSchema,
  narrativeEndStoryAssertionResponseSchema,
  narrativeGetWorldStateResponseSchema,
  narrativeCreatePropositionResponseSchema,
  narrativeSetCharacterEpistemicStateResponseSchema,
  narrativeSetAudienceDisclosureStateResponseSchema,
  narrativeGetCharacterKnowledgeResponseSchema,
  narrativeGetAudienceDisclosureResponseSchema,
  narrativePublishPlotPlanResponseSchema,
  narrativeGetPlotPlanResponseSchema,
  narrativeAnalyzePlotPlanResponseSchema,
  narrativeSaveStructuredScriptResponseSchema,
  narrativeGetStructuredScriptResponseSchema,
  narrativeAnalyzeStructuredScriptResponseSchema,
  narrativePublishScriptReleaseResponseSchema,
  narrativeGetScriptReleasesResponseSchema,
  narrativeRevokeScriptReleaseResponseSchema,
  narrativeAssessScriptReleaseImpactResponseSchema,
  narrativeRegisterSourceDocumentResponseSchema,
  narrativeRegisterTargetRealizationResponseSchema,
  creativeClassificationGetSnapshotResponseSchema,
  narrativeSetClassificationResponseSchema,
  productionSetVisualClassificationResponseSchema,
  productionGetVisualClassificationResponseSchema,
]);

export type KernelRequest = z.infer<typeof kernelRequestSchema>;
export type KernelResponse = z.infer<typeof kernelResponseSchema>;

export function createKernelErrorResponse(
  request: KernelRequest,
  error: ProtocolError,
): KernelResponse {
  return kernelResponseSchema.parse({
    error: protocolErrorSchema.parse(error),
    ok: false,
    operation: request.operation,
    protocolVersion: request.protocolVersion,
    requestId: request.requestId,
  });
}
