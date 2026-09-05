import { expect, test } from 'vitest';

import { MAIN_AGENT_SYSTEM_PROMPT, NARRATIVE_SKILL_TOOL_GROUPS } from '../src/index.ts';
import { narrativeCallableToolName } from '../src/tool-names.ts';

test('matches actual DSH names observed in the installed runtime', () => {
  expect(narrativeCallableToolName('skill.activate')).toBe(
    'mcp__narrativeos__skill_activate_3e6ebccb6b0f',
  );
  expect(narrativeCallableToolName('characters.add_character')).toBe(
    'mcp__narrativeos__characters_add_character_72a85f741faf',
  );
  expect(narrativeCallableToolName('series.read_context')).toBe(
    'mcp__narrativeos__series_read_context_231bbc77500c',
  );
  const names = [...new Set(Object.values(NARRATIVE_SKILL_TOOL_GROUPS).flat())].map(
    narrativeCallableToolName,
  );
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[A-Za-z0-9_-]{1,64}$/u);
});

test('the main prompt no longer instructs the model to assemble legacy character objects', () => {
  expect(MAIN_AGENT_SYSTEM_PROMPT).not.toMatch(/addedCharacters|addedRelationships/u);
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain(narrativeCallableToolName('tool.describe'));
  expect(MAIN_AGENT_SYSTEM_PROMPT).toContain('characters.add_character');
});
