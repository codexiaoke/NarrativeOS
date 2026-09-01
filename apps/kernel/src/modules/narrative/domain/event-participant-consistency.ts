interface NamedCharacter {
  readonly aliases: readonly string[];
  readonly displayName: string;
  readonly storyEntityId: string;
}

interface NarrativeEventWithParticipants {
  readonly action: string | null;
  readonly objective: string | null;
  readonly outcome: string | null;
  readonly participants: readonly { readonly storyEntityId: string }[];
  readonly title: string;
  readonly trigger: string | null;
  readonly turn: string | null;
}

/** Characters explicitly named in event prose must also be formal event participants. */
export function missingMentionedCharacterParticipants(
  event: NarrativeEventWithParticipants,
  characters: readonly NamedCharacter[],
): readonly NamedCharacter[] {
  const narrativeText = [
    event.title,
    event.objective,
    event.trigger,
    event.action,
    event.turn,
    event.outcome,
  ]
    .filter((value): value is string => value !== null)
    .join('\n')
    .normalize('NFKC');
  const participantIds = new Set(
    event.participants.map((participant) => participant.storyEntityId),
  );

  return characters.filter((character) => {
    if (participantIds.has(character.storyEntityId)) return false;
    return [character.displayName, ...character.aliases]
      .map((name) => name.trim().normalize('NFKC'))
      .filter((name) => name.length >= 2)
      .some((name) => narrativeText.includes(name));
  });
}
