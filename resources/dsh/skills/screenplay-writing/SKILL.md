---
name: screenplay-writing
description: Write or revise one complete formal episode screenplay from the current project's locked story, character design, and event-level storyline. Use for a readable and performable episode script with scene headings, visible action, dialogue, and performance beats; do not use for story or character redesign, directing, shots, or storyboards.
---

# Screenplay Writing

Complete the requested episode inside the current visible main-agent session. Never spawn another agent, start a background workflow, create a pending candidate, poll, or leave the screenplay only in chat.

1. Call `screenplay.get_context` exactly once with the ordinary episode number. It returns the locked story truth and ending, that episode's formal outline, current character states and relationships, the ordered formal storyline events, project duration, and any existing formal screenplay. Do not separately call project, character, storyline, plot, or legacy screenplay tools for this task. If a prerequisite is missing, state the concrete missing stage and stop.
2. Preserve all upstream decisions. Do not add a new secret, relationship, character, location, prop meaning, event outcome, or knowledge state merely to make the scene easier. A character may speak or act only from information and resources already available in this episode. When revising an existing script, preserve unaffected useful material while submitting one complete replacement episode.
3. Realize every returned storyline event exactly once and in order. Submit one scene for each event using its `storylineEventKey`; do not merge away an event, add filler scenes, or reorder the causal chain. The first action of each scene must make the event's trigger or immediate situation visible, and the scene exit must leave its outcome or turn observable.
4. Write a readable, performable vertical short-drama episode:
   - Respect the project's target duration. Prefer compressed actions, short natural lines, and playable pauses over explanatory speeches. Enter late and leave on the turn.
   - Every scene needs at least one visible `action`. Put all action, dialogue, and performance in actual chronological order inside `elements`; never hide plot action in summaries or production notes.
   - Dialogue uses only the formal `characterKey` of a participant in that storyline event. Preserve each character's speech style, tactics, emotional restraint, prohibited behavior, episode knowledge, and relationship position. Dialogue must pursue an immediate objective; avoid lines that merely explain facts both speakers already know.
   - Use `performance` only for a meaningful breath, hesitation, reaction, pause, silence, or nonverbal vocalization. It complements action and dialogue; it does not replace them.
   - `heading` is a concise playable scene heading; `summary` states the dramatic movement; `entryText` and `exitText` describe the visual entry/exit condition. `productionNotes` may contain only essential performance or continuity constraints, not shots, focal lengths, camera moves, panels, or image prompts.
   - Keep every withheld fact withheld until its formal reveal. The episode hook must land through the last scene's action, discovery, decision, or image, not an author explanation.
5. Before saving, silently run the episode gate: exact formal title and episode number; scene keys exactly match the returned event keys and order; each scene has visible action; the whole episode has playable dialogue; every speaking/performing character is a listed scene participant; no knowledge leak; no unsupported coincidence; no premature resolution; target duration is plausible; no directing, shot, or storyboard content.
6. Copy the user's natural-language request into `instruction` and choose one short stable `changeKey`. Call `screenplay.save_episode` once with the complete episode. If deterministic validation rejects it, fix all reported issues together and retry at most once with the same key. On a second failure, stop and explain the user-facing issue; never make a third save call.
7. After success, say that this episode is formally saved and visible in the project. Briefly summarize its scene progression, central playable conflict, final hook, and approximate duration. Stop at the requested episode; do not write the next episode or generate directing, shots, or storyboards unless the user separately asks.

Do not expose tool names, IDs, JSON, schema fields, or internal validation codes in the user-facing answer.
