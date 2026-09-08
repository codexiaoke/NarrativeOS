import { verifyImageCrop } from './reference-image-crop';
import type { Comfy } from '@comfyorg/sdk';
import {
  artifactReadImagePreviewResponseSchema,
  comfyUiImageBindings,
  createArtifactReadImagePreviewRequest,
  type ComfyUiWorkflowValues,
  type ImageCropReceipt,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { randomUUID } from 'node:crypto';

/** Resolve project-scoped, immutable bytes before replacing every declared image input. */
export async function bindComfyUiImages(input: {
  client: Comfy;
  kernelClient: KernelClient;
  graph: Record<string, unknown>;
  projectId: string;
  values: ComfyUiWorkflowValues;
}) {
  const evidence: Array<{
    nodeId: string;
    inputName: string;
    artifactId: string;
    sha256: string;
    uploadedAssetId: string;
    sourceArtifactId: string;
    sourceSha256: string;
    crop?: ImageCropReceipt;
  }> = [];
  const uploads = new Map<string, { reference: unknown; id: string }>();
  for (const binding of comfyUiImageBindings(input.values)) {
    const key = `${binding.artifactId}:${binding.expectedSha256}:${JSON.stringify(binding.crop)}`;
    let upload = uploads.get(key);
    if (upload === undefined) {
      const response = artifactReadImagePreviewResponseSchema.parse(
        await input.kernelClient.request(
          createArtifactReadImagePreviewRequest(randomUUID(), {
            projectId: input.projectId,
            artifactId: binding.artifactId,
          }),
        ),
      );
      if (!response.ok) throw new Error(`REFERENCE_IMAGE_${response.error.code}`);
      if (response.result.sha256 !== binding.expectedSha256)
        throw new Error('REFERENCE_IMAGE_HASH_MISMATCH');
      const image =
        binding.crop === undefined
          ? response.result
          : await verifyImageCrop(
              input.kernelClient,
              input.projectId,
              binding.artifactId,
              binding.expectedSha256,
              binding.crop,
            );
      const asset = input.client.assets.fromBytes(image.bytes, {
        filename: `${binding.crop?.artifactId ?? binding.artifactId}.${image.mediaType.split('/')[1]}`,
        contentType: image.mediaType,
      });
      const id = await asset.commit();
      upload = { id, reference: await asset.asReference() };
      uploads.set(key, upload);
    }
    const node = input.graph[binding.nodeId] as { inputs: Record<string, unknown> } | undefined;
    if (node?.inputs === undefined || !(binding.inputName in node.inputs))
      throw new Error('WORKFLOW_INPUT_MISSING');
    node.inputs[binding.inputName] = upload.reference;
    evidence.push({
      nodeId: binding.nodeId,
      inputName: binding.inputName,
      artifactId: binding.crop?.artifactId ?? binding.artifactId,
      sha256: binding.crop?.sha256 ?? binding.expectedSha256,
      sourceArtifactId: binding.artifactId,
      sourceSha256: binding.expectedSha256,
      ...(binding.crop === undefined ? {} : { crop: binding.crop }),
      uploadedAssetId: upload.id,
    });
  }
  return evidence;
}
