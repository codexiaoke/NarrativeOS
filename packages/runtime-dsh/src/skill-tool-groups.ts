export const NARRATIVE_SKILL_TOOL_GROUPS = {
  'character-visual-development': [
    'character_visual.get_context',
    'character_visual.restore_version',
    'character_visual.save_design',
    'character_visual.revise_prompt',
  ],
  'character-refinement': [
    'series.read_context',
    'characters.add_character',
    'characters.update_character',
    'characters.update_episode_state',
    'characters.add_relationship',
    'characters.update_relationship',
    'characters.set_relationship_change',
    'characters.update_summary',
    'characters.remove_character',
    'characters.remove_relationship',
    'continuity.check',
  ],
  'continuity-audit': ['series.read_context', 'continuity.check'],
  'episode-storyline': [
    'storyline.get_context',
    'storyline.save_design',
    'storyline.revise_design',
  ],
  'media-generation': [
    'media_generation.get_workspace',
    'media_generation.create_job',
    'media_generation.cancel_job',
    'media_generation.retry_job',
    'media_generation.adopt_candidate',
  ],
  'original-series-development': [
    'series.read_context',
    'story.write',
    'story.patch',
    'world.save',
    'characters.write',
    'continuity.check',
  ],
  'screenplay-writing': [
    'screenplay.get_context',
    'screenplay.save_episode',
    'screenplay.revise_episode',
    'screenplay.check_quality',
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export const NARRATIVE_WRITE_TOOL_NAMES = [
  'project.create',
  'project.update_settings',
  'character_visual.restore_version',
  'character_visual.save_design',
  'character_visual.revise_prompt',
  'characters.add_character',
  'characters.update_character',
  'characters.update_episode_state',
  'characters.add_relationship',
  'characters.update_relationship',
  'characters.set_relationship_change',
  'characters.update_summary',
  'characters.remove_character',
  'characters.remove_relationship',
  'characters.save_design',
  'characters.revise_design',
  'characters.write',
  'media_generation.adopt_candidate',
  'media_generation.cancel_job',
  'media_generation.create_job',
  'media_generation.retry_job',
  'screenplay.revise_episode',
  'screenplay.save_episode',
  'story.patch',
  'story.write',
  'storyline.revise_design',
  'storyline.save_design',
  'world.save',
] as const;

export type NarrativeSkillName = keyof typeof NARRATIVE_SKILL_TOOL_GROUPS;

export const NARRATIVE_SKILL_NAMES = [
  'character-visual-development',
  'character-refinement',
  'continuity-audit',
  'episode-storyline',
  'media-generation',
  'original-series-development',
  'screenplay-writing',
] as const satisfies readonly NarrativeSkillName[];

export function narrativeSkillToolNames(skillName: NarrativeSkillName): ReadonlySet<string> {
  return new Set(NARRATIVE_SKILL_TOOL_GROUPS[skillName]);
}

export function isNarrativeSkillName(value: string): value is NarrativeSkillName {
  return Object.hasOwn(NARRATIVE_SKILL_TOOL_GROUPS, value);
}
