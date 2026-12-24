<p align="center">
  <img src="integrations/workbuddy/templates/icon.svg" width="84" height="84" alt="">
</p>

<h1 align="center">NarrativeOS</h1>

<p align="center"><strong>写到第三集，谁已经知道了那个秘密？</strong></p>

<div align="center">

[![npm](https://img.shields.io/npm/v/%40codexiaoke%2Fnarrativeos?label=npm)](https://www.npmjs.com/package/@codexiaoke/narrativeos)
[![许可证 MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![平台](https://img.shields.io/badge/platform-macOS-lightgrey.svg)](#安装)
[![Node.js](https://img.shields.io/badge/Node.js-24-43853d.svg)](#从源码运行)

[English](README.md) · **简体中文**

[**安装**](#安装) · [看看这个故事](#看看这个故事) · [写第一场戏](#写第一场戏) · [从源码运行](#从源码运行) · [参与贡献](#参与贡献) · [MIT](LICENSE)

</div>

NarrativeOS 是一个在本机运行的故事创作和影像制作工作区。你在 Codex 或 WorkBuddy 里和 AI 一起写戏，在浏览器里按集读剧本、查设定的出处、比较改稿，再挑选要用的人物图和视频片段。

<img src=".github/assets/overview.jpg" alt="NarrativeOS 里的《最后一锅豆浆》。作品概览显示早餐铺封面、故事简介、六场戏、两个人物，以及视觉素材和视频制作入口。">

《最后一锅豆浆》里，母亲要把开了二十年的早餐铺转出去。六点的早班车就要来了，女儿还没敢告诉她，接手的人其实是自己。

## 看看这个故事

<p align="center">
  <a href=".github/assets/reading.jpg"><img src=".github/assets/reading.jpg" width="48%" alt="剧本阅读页，左侧是三集六场戏的目录，右侧是早餐铺开场。"></a>
  <a href=".github/assets/assets.jpg"><img src=".github/assets/assets.jpg" width="48%" alt="罗冬的人物基准图，包含面部近景、全身三视图和比较、采用按钮。"></a>
</p>

**一个秘密，藏三集** · 分清每个人在什么时候知道了什么

> 罗冬一周前就买下了早餐铺，母亲一直以为接手的是外人。第二集让观众看见第二把钥匙。直到第三集，罗冬用它开了店门，母亲才知道。

**同一个人，两个清晨** · 下一场戏沿用上次选定的造型

> 最后一场沿用罗冬第一天早上的人物参考图，白上衣、绿围裙都别换。这次让她站到柜台后面，给母亲盛一碗豆浆。

这两段话可以直接发给接入的 AI 客户端。截图来自当前源码版，示例作品是虚构的，人物和场景用的是[仓库自带的参考图](craft/asset-provenance.json)。

## 安装

已验证的环境是 **Apple 芯片的 Mac 和 Node.js 24**。在终端运行以下命令，安装 [npm 公开版](https://www.npmjs.com/package/@codexiaoke/narrativeos)。

```sh
npx --yes @codexiaoke/narrativeos@latest setup
```

网页打开后，给本机管理员账号设置密码。关掉终端，后台服务仍会运行。下次用 `npx --yes @codexiaoke/narrativeos@latest open` 重新打开工作区。

| 客户端 | 在同一台 Mac 上接入 |
| --- | --- |
| [Codex](integrations/codex/README.md) | 执行 `npx --yes @codexiaoke/narrativeos@latest connect --client codex --install`，在插件页确认启用，再开一个新对话。 |
| [WorkBuddy](integrations/workbuddy/README.md) | 执行 `npx --yes @codexiaoke/narrativeos@latest connect --client workbuddy`，按输出路径手动导入连接器。 |

npm 公开版 `0.1.1-beta.8` 发布较早，部分界面和功能与截图有差异。要自动接入 WorkBuddy，请[从源码构建并安装](#从源码运行)。升级、恢复和自定义目录见[安装与开发指南](docs/setup.zh-CN.md)。

## 写第一场戏

**1. 建一部作品。** 打开已接入的客户端，先写一场戏，留下一条后面还会用到的设定。

> 新建作品《最后一锅豆浆》。清晨五点四十，罗冬拖着行李箱走进母亲的早餐铺。母亲问她车几点开。她说，六点。把这场戏存下来，再记一条设定，罗冬已经买下了铺子，母亲还不知道。

**2. 看看存下了什么。** 在网页的「故事与剧本」里读一遍开场，再去「人物与世界」查看母女俩各自关联的事实。

**3. 把秘密提前一集揭开。** 动笔前，先让客户端顺着已保存的关联查一遍。

> 假如母亲第二集就认出了那把钥匙，后面哪几场戏得改？把相关原句找出来，分清哪些是已经写明的，哪些是你推测的。等我看完再改。

NarrativeOS 保存写进作品的事实、来源和关联。AI 客户端负责读懂上下文，判断这次改动意味着什么。改完可以对照两个版本，看看具体动了哪几句。

## 还能怎么写？

| 手头有什么 | 可以这样问 |
| --- | --- |
| 一章小说 | “帮我拆成几场戏，每场保留对应的原文段落。” |
| 写到一半的连续剧 | “前三集埋了哪些还没收回来的伏笔？把当时埋下它们的地方找出来。” |
| 已经定稿的剧本 | “最后一场拆成三个镜头，沿用早餐铺内景和选定的罗冬造型。” |
| 两条视频候选 | “比一下剪接点上手的位置。两条都留着，等我选。” |

在网页的「素材」里比较参考图，到「视频制作」里看片选段，再到「剪辑与成片」里编排片段、字幕和音轨。可以导出 MP4 成片，或导出 OpenTimelineIO（OTIO）时间线继续剪辑。

## 故事存在哪里？

安装版默认将作品、媒体和配置保存在 `~/Library/Application Support/NarrativeOSService`。AI 客户端通过 MCP 读写作品，所用的文字和媒体可能会发给它的模型服务商。NarrativeOS 本身没有内置写作模型。

写戏和读稿都不用配置视频渠道。需要生成视频时，再接入自己的 ComfyUI 服务器或[视频 API](docs/45-external-video-api.md)。提交前请核对提示词、参考文件、工作流和费用。

## 从源码运行

使用 [Node.js 24.15.0](.nvmrc) 和 [pnpm 10.33.3](package.json)。

```sh
git clone https://github.com/codexiaoke/NarrativeOS.git
cd NarrativeOS
pnpm install --frozen-lockfile
pnpm dev
```

打开终端打印的网页地址。`pnpm dev` 把开发作品保存在 `.narrativeos/dev/`，同时读取本机服务配置。若端口已被占用，请先停止对应服务。**`pnpm dev:local` 会直接读写安装版中的真实作品。**

需要长期使用当前源码版时，先停掉开发服务，再运行 `pnpm build:package`。用 `dist/` 下新生成的 `.tgz` 按[本地包安装步骤](docs/setup.zh-CN.md#本地包安装与验收)安装，再按需[接入 WorkBuddy](docs/setup.zh-CN.md#workbuddy)。

## 参与贡献

**人物提前知道了不该知道的事？** 欢迎[提交问题](https://github.com/codexiaoke/NarrativeOS/issues/new)，用一个简短的虚构例子说明涉及哪几集、你期望发生什么。请隐去私人剧本和凭证。

从[分集与人物状态](docs/15-series-creation.md)、[事实与版本](docs/03-ontology-and-graph.md)、[核心服务](packages/core)、[网页](apps/web)或[创作技能](skills/)开始。提交改动前请运行 `pnpm check`。欢迎用中文或英文提交问题和拉取请求。

## 许可证

NarrativeOS 源码采用 [MIT 许可证](LICENSE)。随附的 Noto Sans SC 字体采用 [SIL Open Font License](packaging/fonts/OFL.txt)。内置素材来源见[示例素材](craft/asset-provenance.json)和[风格预览](styles/asset-provenance.json)。第三方软件与外部模型遵循各自的许可。
