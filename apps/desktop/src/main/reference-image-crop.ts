import { nativeImage } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  artifactImportResponseSchema,
  artifactReadImagePreviewResponseSchema,
  createArtifactReadImagePreviewRequest,
  imageCropRegionSchema,
  imageCropReceiptSchema,
  type ImageCropReceipt,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { z } from 'zod';

export async function decodedImage(bytes: Uint8Array) {
  const image = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (image.isEmpty()) throw new Error('REFERENCE_IMAGE_DECODE_FAILED');
  return image;
}
export async function cropImageBytes(
  bytes: Uint8Array,
  region: z.infer<typeof imageCropRegionSchema>,
) {
  const r = imageCropRegionSchema.parse(region);
  const source = await decodedImage(bytes);
  const size = source.getSize();
  if (size.width !== r.sourceWidth || size.height !== r.sourceHeight)
    throw new Error('REFERENCE_IMAGE_DIMENSIONS_CHANGED');
  const output = source.crop({ x: r.x, y: r.y, width: r.width, height: r.height }).toPNG();
  if (output.length === 0) throw new Error('REFERENCE_IMAGE_CROP_FAILED');
  return { bytes: output, sha256: createHash('sha256').update(output).digest('hex') };
}
async function read(kernel: KernelClient, projectId: string, artifactId: string, sha256: string) {
  const response = artifactReadImagePreviewResponseSchema.parse(
    await kernel.request(
      createArtifactReadImagePreviewRequest(randomUUID(), { projectId, artifactId }),
    ),
  );
  if (!response.ok) throw new Error(`REFERENCE_IMAGE_${response.error.code}`);
  if (response.result.sha256 !== sha256) throw new Error('REFERENCE_IMAGE_HASH_MISMATCH');
  return response.result;
}
export async function verifyImageCrop(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  sha256: string,
  receipt: ImageCropReceipt,
) {
  const {
    artifactId: croppedId,
    sha256: croppedSha,
    ...region
  } = imageCropReceiptSchema.parse(receipt);
  const original = await read(kernel, projectId, artifactId, sha256);
  const derived = await read(kernel, projectId, croppedId, croppedSha);
  const actual = await cropImageBytes(original.bytes, region);
  // Compare decoded pixels: PNG encoders may differ across devices after a job is resumed.
  const [expectedImage, storedImage] = await Promise.all([
    decodedImage(actual.bytes),
    decodedImage(derived.bytes),
  ]);
  if (
    storedImage.getSize().width !== region.width ||
    storedImage.getSize().height !== region.height ||
    !expectedImage.toBitmap().equals(storedImage.toBitmap())
  )
    throw new Error('REFERENCE_IMAGE_CROP_PROVENANCE_MISMATCH');
  return derived;
}
export async function persistImageCrop(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  expectedSha256: string,
  region: z.infer<typeof imageCropRegionSchema>,
) {
  const original = await read(kernel, projectId, artifactId, expectedSha256);
  const result = await cropImageBytes(original.bytes, region);
  const artifact = await persistDerivedImage(kernel, projectId, result.bytes, 'reference-crop.png');
  return {
    sourceArtifactId: artifactId,
    sourceSha256: expectedSha256,
    crop: { ...region, artifactId: artifact.artifactId, sha256: artifact.sha256 },
    bytes: result.bytes,
  };
}

async function persistDerivedImage(
  kernel: KernelClient,
  projectId: string,
  bytes: Uint8Array,
  displayName: string,
) {
  const directory = await mkdtemp(path.join(tmpdir(), 'narrativeos-reference-crop-'));
  try {
    const sourcePath = path.join(directory, displayName);
    await writeFile(sourcePath, bytes, { mode: 0o600 });
    const metadata = await lstat(sourcePath);
    const grantId = randomUUID();
    const response = artifactImportResponseSchema.parse(
      await kernel.request(
        createInternalArtifactImportRequest(randomUUID(), {
          projectId,
          idempotencyKey: randomUUID(),
          fileGrantId: grantId,
          grant: {
            grantId,
            sourcePath,
            displayName,
            byteSize: metadata.size,
            modifiedAtMilliseconds: Math.trunc(metadata.mtimeMs),
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          },
        }),
      ),
    );
    if (!response.ok) throw new Error(response.error.message);
    return response.result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Deterministic upper-body crop from the front panel of a three-view sheet. */
export async function persistTurnaroundFaceCrop(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  expectedSha256: string,
) {
  const original = await read(kernel, projectId, artifactId, expectedSha256);
  const size = (await decodedImage(original.bytes)).getSize();
  const panelWidth = Math.max(1, Math.floor(size.width / 3));
  const horizontalInset = Math.floor(panelWidth * 0.1);
  return persistImageCrop(kernel, projectId, artifactId, expectedSha256, {
    x: horizontalInset,
    y: 0,
    width: Math.max(1, panelWidth - horizontalInset * 2),
    height: Math.max(1, Math.min(size.height, Math.floor(size.height * 0.48))),
    sourceWidth: size.width,
    sourceHeight: size.height,
    purpose: 'face',
  });
}

/** Square face-and-shoulders crop for each independently generated expression panel. */
export async function persistTurnaroundExpressionCrop(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  expectedSha256: string,
) {
  const original = await read(kernel, projectId, artifactId, expectedSha256);
  const size = (await decodedImage(original.bytes)).getSize();
  const panelWidth = Math.max(1, Math.floor(size.width / 3));
  const horizontalInset = Math.floor(panelWidth * 0.1);
  const availableWidth = Math.max(1, panelWidth - horizontalInset * 2);
  const side = Math.max(1, Math.min(availableWidth, size.height));
  return persistImageCrop(kernel, projectId, artifactId, expectedSha256, {
    x: horizontalInset + Math.floor((availableWidth - side) / 2),
    y: 0,
    width: side,
    height: side,
    sourceWidth: size.width,
    sourceHeight: size.height,
    purpose: 'face',
  });
}

/** Deterministic full-body crop from the front panel of a three-view sheet. */
export async function persistTurnaroundFullBodyCrop(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  expectedSha256: string,
) {
  const original = await read(kernel, projectId, artifactId, expectedSha256);
  const size = (await decodedImage(original.bytes)).getSize();
  const panelWidth = Math.max(1, Math.floor(size.width / 3));
  const horizontalInset = Math.floor(panelWidth * 0.04);
  return persistImageCrop(kernel, projectId, artifactId, expectedSha256, {
    x: horizontalInset,
    y: 0,
    width: Math.max(1, panelWidth - horizontalInset * 2),
    height: size.height,
    sourceWidth: size.width,
    sourceHeight: size.height,
    purpose: 'full_body',
  });
}

/** Five immutable views for reference-to-video: front, profile, back, face, and the full sheet. */
export async function persistTurnaroundVideoReferences(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  expectedSha256: string,
) {
  const original = await read(kernel, projectId, artifactId, expectedSha256);
  const size = (await decodedImage(original.bytes)).getSize();
  const panelWidth = Math.max(1, Math.floor(size.width / 3));
  const lastPanelWidth = Math.max(1, size.width - panelWidth * 2);
  const faceInset = Math.floor(panelWidth * 0.16);
  const faceHeight = Math.max(1, Math.min(size.height, Math.floor(size.height * 0.44)));
  const regions = [
    {
      x: 0,
      y: 0,
      width: panelWidth,
      height: size.height,
      sourceWidth: size.width,
      sourceHeight: size.height,
      purpose: 'full_body' as const,
    },
    {
      x: panelWidth,
      y: 0,
      width: panelWidth,
      height: size.height,
      sourceWidth: size.width,
      sourceHeight: size.height,
      purpose: 'full_body' as const,
    },
    {
      x: panelWidth * 2,
      y: 0,
      width: lastPanelWidth,
      height: size.height,
      sourceWidth: size.width,
      sourceHeight: size.height,
      purpose: 'full_body' as const,
    },
    {
      x: faceInset,
      y: 0,
      width: Math.max(1, panelWidth - faceInset * 2),
      height: faceHeight,
      sourceWidth: size.width,
      sourceHeight: size.height,
      purpose: 'face' as const,
    },
  ];
  const crops = [];
  for (const region of regions) {
    crops.push(
      (await persistImageCrop(kernel, projectId, artifactId, expectedSha256, region)).crop,
    );
  }
  return [...crops, null] as const;
}
