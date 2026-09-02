---
name: story-design
description: Create or revise the current project's formal story core from a natural-language request. Use for premise, protagonist drive, central conflict, stakes, theme, story engine, emotional promise, logline, or overall story changes; do not use for characters, episode scripts, shots, or storyboards.
---

# Story Design

Complete the request inside the current visible main-agent session. Never spawn another agent, start a workflow, create a pending candidate, poll a background task, or ask the user to restate the request in system terminology.

1. Call `project.get_overview` and treat the returned formal project state as the source of truth.
2. Preserve useful established choices unless the user asks to replace them. Resolve the user's requested change across the whole story core rather than patching one sentence in isolation.
3. Prepare one complete `story.save_core` submission. Copy the user's natural-language request into `instruction`. Use a short stable `changeKey` for this modification and reuse it only when retrying the same save.
4. Include a concrete title, logline, theme direction, concise rationale, `decisionProposals: []`, `openQuestions: []`, and every required `storyCore` field. The causal chain, protagonist goal, opposition, dilemma, stakes, recurring engine, thematic transformation, and ending direction must agree with one another.
5. Call `story.save_core` once. If deterministic validation rejects it, correct the reported issue and retry at most once with the same `changeKey`.
6. After a successful save, summarize the new title, core conflict, and material change in natural Chinese. Stop at the story boundary; do not continue into characters, episodes, scenes, scripts, directing, shots, or storyboards.

Do not expose tool names, IDs, JSON, schema fields, or internal validation codes in the user-facing answer.
