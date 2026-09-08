// Independent browser smoke fixture. Produces local test media, never writes a user project.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import '@narrativeos/ui/dsh.css';
import {
  ConversationMediaProvider,
  ConversationMediaResults,
} from './ConversationMedia';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import type { MediaGenerationJob, MediaGenerationWorkspace } from '@narrativeos/contracts';

async function fixture() {
  const mime = ['video/mp4;codecs=avc1.42E01E', 'video/mp4'].find((value) =>
    MediaRecorder.isTypeSupported(value),
  );
  if (!mime) throw new Error('当前浏览器不支持生成 MP4 测试素材');
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 270;
  const ctx = canvas.getContext('2d')!;
  let frame = 0;
  const paint = () => {
    ctx.fillStyle = '#163e5c';
    ctx.fillRect(0, 0, 480, 270);
    ctx.fillStyle = '#dcff68';
    ctx.fillRect((frame++ * 8) % 420, 90, 60, 60);
    ctx.font = '24px sans-serif';
    ctx.fillText('NarrativeOS media smoke', 30, 220);
  };
  paint();
  const png = await new Promise<Blob>((resolve) =>
    canvas.toBlob((blob) => resolve(blob!), 'image/png'),
  );
  const stream = canvas.captureStream(12);
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const recording = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/mp4' }));
    recorder.onerror = reject;
  });
  const timer = setInterval(paint, 80);
  recorder.start();
  setTimeout(() => {
    recorder.stop();
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
  }, 1500);
  const mp4 = await recording;
  const media = await Promise.all(
    [png, mp4].map(async (blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      return {
        bytes,
        mediaType: blob.type,
        sha256: [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
      };
    }),
  );
  const jobs = media.map((entry, index): MediaGenerationJob => ({
    id: `smoke-${index}`,
    projectId: 'smoke-project',
    role: index === 0 ? '图片预览测试' : '视频播放测试',
    targetId: 'smoke',
    targetType: 'scene',
    connectorType: 'comfyui',
    status: 'completed',
    attempts: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    contextSnapshot: {},
    parametersSnapshot: {},
    effectivePositivePrompt: 'Deterministic browser smoke fixture',
    effectiveNegativePrompt: '',
    presetVersionId: 'smoke',
    workflowProfileVersionId: 'smoke',
    candidates: [
      {
        id: `candidate-${index}`,
        jobId: `smoke-${index}`,
        artifactId: String(index),
        sha256: entry.sha256,
        mediaType: index === 0 ? 'image/png' : 'video/mp4',
        mediaKind: index === 0 ? 'image' : 'video',
        status: 'pending',
        ordinal: 0,
        width: 480,
        height: 270,
        createdAt: new Date().toISOString(),
      },
    ],
  }));
  const workspace: MediaGenerationWorkspace = {
    projectId: 'smoke-project',
    jobs,
    assets: [],
    bindings: [],
    presets: [],
    promptTemplates: [],
    connections: [],
  };
  const bridge = {
    mediaGeneration: { getWorkspace: async () => workspace },
    artifacts: {
      readImagePreview: async (_project: string, artifact: string) => media[Number(artifact)],
      readMediaPreview: async (_project: string, artifact: string) => media[Number(artifact)],
    },
  } as unknown as ProjectSpaceBridge;
  return {
    bridge,
    items: jobs.map((job) => ({
      kind: 'tool',
      name: 'media_generation.create_job',
      status: 'complete',
      output: JSON.stringify({ job: { id: job.id } }),
    })),
  };
}
export function Smoke() {
  const [data, setData] = useState<Awaited<ReturnType<typeof fixture>> | null>(null);
  const [status, setStatus] = useState('尚未运行');
  return (
    <main style={{ maxWidth: 760, margin: '40px auto', padding: 24 }}>
      <h1>聊天图片与视频播放验收</h1>
      <p>独立测试素材，不写入项目，不调用生成服务。</p>
      <button
        onClick={() => {
          setStatus('正在创建测试 MP4');
          void fixture()
            .then((result) => {
              setData(result);
              setStatus('测试素材已就绪');
            })
            .catch((error: unknown) => setStatus(String(error)));
        }}
      >
        创建测试素材
      </button>
      <p role="status">{status}</p>
      <div
        onLoadedDataCapture={(event) => {
          if (event.target instanceof HTMLVideoElement)
            setStatus(`视频已解码：${event.target.videoWidth}×${event.target.videoHeight}`);
        }}
        onEndedCapture={() => setStatus('视频播放完成')}
      >
        {data && (
          <ConversationMediaProvider bridge={data.bridge} projectId="smoke-project" enabled>
            <ConversationMediaResults items={data.items} />
          </ConversationMediaProvider>
        )}
      </div>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Smoke />);
