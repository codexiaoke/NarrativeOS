---
name: story-design
description: Create or revise the current project's complete formal story design from a natural-language request. Use for story core, causal truth, ending, full synopsis, or episode-level story outline; do not use for character dossiers, scene scripts, dialogue, shots, or storyboards.
---

# Story Design

Complete the request inside the current visible main-agent session. Never spawn another agent, start a workflow, create a pending candidate, poll a background task, or ask the user to restate the request in system terminology.

1. Call `project.get_overview` and treat the returned formal project state as the source of truth.
2. Read the project's delivery structure and preserve useful established choices unless the user asks to replace them. Resolve the requested change across the complete story rather than patching one sentence in isolation.
3. Choose exactly one write path. Copy the user's natural-language request into `instruction`. Use a short stable `changeKey` for this modification and reuse it only when retrying the same save.
   - When a complete formal story already exists and the user is changing specific fields, call `story.revise_design`. Submit only changed fields inside `updates`; for one episode field, submit only that episode number and field. Never repeat or stringify the unchanged `completeStory`.
   - When no complete formal story exists, or the user requests a structural rebuild that adds/removes/reorders episodes or replaces the whole design, prepare one complete `story.save_design` submission.
4. For a complete save, include a concrete title, logline, theme direction, concise rationale, `decisionProposals: []`, `openQuestions: []`, and every required `storyCore` field. Then complete `completeStory` as the formal full-story source:
   - `synopsis` tells the actual beginning, escalation, truth, choice, cost, and ending instead of promising a future answer.
   - `causalSpine.storyTruth` directly states what happened and why. `causalChain` contains at least three cause-to-effect links. `setupPayoffs` records where each important setup appears and where it is paid off.
   - `episodes` has exactly the project target episode count in chronological order. The save tool assigns episode numbers from the array order. Every episode has a visible opening hook, goal, complication, revelation, decision, distinct state change, closing hook, and causal synopsis. Splitting one paragraph into several episodes is invalid.
   - `ending` explicitly answers the central question and locks the protagonist's choice, cost, relationship outcome, and final state. The key truth cannot remain open.
   - Obey every user exclusion literally. Do not mention a forbidden element even to say the story avoids it.
5. Before a complete save, run one silent preflight over the whole argument object:
   - `completeStory.episodes` exists and has the exact project count.
   - Add `introducedInEpisode` and `payoffEpisode` when the placement matters. If omitted, the save tool safely treats the setup as introduced in the first episode and paid off in the last.
   - Every episode contains all required fields and a causal synopsis; concise Chinese is valid, so do not pad it with repeated sentences.
   - Search all submitted fields, including rationale and `storyCore`, for every user-excluded word or element and remove it.
6. Call the chosen story write tool once. If deterministic validation rejects it, correct every reported issue together and retry at most once with the same `changeKey`. Do not fall back from a small revision to retransmitting the whole story.
7. After a successful save, accurately say that the full-story design is complete, then summarize the title, truth, ending, and one sentence per episode in natural Chinese. The final response must not repeat excluded words even to claim compliance. Stop before character dossiers, scene breakdowns, dialogue scripts, directing, shots, or storyboards.

Do not expose tool names, IDs, JSON, schema fields, or internal validation codes in the user-facing answer.
