import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PROTOCOL_VERSION,
  episodeScreenplayDocumentContentSchema,
  type ScreenplayVersion,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

const { showSaveDialog, printToPDF, loadURL, destroy } = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  printToPDF: vi.fn().mockResolvedValue(Buffer.from('%PDF-1.7\nfixture')),
  loadURL: vi.fn().mockResolvedValue(undefined),
  destroy: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
  dialog: { showSaveDialog },
  BrowserWindow: class {
    webContents = { printToPDF };
    loadURL = loadURL;
    closed = false;
    isDestroyed = () => this.closed;
    destroy = () => {
      this.closed = true;
      destroy();
    };
  },
}));
import { exportSavedScreenplay } from './screenplay-export';
import { buildScreenplayPrintHtml, screenplayExportBlocks } from './screenplay-export-format';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  vi.clearAllMocks();
});
const projectId = crypto.randomUUID();
const version: ScreenplayVersion = {
  versionId: crypto.randomUUID(),
  documentId: crypto.randomUUID(),
  parentVersionId: null,
  versionNumber: 3,
  authorType: 'user',
  changeSet: {},
  changeSummary: '已确认稿',
  createdAt: '2026-09-06T08:00:00.000Z',
  dependencies: [],
  modelId: null,
  providerId: null,
  skillName: null,
  skillVersion: null,
  content: episodeScreenplayDocumentContentSchema.parse({
    title: '最后一班船',
    episodeNumber: 2,
    seasonNumber: 1,
    targetDurationSeconds: 600,
    episodeObjective: '告别',
    audiencePromise: '最后一班船',
    entryState: '等待',
    exitState: '放手',
    nextQuestion: '继续生活',
    scenes: [
      {
        sceneKey: 'dock',
        heading: '外景 渡口 黄昏',
        interiorExterior: 'exterior',
        location: '渡口',
        timeOfDay: '黄昏',
        summary: '父女告别',
        objective: '挽留',
        obstacle: '不舍',
        turn: '递票',
        outcome: '放手',
        entryText: '两人在候船厅相对而坐。',
        exitText: '她走向栈桥，父亲留在原处。',
        productionNotes: '船票始终由女儿拿着。',
        storylineEventKeys: ['farewell'],
        elements: [
          { kind: 'action', text: '她把船票攥在手里。\n汽笛从雾里传来。' },
          {
            kind: 'dialogue',
            characterKey: 'father',
            text: '这风一阵一阵的。',
            emotionalIntent: '不舍',
            deliveryIntent: '试探挽留',
            presentation: 'off_screen',
          },
        ],
      },
    ],
  }),
};
function kernel() {
  const request = vi.fn(async (input: { operation: string; requestId: string }) => ({
    ok: true,
    operation: input.operation,
    requestId: input.requestId,
    protocolVersion: PROTOCOL_VERSION,
    result:
      input.operation === 'screenplay.readVersion'
        ? version
        : {
            project: {
              projectId,
              name: '渡口',
              aspectRatio: '9:16',
              contentFormTermId: 'nos.delivery.form.dynamic_comic',
              language: 'zh-CN',
              quality: 'premium',
              structure: { kind: 'single', targetDurationSeconds: 600 },
            },
            story: null,
            characters: null,
            characterRelationships: null,
            storylines: [],
            screenplays: [],
            screenplayVersions: [],
            screenplayQuality: {
              coverage: { completedEpisodes: 0, targetEpisodes: 1 },
              episodeReports: [],
              findingCounts: { P0: 0, P1: 0, P2: 0 },
              findings: [],
              ledgers: [],
              status: 'empty',
            },
          },
  }));
  return { request, client: { request } as unknown as KernelClient };
}
async function directory() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-export-'));
  roots.push(root);
  return root;
}
const input = { projectId, episodes: [{ episodeNumber: 2, versionId: version.versionId }] };
describe('formal screenplay export', () => {
  it('exports the exact selected version as real DOCX and writes only the chosen destination', async () => {
    const root = await directory(),
      destination = path.join(root, '渡口.docx');
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: destination });
    const backend = kernel();
    expect(await exportSavedScreenplay(backend.client, { ...input, format: 'docx' }, null)).toEqual(
      { status: 'saved', filePath: destination, format: 'docx', episodeCount: 1 },
    );
    expect(backend.request).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'screenplay.readVersion',
        payload: { projectId, episodeNumber: 2, versionId: version.versionId },
      }),
    );
    expect((await readFile(destination)).subarray(0, 2).toString()).toBe('PK');
    expect(await readdir(root)).toEqual(['渡口.docx']);
  });
  it('does not write a file when the save dialog is cancelled', async () => {
    const root = await directory();
    showSaveDialog.mockResolvedValue({ canceled: true });
    expect(
      await exportSavedScreenplay(kernel().client, { ...input, format: 'docx' }, null),
    ).toEqual({ status: 'cancelled' });
    expect(await readdir(root)).toEqual([]);
  });
  it('stops before reading episodes when the requesting window aborts during context lookup', async () => {
    const controller = new AbortController();
    const backend = kernel();
    const request = backend.request.getMockImplementation()!;
    backend.request.mockImplementationOnce(async (payload) => {
      const response = await request(payload);
      controller.abort(new Error('窗口已关闭'));
      return response;
    });
    await expect(
      exportSavedScreenplay(backend.client, { ...input, format: 'docx' }, null, controller.signal),
    ).rejects.toThrow('窗口已关闭');
    expect(backend.request).toHaveBeenCalledOnce();
    expect(showSaveDialog).not.toHaveBeenCalled();
  });
  it('destroys native printing when aborted and does not open a save dialog', async () => {
    const controller = new AbortController();
    printToPDF.mockImplementationOnce(async () => {
      controller.abort(new Error('窗口已关闭'));
      return Buffer.from('%PDF-1.7\nfixture');
    });
    await expect(
      exportSavedScreenplay(kernel().client, { ...input, format: 'pdf' }, null, controller.signal),
    ).rejects.toThrow('窗口已关闭');
    expect(destroy).toHaveBeenCalledOnce();
    expect(showSaveDialog).not.toHaveBeenCalled();
  });
  it('preserves the existing file if the window closes while choosing its replacement', async () => {
    const root = await directory();
    const destination = path.join(root, '渡口.docx');
    await writeFile(destination, '原文件');
    const controller = new AbortController();
    showSaveDialog.mockImplementationOnce(async () => {
      controller.abort(new Error('窗口已关闭'));
      return { canceled: false, filePath: destination };
    });
    await expect(
      exportSavedScreenplay(kernel().client, { ...input, format: 'docx' }, null, controller.signal),
    ).rejects.toThrow('窗口已关闭');
    expect(await readFile(destination, 'utf8')).toBe('原文件');
    expect(await readdir(root)).toEqual(['渡口.docx']);
  });
  it('prints escaped screenplay text and closes the print window even when native printing fails', async () => {
    const material = {
      title: '<script>bad()</script>',
      versions: [
        { ...version, content: { ...version.content, title: '<img src=x onerror=bad()>' } },
      ],
      names: new Map([['father', '许国平']]),
    };
    const html = buildScreenplayPrintHtml(material);
    expect(html).not.toContain('<script>bad()');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;bad()');
    expect(html).toContain('许国平（画外音）');
    expect(html).toContain('入场：两人在候船厅相对而坐。');
    expect(html).toContain('离场：她走向栈桥，父亲留在原处。');
    expect(html).toContain('连续性与表演限制：船票始终由女儿拿着。');
    const blocks = screenplayExportBlocks(material);
    expect(blocks.some((block) => block.text === '这风一阵一阵的。')).toBe(true);
    printToPDF.mockRejectedValueOnce(new Error('打印失败'));
    await expect(
      exportSavedScreenplay(kernel().client, { ...input, format: 'pdf' }, null),
    ).rejects.toThrow('打印失败');
    expect(destroy).toHaveBeenCalledOnce();
    expect(showSaveDialog).not.toHaveBeenCalled();
  });
});
