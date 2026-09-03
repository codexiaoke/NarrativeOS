export const NARRATIVE_SKILL_TOOL_GROUPS = {
  'character-refinement': [
    'project.get_overview',
    'narrative.list_characters',
    'characters.save_design',
    'characters.revise_design',
  ],
  'continuity-audit': [
    'project.get_overview',
    'narrative.get_story_knowledge',
    'narrative.search',
    'narrative.get_entity',
    'narrative.list_characters',
    'narrative.list_storyline',
    'plot.get_plan',
    'script.get_episode',
    'script.get_scene',
  ],
  'episode-storyline': [
    'storyline.get_context',
    'storyline.save_design',
    'storyline.revise_design',
  ],
  'original-series-development': [
    'project.get_overview',
    'story.save_design',
    'story.revise_design',
  ],
  'screenplay-writing': [
    'screenplay.get_context',
    'screenplay.save_episode',
    'screenplay.revise_episode',
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type NarrativeSkillName = keyof typeof NARRATIVE_SKILL_TOOL_GROUPS;

export const NARRATIVE_SKILL_NAMES = [
  'character-refinement',
  'continuity-audit',
  'episode-storyline',
  'original-series-development',
  'screenplay-writing',
] as const satisfies readonly NarrativeSkillName[];

export function narrativeSkillToolNames(skillName: NarrativeSkillName): ReadonlySet<string> {
  return new Set(NARRATIVE_SKILL_TOOL_GROUPS[skillName]);
}

export function isNarrativeSkillName(value: string): value is NarrativeSkillName {
  return Object.hasOwn(NARRATIVE_SKILL_TOOL_GROUPS, value);
}
