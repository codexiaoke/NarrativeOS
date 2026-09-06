import { randomUUID } from 'node:crypto';
import { writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog } from 'electron';
import {
  createCreativeDocumentGetSeriesContextRequest,
  createScreenplayReadVersionRequest,
  creativeDocumentGetSeriesContextResponseSchema,
  screenplayReadVersionResponseSchema,
  type ScreenplayExportInput,
  type ScreenplayExportResult,
  type ScreenplayVersion,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { buildScreenplayDocx, buildScreenplayPrintHtml } from './screenplay-export-format';

export async function exportSavedScreenplay(
  kernel: KernelClient,
  input: ScreenplayExportInput,
  owner: BrowserWindow | null,
  signal?: AbortSignal,
): Promise<ScreenplayExportResult> {
  const assertActive = () => {
    signal?.throwIfAborted();
    if (owner?.isDestroyed()) throw new Error('导出窗口已关闭。');
  };
  assertActive();
  const context = creativeDocumentGetSeriesContextResponseSchema.parse(
    await kernel.request(
      createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId: input.projectId }),
    ),
  );
  assertActive();
  if (!context.ok) throw new Error(context.error.message);
  const versions: ScreenplayVersion[] = [];
  let characters = 0;
  // Read the exact immutable versions the user selected, even if an Agent saves meanwhile.
  for (const episode of input.episodes) {
    const response = screenplayReadVersionResponseSchema.parse(
      await kernel.request(
        createScreenplayReadVersionRequest(randomUUID(), {
          projectId: input.projectId,
          ...episode,
        }),
      ),
    );
    assertActive();
    if (!response.ok) throw new Error(response.error.message);
    characters += JSON.stringify(response.result.content).length;
    if (characters > 20_000_000) throw new Error('剧本过长，请按分集导出。');
    versions.push(response.result);
  }
  const material = {
    // Resolve canonical display names once at export start, as the screenplay UI does.
    // The screenplay paragraphs themselves always come from the selected versions.
    title: context.result.project.name,
    versions,
    names: new Map(
      context.result.characters?.current.content.characters.map((item) => [
        item.characterKey,
        item.name,
      ]),
    ),
  };
  let bytes: Buffer;
  if (input.format === 'docx') bytes = await buildScreenplayDocx(material);
  else {
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
      },
    });
    const closePrintWindow = () => {
      if (!printWindow.isDestroyed()) printWindow.destroy();
    };
    signal?.addEventListener('abort', closePrintWindow, { once: true });
    try {
      assertActive();
      await printWindow.loadURL(
        `data:text/html;charset=UTF-8,${encodeURIComponent(buildScreenplayPrintHtml(material))}`,
      );
      bytes = await printWindow.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate:
          '<div style="font-size:9px;text-align:center;width:100%;color:#697482"><span class="pageNumber"></span></div>',
      });
    } finally {
      signal?.removeEventListener('abort', closePrintWindow);
      closePrintWindow();
    }
  }
  assertActive();
  const title =
    [...material.title]
      .filter((char) => char.charCodeAt(0) >= 32)
      .join('')
      .replace(/[<>:"/\\|?*]/gu, '_')
      .slice(0, 80) || '剧本';
  const options = {
    title: '导出正式剧本',
    defaultPath: path.join(
      app.getPath('documents'),
      `${title}${input.episodes.length === 1 ? `-第${input.episodes[0]!.episodeNumber}集` : '-全剧'}.${input.format}`,
    ),
    filters: [
      { name: input.format === 'docx' ? 'Word 文档' : 'PDF 文档', extensions: [input.format] },
    ],
    properties: ['createDirectory', 'showOverwriteConfirmation'] as (
      'createDirectory' | 'showOverwriteConfirmation'
    )[],
  };
  const selected = owner
    ? await dialog.showSaveDialog(owner, options)
    : await dialog.showSaveDialog(options);
  assertActive();
  if (selected.canceled || !selected.filePath) return { status: 'cancelled' };
  if (path.extname(selected.filePath).toLowerCase() !== `.${input.format}`)
    throw new Error(`文件扩展名需要是 .${input.format}，请重新导出。`);
  const temporary = path.join(
    path.dirname(selected.filePath),
    `.narrativeos-export-${randomUUID()}.tmp`,
  );
  try {
    await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' });
    assertActive();
    await rename(temporary, selected.filePath);
  } finally {
    await rm(temporary, { force: true });
  }
  return {
    status: 'saved',
    filePath: selected.filePath,
    format: input.format,
    episodeCount: versions.length,
  };
}
