# TASK-0060 Story Architect Agent 首个生成闭环

状态：Completed

## 1. Goal

实现 NarrativeOS 第一个可运行、可扩展的 Story Architect Agent 垂直切片：基于锁定的故事、本体与图谱上下文，通过隔离 Pi Agent Core 运行时生成故事核心修订候选，并由用户显式采用为新的 StoryDesignVersion 与 StoryBaseline。

## 2. Source requirements

- 用户明确要求：先实现故事模块 Agent；Agent 必须通用、可扩展、可维护并按模块组织，不能堆入单一大文件或万能目录；
- Accepted ADR：ADR-0002、ADR-0003、ADR-0004、ADR-0006、ADR-0007、ADR-0008、ADR-0010、ADR-0011、ADR-0013；
- 架构文档：`narrative-design-and-memory.md`、`generative-iteration-and-review.md`、`process-model.md`、`dependency-rules.md`；
- 模块文档：`narrative-foundation.md`；
- 关联任务：TASK-0030～TASK-0033、TASK-0058、TASK-0059。

## 3. Context

当前 Narrative 已实现 StoryDesign/StoryBaseline、锁定 Ontology、Temporal Story Graph、WorldState、PlotPlan 与 Story Workspace，但没有 Agent Host、Pi Runtime、AgentPreset/CompiledPrompt/ContextSnapshot、AgentRun/Attempt、生成 Candidate 或显式故事采用闭环。故事工作台右侧仍明确显示“故事 Agent 尚未接入”。

首个切片必须证明完整边界，而不是只放一段 Prompt 或让 Renderer 直接请求模型：Kernel 编译不可变上下文与 P0–P6 Prompt，隔离 Agent Host 只运行 Pi Agent Core，输出经 Kernel 复验后登记 Candidate；用户采用时 Narrative 才创建正式新版本。当前尚无 Credential Broker，因此首版 Provider 只允许无需密钥的本机 loopback OpenAI-compatible 服务，云 Provider/BYOK 不以明文或环境变量临时绕过。

### 3.1 上游设计就绪检查

- [x] Agent Runtime、Prompt/Context 编译、Provider、Tool/Output Contract、故事 Candidate 与正式 Adoption 是正交职责；
- [x] Library/平台拥有 AgentPreset 与编译基础，Narrative 拥有故事候选和 StoryDesign/Baseline 采用，Agent Host 不拥有项目事实；
- [x] AgentPreset、Prompt、ContextSnapshot、Run、Attempt、Candidate、StoryDesignVersion 与 StoryBaseline 均使用稳定身份和不可变版本/快照；
- [x] ContextSnapshot 强制锁定 Target Canon、StoryBaseline、branch/reality frame 与 Ontology；不读取或覆盖 Source Canon；
- [x] 新增严格递增 Project migration；当前没有旧 Agent 数据，迁移只扩展，不修改既有 migration；回退可停止 Agent Host并保留既有正式故事版本；
- [x] Prompt、AI、图谱/记忆、剧情和下游资产影响已评估：候选不改变正式事实，采用创建新 Baseline 并保留血缘；
- [x] ADR-0007、ADR-0008 与 ADR-0013 已覆盖本切片，无需新增 ADR。

## 4. In scope

- 新建模块化 `apps/agent-host`，实现项目自有 `AgentRuntimePort` 的 Pi Agent Core Adapter；
- 新建版本化内部 Agent Host 协议与 Main 受控反向路由，Main 只监督/转发，不承载工作流；
- 支持仅 loopback 的 OpenAI-compatible Provider 配置、运行时校验、流式收集、超时和取消；
- 在 Kernel 增加模块化 Agent Orchestration 基础与 Narrative Story Agent 子模块，不在单文件集中实现；
- 内置、版本化 Story Architect AgentPreset/Skill/ContextPolicy/ToolPolicy/OutputContract 种子；
- 编译并保存不可变 CompiledPrompt/ContextSnapshot，锁定 StoryBaseline、Target Canon、Ontology、WorldState/PlotPlan 摘要、用户指令和 P0–P6 层来源；
- 保存 AgentRun、AgentAttempt、StoryCoreCandidate、状态、错误码、Token 摘要和 Provenance；
- 异步启动故事 Agent，查询运行/候选状态，支持取消、拒绝与显式采用；
- 采用时验证 base StoryBaseline 乐观并发，创建新的 StoryDesignVersion、StoryBaseline、Adoption、Audit 与 Outbox，保留旧版本；
- Story Workspace AI 面板提供本机 Endpoint/Model、用户目标、运行状态、候选 Diff、采用/拒绝/重试；
- 增加领域、契约、迁移、集成、进程 Adapter 与 React 行为测试，更新模块文档。

## 5. Out of scope

- 云 Provider、API Key、OAuth、Keychain Credential Broker 和数据出境审批；
- 让 Agent 直接创建/修改/删除 Story Entity、Event、Assertion、PlotPlan、剧本或 Production 对象；
- 通用 Shell、文件、网络代理、Pi Coding Agent、自动扩展发现、MCP 或第三方插件；
- 多 Agent/子 Run、Agent 辩论、自动循环修复、长期自主运行；
- 完整 Prompt Studio、跨项目 Prompt Library UI、模板市场或自动 Prompt 优化；
- 自动采用、静默覆盖、Source Canon 改写或下游自动重生成。

## 6. Architecture constraints

- Renderer 只调用 Preload 具名能力，不接触 Node、Pi、Provider SDK、数据库、绝对路径或内部协议；
- Main 只监督 Agent Host 和路由版本化消息，不决定 Prompt、候选、采用或重试语义；
- Agent Host 不访问 SQLite、项目目录、Artifact Store、Keychain、ComfyUI、DSH 或 Narrative 内部代码；
- `@earendil-works/pi-agent-core` 与 `@earendil-works/pi-ai` 只存在于 Agent Host Adapter，第三方类型不得进入公共契约、Kernel Domain 或 Renderer；
- Pi 工具集默认空，只注册当前 OutputContract 的结构化完成工具；不注册 read/write/edit/bash 或任意通用系统能力；
- Kernel 保存正式 Prompt/Context/Run/Attempt/Candidate/Adoption；Pi 消息和流式中间态不是事实真源；
- 所有外部输入在 Agent Host 与 Kernel 两侧重复运行时校验；模型文本和 Tool 参数始终不可信；
- 新模块使用公开入口与 Port/Adapter 依赖，禁止跨模块内部路径和万能 Agent Service。

## 7. Acceptance criteria

- [x] 已初始化故事可从 AI 面板输入目标、本机 Endpoint 和 Model，启动 Story Architect Run，启动命令快速返回且 UI 可轮询状态；
- [x] Agent Host 使用 Pi Agent Core，进程与 Kernel/Renderer 隔离，Provider URL 只允许 `http://localhost`、`127.0.0.1` 或 `[::1]`；
- [x] CompiledPrompt 明确记录 P0–P6 层、AgentPreset/Skill/Policy 版本、Target Canon、StoryBaseline、Ontology、图谱/剧情摘要和内容哈希；
- [x] Pi 只能提交满足 StoryCoreCandidate OutputContract 的标题、logline、themeDirection 与 rationale；非法或自由文本输出不能成为 Candidate；
- [x] Run/Attempt/Candidate 持久化且可查询；进程/Provider 故障产生安全稳定错误，重启发现 active Run 时显式标记 interrupted，不伪造成功；
- [x] 候选生成、拒绝和取消不改变 StoryDesign、StoryBaseline、Story Graph 或 PlotPlan；
- [x] 用户采用 Candidate 后创建新的 StoryDesignVersion 和 StoryBaseline，保存父版本/Run/Prompt/Context/Adoption 血缘；base Baseline 变化返回稳定冲突；
- [x] Agent Host 无项目文件/数据库能力，Tool Registry 不包含通用编码工具，Main/Renderer 不获得完整私密 Prompt 或 Provider 内部错误；
- [x] Story Agent/Prompt/Runtime/Provider/协议/持久化/UI 按职责拆分，新增角色或 Provider 不需要修改 Pi 核心循环；
- [x] 受影响测试、全仓格式、lint、typecheck、全量测试、桌面 package 与真实本机 Provider 冒烟或等价 Fake 集成通过。

## 8. Allowed changes

- 允许新增：`apps/agent-host` 及对应 package/config/test；
- 允许修改：`apps/kernel` 的 Agent 平台与 Narrative 模块、workspace-project 新 migration/备份识别、`packages/contracts` 内外部契约、desktop Main/Preload/Renderer/Forge 配置、模块文档、本 Task Spec；
- 允许依赖：精确锁定并审查后的 `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`，仅加入 Agent Host。

## 9. Forbidden changes

- 不允许修改既有 migration、旧 StoryDesign/StoryBaseline/Graph/Plot 历史记录或旧 Release；
- 不允许让 Agent Host、Main、Renderer 直接打开项目 SQLite 或绕过 Kernel Command Bus；
- 不允许把 Agent 角色硬编码为复制的运行时类，或把所有功能堆进单一文件/目录；
- 不允许使用环境变量、配置文件或日志保存 API Key；
- 不允许提交 `.codegraph/`、`NarrativeOS_功能需求明细.md`、用户数据或生成缓存。

## 10. Validation

- 单元测试：Prompt/Context 编译、Hash、状态机、OutputContract、URL 安全、Adoption 冲突；
- 契约/集成测试：Agent Host 内部协议、Pi Adapter Fake Stream、Kernel SQLite migration/Run/Candidate/Adoption、Main 路由、Preload；
- 类型与静态检查：受影响 Prettier、全仓 `pnpm lint`、`pnpm typecheck`；
- 构建或冒烟测试：全仓 `pnpm test`、desktop package、Agent Host 资源存在与进程生命周期；
- 人工验收：本机 OpenAI-compatible Provider 可生成候选，故事工作台比较并采用后刷新到新 Baseline。

## 11. Data, security and migration

- 数据变更：新增 `0024_project_story_architect_agent` Project migration，扩展 Agent/Prompt/Context/Candidate/Adoption 与 StoryDesign lineage，不修改历史 migration；
- 权限/隐私影响：首版只允许本机 loopback Provider，无 Key；上下文按锁定 Target Canon 最小化，日志只记录 ID/Hash/Token/状态；
- 回退方案：停止/移除 Agent Host 和 UI 入口；新增表与新 StoryDesign/Baseline 历史可保留，旧版本仍可读取，禁止回滚删除已采用历史。

## 12. Open questions

云 Provider/BYOK、完整 Prompt Studio、Story Entity/Graph/Plot ProposalTool 和子智能体在后续独立 Task 中实现；不阻塞本机 Story Core Agent 首闭环。

## 13. Completion evidence

- 修改摘要：新增模块化 `apps/agent-host`、Pi Agent Core Adapter、Protocol v20 内部运行时契约、Kernel Context/Prompt 编译与 Story Agent 生命周期、`0024` migration、Desktop 进程路由/Preload/IPC/AI 面板，以及显式候选采用的 StoryDesign/StoryBaseline 版本闭环；
- 验收映射：真实 Pi 结构化 Tool 测试覆盖 OutputContract；Kernel SQLite 集成测试覆盖 P0–P6 锁定、Run/Attempt/Candidate、幂等、拒绝/取消不改正式状态和 Adoption 血缘；Desktop 测试覆盖启动、轮询、比较和显式采用；打包冒烟覆盖 Agent Host 与 Kernel 独立启动、重启和退出；
- 执行的验证及结果：tracked files Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过；`pnpm package` 通过并构建 Agent Host；`pnpm smoke` 通过且打包应用报告 Protocol v20、Agent Host ready/stopped；Pi Adapter 使用本机 Fake OpenAI SSE Provider 的真实 Core Tool 循环通过；
- 未执行验证和原因：`127.0.0.1:11434` 当前没有运行 Ollama/LM Studio，因此未执行人工真实模型质量验收；由真实 Pi Core + Fake OpenAI-compatible 流覆盖协议和结构化执行等价路径，模型内容质量留给用户连接本机模型后验收；
- 已知限制：本切片只生成 Story Core 候选；尚无云 Provider/BYOK、图谱/剧情 CRUD ProposalTool、Prompt Studio、子智能体或自动采用；
- Commit：`2038282`、`cbc412b`、`f51dd7f`、`3c421c1`、`2a1d7d1`、`a0c2795`、`cee66b9`、`c569495`、`0385728`。
