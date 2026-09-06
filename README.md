# NarrativeOS

NarrativeOS 是一款本地优先、面向 C 端用户的 AI 原创故事生产系统。用户用自然语言提出创作和修改要求，一个可见的主 Agent 负责加载相应创作技能、读取精确上下文，并把结果直接保存为可版本化、可追溯的正式作品内容。

**产品交互约束：全部业务能力通过 Agent 交互完成。** 界面用于对话、阅读作品、呈现进度与差异，以及回答必要的选择；功能设计从用户的自然语言委托出发。仅存在按钮或后台服务不代表 Agent 已能完成该任务。明确的设计原则与当前缺口见 [Agent 交互设计原则](docs/agent-interaction-principles-2026-09-06.md)。

**最终交付方向：基于分镜生成视频。** 剧本为分镜与视频提供故事、人物、行动和连续性依据。Word／PDF 导出保留为辅助能力，后续优先设计剧本到分镜的衔接；具体范围见 [下一版功能设计](docs/agent-screenplay-next-iteration-2026-09-06.md)。这描述产品目标，不代表媒体生成链路已经完成。

> 当前阶段：**Alpha / 下一版架构重构中**。当前优先打通“项目简报 → 故事 → 人物及关系 → 分集故事线 → 完整分集剧本”；人物视觉、导演、镜头、分镜和真实图片/视频生成随后接入同一套创作文档与 Prompt 基础设施。

下一版的正式架构决策、数据模型、实施阶段和验收门禁见 [`docs/narrativeos-v2-architecture-2026-09-03.md`](docs/narrativeos-v2-architecture-2026-09-03.md)。

项目的详细定位、技术盘点与进度判断见 [`docs/project-analysis-2026-08-30.md`](docs/project-analysis-2026-08-30.md)。

关于减少逐场操作、实现“一次生成完整可编辑草稿”的 Toonflow 与同类产品深度调研，以及 NarrativeOS 持久化编排器、工作草稿分支和选择性重跑方案，见 [`docs/one-click-pipeline-research-2026-08-31.md`](docs/one-click-pipeline-research-2026-08-31.md)。

关于人物关系、本体、时态故事知识图谱、角色认知、七类连续性账及其与一条龙编排的结合方案，见 [`docs/story-knowledge-graph-plan-2026-08-31.md`](docs/story-knowledge-graph-plan-2026-08-31.md)。

旧架构的 C 端验收记录仍保存在 [`docs/c-end-e2e-acceptance-2026-08-31.md`](docs/c-end-e2e-acceptance-2026-08-31.md)，用于回溯已验证能力与历史缺陷；其中候选采用、自治工作流和轮询方案不再代表下一版产品架构。

## 当前能力

当前代码正在从旧候选式生产链路过渡到下一版架构。目标能力包括：

- 创建本地项目，并确认内容形态、平台、语言、画幅、时长/集数、质量、隐私和权利状态；
- 使用与项目绑定的持久 AI 对话驱动创作；
- 由一个 DSH 主 Agent 动态加载创作 Skill，并按 Skill 收窄可用领域工具；
- 把项目简报、故事、人物与关系、分集故事线和完整剧本保存为版本化创作文档；
- 按稳定 ID、类型和集号精确读取与修改正式内容，并保留历史、依赖和 AI 修改记录；
- 用安全、强类型、可版本化的 Prompt DSL 管理文本、视觉和媒体模型提示词；
- 从正式文档派生可重建的故事知识图谱，执行连续性检查和影响分析；
- 配置本地或远端文本模型 Provider，使用系统安全存储保存 API Key，并让主对话与全部结构化创作 Agent 共用当前选中的 Profile。

当前最重要的边界：下一版文本创作链路仍在分阶段接入，尚未完成新的 C 端全链路验收；真实图片和视频生成也尚未进入正式业务链路。

## 核心工作流

```text
创建本地项目
  → 项目绑定的 DSH 主 Agent 对话
  → 动态加载当前创作 Skill 与工具组
  → 故事正式版本
  → 人物及关系正式版本
  → 分集故事线正式版本
  → 完整分集剧本正式版本
  → [后续：人物视觉、导演、镜头、分镜与媒体生成]
```

主 Agent 通过分领域、强类型的 Kernel 命令直接写入正式内容。每次写入都会创建不可变版本、依赖快照和审计记录；用户可以继续用自然语言精准修改任意正式节点，不需要理解内部 ID、工具名或阶段名。

## 架构

NarrativeOS 采用安全 Electron 桌面壳、独立 Production Kernel 和隔离 AI Runtime 的本地优先架构：

```text
React Renderer
  ↓ 具名白名单 API
Electron Preload
  ↓ 运行时校验 IPC
Electron Main
  ├─ 窗口、安全策略、凭据与进程监督
  ├─ DSH 主 Agent Runtime
  │    └─ 动态 Skill + Skill-scoped tools
  └─ Narrative MCP Gateway + KernelClient
       ↓ Electron Utility Process
Production Kernel
  ├─ CommandBus / QueryBus
  ├─ Workspace & Project
  ├─ Creative Documents
  ├─ Creative Assets & Prompt Compiler
  ├─ Narrative & Continuity
  ├─ Derived Story Knowledge Graph
  ├─ Production
  ├─ Artifact / Execution / Library
  └─ SQLite + Artifact Store
```

项目数据保存在 `projects/<projectId>.nosproj/` 中。每个项目拥有独立的 `project.sqlite`、清单、Artifact 对象区和迁移记录。版本化创作文档是作品事实真源；知识图谱是可重建投影，聊天记录、模型输出和外部执行状态都不是项目事实真源。

## 技术栈

- TypeScript 6、Node.js 22；
- Electron 43、Electron Forge、Vite 8；
- React 19、CSS Modules；
- Zod 4 跨进程运行时契约；
- SQLite、`better-sqlite3`、Kysely；
- DSH Headless JSON-RPC Runtime；
- Model Context Protocol（MCP）受限项目工具；
- pnpm workspace、Prettier、ESLint、Vitest、Testing Library。

## 仓库结构

```text
apps/
  desktop/             Electron Main、Preload、React Renderer
  kernel/              Production Kernel、领域逻辑与持久化

packages/
  contracts/           Zod Schema、跨进程协议和共享类型
  kernel-client/       Main 到 Kernel 的请求关联、超时和退出处理
  command-bus/         Kernel 内 Command / Query 分发
  diagnostics/         脱敏结构化日志
  runtime-contracts/   AI 会话与运行时契约
  runtime-dsh/         DSH Headless Runtime 适配器
  dsh-webui/           对话、设置、侧边栏和工作区组件
  ui/                  通用 UI 原语与设计令牌

resources/dsh/         DSH 配置、模型目录与本机构建产物位置
prototypes/            不进入生产构建的静态交互原型
```

Kernel 当前包含 `workspace-project`、`narrative`、`production`、`artifact`、`execution` 和 `library` 六个主要模块。

## 本地开发

需要：

- Node.js 22.12 或更高版本；
- pnpm 11.22.0。

安装并启动桌面开发环境：

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Renderer 开发服务固定监听 `localhost:43123`。如果端口已被占用，启动会直接失败，不会自动切换端口。

### DSH Runtime

AI 对话需要可用的 DSH Runtime。开发环境可使用以下任一来源：

- `resources/dsh/bin/<platform>-<arch>/` 中的平台构建产物；
- `NARRATIVEOS_DSH_RUNTIME_EXECUTABLE` 指向的可执行文件；
- `NARRATIVEOS_DSH_SOURCE_ROOT` 指向的本地 DeepSeek Harness 源码。

检查或构建本机 Runtime：

```bash
pnpm dsh:ensure
pnpm dsh:build
```

`dsh:build` 需要本地 DeepSeek Harness 源码；如果仓库的 `third_party/deepseek-harness` 不存在，请设置 `NARRATIVEOS_DSH_SOURCE_ROOT`。

启动后在设置中心配置本地 OpenAI-compatible 服务，或配置受支持的远端模型 Provider。API Key 由 Electron `safeStorage` 加密保存，不会回显到 Renderer。

## 验证与打包

```bash
pnpm check     # Prettier、ESLint、TypeScript 和 Vitest
pnpm package   # 构建并打包当前平台 Electron 应用
pnpm smoke     # 打包后无窗口执行 Main → Kernel 健康检查
```

MCP 网关测试需要监听本机回环地址；受限沙箱环境可能因禁止绑定 `127.0.0.1` 而产生 `EPERM`，应在允许本机回环监听的环境中复核。

## 项目文档

- [`docs/narrativeos-v2-architecture-2026-09-03.md`](docs/narrativeos-v2-architecture-2026-09-03.md)：下一版正式产品定位、执行架构、数据模型、工具边界、实施阶段与验收门禁；
- [`docs/project-analysis-2026-08-30.md`](docs/project-analysis-2026-08-30.md)：当前产品、技术架构、进度、风险与下一步建议；
- [`docs/c-end-e2e-acceptance-2026-08-31.md`](docs/c-end-e2e-acceptance-2026-08-31.md)：真实 Electron C 端全链路验收、修复记录与当前进度；
- [`docs/one-click-pipeline-research-2026-08-31.md`](docs/one-click-pipeline-research-2026-08-31.md)：Toonflow、同类产品与一条龙可编辑创作流水线的深度调研和实施方案；
- [`docs/story-knowledge-graph-plan-2026-08-31.md`](docs/story-knowledge-graph-plan-2026-08-31.md)：人物关系、本体、时态故事图、认知账、七类连续性和 Pipeline 接入方案；
- [`prototypes/README.md`](prototypes/README.md)：静态 UI 原型说明；
- [`prototypes/narrative-workbench/index.html`](prototypes/narrative-workbench/index.html)：叙事工作台视觉原型。

## 当前优先级

1. 以 Clean Break 建立版本化创作文档、依赖与审计模型，不建设旧 Schema 兼容层或双写路径；
2. 建立统一创作资产中心和受控 Prompt DSL；
3. 把 DSH 主 Agent 改为动态 Skill，并实现 Skill 与工具白名单绑定；
4. 依次接通故事、人物及关系、分集故事线和完整剧本的正式领域工具与连续性检查；
5. 用 MiMo-V2.5-Pro 完成真实 C 端纯原创全链路验收，再扩展人物视觉、导演、镜头、分镜和媒体生成。
