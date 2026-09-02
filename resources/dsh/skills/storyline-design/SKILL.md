---
name: storyline-design
description: Create or revise the current project's formal event-level storyline and causal graph after story and character design. Use for story events, causal chains, per-episode state changes, revelations, knowledge boundaries, or episode hooks; do not use for broad story premise changes, character dossiers, scene scripts, dialogue, shots, or storyboards.
---

# Storyline Design

Complete the request inside the current visible main-agent session. Never spawn another agent, start a background workflow, create a pending candidate, poll, or ask the user to translate the request into internal terms.

1. Call `storyline.get_context` exactly once. It returns the project structure, formal story, latest complete character package, and latest storyline together. Do not call `project.get_overview`, `narrative.list_characters`, or `narrative.list_storyline` separately in a storyline task. Treat the combined result as the only source of truth. If the story or character package is missing, stop and explain that concrete prerequisite; do not invent it inside the storyline write.
2. Preserve the story truth, ending, episode count, established character motivations, per-episode knowledge, resources, and relationship direction. A storyline realizes those decisions as events; it does not silently rewrite them.
3. Choose the smallest AI write:
   - If no formal storyline exists, or the user asks to add, remove, reorder, or comprehensively rebuild events, use `storyline.save_design` with the complete replacement.
   - If the user only changes fields on existing events, use `storyline.revise_design` and submit only the changed event keys and fields. If a current field does not conflict with the new request, preserve its text byte-for-byte; do not summarize, polish, paraphrase, or resend it merely for stylistic consistency. For `stateChanges`, submit only the changed `kind`; the service upserts by `kind` and preserves the rest. For `knowledgeChange`, submit only the changed child fields. Never submit `summary` unless the user explicitly asks to change the storyline overview or summary. Do not repeat unchanged events.
     Copy the user's natural-language request into `instruction`. Use one short stable `changeKey`, reusing it only to retry the same rejected write.
4. Build a causal spine, not a renamed episode outline:
   - Cover every project episode in order. Each episode needs at least two events that produce an observable state change, not two descriptions of the same beat.
   - Every event declares one or more existing character participants and at least one `actor`. Every episode contains the protagonist taking an active step and at least one `decision` state change.
   - The first event may have no predecessor. Every later event names one or more earlier direct causes. Never cite a later event and never leave a gap between episodes: the first event of a later episode must inherit a cause from the existing chain.
   - Distinguish `trigger`, `objective`, `action`, `turn`, and `outcome`. The outcome must change a decision, relationship, resource, information state, location, or risk; an action restated as its result is invalid.
   - Record information permissions, not only revelations: what the audience learns, what each affected character learns or stops believing, and what fact remains withheld from whom. A character may not act on knowledge, authority, or resources they have not received.
   - Omit `episodeEndHook` on non-final events; the service fills `null` automatically. The last event of each episode must contain the episode hook; in the final episode it may instead describe the locked resolution or lingering consequence. Submit `episodes` as an array, never as serialized JSON text.
5. Before the first write, silently audit the complete object: exact episode coverage, continuous event order, unique stable event keys, valid character keys, at least one actor per event, a forward-only acyclic predecessor chain, protagonist agency and decision change per episode, and no contradiction with the formal ending or character episode states.
6. Call the selected write once. If deterministic validation rejects it, correct all reported issues together and retry at most once with the same `changeKey`. Both storyline write tools share this two-call limit. On a second failure, stop and explain the user-facing problem; never make a third call.
7. After success, state that the formal storyline and causal graph are saved. Summarize each episode's trigger, irreversible choice, outcome, information difference, and closing hook in natural Chinese. Stop before scene breakdowns, dialogue scripts, directing, shots, or storyboards.

Do not expose tool names, IDs, JSON, schema fields, or internal validation codes in the user-facing answer.
