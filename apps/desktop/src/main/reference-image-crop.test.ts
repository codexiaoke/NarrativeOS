import { describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION } from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { cropImageBytes, verifyImageCrop } from './reference-image-crop';

// Small deterministic bitmap double; native decoding is exercised by the Electron acceptance.
vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: (bytes: Buffer) => {
      const data = [...bytes];
      return {
        isEmpty: () => false,
        getSize: () => ({ width: data[0], height: 1 }),
        toBitmap: () => Buffer.from(data.slice(1)),
        crop: ({ x, width }: { x: number; width: number }) => ({
          toPNG: () => Buffer.from([width, ...data.slice(1 + x, 1 + x + width)]),
        }),
      };
    },
  },
}));
const region = {
  x: 1,
  y: 0,
  width: 2,
  height: 1,
  sourceWidth: 4,
  sourceHeight: 1,
  purpose: 'face' as const,
};
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hash = 'a'.repeat(64);
const receipt = { ...region, artifactId: id(2), sha256: hash };
function kernel(derived: number[], actualHash = hash) {
  return {
    request: vi.fn(async (request) => ({
      operation: request.operation,
      requestId: request.requestId,
      protocolVersion: PROTOCOL_VERSION,
      ok: true,
      result: {
        bytes: new Uint8Array(request.payload.artifactId === id(1) ? [4, 10, 20, 30, 40] : derived),
        mediaType: 'image/png',
        sha256: actualHash,
      },
    })),
  } as unknown as KernelClient;
}
describe('deterministic reference crop verification', () => {
  it('preserves source pixels and rejects out of bounds or stale dimensions', async () => {
    const bytes = new Uint8Array([4, 10, 20, 30, 40]);
    expect([...(await cropImageBytes(bytes, region)).bytes]).toEqual([2, 20, 30]);
    await expect(cropImageBytes(bytes, { ...region, x: 3 })).rejects.toThrow();
    await expect(cropImageBytes(bytes, { ...region, sourceWidth: 5 })).rejects.toThrow(
      'DIMENSIONS_CHANGED',
    );
  });
  it('checks actual derived pixels, not just a supplied receipt and matching hashes', async () => {
    await expect(
      verifyImageCrop(kernel([2, 20, 30]), id(9), id(1), hash, receipt),
    ).resolves.toBeDefined();
    await expect(verifyImageCrop(kernel([2, 30, 40]), id(9), id(1), hash, receipt)).rejects.toThrow(
      'PROVENANCE_MISMATCH',
    );
    await expect(
      verifyImageCrop(kernel([2, 20, 30], 'b'.repeat(64)), id(9), id(1), hash, receipt),
    ).rejects.toThrow('HASH_MISMATCH');
  });
});
