# DSH WebUI Source Baseline

- Upstream commit: `141eb6fef83422698aef7a981029e843e8161534`
- Upstream version: `0.1.0-rc.8`
- License: MIT
- Imported packages: `packages/client/ui-primitives`, selected frame files from `packages/client/ui-layout`, selected assistant presentation files from `packages/client/ui-conversation`

The source under `src/primitives` was imported once and is owned by the NarrativeOS downstream fork. It is not overwritten from the DSH submodule. Use `pnpm dsh:webui:diff --module ui-primitives` to review upstream changes.

`invariant.ts` is excluded because it belongs to the DSH repository's Cordis invariant infrastructure rather than the browser runtime. `JsonTree.tsx` initializes optional refs explicitly so the official React 18 source remains type-safe under the NarrativeOS React 19 toolchain.

`layout/AppFrame.tsx`, its CSS Module, and its column solver preserve the official three-column frame. Its Cordis Slot and Store prop types are replaced by an equivalent NarrativeOS adapter face; `DshAppFrame.tsx` is NarrativeOS-owned composition code and has no upstream counterpart.

`conversation/chat/AssistantMarkdown.tsx`, `ReasoningRow.tsx`, `GenericCommandCard.tsx`, their CSS Modules, accessibility helper, and visual throttling hook preserve the official assistant and generic tool-row rendering paths. Only their Cordis Client Runtime and Slot type imports are replaced by the narrow types in `conversation/contracts.ts`; NarrativeOS Runtime events remain outside this package.

`conversation/composer/InputBar.module.css` preserves the official resident composer geometry. `DshInputBar.tsx` is the NarrativeOS callback adapter over that presentation; it does not import the upstream Cordis input machine or command registry into the Renderer boundary. Slash discovery, paste behavior, image-only submission, queue/steer routing, and focus handling are adapted through typed NarrativeOS callbacks. NarrativeOS deliberately separates the add surface from slash discovery: `/` remains the command entry, while `+` opens the downstream-owned, grouped `DshComposerAddMenu` for images, workspaces, session helpers, and future authorized capability groups. This is a reviewed product divergence from the pinned upstream `+` command shortcut, not an upstream synchronization target.

`conversation/composer/ApprovalPanel.module.css` and `QuestionComposer.module.css` preserve the official composer-takeover surfaces from DSH `ui-conversation` and `ui-user-questions`, including plan review. `DshApprovalComposer.tsx` and `DshQuestionComposer.tsx` replace only Cordis selectors/carriers with typed NarrativeOS callbacks; ordinary approval and question behavior stays in the composer seat instead of becoming an inline timeline card.

`conversation/attachment` preserves the official DSH composer rail, document drop target, original-image lightbox, and message image-gallery geometry. Browser files cross only the typed Preload boundary; Electron Main validates bytes and dimensions, while DSH owns durable content-addressed storage and session references. The adapters never expose local paths or start DSH WebUI.

`conversation/shell/ConversationRoot.module.css`, `HeroShell.module.css`, `conversation/chat/ChatView.module.css`, and `MessageItem.module.css` are unchanged page-level copies. The NarrativeOS adapters preserve the official resident scroll body, hero/composer placement, message column, flow-item rhythm, and user bubble without importing the DSH Client Runtime.

`workspace/WorkspaceBrowser.module.css`, `workspace/rows/Rows.module.css`, and `settings/SettingsRoot.module.css` are unchanged copies. `workspace/DshSessionBrowser.tsx` preserves the official Workspace/Session tree DOM and interaction geometry while replacing Cordis stores with a narrow NarrativeOS projection over DSH's durable JSONL catalog. Workspace groups currently follow the official Session `cwd` identity; future upstream changes are reviewed with the read-only diff workflow rather than overwriting this adapter.

`sidebar/SidebarRoot.tsx` and its CSS Module preserve the official animated shell, collapsed rail, frozen-width fade, and scrollbar-linger behavior. Its Cordis Slot contract and browser build environment lookup are replaced by plain NarrativeOS props; brand, navigation, models, and footer content remain Renderer-owned slot occupants.
