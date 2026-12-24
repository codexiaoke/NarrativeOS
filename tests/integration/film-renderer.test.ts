import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createFilmRenderer } from '@narrativeos/adapters/rendering';
import { createVideoFiles, createMediaFiles, createReferenceMediaFiles } from '@narrativeos/adapters/files';
import type { FilmSpec } from '@narrativeos/contracts/films';
const require = createRequire(resolve('packages/adapters/package.json'));
const ffmpeg = require('ffmpeg-static') as string;
const ffprobe = (require('@ffprobe-installer/ffprobe') as { path: string }).path;
async function command(path: string, args: string[]): Promise<Buffer> {
  return new Promise((done, reject) => { const child = spawn(path, args, { stdio: ['ignore', 'pipe', 'pipe'] }), output: Buffer[] = [], errors: Buffer[] = [];
    child.stdout.on('data', bytes => output.push(bytes)); child.stderr.on('data', bytes => errors.push(bytes)); child.once('error', reject); child.once('close', code => code === 0 ? done(Buffer.concat(output)) : reject(new Error(Buffer.concat(errors).toString()))); });
}
test('真实FFmpeg讨论预览的缺段文字可见，文字只来自冻结占位，不生成视频或语音', async t => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-preview-label-')); t.after(() => rm(root, { recursive: true, force: true }));
  const renderer = createFilmRenderer({ root: join(root, 'films'), videoRoot: join(root, 'video'), imageRoot: join(root, 'images'), referenceRoot: join(root, 'references'), fontPath: resolve('packaging/fonts/NotoSansSC-Regular.otf') });
  const artifact = await renderer.render({ exportRef: 'missing-preview', fingerprint: 'missing-spec', spec: { title: '缺段讨论预览', settings: { width: 320, height: 256, fps: 24, fit: 'contain' },
    entries: [{ entryRef: 'missing', kind: 'black', durationSeconds: 1, label: '待制作：门口人物走进办公室并关门' }], audioFiles: [] }, isCancelled: () => false, onProgress() {} });
  const file = await renderer.file(artifact.sha256), parts: Buffer[] = []; for await (const chunk of file.stream) parts.push(Buffer.from(chunk));
  const path = join(root, 'preview.mp4'); await writeFile(path, Buffer.concat(parts));
  const frame = await command(ffmpeg, ['-v', 'error', '-ss', '0.5', '-i', path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  assert.equal(frame.length, 320 * 256 * 3); assert.ok(frame.some(value => value > 100), 'caption pixels must be visible against black');
  assert.ok(Math.abs(artifact.durationSeconds - 1) < 0.05);
});
test('真实FFmpeg拼接入点、黑场、中文字幕与图文，混入真实音轨；校验文件、范围读取、取消与结果恢复', async t => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-render-')); t.after(() => rm(root, { recursive: true, force: true }));
  const videoRoot = join(root, 'video'), imageRoot = join(root, 'media'), referenceRoot = join(root, 'references');
  const videos = createVideoFiles(videoRoot), images = createMediaFiles(imageRoot), references = createReferenceMediaFiles(referenceRoot);
  await command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x256:r=24:d=4', '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', join(root, 'red.mp4')]);
  await command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=256x320:r=24:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', join(root, 'blue.mp4')]);
  await command(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=2000:sample_rate=48000:duration=1', '-y', join(root, 'tone.wav')]);
  const red = await videos.put(await readFile(join(root, 'red.mp4'))), blue = await videos.put(await readFile(join(root, 'blue.mp4'))), tone = await references.put(await readFile(join(root, 'tone.wav')), 'audio/wav');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lH8AAAAASUVORK5CYII=', 'base64');
  const graphic = await images.put(png, 'image/png');
  const options = { root: join(root, 'films'), videoRoot, imageRoot, referenceRoot, fontPath: resolve('packaging/fonts/NotoSansSC-Regular.otf') }, renderer = createFilmRenderer(options);
  assert.equal((await renderer.check()).ready, true);
  assert.equal((await createFilmRenderer({ ...options, ffmpegPath: join(root, 'not-installed') }).check()).ready, false);
  const spec: FilmSpec = { title: '真实成片验收', settings: { width: 320, height: 256, fps: 24, fit: 'contain' }, entries: [
    { entryRef: 'red', kind: 'video', sha256: red.sha256, mimeType: red.mimeType, sourceInSeconds: 1, durationSeconds: 1.5 }, { entryRef: 'black', kind: 'black', durationSeconds: 0.5 },
    { entryRef: 'blue', kind: 'video', sha256: blue.sha256, mimeType: blue.mimeType, sourceInSeconds: 0.5, durationSeconds: 1 },
  ], audioFiles: [{ assetRef: 'tone', sha256: tone.sha256, mimeType: 'audio/wav' }], postProduction: {
    subtitles: [{ subtitleRef: 'sub', atSeconds: 0.1, durationSeconds: 0.7, text: '中文 $100\n{\\pos(1,1)}' }], subtitleStyle: { fontSize: 22, color: '#FFFFFF', position: 'bottom' }, originalAudioGain: 0.8,
    graphics: [{ kind: 'image', graphicRef: 'image', source: 'studio', assetRef: 'image', sha256: graphic.sha256, mimeType: graphic.mimeType, atSeconds: 0, durationSeconds: 0.6, x: 0.1, y: 0.1, width: 0.15 },
      { kind: 'text', graphicRef: 'title', atSeconds: 2.1, durationSeconds: 0.6, x: 0.5, y: 0.1, text: '最后一镜', fontSize: 20, color: '#FFFF00' }],
    audioOverlays: [{ audioRef: 'music', assetRef: 'tone', atSeconds: 2, sourceInSeconds: 0.1, durationSeconds: 0.5, gain: 0.5 }],
  } };
  const progress: number[] = [], input = { exportRef: 'real', fingerprint: 'real-spec', spec, isCancelled: () => false, onProgress(value: number) { progress.push(value); } };
  const artifact = await renderer.render(input); assert.equal(artifact.width, 320); assert.equal(artifact.height, 256); assert.ok(Math.abs(artifact.durationSeconds - 3) < 0.1); assert.equal(artifact.hasAudio, true); assert.ok(progress.some(value => value > 0.5));
  const file = await renderer.file(artifact.sha256), bytes: Buffer[] = []; for await (const part of file.stream) bytes.push(Buffer.from(part)); const movie = Buffer.concat(bytes);
  assert.equal(movie.length, artifact.sizeBytes); await writeFile(join(root, 'result.mp4'), movie);
  const ranged = await renderer.file(artifact.sha256, { start: 10, end: 35 }); const parts: Buffer[] = []; for await (const part of ranged.stream) parts.push(Buffer.from(part)); assert.deepEqual(Buffer.concat(parts), movie.subarray(10, 36));
  const metadata = JSON.parse((await command(ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', join(root, 'result.mp4')])).toString());
  assert.equal(metadata.streams.find((row: { codec_type: string }) => row.codec_type === 'video').avg_frame_rate, '24/1');
  const frame = (time: number) => command(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', join(root, 'result.mp4'), '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']);
  const first = await frame(0.3), black = await frame(1.7), last = await frame(2.8), pixel = (bytes: Buffer, x: number, y: number) => [...bytes.subarray((y * 320 + x) * 3, (y * 320 + x) * 3 + 3)];
  assert.ok(pixel(first, 160, 90)[0]! > 180); assert.ok(pixel(black, 160, 90).every(value => value < 8)); assert.ok(pixel(last, 160, 90)[2]! > 180);
  assert.ok(pixel(first, 45, 45).every(value => value > 180), '图片叠加写入真实帧');
  assert.ok(first.subarray(195 * 320 * 3).some((value, index, bytes) => index % 3 === 0 && value > 160 && bytes[index + 1]! > 160 && bytes[index + 2]! > 160), '中文字形在字幕区渲染');
  const audio = await command(ffmpeg, ['-v', 'error', '-i', join(root, 'result.mp4'), '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1']);
  const rms = (at: number) => { const start = Math.round(at * 48000); let sum = 0; for (let i = 0; i < 4800; i++) sum += audio.readInt16LE((start + i) * 2) ** 2; return Math.sqrt(sum / 4800); };
  assert.ok(rms(0.2) > 500); assert.ok(rms(1.65) < 50); assert.ok(rms(2.15) > 500); assert.ok(rms(2.75) < 50);
  assert.deepEqual(await createFilmRenderer(options).lookup('real', 'real-spec'), artifact); assert.equal(await renderer.lookup('real', 'other-spec'), undefined);
  assert.deepEqual(await renderer.render(input), artifact, '已落盘结果跨重建读取，不重复渲染');
  const project = await renderer.render({ ...input, exportRef: 'project', fingerprint: 'project-spec', spec: { ...spec, format: 'otio_bundle' } });
  assert.equal(project.mimeType, 'application/zip'); assert.equal(project.durationSeconds, 3); assert.equal(project.hasAudio, true);
  const projectFile = await renderer.file(project.sha256), projectBytes: Buffer[] = []; for await (const part of projectFile.stream) projectBytes.push(Buffer.from(part));
  const archive = Buffer.concat(projectBytes); assert.equal(archive.readUInt32LE(0), 0x04034b50); await writeFile(join(root, 'project.zip'), archive);
  // ZIP central directory: verify portable names, stored OTIO and source hashes without another archive dependency.
  const entries = new Map<string, Buffer>(); let cursor = 0;
  while (cursor + 46 <= archive.length) {
    if (archive.readUInt32LE(cursor) !== 0x02014b50) { cursor++; continue; }
    const method = archive.readUInt16LE(cursor + 10), length = archive.readUInt32LE(cursor + 20), nameSize = archive.readUInt16LE(cursor + 28), extraSize = archive.readUInt16LE(cursor + 30), commentSize = archive.readUInt16LE(cursor + 32), offset = archive.readUInt32LE(cursor + 42);
    const name = archive.subarray(cursor + 46, cursor + 46 + nameSize).toString(); assert.ok(!name.startsWith('/') && !name.includes('..'));
    const start = offset + 30 + archive.readUInt16LE(offset + 26) + archive.readUInt16LE(offset + 28), bytes = archive.subarray(start, start + length);
    entries.set(name, method === 8 ? (await import('node:zlib')).inflateRawSync(bytes) : bytes); cursor += 46 + nameSize + extraSize + commentSize;
  }
  const timeline = JSON.parse(entries.get('timeline.otio')!.toString()), tracks = timeline.tracks.children;
  assert.equal(timeline.OTIO_SCHEMA, 'Timeline.1'); assert.equal(timeline.name, spec.title); assert.equal(timeline.tracks.source_range.duration.value, 72);
  assert.equal(tracks[0].children[0].source_range.start_time.value, 24); assert.equal(tracks[0].children[0].source_range.duration.value, 36);
  assert.equal(tracks[0].children[1].OTIO_SCHEMA, 'Gap.1'); assert.equal(tracks[0].children[1].source_range.duration.value, 12);
  assert.equal(tracks.filter((row: { kind: string }) => row.kind === 'Video').length, 4); assert.equal(tracks.filter((row: { kind: string }) => row.kind === 'Audio').length, 2);
  for (const track of tracks) for (const clip of track.children) if (clip.OTIO_SCHEMA === 'Clip.2') assert.ok(entries.has(clip.media_references.DEFAULT_MEDIA.target_url));
  assert.deepEqual(entries.get(`originals/video-${red.sha256}.mp4`), await readFile(join(root, 'red.mp4')));
  assert.match(entries.get('subtitles.srt')!.toString(), /中文 \$100/); assert.match(entries.get('README.md')!.toString(), /不是剪辑软件原生标题/);
  await writeFile(join(root, 'subtitle.png'), entries.get('media/layer-2.png')!);
  const subtitlePixels = await command(ffmpeg, ['-v', 'error', '-i', join(root, 'subtitle.png'), '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1']);
  assert.equal(subtitlePixels[3], 0, '字幕图片的空白区透明');
  assert.ok(subtitlePixels.some((value, index) => index % 4 === 3 && value > 200), '字幕字形有有效透明度');
  assert.deepEqual(await createFilmRenderer(options).lookup('project', 'project-spec'), project);
  if (process.env.NARRATIVEOS_OTIO_PYTHON) {
    const expanded = join(root, 'expanded'); await mkdir(expanded); for (const [name, bytes] of entries) { await mkdir(join(expanded, name, '..'), { recursive: true }); await writeFile(join(expanded, name), bytes); }
    await command(process.env.NARRATIVEOS_OTIO_PYTHON, ['tests/acceptance/verify-otio.py', expanded]);
  }
  if (process.env.NARRATIVEOS_FILM_PROOF_DIRECTORY) await copyFile(join(root, 'project.zip'), join(process.env.NARRATIVEOS_FILM_PROOF_DIRECTORY, 'narrativeos-editor-proof.zip'));
  await assert.rejects(renderer.render({ ...input, exportRef: 'short', spec: { ...spec, entries: [{ ...spec.entries[0]!, sourceInSeconds: 3.8 } as FilmSpec['entries'][number]] } }), (error: { code?: string }) => error.code === 'video_too_short');
  await assert.rejects(renderer.render({ ...input, exportRef: 'cancelled', isCancelled: () => true }), (error: { cancelled?: boolean }) => error.cancelled === true);
  await assert.rejects(renderer.render({ ...input, exportRef: 'short-audio', spec: { ...spec, postProduction: { ...spec.postProduction!, audioOverlays: [{ ...spec.postProduction!.audioOverlays[0]!, sourceInSeconds: 0.9 }] } } }), (error: { code?: string }) => error.code === 'audio_too_short');
  assert.deepEqual(await readdir(join(options.root, 'work')), []);
  const interrupted = createFilmRenderer(options);
  await assert.rejects(interrupted.render({ ...input, exportRef: 'interrupted', onProgress() { interrupted.shutdown(); } }), (error: { resumable?: boolean }) => error.resumable === true);
  assert.deepEqual(await readdir(join(options.root, 'work')), []);
  if (process.env.NARRATIVEOS_FILM_PROOF_DIRECTORY) { await mkdir(process.env.NARRATIVEOS_FILM_PROOF_DIRECTORY, { recursive: true }); await copyFile(join(root, 'result.mp4'), join(process.env.NARRATIVEOS_FILM_PROOF_DIRECTORY, 'narrativeos-film-proof.mp4')); }
});
