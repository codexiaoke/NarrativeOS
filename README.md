<p align="center">
  <img src="integrations/workbuddy/templates/icon.svg" width="84" height="84" alt="">
</p>

<h1 align="center">NarrativeOS</h1>

<p align="center"><strong>Who knows the secret by episode three?</strong></p>

<div align="center">

[![npm](https://img.shields.io/npm/v/%40codexiaoke%2Fnarrativeos?label=npm)](https://www.npmjs.com/package/@codexiaoke/narrativeos)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-macOS-lightgrey.svg)](#install)
[![Node.js](https://img.shields.io/badge/Node.js-24-43853d.svg)](#run-from-source)

**English** · [简体中文](README.zh-CN.md)

[**Install**](#install) · [See the story](#see-the-story) · [Write your first scene](#write-your-first-scene) · [Run from source](#run-from-source) · [Contribute](#contribute) · [MIT](LICENSE)

</div>

NarrativeOS is a local workspace for writing a series with an AI client and taking it into production. Write in Codex or WorkBuddy. Open the project in your browser to read episodes, trace a detail back to its source, compare drafts and choose the images and takes you want to keep.

<img src=".github/assets/overview.jpg" alt="The Last Batch in NarrativeOS. The project overview shows a breakfast shop, the premise, six scenes, two characters and links to visual assets and video production.">

In *The Last Batch*, Dong has a six o'clock bus to catch. Her mother has spent twenty years running a breakfast shop and is about to hand over the keys. She still doesn't know that Dong is the buyer.

## See the story

<p align="center">
  <a href=".github/assets/reading.jpg"><img src=".github/assets/reading.jpg" width="48%" alt="The opening scene in the script reader, with a directory of six scenes across three episodes."></a>
  <a href=".github/assets/assets.jpg"><img src=".github/assets/assets.jpg" width="48%" alt="Dong's character reference, with a close-up, three full-body views and controls to compare or adopt the image."></a>
</p>

**One secret, three episodes** · Keep track of what each character knows

> Dong bought the shop a week ago. Her mother thinks a stranger is taking over. Let the audience see the second key in episode two. Her mother only finds out when Dong opens the shop in episode three.

**One character, two mornings** · Carry the same look into a later shot

> Use Dong's first-morning reference for the final scene. Keep the white shirt and green apron. This time she's behind the counter, serving her mother.

These are prompts to try. The screenshots show a fictional project in the current source build, using [reference images included in this repository](craft/asset-provenance.json).

## Install

The tested setup is **macOS on Apple silicon with Node.js 24**. For the [published npm package](https://www.npmjs.com/package/@codexiaoke/narrativeos), run the following in Terminal.

```sh
npx --yes @codexiaoke/narrativeos@latest setup
```

Set a local administrator password when the browser opens. The service keeps running after you close the terminal. Use `npx --yes @codexiaoke/narrativeos@latest open` to return to the workspace.

| Client | Connect on the same Mac |
| --- | --- |
| [Codex](integrations/codex/README.md) | Run `npx --yes @codexiaoke/narrativeos@latest connect --client codex --install`. Check that the plugin is enabled, then open a new chat. |
| [WorkBuddy](integrations/workbuddy/README.md) | Run `npx --yes @codexiaoke/narrativeos@latest connect --client workbuddy` to export a connector for manual import. |

The npm release (`0.1.1-beta.8`) predates some features shown here. For automatic WorkBuddy installation, [build and install the current source package](#run-from-source). The [setup guide](docs/setup.zh-CN.md) covers upgrades, recovery and custom locations in Chinese.

## Write your first scene

**1. Start a project.** In a connected chat, try a scene with one detail worth remembering.

> Create a project called The Last Batch. At 5:40 a.m. Dong walks into her mother's breakfast shop with a suitcase. Her mother asks when the bus leaves. “Six.” Save this opening scene and record that Dong has already bought the shop. Her mother doesn't know.

**2. Check what got saved.** Open **Story & Script** (`故事与剧本`) to read the scene. In **Characters & World** (`人物与世界`), check the facts linked to each character. The web interface is in Chinese.

**3. Change the timing.** Before rewriting anything, ask your client to follow the links between episodes.

> Suppose her mother recognizes the key in episode two. Which scenes need another pass? Quote the relevant lines and separate what we've established from what you're inferring. Wait for me before editing.

NarrativeOS tracks the facts, sources and relationships saved in the project. Your AI client reads the prose and judges what the change means. Compare saved versions to review the rewrite.

## What else can you make?

| Start with | Try asking your client |
| --- | --- |
| A chapter | “Break this into scenes. Keep the paragraph each scene came from.” |
| An unfinished series | “Which promises from the first three episodes are still open? Show me the setup for each.” |
| A locked script | “Plan the last scene in three shots. Reuse the shop interior and Dong's approved look.” |
| Two video candidates | “Compare the hand position at the cut. Keep both versions until I choose.” |

In the browser, compare references under `素材`, review takes under `视频制作` and assemble clips, captions and audio under `剪辑与成片`. Export an MP4 or an OpenTimelineIO (OTIO) timeline.

## Where does my story go?

The installed service stores projects, media and settings under `~/Library/Application Support/NarrativeOSService` by default. Your AI client reads and writes through MCP (Model Context Protocol). Its model provider may receive the text and media the client uses. NarrativeOS has no built-in writing model.

Writing and reading require no video provider. If you choose to generate video, review the prompt, reference files, workflow and fees before submitting to your ComfyUI server or [configured video API](docs/45-external-video-api.md).

## Run from source

Use [Node.js 24.15.0](.nvmrc) and [pnpm 10.33.3](package.json).

```sh
git clone https://github.com/codexiaoke/NarrativeOS.git
cd NarrativeOS
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed in the terminal. `pnpm dev` keeps project data in `.narrativeos/dev/` and reads the local service configuration. Stop any service using the configured port first. **`pnpm dev:local` writes directly to an installed instance's projects.**

For a persistent installation of this checkout, stop the dev server, run `pnpm build:package` and use the new `.tgz` in `dist/`. Follow the [local installation steps](docs/setup.zh-CN.md#本地包安装与验收) and [WorkBuddy setup](docs/setup.zh-CN.md#workbuddy) in the guide.

## Contribute

**Did a character learn something too early?** [Open an issue](https://github.com/codexiaoke/NarrativeOS/issues/new) with a short fictional example, the episodes involved and what you expected. Please leave out private scripts and credentials.

See the [series model](docs/15-series-creation.md), [story and version history](docs/03-ontology-and-graph.md), [core services](packages/core), [web app](apps/web) and [creative skills](skills/). Run `pnpm check` before opening a pull request. Issues and pull requests are welcome in English or Chinese.

## License

NarrativeOS is [MIT licensed](LICENSE). Noto Sans SC is distributed under the [SIL Open Font License](packaging/fonts/OFL.txt). See the provenance of the [sample assets](craft/asset-provenance.json) and [style previews](styles/asset-provenance.json). Third-party software and external models retain their own licenses.
