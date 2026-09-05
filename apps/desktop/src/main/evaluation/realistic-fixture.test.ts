import { expect, it } from 'vitest';
import {
  mainAgentCharacterDesignContentSchema,
  mainAgentStorylineDesignContentSchema,
  storyDocumentContentSchema,
} from '@narrativeos/contracts';
import {
  realisticStoryContent,
  realisticCharacterContent,
  realisticStorylineContent,
} from './realistic-fixture';
import { storylineDesignQualityError } from '../../../../kernel/src/modules/narrative/main-agent-storyline/storyline-design-quality';

it('supplies complete realistic canon with consistent event and character references', () => {
  const story = storyDocumentContentSchema.parse(realisticStoryContent());
  const cast = mainAgentCharacterDesignContentSchema.parse(realisticCharacterContent());
  const storyline = mainAgentStorylineDesignContentSchema.parse(realisticStorylineContent());
  expect(storylineDesignQualityError(storyline, cast, 1)).toBeNull();
  const characters = new Set(cast.characters.map((item) => item.characterKey));
  const seenEvents = new Set<string>();
  for (const event of storyline.events) {
    for (const participant of event.participants)
      expect(characters.has(participant.characterKey)).toBe(true);
    for (const predecessor of event.predecessorEventKeys)
      expect(seenEvents.has(predecessor)).toBe(true);
    expect(
      story.completeStory.episodes.some((item) => item.episodeNumber === event.episodeNumber),
    ).toBe(true);
    seenEvents.add(event.eventKey);
  }
});
