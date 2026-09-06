import {
  AlignmentType,
  Document,
  Footer,
  HeadingLevel,
  PageNumber,
  Packer,
  Paragraph,
  TextRun,
  type IRunOptions,
} from 'docx';
import type { ScreenplayVersion } from '@narrativeos/contracts';

export type ScreenplayExportMaterial = {
  title: string;
  versions: ScreenplayVersion[];
  names: ReadonlyMap<string, string>;
};
type Block = {
  kind:
    | 'title'
    | 'episode'
    | 'scene'
    | 'meta'
    | 'speaker'
    | 'dialogue'
    | 'direction'
    | 'action'
    | 'performance';
  text: string;
  pageBreak?: boolean;
};

export function screenplayExportBlocks(material: ScreenplayExportMaterial): Block[] {
  const blocks: Block[] = [
    { kind: 'title', text: material.title },
    { kind: 'meta', text: '正式剧本' },
  ];
  const name = (key: string) => material.names.get(key) ?? key;
  material.versions
    .toSorted((a, b) => a.content.episodeNumber - b.content.episodeNumber)
    .forEach((version, index) => {
      const episode = version.content;
      blocks.push(
        {
          kind: 'episode',
          text: `第 ${episode.episodeNumber} 集 · ${episode.title}`,
          pageBreak: index > 0,
        },
        {
          kind: 'meta',
          text: `版本 v${version.versionNumber} · 目标时长 ${episode.targetDurationSeconds} 秒`,
        },
      );
      episode.scenes.forEach((scene, sceneIndex) => {
        blocks.push(
          { kind: 'scene', text: `第 ${sceneIndex + 1} 场 · ${scene.heading}` },
          {
            kind: 'meta',
            text: `${{ interior: '内景', exterior: '外景', mixed: '内外景' }[scene.interiorExterior]} · ${scene.location} · ${scene.timeOfDay}`,
          },
        );
        if (scene.entryText) blocks.push({ kind: 'action', text: `入场：${scene.entryText}` });
        scene.elements.forEach((element) => {
          if (element.kind === 'action') blocks.push({ kind: 'action', text: element.text });
          else if (element.kind === 'performance')
            blocks.push({
              kind: 'performance',
              text: `（${element.characterKeys.map(name).join('、')}${element.characterKeys.length ? '：' : ''}${element.note}）`,
            });
          else {
            blocks.push({
              kind: 'speaker',
              text: `${name(element.characterKey)}${element.presentation === 'voice_over' ? '（旁白）' : element.presentation === 'off_screen' ? '（画外音）' : ''}`,
            });
            blocks.push({
              kind: 'direction',
              text: `（${element.emotionalIntent}；${element.deliveryIntent}）`,
            });
            blocks.push({ kind: 'dialogue', text: element.text });
          }
        });
        if (scene.exitText) blocks.push({ kind: 'action', text: `离场：${scene.exitText}` });
        if (scene.productionNotes)
          blocks.push({
            kind: 'performance',
            text: `连续性与表演限制：${scene.productionNotes}`,
          });
      });
    });
  return blocks;
}

const screenplayFont = { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'SimSun' };

function textRuns(
  text: string,
  options: Pick<IRunOptions, 'bold' | 'italics' | 'color' | 'size'> = {},
) {
  return text
    .split('\n')
    .flatMap((line, index) => [
      new TextRun({ font: screenplayFont, ...options, text: line, ...(index ? { break: 1 } : {}) }),
    ]);
}

export async function buildScreenplayDocx(material: ScreenplayExportMaterial) {
  const document = new Document({
    creator: 'NarrativeOS',
    title: material.title,
    description: '正式剧本',
    styles: {
      default: {
        document: {
          run: { font: screenplayFont, size: 24, color: '17202B' },
          paragraph: { spacing: { line: 360, after: 160 } },
        },
        title: {
          run: { font: screenplayFont, size: 48, color: '17202B', bold: true },
          paragraph: { spacing: { before: 0, after: 160 } },
        },
        heading1: {
          run: { font: screenplayFont, size: 36, color: '17202B', bold: true },
          paragraph: { spacing: { before: 320, after: 160 } },
        },
        heading2: {
          run: { font: screenplayFont, size: 28, color: '17202B', bold: true },
          paragraph: { spacing: { before: 280, after: 120 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, bottom: 1134, left: 1417, right: 1417 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    font: screenplayFont,
                    size: 18,
                    color: '697482',
                    children: ['第 ', PageNumber.CURRENT, ' 页'],
                  }),
                ],
              }),
            ],
          }),
        },
        children: screenplayExportBlocks(material).map(
          (block) =>
            new Paragraph({
              widowControl: true,
              children: textRuns(block.text, {
                bold: ['title', 'episode', 'scene', 'speaker'].includes(block.kind),
                italics: block.kind === 'performance' || block.kind === 'direction',
                ...(block.kind === 'meta'
                  ? { color: '697482', size: 20 }
                  : block.kind === 'direction' || block.kind === 'performance'
                    ? { color: '4D5663', size: 22 }
                    : {}),
              }),
              ...(block.kind === 'title'
                ? { heading: HeadingLevel.TITLE }
                : block.kind === 'episode'
                  ? { heading: HeadingLevel.HEADING_1 }
                  : block.kind === 'scene'
                    ? { heading: HeadingLevel.HEADING_2 }
                    : {}),
              ...(block.pageBreak ? { pageBreakBefore: true } : {}),
              ...(['title', 'episode', 'scene', 'speaker', 'direction', 'meta'].includes(block.kind)
                ? { keepNext: true }
                : {}),
              ...(block.kind === 'speaker'
                ? { spacing: { before: 200, after: 0 } }
                : block.kind === 'direction'
                  ? { spacing: { before: 0, after: 60 } }
                  : {}),
              ...(block.kind === 'dialogue' ||
              block.kind === 'speaker' ||
              block.kind === 'direction'
                ? { indent: { left: 567, right: 567 } }
                : {}),
            }),
        ),
      },
    ],
  });
  return Packer.toBuffer(document);
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
export function buildScreenplayPrintHtml(material: ScreenplayExportMaterial) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(material.title)}</title><style>
    @page {size: A4; margin:20mm 25mm;} body{margin:0;color:#17202b;font:12pt/1.8 'Songti SC','SimSun','Noto Serif CJK SC',serif} p{margin:0 0 10pt;white-space:pre-wrap;overflow-wrap:anywhere;orphans:2;widows:2} .title{font-size:25pt;font-weight:bold;margin-bottom:8pt}.episode{font-size:18pt;font-weight:bold;margin-top:22pt;break-after:avoid}.scene{font-size:14pt;font-weight:bold;margin-top:20pt;break-after:avoid}.meta{font-size:10pt;color:#697482;margin-bottom:16pt;break-after:avoid}.speaker{font-weight:bold;margin:14pt 10mm 2pt;break-after:avoid}.dialogue,.direction{margin-left:10mm;margin-right:10mm}.performance,.direction{font-style:italic;color:#4d5663}.direction{break-after:avoid}.new-page{break-before:page}
  </style></head><body>${screenplayExportBlocks(material)
    .map(
      (block) =>
        `<p class="${block.kind}${block.pageBreak ? ' new-page' : ''}">${escapeHtml(block.text)}</p>`,
    )
    .join('')}</body></html>`;
}
