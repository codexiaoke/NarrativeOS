import { Value } from '@narrativeos/contracts/common';
import { OutputPackManifestSchema } from '@narrativeos/contracts/production';
import type { ComfyClient, OutputArtifactFiles } from '../../ports/production.js';

// The provider manifest is untrusted data. Accept only the bounded output-only
// prototype format, never URLs or provider-chosen paths outside its own folder.
export async function collectOutputPack(comfy: ComfyClient, files: OutputArtifactFiles, baseUrl: string,
  remote: { filename: string; subfolder: string; type: string }) {
  if (remote.filename !== 'manifest.json' || remote.type !== 'output' || !/^narrativeos_packs\/[a-f0-9]{32}$/.test(remote.subfolder)) throw new Error('Invalid output pack location');
  const bytes = await comfy.collect({ baseUrl, ...remote });
  if (bytes.length > 1024 * 1024) throw new Error('Output manifest too large');
  const manifest: unknown = JSON.parse(bytes.toString('utf8'));
  if (!Value.Check(OutputPackManifestSchema, manifest)) throw new Error('Invalid output manifest schema');
  if (manifest.schemaVersion !== 1 || manifest.status !== 'auxiliary_files_saved' || manifest.packId !== remote.subfolder.split('/')[1]
    || !Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 64) throw new Error('Invalid output manifest');
  const names = new Set<string>(); let total = 0;
  for (const file of manifest.files) {
    if (!file || typeof file.file !== 'string' || !/^(frame-\d{6}\.png|native-audio\.wav|latent\.safetensors|executed-api\.json)$/.test(file.file)
      || names.has(file.file) || !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1
      || file.sizeBytes > 512 * 1024 * 1024) throw new Error('Invalid output manifest entry');
    names.add(file.file); total += file.sizeBytes;
  }
  if (total > 768 * 1024 * 1024 || !names.has('executed-api.json') || !names.has('native-audio.wav')
    || ![...names].some(name => name.startsWith('frame-'))) throw new Error('Incomplete output manifest');
  const artifacts = [];
  for (const file of manifest.files) {
    // A previous attempt may have stored this file before a later download
    // failed. Revalidate bytes, rather than trusting a hash-shaped filename.
    let stored: Awaited<ReturnType<OutputArtifactFiles['put']>> | undefined;
    try { stored = await files.put(await files.read(file.sha256), file.file, file); }
    catch { /* Missing or invalid local files must be downloaded and validated again. */ }
    stored ??= await files.put(await comfy.collect({ baseUrl, ...remote, filename: file.file }), file.file, file);
    artifacts.push({ filename: file.file as string, ...stored });
  }
  artifacts.push({ filename: 'manifest.json', ...await files.put(bytes, 'manifest.json') });
  return artifacts;
}
