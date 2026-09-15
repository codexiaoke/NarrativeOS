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

type ImageCropRegion = z.infer<typeof imageCropRegionSchema>;

export interface StoryboardReferenceCanvas {
  readonly artifactId: string;
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly sourceArtifactId: string;
  readonly sourceSha256: string;
  readonly sourceRegion: ImageCropRegion;
  readonly preparationVersion: 'turnaround-storyboard-canvas-v1';
}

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

/** Place one front-view character on the requested frame canvas before img2img. */
export async function persistTurnaroundStoryboardCanvas(
  kernel: KernelClient,
  projectId: string,
  artifactId: string,
  expectedSha256: string,
  targetWidth: number,
  targetHeight: number,
): Promise<StoryboardReferenceCanvas> {
  const width = Math.max(64, Math.min(4096, Math.trunc(targetWidth)));
  const height = Math.max(64, Math.min(4096, Math.trunc(targetHeight)));
  const original = await read(kernel, projectId, artifactId, expectedSha256);
  const source = await decodedImage(original.bytes);
  const size = source.getSize();
  const panelWidth = Math.max(1, Math.floor(size.width / 3));
  const horizontalInset = Math.floor(panelWidth * 0.04);
  const sourceRegion: ImageCropRegion = imageCropRegionSchema.parse({
    x: horizontalInset,
    y: 0,
    width: Math.max(1, panelWidth - horizontalInset * 2),
    height: size.height,
    sourceWidth: size.width,
    sourceHeight: size.height,
    purpose: 'full_body',
  });
  const front = source.crop({
    x: sourceRegion.x,
    y: sourceRegion.y,
    width: sourceRegion.width,
    height: sourceRegion.height,
  });
  const subjectHeight = Math.max(1, Math.floor(height * 0.92));
  const subjectWidth = Math.max(
    1,
    Math.min(width, Math.round((sourceRegion.width / sourceRegion.height) * subjectHeight)),
  );
  const subject = front.resize({ width: subjectWidth, height: subjectHeight, quality: 'best' });
  const subjectBitmap = subject.toBitmap();
  const average = averageOpaqueColor(subjectBitmap);
  const canvas = Buffer.alloc(width * height * 4);
  for (let offset = 0; offset < canvas.length; offset += 4) {
    canvas[offset] = average[0];
    canvas[offset + 1] = average[1];
    canvas[offset + 2] = average[2];
    canvas[offset + 3] = 255;
  }
  const left = Math.floor((width - subjectWidth) / 2);
  const top = height - subjectHeight;
  for (let row = 0; row < subjectHeight; row += 1) {
    const sourceOffset = row * subjectWidth * 4;
    const targetOffset = ((top + row) * width + left) * 4;
    subjectBitmap.copy(canvas, targetOffset, sourceOffset, sourceOffset + subjectWidth * 4);
  }
  const output = nativeImage.createFromBitmap(canvas, { width, height, scaleFactor: 1 }).toPNG();
  if (output.length === 0) throw new Error('REFERENCE_IMAGE_CANVAS_FAILED');
  const artifact = await persistDerivedImage(
    kernel,
    projectId,
    output,
    'storyboard-character-reference.png',
  );
  return {
    artifactId: artifact.artifactId,
    sha256: artifact.sha256,
    width,
    height,
    sourceArtifactId: artifactId,
    sourceSha256: expectedSha256,
    sourceRegion,
    preparationVersion: 'turnaround-storyboard-canvas-v1',
  };
}

function averageOpaqueColor(bitmap: Buffer): readonly [number, number, number] {
  let blue = 0;
  let green = 0;
  let red = 0;
  let count = 0;
  for (let offset = 0; offset + 3 < bitmap.length; offset += 4) {
    if (bitmap[offset + 3]! < 128) continue;
    blue += bitmap[offset]!;
    green += bitmap[offset + 1]!;
    red += bitmap[offset + 2]!;
    count += 1;
  }
  if (count === 0) return [96, 96, 96];
  return [Math.round(blue / count), Math.round(green / count), Math.round(red / count)];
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
