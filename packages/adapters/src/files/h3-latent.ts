import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { H3LatentFiles, H3LatentInspection } from '@narrativeos/core/ports';

const MAX_BYTES = 512 * 1024 * 1024;
const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
type Tensor = { dtype: 'F32' | 'F16' | 'BF16'; shape: number[]; start: number; end: number };
function rejectDuplicateKeys(text: string) {
  const stack: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|[{}]/g)) {
    const token = match[0];
    if (token === '{') stack.push(new Set());
    else if (token === '}') stack.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0, -1).trim()) as string, keys = stack.at(-1);
      if (!keys || keys.has(key)) throw new Error('Duplicate H3 latent header key');
      keys.add(key);
    }
  }
}
function tensor(value: unknown, rank: number, payloadBytes: number): Tensor {
  const record = object(value), dtype = record?.dtype, shape = record?.shape, offsets = record?.data_offsets;
  if (!record || Object.keys(record).some(key => !['dtype', 'shape', 'data_offsets'].includes(key)) ||
    !['F32', 'F16', 'BF16'].includes(String(dtype)) || !Array.isArray(shape) || shape.length !== rank ||
    !shape.every(size => Number.isSafeInteger(size) && size > 0 && size <= 32768) ||
    !Array.isArray(offsets) || offsets.length !== 2 || !offsets.every(size => Number.isSafeInteger(size) && size >= 0))
    throw new Error('Invalid H3 latent tensor layout');
  const [start, end] = offsets as [number, number];
  const expected = shape.reduce((result, size: number) => result * size, 1) * (dtype === 'F32' ? 4 : 2);
  if (!Number.isSafeInteger(expected) || end <= start || end > payloadBytes || end - start !== expected)
    throw new Error('Invalid H3 latent tensor offsets');
  return { dtype: dtype as Tensor['dtype'], shape: shape as number[], start, end };
}
function finitePayload(bytes: Buffer, descriptor: Tensor, payloadStart: number, mask = false) {
  const offset = payloadStart + descriptor.start, end = payloadStart + descriptor.end;
  // Inspect IEEE exponent bits, including F16/BF16, without allocating tensors.
  if (descriptor.dtype === 'F32') {
    for (let cursor = offset; cursor < end; cursor += 4) {
      const bits = bytes.readUInt32LE(cursor);
      if ((bits & 0x7f800000) === 0x7f800000) throw new Error('Non-finite H3 latent');
      if (mask && ((bits & 0x80000000) !== 0 && (bits & 0x7fffffff) !== 0 || (bits & 0x7fffffff) > 0x3f800000)) throw new Error('Invalid archived H3 mask');
    }
  } else {
    const exponent = descriptor.dtype === 'F16' ? 0x7c00 : 0x7f80, one = descriptor.dtype === 'F16' ? 0x3c00 : 0x3f80;
    for (let cursor = offset; cursor < end; cursor += 2) {
      const bits = bytes.readUInt16LE(cursor);
      if ((bits & exponent) === exponent) throw new Error('Non-finite H3 latent');
      if (mask && ((bits & 0x8000) !== 0 && (bits & 0x7fff) !== 0 || (bits & 0x7fff) > one)) throw new Error('Invalid archived H3 mask');
    }
  }
}
/** Accept only the exact native AV pair archived by NarrativeOSOutputPack. No pickle or generic tensor loader. */
export function inspectH3LatentBytes(bytes: Buffer, expected?: { sha256: string; sizeBytes: number }): H3LatentInspection {
  if (bytes.length < 10 || bytes.length > MAX_BYTES) throw new Error('Invalid H3 latent file size');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (expected && (expected.sha256 !== sha256 || expected.sizeBytes !== bytes.length)) throw new Error('H3 latent checksum mismatch');
  const headerLength = Number(bytes.readBigUInt64LE());
  if (!Number.isSafeInteger(headerLength) || headerLength < 2 || headerLength > 1024 * 1024 || 8 + headerLength >= bytes.length)
    throw new Error('Invalid H3 latent header');
  const text = bytes.toString('utf8', 8, 8 + headerLength);
  if (text.includes('\ufffd')) throw new Error('Invalid H3 latent header encoding');
  const header = object(JSON.parse(text));
  rejectDuplicateKeys(text);
  if (!header || Object.keys(header).some(key => !['latent.0.0', 'latent.0.1', 'latent.1.0', 'latent.1.1', '__metadata__'].includes(key)))
    throw new Error('Unsupported H3 latent archive keys');
  const metadata = object(header.__metadata__);
  if (header.__metadata__ !== undefined && (!metadata || !Object.values(metadata).every(value => typeof value === 'string')))
    throw new Error('Invalid H3 latent metadata');
  const payloadStart = 8 + headerLength, payloadBytes = bytes.length - payloadStart;
  const video = tensor(header['latent.0.0'], 5, payloadBytes), audio = tensor(header['latent.0.1'], 4, payloadBytes);
  const masks: Tensor[] = [];
  if (header['latent.1.0'] !== undefined || header['latent.1.1'] !== undefined) {
    const videoMask = tensor(header['latent.1.0'], 5, payloadBytes), audioMask = tensor(header['latent.1.1'], 4, payloadBytes);
    if (videoMask.shape.some((size, index) => size !== [1, 1, ...video.shape.slice(2)][index]) ||
      audioMask.shape.some((size, index) => size !== [1, 1, 1, audio.shape[3]][index])) throw new Error('Invalid archived H3 mask shape');
    masks.push(videoMask, audioMask);
  }
  const ordered = [video, audio, ...masks].sort((left, right) => left.start - right.start);
  if (ordered[0]!.start !== 0 || ordered.some((item, index) => index > 0 && ordered[index - 1]!.end !== item.start) || ordered.at(-1)!.end !== payloadBytes)
    throw new Error('H3 latent payload must have no gaps or overlapping tensors');
  const [batch, channels, temporal, h, w] = video.shape as [number, number, number, number, number];
  const [audioBatch, audioChannels, stereo, audioFrames] = audio.shape as [number, number, number, number];
  if (batch !== 1 || channels !== 24 || temporal < 2 || (temporal - 2) % 5 || h % 2 || w % 2 ||
    audioBatch !== 1 || audioChannels !== 32 || stereo !== 2)
    throw new Error('Unsupported native H3 AV shape');
  const frameCount = ((temporal - 2) / 5) * 17 + 5;
  if (audioFrames !== Math.round(frameCount * 40 / 24)) throw new Error('H3 latent AV clocks differ');
  finitePayload(bytes, video, payloadStart); finitePayload(bytes, audio, payloadStart);
  masks.forEach(mask => finitePayload(bytes, mask, payloadStart, true));
  return { format: 'narrativeos-h3-av-v1', sha256, sizeBytes: bytes.length,
    video: { dtype: video.dtype, shape: video.shape, frameCount, frameRate: 24, durationSeconds: frameCount / 24, width: w * 16, height: h * 16 },
    audio: { dtype: audio.dtype, shape: audio.shape, latentFrames: audioFrames, latentFrameRate: 40, durationSeconds: audioFrames / 40 } };
}
export function createH3LatentFiles(root: string): H3LatentFiles {
  const read = async (sha256: string) => {
    if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid H3 latent hash');
    const canonicalRoot = await realpath(root), directory = join(canonicalRoot, sha256.slice(0, 2));
    if (await realpath(directory) !== directory) throw new Error('Linked H3 artifact directory');
    const handle = await open(join(directory, sha256), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size < 10 || stat.size > MAX_BYTES) throw new Error('Invalid H3 latent file');
      const bytes = await handle.readFile();
      inspectH3LatentBytes(bytes, { sha256, sizeBytes: stat.size });
      return bytes;
    } finally { await handle.close(); }
  };
  return { read, async inspect(input) { return inspectH3LatentBytes(await read(input.sha256), input); } };
}
