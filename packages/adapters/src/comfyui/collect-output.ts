// Slow tunnels can take more than two minutes to transfer a valid latent pack.
// Bound inactivity and total time separately, and enforce the size cap while
// streaming so a missing/misleading Content-Length cannot bypass it.
export async function collectOutput(url: URL): Promise<Buffer> {
  const controller = new AbortController();
  const total = setTimeout(() => controller.abort(new Error('ComfyUI output download deadline exceeded')), 15 * 60_000);
  let idle: ReturnType<typeof setTimeout> | undefined;
  const progress = () => {
    clearTimeout(idle);
    idle = setTimeout(() => controller.abort(new Error('ComfyUI output download stalled')), 30_000);
  };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    progress();
    const response = await fetch(url, { signal: controller.signal, redirect: 'error' });
    if (!response.ok || !response.body) throw new Error('ComfyUI output unavailable');
    const maximum = 512 * 1024 * 1024;
    if (Number(response.headers.get('content-length') ?? 0) > maximum) throw new Error('ComfyUI output too large');
    reader = response.body.getReader();
    const chunks: Uint8Array[] = []; let size = 0;
    progress();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) throw new Error('ComfyUI output too large');
      if (value.byteLength) { chunks.push(value); progress(); }
    }
    return Buffer.concat(chunks, size);
  } finally {
    clearTimeout(total); clearTimeout(idle);
    controller.abort();
    await reader?.cancel().catch(() => undefined);
    reader?.releaseLock();
  }
}
