const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/iu;
const INTERNAL_CREATOR_LINE_PATTERN =
  /(?:\b[A-Za-z][A-Za-z0-9]*(?:Id|Ids)\b|\b(?:BeatContract|ChangeSet|JSON|SceneContract|SceneTreatment|UUID|coverage\.status|decisionProposals|nextScope|openQuestions|plan_episode_scene|sceneCount|submit_story_plot_stage_proposal|targetEpisode|workflow[._]cancel_autonomous_creation|workflow[._]cancel_story_creation|workflow[._]get_autonomous_creation_status|workflow[._]get_story_creation_status|workflow_get_status|workflow_plan_episode_scene|workflow[._]resume_autonomous_creation|workflow[._]start_autonomous_creation|workflow[._]start_story_creation|workflow_start_current_stage)\b|mcp__narrativeos__|function\s*调用|工具(?:名称|参数|协议|接口|调用))/iu;

/** Removes Kernel and tool-protocol details from text shown to ordinary creators. */
export function presentCreatorText(input: string): string {
  const lines = input.replaceAll('\r\n', '\n').split('\n');
  const visible = lines.filter(
    (line) => !UUID_PATTERN.test(line) && !INTERNAL_CREATOR_LINE_PATTERN.test(line),
  );
  return visible
    .join('\n')
    .replace(/\n[\t ]+\n/gu, '\n\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}
