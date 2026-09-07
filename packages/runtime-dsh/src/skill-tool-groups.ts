function draftTools(
  domain: string,
  sections: readonly string[],
  singletons: readonly string[] = [],
) {
  return [
    `${domain}.begin_draft`,
    `${domain}.read_draft`,
    `${domain}.discard_draft`,
    ...singletons.map((name) => `${domain}.${name}`),
    ...sections.flatMap((name) => [`${domain}.set_${name}`, `${domain}.remove_${name}`]),
    `${domain}.commit_draft`,
  ];
}
export const NARRATIVE_DRAFT_TOOL_GROUPS = {
  story: draftTools('story', ['episode', 'season', 'cause', 'payoff'], ['set_fields']),
  cast: draftTools('cast', ['character', 'state', 'relationship', 'change'], ['set_fields']),
  storyline: draftTools(
    'storyline',
    ['event', 'participant', 'state_change', 'knowledge', 'withheld'],
    ['set_fields'],
  ),
  screenplay: draftTools(
    'screenplay',
    ['scene'],
    [
      'write_scene',
      'set_action',
      'set_dialogue',
      'set_performance',
      'remove_element',
      'move_scene',
      'move_element',
    ],
  ),
};
export const NARRATIVE_DRAFT_MUTATION_TOOL_NAMES = Object.values(NARRATIVE_DRAFT_TOOL_GROUPS)
  .flat()
  .filter((name) => !name.endsWith('.read_draft'));

export const NARRATIVE_SKILL_TOOL_GROUPS = {
  'character-visual-development': [
    'character_visual.get_context',
    'character_visual.review_sources',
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
  'episode-storyline': ['storyline.get_context', ...NARRATIVE_DRAFT_TOOL_GROUPS.storyline],
  'media-generation': [
    'media_generation.get_workspace',
    'media_generation.create_job',
    'media_generation.cancel_job',
    'media_generation.retry_job',
    'media_generation.adopt_candidate',
  ],
  'original-series-development': [
    'series.read_context',
    ...NARRATIVE_DRAFT_TOOL_GROUPS.story,
    'world.save',
    ...NARRATIVE_DRAFT_TOOL_GROUPS.cast,
    'continuity.check',
  ],
  'screenplay-writing': [
    'screenplay.get_context',
    ...NARRATIVE_DRAFT_TOOL_GROUPS.screenplay,
    'screenplay.check_quality',
  ],
  'scene-production': [
    'production_design.get_context',
    'production_design.save_location',
    'production_design.save_prop',
    'production_design.save_scene_state',
    'production_design.restore_version',
    'production.prepare_directing_prerequisites',
    'directing.get_scene',
    'directing.start_scene_design',
    'directing.review_scene_candidate',
    'storyboard.get_status',
    'storyboard.get_scene',
    'storyboard.get_scene_task',
    'storyboard.cancel_scene_task',
    'storyboard.get_shot_candidate',
    'storyboard.start_scene_shots',
    'storyboard.review_scene_shot_candidate',
    'storyboard.get_panel_candidate',
    'storyboard.start_scene_board',
    'storyboard.review_scene_board_candidate',
    'storyboard.autonomously_remake_scene',
    'storyboard.check_scene_continuity',
    'generation.get_scene_readiness',
    'generation.read_scene_specifications',
    'generation.prepare_scene',
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export const NARRATIVE_WRITE_TOOL_NAMES = [
  'production_design.save_location',
  'production_design.save_prop',
  'production_design.save_scene_state',
  'production_design.restore_version',
  'story.commit_draft',
  'cast.commit_draft',
  'storyline.commit_draft',
  'screenplay.commit_draft',
  'project.create',
  'project.update_settings',
  'character_visual.review_sources',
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
  'production.prepare_directing_prerequisites',
  'directing.start_scene_design',
  'directing.review_scene_candidate',
  'storyboard.start_scene_shots',
  'storyboard.review_scene_shot_candidate',
  'storyboard.start_scene_board',
  'storyboard.review_scene_board_candidate',
  'storyboard.autonomously_remake_scene',
  'storyboard.cancel_scene_task',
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
  'scene-production',
] as const satisfies readonly NarrativeSkillName[];

export function narrativeSkillToolNames(skillName: NarrativeSkillName): ReadonlySet<string> {
  return new Set(NARRATIVE_SKILL_TOOL_GROUPS[skillName]);
}

export function isNarrativeSkillName(value: string): value is NarrativeSkillName {
  return Object.hasOwn(NARRATIVE_SKILL_TOOL_GROUPS, value);
}
