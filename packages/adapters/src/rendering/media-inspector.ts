import ffmpegPath from 'ffmpeg-static';
import ffprobe from '@ffprobe-installer/ffprobe';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import { InspectionResultSchema, InspectionSelectionSchema, type InspectionResult } from '@narrativeos/contracts/production/inspection';
import type { MediaInspector } from '@narrativeos/core/ports';
const fail = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const validHash = (value: string) => /^[a-f0-9]{64}$/.test(value);
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
async function fileHash(path: string) { const hash = createHash('sha256'); for await (const bytes of createReadStream(path)) hash.update(bytes); return hash.digest('hex'); }
// Inspection creates reproducible cache files, never edits the source or synthesizes sound.
export function createMediaInspector(options: { root: string; videoRoot: string; ffmpegPath?: string; ffprobePath?: string }): MediaInspector {
  const binary = options.ffmpegPath ?? (typeof ffmpegPath === 'string' ? ffmpegPath : ''), probeBinary = options.ffprobePath ?? ffprobe.path;
  const receipts = join(options.root, 'receipts'), objects = join(options.root, 'objects');
  const objectPath = (hash: string) => { if (!validHash(hash)) fail('审看文件引用无效。'); return join(objects, hash.slice(0, 2), hash); };
  const receiptPath = (ref: string) => { if (!validHash(ref)) fail('审看引用无效。'); return join(receipts, ref + '.json'); };
  const active = new Map<string, Promise<InspectionResult>>();
  async function run(command: string, args: string[]) {
    return new Promise<string>((done, reject) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); let output = '', error = '', stopped = false;
      const timer = setTimeout(() => { stopped = true; child.kill('SIGKILL'); }, 30_000); timer.unref();
      child.stdout.on('data', bytes => { output += bytes.toString(); if (output.length > 1_000_000) { stopped = true; child.kill('SIGKILL'); } });
      child.stderr.on('data', bytes => { error = (error + bytes.toString()).slice(-1000); });
      child.once('error', () => { clearTimeout(timer); reject(new BusinessError({ code: 'INTERNAL_ERROR', message: '本机声画提取工具不可用，请检查安装。', retryable: false })); });
      child.once('close', code => { clearTimeout(timer); if (code === 0 && !stopped) done(output);
        else reject(new BusinessError({ code: 'INVALID_INPUT', message: stopped ? '声画提取超时或超过容量。' : error.includes('No space left') ? '声画缓存空间不足。' : '媒体无法解码，未生成审看材料。', retryable: false })); });
    });
  }
  async function lookup(ref: string): Promise<InspectionResult> {
    let result: unknown;
    try { result = JSON.parse(await readFile(receiptPath(ref), 'utf8')); } catch { return fail('审看缓存不存在，请重新按时间提取。'); }
    if (!Value.Check(InspectionResultSchema, result) || result.inspectionRef !== ref || digest(JSON.stringify({ sourceSha256: result.sourceSha256, selection: result.selection, processorVersion: '1' })) !== ref) fail('审看缓存校验失败。');
    return result as InspectionResult;
  }
  async function file(ref: string, hash: string) {
    const result = await lookup(ref), artifact = result.artifacts.find(row => row.sha256 === hash) ?? fail('文件不属于本次审看。');
    const bytes = await readFile(objectPath(hash)).catch(() => fail('审看材料缺失，请重新提取。'));
    if (bytes.length !== artifact.sizeBytes || digest(bytes) !== hash) fail('审看材料校验失败，请重新提取。');
    return { mimeType: artifact.mimeType, bytes };
  }
  return { lookup, file, async inspect(sourceSha256, selection) {
    if (!validHash(sourceSha256) || !Value.Check(InspectionSelectionSchema, selection)) fail('声画提取参数无效。');
    const normalized = { frameTimes: [...selection.frameTimes].sort((a, b) => a - b), ...(selection.audio ? { audio: selection.audio } : {}) };
    const inspectionRef = digest(JSON.stringify({ sourceSha256, selection: normalized, processorVersion: '1' }));
    const source = join(options.videoRoot, sourceSha256.slice(0, 2), sourceSha256);
    if (await fileHash(source).catch(() => '') !== sourceSha256) fail('原视频缺失或文件校验失败。');
    try { const cached = await lookup(inspectionRef); await Promise.all(cached.artifacts.map(row => file(inspectionRef, row.sha256))); return cached; } catch { /* Regenerate only this deterministic cache. */ }
    if (active.has(inspectionRef)) return active.get(inspectionRef)!;
    if (active.size >= 2) throw new BusinessError({ code: 'INTERNAL_ERROR', message: '本机正在提取声画，请稍后重试。', retryable: true });
    const processing = (async () => {
      await mkdir(options.root, { recursive: true, mode: 0o700 }); const work = await mkdtemp(join(options.root, 'inspect-'));
      try {
        const metadata = JSON.parse(await run(probeBinary, ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', source])) as { streams: { codec_type?: string; width?: number; height?: number; avg_frame_rate?: string; duration?: string }[]; format: { duration?: string } };
        const video = metadata.streams.find(row => row.codec_type === 'video'), durationSeconds = Number(video?.duration ?? metadata.format.duration);
        if (!video?.width || !video.height || video.width > 8192 || video.height > 8192 || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 600) return fail('视频尺寸或实际时长超出审看能力。');
        const hasAudio = metadata.streams.some(row => row.codec_type === 'audio');
        if (normalized.frameTimes.some(at => at >= durationSeconds)) fail('抽帧时间必须小于视频实际时长。');
        if (normalized.audio && (!hasAudio || normalized.audio.startSeconds + normalized.audio.durationSeconds > durationSeconds + 0.001)) fail(hasAudio ? '音频片段超出视频实际时长。' : '这段视频没有原生音轨，不能伪造试听音频。');
        const fraction = (video.avg_frame_rate ?? '0/1').split('/').map(Number), fps = fraction[1] ? fraction[0]! / fraction[1]! : 0;
        const result: InspectionResult = { inspectionRef, sourceSha256, processorVersion: '1', durationSeconds, width: video.width, height: video.height, fps: Number.isFinite(fps) ? fps : 0, hasAudio, selection: normalized, artifacts: [] };
        async function save(path: string, atSeconds: number, mimeType: 'image/jpeg' | 'audio/wav', length?: number) {
          if ((await stat(path)).size > 8 * 1024 * 1024) fail('提取结果超过容量。');
          const bytes = await readFile(path), sha256 = digest(bytes), target = objectPath(sha256);
          await mkdir(join(objects, sha256.slice(0, 2)), { recursive: true, mode: 0o700 }); await rename(path, target);
          result.artifacts.push({ sha256, mimeType, sizeBytes: bytes.length, atSeconds, ...(length !== undefined ? { durationSeconds: length } : {}) });
        }
        for (const [index, at] of normalized.frameTimes.entries()) {
          const target = join(work, `frame-${index}.jpg`);
          await run(binary, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', source, '-ss', String(at), '-map', '0:v:0', '-frames:v', '1', '-vf', "scale=w='min(1024,iw)':h='min(1024,ih)':force_original_aspect_ratio=decrease", '-q:v', '3', '-threads', '1', '-y', target]);
          await save(target, at, 'image/jpeg');
        }
        if (normalized.audio) {
          const audio = normalized.audio, target = join(work, 'audio.wav');
          await run(binary, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', source, '-ss', String(audio.startSeconds), '-t', String(audio.durationSeconds), '-map', '0:a:0', '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-threads', '1', '-y', target]);
          await save(target, audio.startSeconds, 'audio/wav', audio.durationSeconds);
        }
        if (!Value.Check(InspectionResultSchema, result) || result.artifacts.reduce((sum, row) => sum + row.sizeBytes, 0) > 12 * 1024 * 1024) fail('声画提取结果无效或总大小超过12MB，请减少本次帧数或试听长度。');
        await mkdir(receipts, { recursive: true, mode: 0o700 }); const temporary = receiptPath(inspectionRef) + '.' + randomUUID();
        await writeFile(temporary, JSON.stringify(result), { mode: 0o600, flag: 'wx' }); await rename(temporary, receiptPath(inspectionRef)); return result;
      } finally { await rm(work, { recursive: true, force: true }); }
    })();
    active.set(inspectionRef, processing); try { return await processing; } finally { active.delete(inspectionRef); }
  } };
}
