import { ZipFile } from 'yazl';
import { createWriteStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type { FilmSpec } from '@narrativeos/contracts/films';
type Probe = { streams: { codec_type?: string; duration?: string }[]; format: { duration?: string } };
type Node = Record<string, unknown>;
const fail = (code: string, message: string): never => { throw { code, message }; };
// OTIO 0.18.1 schemas. Media paths are relative to timeline.otio; no local paths are serialized.
export async function prepareProjectBundle(input: {
  directory: string; spec: FilmSpec; videoRoot: string; imageRoot: string; referenceRoot: string;
  verified(root: string, hash: string, target: string): Promise<void>; probe(path: string): Promise<Probe>;
  execute(args: string[], heartbeat: (seconds?: number) => void): Promise<unknown>;
  assertActive(): void; onProgress(value: number, stage: string): void;
}): Promise<{ path: string; hasAudio: boolean }> {
  const { directory, spec } = input, { fps, width, height, fit } = spec.settings;
  const totalFrames = Math.round(spec.entries.reduce((sum, row) => sum + row.durationSeconds, 0) * fps);
  const time = (value: number) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate: fps });
  const range = (start: number, duration: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: time(start), duration: time(duration) });
  const common = (name: string, metadata: Node = {}) => ({ name, metadata, effects: [], markers: [], enabled: true });
  const gap = (frames: number): Node => ({ OTIO_SCHEMA: 'Gap.1', ...common('空白'), source_range: range(0, frames) });
  const clip = (name: string, path: string, start: number, duration: number, available: number, metadata: Node = {}): Node => ({
    OTIO_SCHEMA: 'Clip.2', ...common(name, metadata), source_range: range(start, duration), active_media_reference_key: 'DEFAULT_MEDIA',
    media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', name, metadata: {}, target_url: path,
      available_range: range(0, available), available_image_bounds: null } },
  });
  const track = (name: string, kind: 'Video' | 'Audio', children: Node[]): Node => ({ OTIO_SCHEMA: 'Track.1', ...common(name), kind, source_range: null, children });
  const timedTrack = (name: string, kind: 'Video' | 'Audio', path: string, at: number, duration: number, sourceIn: number, available: number, metadata: Node) => {
    const start = Math.round(at * fps), end = Math.min(totalFrames, Math.round((at + duration) * fps)), frames = end - start;
    if (frames < 1) fail('post_too_short', '工程中的图层或音轨短于一帧，请调整时长。');
    const children: Node[] = []; if (start) children.push(gap(start)); children.push(clip(name, path, sourceIn, frames, available, metadata));
    if (end < totalFrames) children.push(gap(totalFrames - end)); return track(name, kind, children);
  };
  const files: string[] = [], manifest: Node[] = []; let size = 0;
  for (const folder of ['media', 'originals', 'text']) await mkdir(join(directory, folder), { recursive: true, mode: 0o700 });
  async function include(path: string, metadata: Node = {}) {
    input.assertActive(); size += (await stat(join(directory, path))).size;
    if (size > 8 * 1024 ** 3) fail('project_too_large', '工程素材超过8GB，请拆分剪辑或缩小素材后导出。');
    files.push(path); manifest.push({ path, ...metadata });
  }
  let stage = '正在整理工程素材', progress = 0;
  const heartbeat = () => { input.assertActive(); input.onProgress(progress, stage); };
  const run = (args: string[]) => input.execute(args, heartbeat);
  const normalized = new Map<string, { video: string; audio?: string; frames: number }>();
  const videos: Node[] = [], originalAudio: Node[] = [];
  const videoFilter = fit === 'contain' ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`
    : `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
  let cumulative = 0, previous = 0;
  for (const [index, row] of spec.entries.entries()) {
    heartbeat(); cumulative += row.durationSeconds; const end = Math.round(cumulative * fps), frames = end - previous; previous = end;
    stage = `正在整理工程片段 ${index + 1}/${spec.entries.length}`; progress = 0.65 * index / spec.entries.length;
    if (row.kind === 'black') { videos.push(gap(frames)); originalAudio.push(gap(frames)); continue; }
    let media = normalized.get(row.sha256);
    if (!media) {
      const stem = row.sha256, original = `originals/video-${stem}.${row.mimeType === 'video/mp4' ? 'mp4' : 'webm'}`;
      await input.verified(input.videoRoot, row.sha256, join(directory, original)); await include(original, { sha256: row.sha256, role: 'original_video' });
      const metadata = await input.probe(join(directory, original)), video = metadata.streams.find(stream => stream.codec_type === 'video');
      const available = Number(video?.duration ?? metadata.format.duration), availableFrames = Math.floor((available + 0.0001) * fps);
      if (!video || !Number.isFinite(available) || availableFrames < 1) fail('invalid_media', '工程视频无法解码。');
      const path = `media/video-${stem}.mp4`;
      await run(['-protocol_whitelist', 'file,pipe', '-i', original, '-map', '0:v:0', '-an', '-vf', `${videoFilter},setsar=1,fps=${fps},format=yuv420p`,
        '-frames:v', String(availableFrames), '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-movflags', '+faststart', path]);
      await include(path, { sourceSha256: row.sha256, role: 'timeline_video' });
      media = { video: path, frames: availableFrames };
      if (metadata.streams.some(stream => stream.codec_type === 'audio')) {
        media.audio = `media/original-audio-${stem}.wav`;
        await run(['-protocol_whitelist', 'file,pipe', '-i', original, '-map', '0:a:0', '-vn', '-af', `aresample=48000,apad,volume=${spec.postProduction?.originalAudioGain ?? 1}`,
          '-ac', '2', '-ar', '48000', '-t', String(availableFrames / fps), '-c:a', 'pcm_s16le', media.audio]);
        await include(media.audio, { sourceSha256: row.sha256, role: 'original_audio', gain: spec.postProduction?.originalAudioGain ?? 1 });
      }
      normalized.set(row.sha256, media);
    }
    const sourceIn = Math.round(row.sourceInSeconds * fps);
    if (sourceIn + frames > media.frames) fail('video_too_short', `工程片段 ${index + 1} 的素材长度不足。`);
    const provenance = { NarrativeOS: { entryRef: row.entryRef, sourceSha256: row.sha256, sourceInSeconds: row.sourceInSeconds } };
    videos.push(clip(`片段 ${index + 1}`, media.video, sourceIn, frames, media.frames, provenance));
    originalAudio.push(media.audio ? clip(`原声 ${index + 1}`, media.audio, sourceIn, frames, media.frames, provenance) : gap(frames));
  }
  const tracks = [track('视频', 'Video', videos)], audioTracks = [track('原声（增益已写入素材）', 'Audio', originalAudio)];
  const post = spec.postProduction;
  for (const [index, overlay] of (post?.audioOverlays ?? []).entries()) {
    stage = `正在整理独立音轨 ${index + 1}`; progress = 0.65; heartbeat();
    const file = spec.audioFiles.find(row => row.assetRef === overlay.assetRef) ?? fail('audio_missing', '后期音轨缺失。');
    const original = `originals/audio-${index}.${file.mimeType === 'audio/wav' ? 'wav' : 'mp3'}`, path = `media/audio-${index}.wav`;
    await input.verified(input.referenceRoot, file.sha256, join(directory, original)); await include(original, { sha256: file.sha256, role: 'original_audio_overlay' });
    const metadata = await input.probe(join(directory, original)), available = Number(metadata.format.duration);
    if (!metadata.streams.some(row => row.codec_type === 'audio') || !Number.isFinite(available) || available + 0.02 < overlay.sourceInSeconds + overlay.durationSeconds) fail('audio_too_short', '后期音频长度不足，请调整入点或使用时长。');
    await run(['-protocol_whitelist', 'file,pipe', '-i', original, '-vn', '-af', `aresample=48000,volume=${overlay.gain}`, '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', path]);
    await include(path, { sourceSha256: file.sha256, role: 'timeline_audio', gain: overlay.gain });
    audioTracks.push(timedTrack(`后期音轨 ${index + 1}（增益已写入素材）`, 'Audio', path, overlay.atSeconds, overlay.durationSeconds,
      Math.round(overlay.sourceInSeconds * fps), Math.ceil(available * fps), { NarrativeOS: overlay }));
  }
  let layer = 0;
  const transparent = ['-f', 'lavfi', '-i', `color=c=black@0.0:s=${width}x${height}:r=${fps},format=rgba`];
  async function textLayer(text: string, at: number, duration: number, fontSize: number, color: string, x: string, y: string, role: string, metadata: Node) {
    const textPath = `text/layer-${layer}.txt`, path = `media/layer-${layer++}.png`; await writeFile(join(directory, textPath), text, { mode: 0o600 }); await include(textPath, { role: 'editable_text' });
    const filter = `drawtext=fontfile=font.otf:textfile=${textPath}:expansion=none:fontsize=${fontSize}:fontcolor=${color.slice(1)}:borderw=2:bordercolor=black:box=1:boxcolor=black@0.45:boxborderw=6:x=${x}:y=${y}`;
    await run([...transparent, '-vf', filter, '-frames:v', '1', '-pix_fmt', 'rgba', path]); await include(path, { role });
    tracks.push(timedTrack(role, 'Video', path, at, duration, 0, totalFrames, { NarrativeOS: { ...metadata, textPath } }));
  }
  for (const [index, graphic] of (post?.graphics ?? []).entries()) {
    stage = `正在制作图文图层 ${index + 1}`; progress = 0.7; heartbeat();
    if (graphic.kind === 'text') await textLayer(graphic.text, graphic.atSeconds, graphic.durationSeconds, graphic.fontSize, graphic.color,
      `(w-text_w)*${graphic.x}`, `(h-text_h)*${graphic.y}`, '文字卡', graphic);
    else {
      const original = `originals/image-${layer}.${graphic.mimeType === 'image/jpeg' ? 'jpg' : graphic.mimeType === 'image/webp' ? 'webp' : 'png'}`, path = `media/layer-${layer++}.png`;
      await input.verified(input.imageRoot, graphic.sha256, join(directory, original)); await include(original, { sha256: graphic.sha256, role: 'original_graphic' });
      await run([...transparent, '-i', original, '-filter_complex', `[1:v]scale=${Math.max(2, Math.round(width * graphic.width / 2) * 2)}:-2[image];[0:v][image]overlay=x=(W-w)*${graphic.x}:y=(H-h)*${graphic.y}:format=auto`, '-frames:v', '1', '-pix_fmt', 'rgba', path]);
      await include(path, { role: 'image_layer' }); tracks.push(timedTrack('图片图层', 'Video', path, graphic.atSeconds, graphic.durationSeconds, 0, totalFrames, { NarrativeOS: graphic }));
    }
  }
  for (const [index, subtitle] of (post?.subtitles ?? []).entries()) {
    stage = `正在制作字幕图层 ${index + 1}`; progress = 0.75 + 0.1 * index / Math.max(1, post!.subtitles.length); heartbeat(); const style = post!.subtitleStyle;
    await textLayer(subtitle.text, subtitle.atSeconds, subtitle.durationSeconds, style.fontSize, style.color, '(w-text_w)/2',
      style.position === 'bottom' ? 'h-text_h-h*0.06' : style.position === 'top' ? 'h*0.06' : '(h-text_h)/2', '字幕图层', subtitle);
  }
  const timeline = { OTIO_SCHEMA: 'Timeline.1', name: spec.title, global_start_time: time(0), metadata: { NarrativeOS: { settings: spec.settings, originalAudioGain: post?.originalAudioGain ?? 1 } },
    tracks: { OTIO_SCHEMA: 'Stack.1', ...common('轨道'), source_range: range(0, totalFrames),
      markers: (spec.soundCues ?? []).map(cue => ({ OTIO_SCHEMA: 'Marker.2', name: cue.description, color: 'YELLOW', comment: cue.spokenText ?? '',
        marked_range: range(Math.min(totalFrames - 1, Math.round(cue.atSeconds * fps)), 1), metadata: { NarrativeOS: cue } })), children: [...tracks, ...audioTracks] } };
  const stamp = (seconds: number) => { const milliseconds = Math.round(seconds * 1000); return `${String(Math.floor(milliseconds / 3600000)).padStart(2, '0')}:${String(Math.floor(milliseconds / 60000) % 60).padStart(2, '0')}:${String(Math.floor(milliseconds / 1000) % 60).padStart(2, '0')},${String(milliseconds % 1000).padStart(3, '0')}`; };
  const srt = (post?.subtitles ?? []).map((row, index) => `${index + 1}\n${stamp(Math.round(row.atSeconds * fps) / fps)} --> ${stamp(Math.round((row.atSeconds + row.durationSeconds) * fps) / fps)}\n${row.text.replace(/\r\n?/g, '\n').replace(/\n\s*\n/g, '\n')}\n`).join('\n');
  const readme = `# ${spec.title}\n\n解压整个文件夹，再在支持 OpenTimelineIO 的剪辑软件中导入 timeline.otio。媒体路径相对工程；若软件提示离线，在 media 文件夹重新链接。时间轴为 ${width}×${height}、${fps} 帧、${totalFrames / fps} 秒。\n\n视频和原声分轨，入点、时长与黑场按帧对齐。media 视频已按所选画幅适配，原声音量和后期音轨增益已写入对应 WAV；音轨仍可移动、剪短和调节音量。originals 保留导入前的原始素材。\n\n字幕、文字卡和图片以透明全画幅 PNG 独立轨道保留样式；它们不是剪辑软件原生标题。文本可在 text 文件夹和 production.json 中编辑。要改为原生字幕，可隐藏字幕图层轨道后导入 subtitles.srt，避免重复显示。SRT 不包含字号、颜色、位置；原样式在 production.json 中。\n\n工程未合并音轨，也未写入 MP4 导出时的总线限幅；请在剪辑软件中检查混音峰值和透明图片合成。工程包已通过 OTIO 格式解析与素材检查；不同剪辑软件的实际导入、样式和声画仍需单独验收。\n`;
  for (const [path, content] of [['timeline.otio', JSON.stringify(timeline, null, 2)], ['production.json', JSON.stringify(spec, null, 2)], ['subtitles.srt', srt], ['README.md', readme]] as const) {
    await writeFile(join(directory, path), content, { mode: 0o600 }); await include(path);
  }
  await writeFile(join(directory, 'manifest.json'), JSON.stringify({ version: 1, files: manifest }, null, 2), { mode: 0o600 }); files.push('manifest.json');
  stage = '正在打包剪辑工程'; progress = 0.9; heartbeat();
  const archive = new ZipFile(), path = join(directory, 'project.zip'), target = createWriteStream(path, { mode: 0o600, flags: 'wx' });
  const output = archive.outputStream as Readable;
  const timer = setInterval(() => { try { heartbeat(); } catch (error) { output.destroy(error as Error); target.destroy(); } }, 1000); timer.unref();
  try {
    archive.on('error', error => output.destroy(error));
    for (const file of files) archive.addFile(join(directory, file), file, { compress: !/\.(mp4|webm|png|jpg|webp)$/.test(file) });
    const written = pipeline(archive.outputStream, target); archive.end(); await written; input.assertActive();
    if ((await stat(path)).size > 8 * 1024 ** 3) fail('project_too_large', '工程包超过8GB，请拆分剪辑后导出。');
    return { path, hasAudio: [...normalized.values()].some(row => !!row.audio) || !!post?.audioOverlays.length };
  } finally { clearInterval(timer); }
}
