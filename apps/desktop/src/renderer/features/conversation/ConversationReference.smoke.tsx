// Isolated browser acceptance using a local, sanitized real-evaluation receipt.
import { createRoot } from 'react-dom/client';
import '@narrativeos/ui/dsh.css';
import type { MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import { ConversationMediaProvider, ConversationMediaResults } from './ConversationMedia';
import type { ConversationMediaItem } from './conversation-media';

const response = await fetch('/.vite/reference-smoke.json');
if (!response.ok) throw new Error('Prepare the isolated reference-smoke receipt first.');
const fixture = (await response.json()) as {
  workspace: MediaGenerationWorkspace;
  items: ConversationMediaItem[];
  previews: Record<string, { base64: string; sha256: string; mediaType: string }>;
};
const bridge = {
  mediaGeneration: { getWorkspace: async () => fixture.workspace },
  artifacts: {
    readImagePreview: async (projectId: string, artifactId: string) => {
      if (projectId !== fixture.workspace.projectId) throw new Error('Project mismatch');
      const preview = fixture.previews[artifactId];
      if (!preview) throw new Error('Preview missing');
      return {
        bytes: Uint8Array.from(atob(preview.base64), (character) => character.charCodeAt(0)),
        mediaType: preview.mediaType,
        sha256: preview.sha256,
      };
    },
  },
} as unknown as ProjectSpaceBridge;
createRoot(document.getElementById('root')!).render(
  <main style={{ maxWidth: 960, margin: '32px auto', padding: 16 }}>
    <h1>人物图生图 · 参考与候选</h1>
    <p>隔离项目的真实生成记录。采用状态用于验收保存链路，画面质量另行判断。</p>
    <ConversationMediaProvider bridge={bridge} projectId={fixture.workspace.projectId} enabled>
      <ConversationMediaResults items={fixture.items} />
    </ConversationMediaProvider>
  </main>,
);
