import ffmpegPath from 'ffmpeg-static';
import ffprobe from '@ffprobe-installer/ffprobe';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { FilmRenderer } from '@narrativeos/core/ports';
import { FilmArtifactSchema, type FilmArtifact, type FilmReadiness, type FilmSpec } from '@narrativeos/contracts/films';
import { Value } from '@narrativeos/contracts/common';
import { prepareProjectBundle } from './project-bundle.js';
type Probe = { streams: { codec_type?: string; width?: number; height?: number; avg_frame_rate?: string; duration?: string }[]; format: { duration?: string } };
const fail = (code: string, message: string): never => { throw { code, message }; };
const validHash = (hash: string) => /^[a-f0-9]{64}$/.test(hash);
const bytesHash = async (path: string) => { const hash = createHash('sha256'); for await (const bytes of createReadStream(path)) hash.update(bytes); return hash.digest('hex'); };
export function createFilmRenderer(options: { root: string; videoRoot: string; imageRoot: string; referenceRoot: string; fontPath: string; ffmpegPath?: string; ffprobePath?: string }): FilmRenderer {
  const binary = options.ffmpegPath ?? (typeof ffmpegPath === 'string' ? ffmpegPath : ''), probeBinary = options.ffprobePath ?? ffprobe.path;
  let stopping = false, checked: { at: number; result: FilmReadiness } | undefined;
  const objects = join(options.root, 'objects'), receipts = join(options.root, 'receipts');
  const artifactPath = (hash: string) => { if (!validHash(hash)) return fail('invalid_file', '成片文件引用无效。'); return join(objects, hash.slice(0, 2), hash); };
  async function run(command: string, args: string[], input?: { cwd: string; isCancelled(): boolean; heartbeat(progress?: number): void }, timeout = 30_000): Promise<string> {
    return new Promise((done, reject) => {
      const child = spawn(command, args, { ...(input ? { cwd: input.cwd } : {}), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let output = '', errorOutput = '', pending = '', callbackError: unknown, reason: 'cancelled' | 'shutdown' | 'timeout' | 'callback' | undefined, kill: ReturnType<typeof setTimeout> | undefined;
      const stop = (value: typeof reason) => { if (reason) return; reason = value; child.kill('SIGTERM'); kill = setTimeout(() => child.kill('SIGKILL'), 2000); kill.unref(); };
      const timer = setTimeout(() => stop('timeout'), timeout); timer.unref();
      const report = (progress?: number) => { try { input?.heartbeat(progress); } catch (error) { callbackError = error; stop('callback'); } };
      const heartbeat = setInterval(() => { if (input) { try { if (stopping) stop('shutdown'); else if (input.isCancelled()) stop('cancelled'); report(); } catch (error) { callbackError = error; stop('callback'); } } }, 1000); heartbeat.unref();
      const cleanup = () => { clearTimeout(timer); clearInterval(heartbeat); if (kill) clearTimeout(kill); };
      child.stdout.on('data', bytes => {
        if (!input) { output += bytes.toString(); if (output.length > 2_000_000) stop('timeout'); return; }
        pending += bytes.toString(); const lines = pending.split('\n'); pending = lines.pop() ?? '';
        for (const line of lines) if (line.startsWith('out_time_us=')) { const seconds = Number(line.slice(12)) / 1_000_000; if (Number.isFinite(seconds)) report(seconds); }
      });
      child.stderr.on('data', bytes => { errorOutput = (errorOutput + bytes.toString()).slice(-8000); });
      child.once('error', () => { cleanup(); reject({ code: 'renderer_unavailable', message: '成片渲染工具暂时不可用，请检查安装环境。' }); });
      child.once('close', code => { cleanup();
        if (reason === 'callback') reject(callbackError); else if (reason === 'cancelled') reject({ cancelled: true }); else if (reason === 'shutdown') reject({ resumable: true });
        else if (reason === 'timeout') reject({ code: 'render_timeout', message: '媒体处理超时，请检查素材或降低导出分辨率。' });
        else if (code !== 0) reject({ code: 'media_processing_failed', message: errorOutput.includes('No space left') ? '导出空间不足，请释放空间后重试。' : '媒体处理失败，请核对素材是否可解码及图文配置。' }); else done(output);
      });
    });
  }
  async function probe(path: string): Promise<Probe> {
    const raw = await run(probeBinary, ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_streams', '-show_format', '-of', 'json', path]);
    try { const value = JSON.parse(raw) as Probe; if (!Array.isArray(value.streams) || !value.format) throw new Error(); return value; }
    catch { return fail('invalid_media', '媒体元数据无法读取，请检查素材文件。'); }
  }
  async function verified(root: string, hash: string, target: string) {
    if (!validHash(hash)) fail('invalid_file', '素材文件引用无效。');
    const source = join(root, hash.slice(0, 2), hash);
    await copyFile(source, target).catch(() => fail('media_missing', '剪辑使用的素材文件缺失，请重新导入或生成。'));
    if (await bytesHash(target) !== hash) fail('media_changed', '素材文件校验失败，请重新导入或生成。');
  }
  async function check(): Promise<FilmReadiness> {
    if (checked && Date.now() - checked.at < 60_000) return checked.result;
    let result: FilmReadiness;
    try {
      const [version, probeVersion, filters, encoders] = await Promise.all([run(binary, ['-version']), run(probeBinary, ['-version']), run(binary, ['-hide_banner', '-filters']), run(binary, ['-hide_banner', '-encoders'])]);
      await access(options.fontPath);
      result = ['drawtext', 'overlay', 'scale', 'fps', 'amix', 'alimiter'].every(filter => filters.includes(` ${filter} `)) && ['libx264', 'aac', 'pcm_s16le'].every(encoder => encoders.includes(` ${encoder} `))
        ? { ready: true, message: '可在本机导出 MP4 和 OTIO 剪辑工程，支持中文字幕、图文与真实音轨。', ffmpegVersion: version.split('\n')[0]!, ffprobeVersion: probeVersion.split('\n')[0]! }
        : { ready: false, message: '渲染工具缺少字幕或图文能力，请修复安装后重试。' };
    } catch { result = { ready: false, message: '渲染工具或中文字幕字体缺失，请修复 NarrativeOS 安装后重试。' }; }
    checked = { at: Date.now(), result }; return result;
  }
  async function saveArtifact(path: string, artifact: FilmArtifact, exportRef: string, fingerprint: string) {
    const target = artifactPath(artifact.sha256); await mkdir(join(objects, artifact.sha256.slice(0, 2)), { recursive: true, mode: 0o700 }); await rename(path, target);
    await mkdir(receipts, { recursive: true, mode: 0o700 }); const receiptPath = join(receipts, createHash('sha256').update(exportRef).digest('hex') + '.json'), temporary = `${receiptPath}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify({ fingerprint, artifact }), { mode: 0o600, flag: 'wx' }); await rename(temporary, receiptPath); return artifact;
  }
  return {
    check, shutdown() { stopping = true; },
    async lookup(exportRef, fingerprint) {
      try {
        const receipt = JSON.parse(await readFile(join(receipts, createHash('sha256').update(exportRef).digest('hex') + '.json'), 'utf8')) as { fingerprint: string; artifact: FilmArtifact };
        if (receipt.fingerprint === fingerprint && Value.Check(FilmArtifactSchema, receipt.artifact) && (await stat(artifactPath(receipt.artifact.sha256))).size === receipt.artifact.sizeBytes) return receipt.artifact;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      return undefined;
    },
    async render(input) {
      if (stopping) throw { resumable: true };
      const prior = await this.lookup(input.exportRef, input.fingerprint); if (prior) return prior;
      await mkdir(join(options.root, 'work'), { recursive: true, mode: 0o700 });
      const directory = await mkdtemp(join(options.root, 'work', 'render-'));
      const { spec } = input, { width, height, fps, fit } = spec.settings;
      const total = spec.entries.reduce((sum, row) => sum + row.durationSeconds, 0), totalFrames = Math.round(total * fps);
      let progress = 0, stage = '正在核对素材';
      const heartbeat = (seconds?: number) => { if (seconds !== undefined) progress = Math.max(progress, Math.min(0.99, seconds / total)); input.onProgress(progress, stage); };
      const execute = (args: string[], callback = heartbeat) => run(binary, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args, '-progress', 'pipe:1'], { cwd: directory, isCancelled: input.isCancelled, heartbeat: callback }, 2 * 60 * 60 * 1000);
      try {
        await copyFile(options.fontPath, join(directory, 'font.otf'));
        if (spec.format === 'otio_bundle') {
          const { path, hasAudio } = await prepareProjectBundle({ directory, spec, videoRoot: options.videoRoot, imageRoot: options.imageRoot, referenceRoot: options.referenceRoot,
            verified, probe, execute, onProgress: input.onProgress, assertActive() { if (stopping) throw { resumable: true }; if (input.isCancelled()) throw { cancelled: true }; } });
          const artifact: FilmArtifact = { sha256: await bytesHash(path), mimeType: 'application/zip', sizeBytes: (await stat(path)).size,
            durationSeconds: totalFrames / fps, width, height, fps, hasAudio };
          return await saveArtifact(path, artifact, input.exportRef, input.fingerprint);
        }
        let cumulative = 0, priorFrames = 0, temporaryBytes = 0; const normalized: string[] = [];
        for (const [index, row] of spec.entries.entries()) {
          if (stopping) throw { resumable: true };
          if (input.isCancelled()) throw { cancelled: true };
          cumulative += row.durationSeconds; const frames = Math.round(cumulative * fps) - priorFrames; priorFrames += frames;
          const length = frames / fps, output = `segment${index}.mkv`; normalized.push(output);
          stage = `正在处理片段 ${index + 1}/${spec.entries.length}`;
          const videoFilter = fit === 'contain' ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`
            : `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
          let args: string[];
          if (row.kind === 'black') args = ['-f', 'lavfi', '-i', `color=c=black:s=${width}x${height}:r=${fps}`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v:0', '-map', '1:a:0'];
          else {
            const source = `source${index}.${row.mimeType === 'video/mp4' ? 'mp4' : 'webm'}`; await verified(options.videoRoot, row.sha256, join(directory, source));
            const metadata = await probe(join(directory, source)), video = metadata.streams.find(stream => stream.codec_type === 'video');
            const available = Number(video?.duration ?? metadata.format.duration);
            if (!video || !Number.isFinite(available) || available + 0.02 < row.sourceInSeconds + length) fail('video_too_short', `片段 ${index + 1} 的素材长度不足，请调整入点或使用时长。`);
            args = ['-protocol_whitelist', 'file,pipe', '-i', source];
            if (!metadata.streams.some(stream => stream.codec_type === 'audio')) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
            args.push('-ss', String(row.sourceInSeconds), '-map', '0:v:0', '-map', metadata.streams.some(stream => stream.codec_type === 'audio') ? '0:a:0' : '1:a:0');
          }
          args.push('-vf', `${videoFilter},setsar=1,fps=${fps},format=yuv420p`, '-af', 'aresample=48000,apad', '-ac', '2', '-ar', '48000', '-t', String(length), '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '0', '-c:a', 'pcm_s16le', output);
          await execute(args, seconds => { if (seconds !== undefined) progress = 0.5 * ((cumulative - row.durationSeconds + Math.min(length, seconds)) / total); input.onProgress(progress, stage); });
          temporaryBytes += (await stat(join(directory, output))).size;
          if (temporaryBytes > 16 * 1024 ** 3) fail('temporary_file_too_large', '中间文件超过本次导出容量，请降低导出分辨率。');
          await rm(join(directory, `source${index}.${row.kind === 'video' && row.mimeType === 'video/webm' ? 'webm' : 'mp4'}`), { force: true });
        }
        await writeFile(join(directory, 'concat.txt'), normalized.map(name => `file '${name}'`).join('\n'), { mode: 0o600 });
        const args = ['-f', 'concat', '-safe', '1', '-protocol_whitelist', 'file,pipe', '-i', 'concat.txt'];
        const filters: string[] = ['[0:v:0]null[basevideo]']; let videoLabel = '[basevideo]', inputIndex = 1;
        const post = spec.postProduction;
        const textFilter = async (text: string, start: number, duration: number, fontSize: number, color: string, x: string, y: string) => {
          const index = filters.length, file = `text${index}.txt`; await writeFile(join(directory, file), text, { mode: 0o600 });
          const output = `[text${index}]`; filters.push(`${videoLabel}drawtext=fontfile=font.otf:textfile=${file}:expansion=none:fontsize=${fontSize}:fontcolor=${color.slice(1)}:borderw=2:bordercolor=black:box=1:boxcolor=black@0.45:boxborderw=6:x=${x}:y=${y}:enable='gte(t,${start})*lt(t,${start + duration})'${output}`); videoLabel = output;
        };
        let entryStart = 0;
        for (const entry of spec.entries) {
          if (entry.kind === 'black' && entry.label) {
            const fontSize = Math.min(28, Math.floor(height / 20)), columns = Math.max(10, Math.floor(width / fontSize) - 4), characters = Array.from(entry.label);
            const lines: string[] = []; for (let start = 0; start < characters.length; start += columns) lines.push(characters.slice(start, start + columns).join(''));
            await textFilter(lines.join('\n'), entryStart, entry.durationSeconds, fontSize, '#FFFFFF', '(w-text_w)/2', '(h-text_h)/2');
          }
          entryStart += entry.durationSeconds;
        }
        for (const graphic of post?.graphics ?? []) {
          if (graphic.kind === 'text') await textFilter(graphic.text, graphic.atSeconds, graphic.durationSeconds, graphic.fontSize, graphic.color, `(w-text_w)*${graphic.x}`, `(h-text_h)*${graphic.y}`);
          else {
            const name = `graphic${inputIndex}.png`; await verified(options.imageRoot, graphic.sha256, join(directory, name));
            args.push('-loop', '1', '-framerate', String(fps), '-i', name); const label = `[graphic${inputIndex}]`, output = `[overlay${inputIndex}]`;
            filters.push(`[${inputIndex}:v:0]scale=${Math.max(2, Math.round(width * graphic.width / 2) * 2)}:-2${label}`);
            filters.push(`${videoLabel}${label}overlay=x=(W-w)*${graphic.x}:y=(H-h)*${graphic.y}:enable='gte(t,${graphic.atSeconds})*lt(t,${graphic.atSeconds + graphic.durationSeconds})'${output}`); videoLabel = output; inputIndex++;
          }
        }
        for (const subtitle of post?.subtitles ?? []) {
          const style = post!.subtitleStyle; await textFilter(subtitle.text, subtitle.atSeconds, subtitle.durationSeconds, style.fontSize, style.color,
            '(w-text_w)/2', style.position === 'bottom' ? 'h-text_h-h*0.06' : style.position === 'top' ? 'h*0.06' : '(h-text_h)/2');
        }
        filters.push(`[0:a:0]volume=${post?.originalAudioGain ?? 1}[originalaudio]`); const audioLabels = ['[originalaudio]'];
        for (const overlay of post?.audioOverlays ?? []) {
          const file = spec.audioFiles.find(row => row.assetRef === overlay.assetRef)!; if (!file) fail('audio_missing', '后期音轨缺失。');
          const name = `audio${inputIndex}.${file.mimeType === 'audio/wav' ? 'wav' : 'mp3'}`; await verified(options.referenceRoot, file.sha256, join(directory, name));
          const metadata = await probe(join(directory, name)), available = Number(metadata.format.duration);
          if (!metadata.streams.some(row => row.codec_type === 'audio') || !Number.isFinite(available) || available + 0.02 < overlay.sourceInSeconds + overlay.durationSeconds) fail('audio_too_short', '后期音频长度不足，请调整音轨入点或使用时长。');
          args.push('-i', name); const label = `[audio${inputIndex}]`, delay = Math.round(overlay.atSeconds * 1000);
          filters.push(`[${inputIndex}:a:0]atrim=start=${overlay.sourceInSeconds}:duration=${overlay.durationSeconds},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${overlay.gain},adelay=${delay}|${delay}${label}`); audioLabels.push(label); inputIndex++;
        }
        filters.push(`${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1[finalaudio]`);
        await writeFile(join(directory, 'filters.txt'), filters.join(';\n'), { mode: 0o600 });
        args.push('-filter_complex_script', 'filters.txt', '-map', videoLabel, '-map', '[finalaudio]', '-t', String(totalFrames / fps), '-frames:v', String(totalFrames), '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', 'film.mp4');
        stage = '正在合成字幕、图文与音轨'; progress = 0.5;
        await execute(args, seconds => { if (seconds !== undefined) progress = 0.5 + 0.49 * Math.min(1, seconds / total); input.onProgress(progress, stage); });
        if (input.isCancelled()) throw { cancelled: true }; if (stopping) throw { resumable: true };
        const path = join(directory, 'film.mp4'), metadata = await probe(path), video = metadata.streams.find(row => row.codec_type === 'video')!;
        const durationSeconds = Number(metadata.format.duration), sizeBytes = (await stat(path)).size;
        if (!video || !Number.isFinite(durationSeconds) || Math.abs(durationSeconds - totalFrames / fps) > 0.1 || video.width !== width || video.height !== height || !sizeBytes || sizeBytes > 8 * 1024 ** 3) fail('invalid_output', '成片的时长、画幅或文件大小未通过核对，请调整后重试。');
        const sha256 = await bytesHash(path), artifact: FilmArtifact = { sha256, mimeType: 'video/mp4', sizeBytes, durationSeconds, width, height, fps, hasAudio: metadata.streams.some(row => row.codec_type === 'audio') };
        return await saveArtifact(path, artifact, input.exportRef, input.fingerprint);
      } finally { await rm(directory, { recursive: true, force: true }); }
    },
    async fileSize(hash) { return (await stat(artifactPath(hash))).size; },
    async file(hash, range) { const path = artifactPath(hash); return { sizeBytes: (await stat(path)).size, stream: createReadStream(path, range) }; },
  };
}
