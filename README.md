# NarrativeOS

NarrativeOS 是一款本地优先、AI 原生的叙事内容生产操作系统，目标是把故事设计、剧本、导演设计、分镜、媒体生产、交付和后续增长放进同一个可追溯项目中。

> 当前阶段：**Alpha**。故事、剧本、导演与分镜的核心纵向链路已经落地；真实图片/视频生成、成片交付和增长闭环仍在建设中。

项目的详细定位、技术盘点与进度判断见 [`docs/project-analysis-2026-08-30.md`](docs/project-analysis-2026-08-30.md)。

关于减少逐场操作、实现“一次生成完整可编辑草稿”的 Toonflow 与同类产品深度调研，以及 NarrativeOS 持久化编排器、工作草稿分支和选择性重跑方案，见 [`docs/one-click-pipeline-research-2026-08-31.md`](docs/one-click-pipeline-research-2026-08-31.md)。

关于人物关系、本体、时态故事知识图谱、角色认知、七类连续性账及其与一条龙编排的结合方案，见 [`docs/story-knowledge-graph-plan-2026-08-31.md`](docs/story-knowledge-graph-plan-2026-08-31.md)。

最新 C 端真实验收已通过 Electron 界面创建 3 集项目，完成故事工作流 `8/8`、剧本交接以及 3 集共 5 场正式剧本；当前正在逐项打磨第 1 集第 1 场的可用导演方案，镜头与分镜尚未完成。续测期间已修复结构化候选可靠性、导演语义门禁、模型子菜单裁切以及会话模型与思考强度持久化；`DeepSeek V4 Flash · 深度思考` 已通过真实界面切换和完整进程重启恢复验收。最终仍需走完全部导演、镜头、分镜、连续性与进程重启验收。实时进度、修复记录和剩余门禁见 [`docs/c-end-e2e-acceptance-2026-08-31.md`](docs/c-end-e2e-acceptance-2026-08-31.md)。

## 当前能力

当前代码已经支持：

- 创建本地项目，并确认内容形态、平台、语言、画幅、时长/集数、质量、隐私和权利状态；
- 使用与项目绑定的持久 AI 对话驱动创作；
- 按“创作设定 → 故事核心 → 人物与世界 → 故事线 → 剧情结构 → 场景规划 → 验证锁定 → 剧本交接”八阶段开发故事；
- 用版本化时态故事图管理人物、地点、组织、道具、世界规则、事件、关系和证据，并分别记录角色认知与观众披露；
- 生成和审核故事、分集剧本、场面导演、镜头设计与分镜板候选；
- 由用户明确采用候选，保留正式版本、依赖关系、过期检测和审计记录；
- 管理结构化剧本、对白流、视觉设定、导演知识、镜头、分镜、连续性、Animatic 和 Storyboard Release；
- 从正式分镜编译图片/视频生成所需的规格，并保存生成准备历史；
- 配置本地或远端文本模型 Provider，使用系统安全存储保存 API Key，并让主对话与全部结构化创作 Agent 共用当前选中的 Profile。

当前最重要的边界：系统可以准备媒体生成规格，但**尚未通过正式业务链路调用 ComfyUI 或云端媒体 Provider 生成真实图片和视频**。

## 核心工作流

```text
创建本地项目
  → 项目绑定的 AI 对话
  → 八阶段故事开发与人工确认
  → 分集剧本生成、审核与采用
  → 场面导演设计
  → 镜头设计
  → 分镜板、节奏、连续性与发布
  → 图片/视频生成规格
  → [待建设：真实生成、素材采用、后期与交付]
```

AI 输出默认只是 Proposal 或 Candidate，不会直接覆盖正式项目数据。手工 UI 和 AI 工具最终调用同一套 Kernel 领域命令。

目标产品坚持“AI 驱动的全节点修改”：用户只需选中项目、故事、人物、关系、场景、导演、镜头、分镜或媒体资产并说明修改意图，AI 自动定位影响范围、生成强类型 ChangeSet、校验、修复、提交工作草稿并选择性重跑。普通修改不要求逐节点确认或手工同步；人工编辑只作为高级兜底，正式发布仍由用户决定。

## 架构

NarrativeOS 采用安全 Electron 桌面壳、独立 Production Kernel 和隔离 AI Runtime 的本地优先架构：

```text
React Renderer
  ↓ 具名白名单 API
Electron Preload
  ↓ 运行时校验 IPC
Electron Main
  ├─ 窗口、安全策略、凭据与进程监督
  ├─ DSH Headless Runtime
  └─ KernelClient
       ↓ Electron Utility Process
Production Kernel
  ├─ CommandBus / QueryBus
  ├─ Workspace & Project
  ├─ Narrative
  ├─ Production
  ├─ Artifact / Execution / Library
  └─ SQLite + Artifact Store
```

项目数据保存在 `projects/<projectId>.nosproj/` 中。每个项目拥有独立的 `project.sqlite`、清单、Artifact 对象区和迁移记录；聊天记录、模型输出和外部执行状态都不是项目事实真源。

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

- [`docs/project-analysis-2026-08-30.md`](docs/project-analysis-2026-08-30.md)：当前产品、技术架构、进度、风险与下一步建议；
- [`docs/c-end-e2e-acceptance-2026-08-31.md`](docs/c-end-e2e-acceptance-2026-08-31.md)：真实 Electron C 端全链路验收、修复记录与当前进度；
- [`docs/one-click-pipeline-research-2026-08-31.md`](docs/one-click-pipeline-research-2026-08-31.md)：Toonflow、同类产品与一条龙可编辑创作流水线的深度调研和实施方案；
- [`docs/story-knowledge-graph-plan-2026-08-31.md`](docs/story-knowledge-graph-plan-2026-08-31.md)：人物关系、本体、时态故事图、认知账、七类连续性和 Pipeline 接入方案；
- [`prototypes/README.md`](prototypes/README.md)：静态 UI 原型说明；
- [`prototypes/narrative-workbench/index.html`](prototypes/narrative-workbench/index.html)：叙事工作台视觉原型。

## 当前优先级

1. 以 Clean Break 重建 Story Knowledge Kernel，统一人物、关系、事件、状态、认知、七账和确定性约束，不建设旧 Schema 兼容层或双写路径；
2. 用新的 Story Knowledge Workbench 完成知识图编辑、冲突处理、Canon Diff 和影响预览；
3. 建立 Artifact 事实依赖 DAG 与固定 Canon Revision 的持久化一条龙编排器，再完成全场景导演、镜头、分镜和重启恢复验收；
4. 打通“正式分镜 → ComfyUI → 输出 Artifact → Candidate → 人工采用”的真实图片生成闭环；
5. 再扩展视频、音频、时间线、成片导出和发行增长能力。
