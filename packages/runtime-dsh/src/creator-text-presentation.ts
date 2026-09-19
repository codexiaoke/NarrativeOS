const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/iu;
const INTERNAL_CREATOR_LINE_PATTERN =
  /(?:\b[A-Za-z][A-Za-z0-9]*(?:Id|Ids)\b|\b[a-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)+\b|\b(?:BeatContract|ChangeSet|JSON|SceneContract|SceneTreatment|UUID|characterKey|content|coverage\.status|decisionProposals|dramaticQuestion|emotionalPromise|episodeStates|expected[A-Za-z]+VersionId|nextRequiredAction|nextRequiredTool|nextScope|openQuestions|plan_episode_scene|sceneCount|storyTruth|submit_story_plot_stage_proposal|targetEpisode|thematicArgument|themeDirection|transformation|workflow[._]cancel_autonomous_creation|workflow[._]cancel_story_creation|workflow[._]get_autonomous_creation_status|workflow[._]get_story_creation_status|workflow_get_status|workflow_plan_episode_scene|workflow[._]resume_autonomous_creation|workflow[._]start_autonomous_creation|workflow[._]start_story_creation|workflow_start_current_stage)\b|mcp__narrativeos__|function\s*调用|工具(?:名称|参数|协议|接口|调用|定义|列表)|参数格式|字段(?:名|结构)?|哈希后缀|MCP\s*前缀|让我正确构建|系统不认识|上下文读取完毕|当前作品立场[^。！？!?]*用户要改为|\b(?:function list|hash suffix|schema|tool definition|tool name)\b)/iu;
const INTERNAL_ENGLISH_REASONING_PREFIX =
  /^(?:A\s+preset\b|Actually\b|Both\s+ComfyUI\b|Character\s+(?:images|reference\s+candidates?|visual\s+tools)\b|Confirmed\b|Dispatch\b|Got\s+[A-Za-z][A-Za-z0-9]*\s*=|Hmm\b|I\s+(?:can|cannot|can't|could|have|need|should|think|will|would)\b|Let\s+me\b|Looking\s+at\b|No\s+(?:presets|published|validated)\b|Now\s+(?:I|let\s+me)\b|Only\b|Read\s+project\b|Real\s+(?:blocker|external\s+blocker)\b|Report\b|Retry\s+(?:once|validation)\b|Save\s+preset\b|So\s+before\b|The\s+(?:(?:two\s+)?(?:context|current|internal|latest|previous|tool)|host\s+check|real\s+blockers|workflow)\b|This\s+is\s+a\s+real\s+blocker\b|Try\s+the\s+other\s+connection\b|User\s+pivoted\b|Workflows?\b|Workspace\s+state\b)/iu;
const INTERNAL_ENGLISH_REASONING_SUFFIX =
  /\s+(?:Dispatch\b|Read\s+project\b|Real\s+external\s+blocker\b|Retry\s+validation\b|The\s+host\s+check\b|User\s+pivoted\b)/u;
const INTERNAL_ENGLISH_WHOLE_LINE =
  /^(?:Character\s+visual\s+tools\b|Confirmed\b|Now\s+let\s+me\b|Only\b|The\s+context\s+tool\b)/iu;

function stripInternalEnglishPrefix(line: string): string | undefined {
  const internalSuffix = line.search(INTERNAL_ENGLISH_REASONING_SUFFIX);
  const withoutInternalSuffix = internalSuffix < 0 ? line : line.slice(0, internalSuffix);
  const trimmed = withoutInternalSuffix.trimStart();
  if (INTERNAL_ENGLISH_WHOLE_LINE.test(trimmed)) return undefined;
  if (!INTERNAL_ENGLISH_REASONING_PREFIX.test(trimmed)) return withoutInternalSuffix;
  const creatorTextStart = trimmed.search(/[\p{Script=Han}]/u);
  return creatorTextStart < 0 ? undefined : trimmed.slice(creatorTextStart);
}

function presentCreatorLine(line: string): string | undefined {
  const withoutInternalPrefix = stripInternalEnglishPrefix(line);
  if (withoutInternalPrefix === undefined) return undefined;
  if (withoutInternalPrefix === '') return '';
  const withoutInternalAside = withoutInternalPrefix.replace(
    /[（(](?:如)?[^（）()]{0,120}(?:\b[a-z][A-Za-z0-9]*(?:\.[A-Za-z][A-Za-z0-9]*)+\b|\b(?:schema|field)\b|字段)[^（）()]{0,40}[）)]/giu,
    '',
  );
  if (
    withoutInternalAside.includes('|') &&
    INTERNAL_CREATOR_LINE_PATTERN.test(withoutInternalAside)
  )
    return undefined;
  const sentences = withoutInternalAside.match(/[^。！？!?]+[。！？!?]?/gu) ?? [
    withoutInternalAside,
  ];
  const visible = sentences
    .filter(
      (sentence) => !UUID_PATTERN.test(sentence) && !INTERNAL_CREATOR_LINE_PATTERN.test(sentence),
    )
    .join('')
    .trimEnd();
  return visible === '' ? undefined : visible;
}

function internalTableLineIndexes(lines: readonly string[]): ReadonlySet<number> {
  const indexes = new Set<number>();
  for (const [index, line] of lines.entries()) {
    if (!line.includes('|') || !INTERNAL_CREATOR_LINE_PATTERN.test(line)) continue;
    let start = index;
    let end = index;
    while (start > 0 && lines[start - 1]?.includes('|')) start -= 1;
    while (end + 1 < lines.length && lines[end + 1]?.includes('|')) end += 1;
    for (let tableIndex = start; tableIndex <= end; tableIndex += 1) indexes.add(tableIndex);
  }
  return indexes;
}

/** Removes Kernel and tool-protocol details from text shown to ordinary creators. */
export function presentCreatorText(input: string): string {
  // Hosts, paths and query parameters may look like internal dotted fields or
  // IDs. Protect URL spans through every prose filter, including sentence and
  // table filtering; exempting only link parentheses still drops the sentence.
  const urls: string[] = [];
  let marker = '\uE000';
  while (input.includes(marker)) marker += '\uE000';
  const masked = stripLeadingThinking(input, true).replace(
    /https?:\/\/[^\s<>"()，。！？）]+(?:\([^\s<>"()]*\)[^\s<>"()，。！？）]*)*/giu,
    (url) => `${marker}${urls.push(url) - 1}\uE001`,
  );
  const lines = masked.replaceAll('\r\n', '\n').split('\n');
  const hiddenTableLines = internalTableLineIndexes(lines);
  const visible = lines
    .map((line, index) => (hiddenTableLines.has(index) ? undefined : presentCreatorLine(line)))
    .filter((line): line is string => line !== undefined);
  const presented = visible
    .join('\n')
    .replace(/\n[\t ]+\n/gu, '\n\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  return presented.replace(
    new RegExp(`${marker}(\\d+)\uE001`, 'gu'),
    (_, index: string) => urls[Number(index)]!,
  );
}
import { stripLeadingThinking } from '../../../resources/dsh/plugins/assistant-text.mjs';
