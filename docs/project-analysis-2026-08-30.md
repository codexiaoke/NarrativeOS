# NarrativeOS 项目现状分析

> 分析快照：2026-08-30
> 分支与提交：`main` / `6d59277`
> 分析范围：当前工作树源码、配置、测试与 Git 历史；历史产品文档仅用于还原目标背景，不视为当前有效规范。

## 一、执行结论

NarrativeOS 的完整产品愿景是：一套本地优先、AI 原生的叙事内容生产与增长操作系统，让个人创作者和制作团队在一个项目中完成选题/IP、故事设计、剧本、导演设计、分镜、媒体生成、后期、发行和数据复盘。

当前代码真正聚焦的是这条主链路：

```text
创建本地项目
  → 与项目绑定的 AI 对话
  → 八阶段故事开发与人工确认
  → 分集剧本生成、审核与采用
  → 场面导演设计
  → 镜头设计
  → 分镜板、节奏、连续性与发布
  → 编译图片/视频生成规格
  → [当前停止：尚未接入真实媒体生成与成片交付]
```

所以，项目已经明显超过“工程脚手架”阶段，但还不是完整可交付产品。更准确的定位是：

- **核心叙事生产纵向切片：中后段 Alpha**。从故事到媒体生成交接的领域模型、持久化、Agent 候选、人工采用和桌面工作区已经成形。
- **真实媒体生产闭环：早期阶段**。目前只生成可交给外部图片/视频服务的规格，没有真正执行 ComfyUI 或云端媒体生成。
- **完整“生产与增长操作系统”：早期阶段**。音频、剪辑、导出、发行、运营、增长、商业授权和团队协作等目标能力基本尚未实现。

若以“当前核心纵向切片做到生成交接”为分母，可粗略认为约完成 **70%**；若以已删除的完整 RPD 中 38 类目标能力为分母，整体更接近 **20%–30%**。这两个数字只是帮助判断阶段的能力权重估算，不是项目正式燃尽率。

## 二、这个项目要做什么

### 2.1 产品定位

当前 `README.md:3` 和根 `package.json:6` 都将项目定义为本地优先的 AI 叙事生产操作系统。Git 历史中刚被删除的完整 RPD 进一步给出的目标是：面向小说改编、AI 漫剧、AI 短剧、剧情视频、广告、动画、影视预演和互动叙事，覆盖“内容策略—创作—制作—发行—增长”全生命周期。

历史目标用户包括：

- 个人创作者；
- AI 漫剧、短剧工作室；
- MCN 与多账号内容机构；
- 网文版权方、出版社与影视团队；
- 游戏叙事团队与企业营销团队。

当前代码还没有把这些用户角色做成完整的权限和商业系统，现阶段真实可服务的对象更接近“单机单创作者或小型制作团队”。

### 2.2 当前已落地的核心体验

1. **建立项目交付约束**

   创建项目时确认内容形态、目标平台、语言、画幅、单篇/系列结构、质量、隐私和权利状态。当前创建来源只支持空白项目，见 `apps/kernel/src/modules/workspace-project/domain/project.ts:5` 与 `packages/contracts/src/project.ts:27`。

2. **通过 AI 对话驱动同一套正式业务命令**

   Renderer 提供项目绑定的持久对话，DSH 通过受限 MCP 工具访问 Kernel，而不是直接读取数据库或项目文件。当前网关注册了 30 个项目工具，覆盖项目概览、人物/事实查询、剧情、剧本、导演、镜头、分镜、连续性、生成准备和工作流推进，见 `apps/desktop/src/main/narrative-tool-gateway.ts:289`。

3. **八阶段故事开发**

   代码明确实现了：创作设定、故事核心、人物与世界、故事线、剧情结构、场景规划、验证锁定、剧本交接，见 `apps/kernel/src/modules/narrative/workflow/story-workflow-definition.ts:9`。每一阶段都有硬/软门禁、版本指纹和过期传播，不是单纯聊天提示词。

4. **候选—审核—采用，而非 AI 直接覆盖正式内容**

   故事、剧本、导演、镜头和分镜板生成都会先形成候选。只有用户明确采用后，Kernel 才通过事务更新正式版本；旧候选会被拒绝，生成完成也不会自动晋升为事实。

5. **项目空间承载正式结果**

   右侧项目空间已经有六个生产模块：故事、剧本、分镜、生成、素材、制作，并细分人物、世界、故事线、分集、场景、镜头、连续性、生成规格、待确认和版本等视图，见 `apps/desktop/src/renderer/features/project-space/project-space-model.ts:57`。

### 2.3 产品真正的差异化方向

- **本地优先**：项目数据库和素材默认保存在本机项目包中。
- **项目是真源**：聊天、模型输出和外部任务不是正式业务事实。
- **AI 是受控操作入口**：AI 调用与手工 UI 共享 Kernel 契约和领域服务。
- **非破坏性创作**：候选、采用、不可变版本、依赖指纹和过期检测贯穿创作流程。
- **叙事约束可计算**：人物、世界、事件、因果、角色认知、观众披露、剧情契约和连续性都被结构化建模。

这部分是项目最有价值、也最值得继续保持的技术和产品主轴。

## 三、采用了什么技术

### 3.1 总体架构

```text
React Renderer
  ↓ 具名白名单 API
Electron Preload
  ↓ 运行时校验 IPC
Electron Main
  ├─ 窗口、安全策略、凭据、DSH 进程与路由
  └─ KernelClient
       ↓ Electron Utility Process 消息协议
Production Kernel
  ├─ CommandBus / QueryBus
  ├─ Workspace & Project
  ├─ Narrative
  ├─ Production
  ├─ Artifact / Execution / Library
  └─ SQLite + Artifact Store

DSH Headless Runtime
  ↔ Main 中的受限 MCP Tool Gateway
  ↔ Kernel 的 Agent Runtime Port
```

关键入口证据：

- Electron Main 在 `apps/desktop/src/main/main.ts:157` 启动安全策略、凭据代理、Kernel、Narrative Tool Gateway 和 DSH Runtime。
- Main 通过 `utilityProcess.fork` 启动独立 Kernel，见 `apps/desktop/src/main/kernel-runtime.ts:15`。
- Kernel 只接受绝对工作区路径，并将消息交给 Agent/Research Runtime 或 KernelService，见 `apps/kernel/src/kernel.ts:31`。
- 跨进程请求由 `packages/kernel-client/src/kernel-client.ts:33` 负责 Schema 校验、requestId 关联、超时和 Kernel 退出处理。

### 3.2 技术栈

| 层面 | 技术与用途 |
| --- | --- |
| 语言与运行时 | TypeScript 6、Node.js 22.12+、ESM、严格类型配置 |
| 桌面应用 | Electron 43、Electron Forge、Vite 8 |
| 前端 | React 19、CSS Modules、自建 DSH Web UI 与设计令牌 |
| 契约 | Zod 4；所有跨进程输入、输出和模型配置做运行时校验 |
| 本地数据 | SQLite；`better-sqlite3` + Kysely；工作区库和每项目独立数据库 |
| AI Runtime | 本地 DSH Headless JSON-RPC Runtime；项目内 Agent Runtime Port |
| AI 工具协议 | `@modelcontextprotocol/sdk`；仅本机回环地址、短期 Capability Token |
| 模型接入 | DSH catalog、自定义 OpenAI Completions、OpenAI Responses、Anthropic Messages；支持本地 OpenAI-compatible endpoint |
| 凭据 | Electron `safeStorage` 加密；Renderer 只看 configured 状态，不能回读 API Key |
| 构建与质量 | pnpm workspace、Prettier、ESLint、TypeScript、Vitest、Testing Library |

模型协议和 Endpoint 安全限制见 `packages/contracts/src/ai-provider.ts:42`；凭据文件与系统加密见 `apps/desktop/src/main/credential-broker.ts:42` 和 `apps/desktop/src/main/electron-secret-encryption.ts:5`。

### 3.3 Monorepo 结构

```text
apps/
  desktop/             Electron Main、Preload、React Renderer
  kernel/              领域逻辑、事务、SQLite 与 Production Kernel

packages/
  contracts/           Zod Schema、跨进程协议和共享类型
  kernel-client/       Main 到 Kernel 的请求客户端
  command-bus/         Kernel 内 Command/Query 分发
  diagnostics/         脱敏结构化日志
  runtime-contracts/   DSH 会话与运行时契约
  runtime-dsh/         DSH Headless JSON-RPC 适配器
  dsh-webui/           对话、设置、侧边栏和工作区组件
  ui/                  通用 UI 原语与设计令牌
```

Kernel 当前存在六个主要模块：`workspace-project`、`narrative`、`production`、`artifact`、`execution`、`library`。模块内部普遍按 `domain / application / infrastructure` 分层。

### 3.4 本地数据与安全设计

- 项目落在 `projects/<projectId>.nosproj/`，包含 `manifest.json`、`project.sqlite`、Artifact 对象区、暂存区和索引目录。
- 新建项目先写 `.staging`，初始化并验证后再原子移动；打开历史项目会执行带备份的迁移。
- Renderer 被禁止访问 Node、Electron、SQLite 和文件系统；Preload 暴露具名能力。
- BrowserWindow 启用 context isolation、sandbox 与 web security；导航、权限和外链有白名单。
- Electron Fuse 禁止 RunAsNode、Node options/inspect，并要求 ASAR 完整性，见 `apps/desktop/forge.config.ts:65`。
- 云模型受项目 privacy 策略约束；密钥不进入项目数据库、对话或 Agent 工具参数。

## 四、目前进度

### 4.1 已实质完成

| 能力 | 当前状态 |
| --- | --- |
| 安全桌面基础 | Main / Preload / Renderer / Kernel 独立进程、IPC 契约、窗口安全和打包配置已落地 |
| 本地项目系统 | 创建、列出、打开项目；`.nosproj`、SQLite、迁移备份、Artifact Store 已落地 |
| AI 设置与对话 | 多 Provider 设置、模型选择、加密凭据、DSH 持久会话、取消与恢复已接入 |
| Agent 工具边界 | 本机 MCP Gateway、Capability、项目绑定和输入校验已落地 |
| 故事核心 | 叙事分类、本体、人物/世界/事件/事实、时间图、角色认知、观众披露已建模 |
| 故事工作流 | 八阶段流程、门禁、过期检测、验证和剧本交接已落地 |
| AI 创作候选 | 创作设定、故事核心、人物世界、故事线、剧情/场景规划均有生成、取消、审核和采用 |
| 剧本 | 结构化剧本、对白流、发布版本、影响分析、单集与剩余分集批量生成已落地 |
| 导演与分镜 | 导演候选、镜头候选、分镜板候选、正式采用、连续性、Animatic 和 Storyboard Release 已落地 |
| 媒体交接 | 能从正式镜头、分镜、节奏、连续性和隐私策略编译图片/视频生成规格，并保存历史 |

### 4.2 部分完成

| 能力 | 缺口 |
| --- | --- |
| 素材与原著导入 | 有 Artifact 导入、来源登记和项目视图，但创建来源仍只有 `blank`，尚未形成面向用户的完整小说/PDF/剧本导入工作流 |
| Visual Development | 有视觉分类、Visual Bible、人物 Look 和版本模型，但真实图像资产生产与采用链还没闭合 |
| Workflow Catalog | 有导入、依赖审查、验证、发布、撤销和能力匹配；默认 Runtime Inspector 明确返回 `RUNTIME_UNAVAILABLE` |
| 媒体执行抽象 | 已定义 `MediaGenerationExecutionPort` 和 Loopback Adapter，但 Loopback 只返回元数据哈希，且仅在自身测试中使用，没有接入正式业务执行 |
| 桌面验收 | 功能测试很多，但真实 Provider、真实 DSH、真实打包应用与创作者全流程仍需独立验收 |
| 发布工程 | 有 Forge package 和 smoke 脚本，但没有纳入根 `pnpm check`；macOS 无正式证书时使用开发用 ad-hoc 签名 |

生成能力的实际边界在源码中写得很清楚：`generation.prepare_scene` “只准备规格，不会调用外部生成服务”，见 `apps/desktop/src/main/narrative-tool-gateway.ts:518`；默认 ComfyUI 检查器也明确是 unavailable，见 `apps/kernel/src/modules/execution/infrastructure/unavailable-workflow-runtime-inspector.ts:5`。

### 4.3 尚未形成产品闭环

- 真正的 ComfyUI / 云图片生成和视频生成任务；
- Durable Operation、资源调度、失败恢复、费用与进度对账的完整实现；
- 输出 Artifact 的技术 QA、业务 QA、候选与正式采用；
- 配音、音乐、音效、口型、后处理和完整时间线；
- 成片导出、字幕、多平台包装和交付；
- 平台发布、作品监控、评论分析、指标归因和增长实验；
- 市场/热点/竞品、内容日历、作品组合；
- 完整版权合同、许可证、团队角色、审批和商业权益；
- 云同步、多人协作和企业部署。

### 4.4 工程健康度

当前仓库有：

- 582 个受 Git 管理的文件；
- 476 个 TypeScript/TSX/JS/MJS 源文件；
- 122 个测试文件、563 个测试；
- 149 个跨进程/领域 operation 常量；
- 从 2026-08-23 到当前共 440 个小步提交。

本次实际验证：

- Prettier：通过；
- ESLint：通过；
- 10 个 workspace 项目的 TypeScript typecheck：通过；
- Vitest 全量：122 个测试文件中 121 个通过，563 个测试中 562 个通过；
- 唯一失败是 `story-plot-stage-agent.integration.test.ts:647` 等待异步 Runtime 就绪时超过默认 5 秒；该文件单独重跑时 3/3 通过。

因此没有证据表明核心逻辑出现确定性回归，但默认全量 `pnpm check` **目前不能稳定全绿**。这应按“并发/性能敏感的 flaky integration test”处理，而不是忽略。

### 4.5 当前最明显的风险

1. **文档治理在当前 HEAD 被破坏**

   最新提交 `6d59277` 共修改 95 个文件、删除 12,668 行，其中完整 RPD、23 个 ADR、架构/规范/任务文档以及 `AGENTS.md` 内容均被删除；在加入本报告前，当前 `docs/` 为空，而 `README.md:3-32` 仍链接这些文件，`README.md:55-58` 还写着“业务模块尚未开始”。代码和说明已经严重不一致。

2. **真实产出价值尚未闭环**

   用户能完成大量故事和生产准备，但还不能在产品中得到第一张真实生成图片或第一段视频。这是当前最大的产品断点。

3. **边界入口文件过大**

   `apps/desktop/src/main/main.ts` 约 2,347 行、`preload.ts` 约 2,587 行、`kernel-service.ts` 约 1,456 行。它们主要是显式协议编排，但继续增长会提高契约漂移、审查和回归成本。

4. **自动化检查存在时间敏感性**

   默认 5 秒测试超时在全量并行运行时已经出现可复现抖动；迁移和 Agent 集成测试尤其容易受机器负载影响。

5. **“代码覆盖”不等于“真实环境可用”**

   大部分 Agent 生命周期由测试 Runtime 驱动。真实模型、凭据、DSH 子进程、打包资源、网络错误和长时间创作仍需要端到端验收矩阵。

## 五、建议下一步

### 5.1 先做一个短小的治理修复（建议立即做）

目标：恢复项目的可信入口，耗时应控制在半天到一天。

1. 确认 `6d59277` 大规模删除是否有意；如果是误删，恢复仍有效的 RPD、ADR、架构和工程规范，而不是盲目恢复全部历史任务。
2. 重建一个简洁的 `docs/INDEX.md`，把本报告和有效规范列为入口。
3. 更新 README 的产品状态、代码结构和失效链接。
4. 修复或放宽唯一的异步集成测试抖动，确保默认 `pnpm check` 稳定全绿。
5. 将 `pnpm package` 与 `pnpm smoke` 纳入发布门禁，而不是每次普通开发都执行。

### 5.2 下一条产品纵向切片：真实本地图片生成（推荐）

不要立刻同时做视频、音频和发行。先把“一个正式分镜 Panel 生成一张可采用图片”闭环：

```text
Scene Media Handoff
  → 匹配已发布的 Workflow Profile
  → 可信 ComfyUI Runtime Inspector
  → 创建可恢复的执行任务
  → 调用本机 ComfyUI
  → 校验并导入输出 Artifact
  → 登记图片 Candidate
  → 用户查看、拒绝或采用
  → 重启后仍能恢复任务和正式采用关系
```

建议首个验收范围：

- 只支持 `still_image / panel_image`，暂不做视频；
- 只支持一个经过验证的 ComfyUI 工作流模板；
- 输入必须来自当前已经 ready 的生成交接版本；
- 实际 Provider/Workflow 快照、Seed、输入哈希、输出哈希和错误状态全部持久化；
- Execution 成功不自动采用，仍保持 Candidate → QA → Adoption；
- UI 展示排队、运行、失败、重试、完成和已采用；
- 用 Loopback Adapter 做稳定集成测试，用真实 ComfyUI 做独立 smoke/E2E。

这一步完成后，NarrativeOS 才首次具备从“一句话创作意图”走到“可见生产资产”的完整价值证明。

### 5.3 后续顺序

1. 图片生成闭环；
2. 镜头视频生成与序列连续性；
3. 配音/音效与最小时间线；
4. 可交付成片导出与项目备份恢复；
5. 再进入发行、监控、增长和商业系统。

### 5.4 可选的另一条优先路线

如果近期目标不是演示“AI 生成成片”，而是尽快让编剧/改编用户试用，那么可以先做“小说/TXT/Markdown 导入 → 来源分段 → 创作设定 → Story Bible 候选”的完整入口。它会扩大可测试用户范围，但不会解决当前最核心的媒体产出断点。

## 六、建议讨论的问题

下一步需要先确认产品近期目标是哪一个：

1. **做出第一张真实图片（推荐）**：验证从叙事到生产资产的核心闭环；
2. **先做原著导入**：更快服务小说改编和编剧用户；
3. **先做可发布版本**：优先修文档、测试、打包、签名和 Smoke，把现有 Alpha 交给小范围用户。

我的建议是：先用一个很短的治理修复恢复可信仓库状态，然后选择 1，把真实图片生成做成下一条独立、可验收、可回滚的纵向切片。

## 七、主要证据索引

- 产品与工程入口：`README.md`、`package.json`
- 桌面启动与运行时装配：`apps/desktop/src/main/main.ts`
- Kernel 进程与服务注册：`apps/kernel/src/kernel.ts`、`apps/kernel/src/kernel-service.ts`
- 项目包与 SQLite：`apps/kernel/src/modules/workspace-project/infrastructure/filesystem-project-package-store.ts`
- 故事八阶段：`apps/kernel/src/modules/narrative/workflow/story-workflow-definition.ts`
- Agent 工具与自然语言工作流：`apps/desktop/src/main/narrative-tool-gateway.ts`
- 项目空间：`apps/desktop/src/renderer/features/project-space/project-space-model.ts`
- 媒体生成交接：`apps/kernel/src/modules/production/media-generation/`
- 尚未接入的 Runtime Inspector：`apps/kernel/src/modules/execution/infrastructure/unavailable-workflow-runtime-inspector.ts`
- 测试入口：`vitest.config.ts`、根 `package.json` 的 `check` 脚本
