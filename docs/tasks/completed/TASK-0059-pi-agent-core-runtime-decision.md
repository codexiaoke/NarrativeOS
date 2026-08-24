# TASK-0059 Pi Agent Core 运行时决策修订

状态：Done

## 1. Goal

修订 ADR-0008，把 NarrativeOS 隔离 Agent Host 的默认 Agent Runtime 从 LangGraph 收敛为 Pi Agent Core，同时保持 Kernel 对确定性 Workflow、领域工具、权限、持久化和候选采用的唯一所有权。

## 2. Source requirements

- 用户明确决策：NarrativeOS 使用 Pi Agent Core，并授权直接修改 ADR-0008；
- Accepted ADR：ADR-0002、ADR-0003、ADR-0004、ADR-0007、ADR-0008、ADR-0009、ADR-0013；
- 架构文档：`system-overview.md`、`process-model.md`、`generative-iteration-and-review.md`、`dependency-rules.md`；
- 工程规范：`electron-security.md`、`ipc-contracts.md`；
- 关联任务：TASK-0016。

## 3. Context

ADR-0008 当前选择隔离 Agent Host，并把 LangGraph 作为复杂 Agent 的默认运行时。然而 Kernel 已被明确设计为确定性 Workflow、审批、恢复、预算、正式记录和采用的事实所有者；再次引入 LangGraph 的图状态与 Checkpoint 会造成双重编排与双重恢复语义。Pi Agent Core 更适合作为 Agent Host 内部的模型/工具循环适配器，但它的消息状态、工具 Schema 和执行权限仍不能成为 NarrativeOS 的业务真源或安全边界。

当前仓库尚未创建 `apps/agent-host`，也未引入 LangGraph、Pi Agent Core 或 Agent Runtime Contract，因此本任务可以在实现前完成架构修订，不需要代码兼容或数据迁移。

### 3.1 上游设计就绪检查

- [x] Agent Runtime、确定性 Workflow、Tool Gateway、模型 Provider 和领域命令是正交职责，不合并为万能 Agent 框架；
- [x] Kernel 拥有正式 Workflow、AgentRun、权限、审计、Candidate 与 Adoption；Agent Host 只拥有可丢弃、可重建的运行时循环；
- [x] 稳定 Run/Turn/Tool Invocation 身份和协议版本由 NarrativeOS 契约定义，Pi 的内部消息/类型不进入公共契约；
- [x] Source / Target / Current 仍由 Narrative 与 Context Compiler 隔离，运行时不得自行改写或推断 current；
- [x] 当前无 Agent Host 实现、Schema 或公共 Contract，无数据迁移；回退只需再次修订默认 Adapter 决策；
- [x] Prompt、Context、检索、知识图谱、媒体生产和下游资产继续由既有 Snapshot、Tool、Proposal/Candidate 与 Adoption 边界约束；
- [x] 用户授权直接修订 ADR-0008，本任务负责同步当前权威架构和工程规范。

## 4. In scope

- 直接修订并重命名 ADR-0008，记录从 LangGraph 到 Pi Agent Core 的决策历史；
- 定义 Pi Agent Core 在隔离 Agent Host 中的职责、禁止能力、适配边界、状态恢复和工具执行规则；
- 明确 Kernel Workflow、Context Compiler、Ontology/Graph、Tool Gateway、权限、Candidate/Adoption 与持久化仍是权威边界；
- 同步文档索引、系统总览、进程模型、安全、IPC、数据真源和依赖规则中的当前运行时表述；
- 记录未来实现切片必须验证的安全、恢复、流式、取消、工具并发和 Provider 可替换性门禁。

## 5. Out of scope

- 创建 `apps/agent-host`、安装 Pi 依赖或实现 AgentRuntimePort；
- 实现 Agent 工具、模型 Provider、Prompt/Context Compiler、持久化、UI 或数据库 migration；
- 修改 Kernel 领域模型、公共 Contract、既有 migration 或历史 Task 完成证据；
- 恢复或推进 P0 自动实施目标。

## 6. Architecture constraints

- Pi Agent Core 只能存在于隔离 Agent Host 的 Adapter，第三方类型不得进入 Domain、Kernel 或公共契约；
- Pi 只执行当前 Kernel Workflow 节点允许的模型/工具循环，不拥有流程、项目事实、正式状态或采用权；
- 不启用通用 Shell、文件、编辑、网络、SQL 或 MCP 旁路工具；所有业务能力经过 Kernel Tool Gateway；
- Agent Host 不直接访问 Electron、SQLite、Artifact Store、Keychain、ComfyUI、DSH 或项目目录；
- Kernel 必须在每次 ToolCall 上重新校验版本化 Schema、Capability、风险、审批、幂等和结果范围；
- 运行时消息和 Provider 状态可丢弃，必须能从 Kernel 正式记录与锁定 Snapshot 重建。

## 7. Acceptance criteria

- [x] ADR-0008 的标题、选项、Decision、Consequences、Risks、Implementation constraints、Validation 和 Revisit conditions 均以 Pi Agent Core 为默认运行时；
- [x] ADR 保留 2026-08-24 的修订记录，并明确 LangGraph 未实现即被替换；
- [x] 当前权威文档不再把 LangGraph 描述为 NarrativeOS 已选或默认运行时；
- [x] Pi Agent Core 不成为第二个 Workflow、记忆、权限、知识图谱、工具契约或业务事实真源；
- [x] 未来实现门禁覆盖进程隔离、内置编码工具禁用、工具权限拒绝、顺序写入、流式/取消、重启重建和 Provider 可替换性；
- [x] Markdown 格式、链接和 `git diff --check` 通过，变更不包含无关文件。

## 8. Allowed changes

- 允许修改：ADR-0008、`docs/INDEX.md` 和受影响的当前架构/工程规范；
- 允许新增：本 Task Spec；允许重命名 ADR-0008 文件以反映新决策。

## 9. Forbidden changes

- 不允许修改：应用代码、包清单、锁文件、数据库、migration、公共 Contract、历史 Task 完成证据；
- 不允许提交：`.codegraph/`、`NarrativeOS_功能需求明细.md` 或生成缓存；
- 不允许把 Pi 的通用编码工具、进程权限或内部状态直接暴露给项目。

## 10. Validation

- 单元测试：不适用，本任务不改运行时代码；
- 契约/集成测试：不适用，本任务不改契约；
- 类型与静态检查：Markdown Prettier、链接/残留术语检索、`git diff --check`；
- 构建或冒烟测试：不适用，纯文档架构决策；
- 人工验收：逐项核对 ADR 与既有 Kernel/Agent/Tool/安全边界无冲突。

## 11. Data, security and migration

- 数据变更：None；当前没有 Agent Host 数据或依赖需要迁移；
- 权限/隐私影响：强化边界；Pi 不被信任为权限执行点，也不直接获得项目文件、凭据或通用系统能力；
- 回退方案：在实现前通过新的显式 ADR 修订默认 Runtime Adapter；不涉及数据回滚。

## 12. Open questions

Pi Agent Core 的精确依赖版本、Provider 组合、内部进程协议和首个垂直切片，在后续实现 Task 中通过 POC 与契约测试确定；不影响本次运行时职责决策。

## 13. Completion evidence

- 修改摘要：ADR-0008 已从 LangGraph 默认运行时修订为隔离 Agent Host 内的 `PiAgentRuntimeAdapter`，并重命名文件；同步更新文档索引、系统总览、进程模型、数据真源、依赖方向、Electron 安全和 IPC 契约规范；
- 验收映射：ADR 明确 Pi 只拥有模型/工具循环、事件流、steer/followUp/abort 和 Adapter 内运行时状态；Kernel 继续拥有 Workflow、Ontology/Graph、Context、正式 Run/Turn/Tool、权限、预算、Candidate/Adoption 和持久化；工具默认空集，禁止通用 read/write/edit/bash，写入/副作用工具强制串行；
- 执行的验证及结果：受影响 Markdown Prettier 检查通过；全仓 `pnpm lint` 通过；旧 ADR 路径不存在且新路径/索引链接存在；当前权威 architecture/standards/index 中 LangGraph 默认值残留检索为空；Pi Agent Core/Adapter 引用检索符合预期；`git diff --check` 通过；
- 未执行验证和原因：未运行类型检查、单元测试、构建和 Electron 冒烟；本任务只修改 Markdown 架构决策，不改应用代码、依赖、Contract、Schema 或打包配置；
- 已知限制：尚未创建 `apps/agent-host`、安装 `@earendil-works/pi-agent-core`、确定精确依赖版本或实现运行时/工具契约；这些必须在新的实现 Task 中通过 POC、安全与恢复测试完成；
- Commit：`90dca39`、`640d8ed`。
