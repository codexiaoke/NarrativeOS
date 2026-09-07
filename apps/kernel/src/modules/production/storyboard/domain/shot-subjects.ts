/** Formal staged subjects include participants and entities placed at spatial anchors. */
export function collectSceneShotSubjectEntityIds(staging: {
  readonly participants: readonly { readonly storyEntityId: string }[];
  readonly spatialAnchors: readonly { readonly storyEntityId: string | null }[];
}): readonly string[] {
  return [
    ...new Set([
      ...staging.participants.map((participant) => participant.storyEntityId),
      ...staging.spatialAnchors.flatMap((anchor) =>
        anchor.storyEntityId === null ? [] : [anchor.storyEntityId],
      ),
    ]),
  ];
}
