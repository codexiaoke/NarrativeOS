# ADR-0008 使用隔离 Agent Host、Pi Agent Core 运行时与 Kernel Tool Gateway

- 状态：Superseded
- 日期：2026-08-23
- 最近修订：2026-08-24
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0016、TASK-0059
- 替代：None
- 被替代：ADR-0023

## Revision history

- 2026-08-23：接受隔离 Agent Host、`AgentRuntimePort` 与 Kernel Tool Gateway，初始默认运行时为 LangGraph；
- 2026-08-24：在 Agent Host 尚未实现、没有 Schema 或数据需要迁移时，经用户明确决策把默认运行时修订为 Pi Agent Core。隔离进程、Kernel Tool Gateway、Capability、Proposal/Candidate 与显式 Adoption 等原有边界继续有效。

## Context

NarrativeOS 需要研究、拆解、续写、分镜、视觉设计、生产编排和质检等多类 Agent。它们会消费版本化指令与上下文、检索故事事实、提出项目变更并调用受控领域工具。DSH 可以继续作为交互入口，但其 Session 不是项目事实真源，也不能成为唯一运行时。

Kernel 已负责确定性 Workflow、版本锁定、权限、审批、预算、恢复、候选采用和正式记录。若同时把流程图、检查点和恢复语义交给通用 Agent 编排框架，就会形成两个流程控制面。NarrativeOS 需要的是一个足够小、可替换的模型与工具循环，而不是第二个业务工作流引擎。

若直接在 Electron Renderer、Main 或 Production Kernel 内运行模型 SDK、Agent Runtime 和第三方 Tool，会扩大密钥、文件、数据库和进程崩溃的影响面。Pi 官方也明确说明其运行时不提供文件系统、进程、网络或凭据权限的内建限制，默认继承启动进程权限；因此 Pi 不能被当作安全边界，必须置于隔离 Agent Host，并只能获得 NarrativeOS 显式注入的受控工具。

## Decision drivers

- 安全：模型和第三方代码不能直接获得项目文件、数据库、密钥、Shell、任意网络或通用 IPC；
- 单一真源：Kernel 独占确定性 Workflow、正式状态、权限、审计、候选和采用；
- 能力匹配：运行时支持模型调用、Tool Calling、事件流、转向、后续消息与取消即可；
- 可替换性：Agent Runtime、模型 Provider、DSH 和 MCP 都能在项目自有 Port 后替换；
- 可靠性：Agent Host 可崩溃和重启，正式 Run、Tool 调用与外部 Operation 仍可对账；
- 成本与性能：按任务选择模型、预算、上下文和并发，不把整个项目注入模型；
- 开发效率：复用成熟的 Agent Loop，不重复建设模型流式、Tool Calling 和消息循环，也不引入重叠的图编排与 Checkpoint 体系。

## Options considered

### Option A：隔离 Agent Host + Pi Agent Core Adapter + Kernel Tool Gateway

Pi Agent Core 只负责模型/工具循环、事件流、运行中转向、后续消息和取消；Kernel Workflow 决定何时运行哪个 Agent、允许哪些工具以及结果如何验证和采用。它与现有架构职责重叠最少，但 NarrativeOS 必须自行维护正式持久化、重建、审批和确定性流程。

### Option B：隔离 Agent Host + LangGraph Runtime

LangGraph 能表达图、分支、中断和 Checkpoint，但这些能力与 Kernel 已拥有的确定性 Workflow、DurableOperation、审批和恢复语义重叠。即使将其隔离，也容易出现 Graph State 与项目正式 Run 状态的双向映射和双重调试成本，因此不作为默认运行时。

### Option C：Pi Agent Core 直接嵌入 Production Kernel

部署更少，但会把第三方依赖、长耗时模型调用和工具循环放入可信业务核心的故障域，也更容易让运行时获得 Repository 或文件能力，不采用。

### Option D：从零自研 Agent Loop

控制力最大，但会重复实现 Provider 流式、Tool Calling、消息状态、取消和事件生命周期；这些并非 NarrativeOS 的差异化领域能力，不采用。

### Option E：只使用 DSH 或单轮模型调用

适合早期交互，但无法稳定覆盖流式 Tool Calling、运行中修正、取消、受控多轮和多种产品入口，不采用。

## Decision

新增可选的 `apps/agent-host` Utility Process，由 Electron Main 监督启动、健康检查、退避和重启。Agent Host 是隔离的半可信执行面，只承载模型适配、锁定上下文消费、Agent Loop 和 Tool 请求；不承载领域规则，不直接访问 Electron、项目 SQLite、Artifact Store、Keychain、ComfyUI、DSH 内部状态或项目目录。

定义项目自有的稳定 `AgentRuntimePort`。首个默认 Adapter 为 `PiAgentRuntimeAdapter`，使用 `@earendil-works/pi-agent-core`；需要统一多 Provider 时，可在独立 `ModelProviderPort` Adapter 内评估 `@earendil-works/pi-ai`。第三方包版本必须精确锁定，Pi 类型、消息和 SDK 错误不能进入 Domain、Kernel 或公共 IPC/Tool Contract。

NarrativeOS 只使用 Pi Agent Core，不引入 Pi Coding Agent 作为产品业务运行时，也不注册任何由 Pi 包或宿主提供的通用 `read`、`write`、`edit`、`bash` 或其他文件、Shell、网络代理工具。Pi 的 Tool 列表由每个 Kernel Workflow 节点和短期 Capability 共同生成，默认为空，禁止从用户目录、项目文件、扩展或运行时配置自动发现能力。

Pi Agent Core 可以负责：

- 模型/工具循环与 Provider 流式事件适配；
- `steer`、`followUp` 和 cooperative abort 等运行中控制；
- Tool 调用前后 Hook，用于协议转换、追踪和结果回送；
- 单次运行内的消息状态和只读查询并发；
- 将第三方事件归一为 NarrativeOS 版本化 Agent Host 事件。

Pi Agent Core 不负责：

- Kernel 的 Workflow Definition、节点状态、预算、审批、重试、恢复或 DurableOperation；
- Ontology、Story Graph、Source/Target Canon、记忆检索和 Context 编译；
- `AgentRun`、`AgentAttempt`、`AgentTurn`、`ToolInvocation`、`ApprovalRequest`、`Candidate`、`Adoption` 或正式领域版本的事实所有权；
- Tool 权限、输入/输出 Schema、幂等、风险分级和业务错误的权威校验；
- 把模型输出、工具成功或 Pi Session 自动晋升为正式项目事实。

Kernel 中的类型化 Workflow 在每个节点锁定 Baseline/Release、ContextSnapshot、CompiledPrompt、AgentPreset/Skill、模型策略、预算、允许工具和输出契约。Agent Host 只执行当前节点；需要跨角色协作时由 Kernel 创建可追踪的后续节点或子 Run，不允许 Pi 自由派生拥有更宽权限的 Agent。

Agent Host 的每次业务调用都经过 Production Kernel `ToolGateway`。工具按影响分为：

1. `QueryTool`：只读、分页、范围受限；
2. `ProposalTool`：创建候选或变更提案，不修改正式事实；
3. `CommandTool`：转换为正式领域 Command，经过验证、授权、审批和审计；
4. `JobTool`：创建耐久任务意图，不在 Agent Host 内直接运行外部生产。

每个 Tool 都有 NarrativeOS 拥有的稳定名称、独立契约版本、运行时输入/输出 Schema、权限范围、数据分类、风险等级、幂等策略、审批策略、超时和结果大小限制。Pi-facing Tool 描述只是当前运行的 Adapter 投影；Kernel 对每次调用重新解析和校验，不能信任模型参数、Pi Hook 或 Agent Host 的校验结果。MCP 仅作为外部扩展 Adapter，不是内部领域契约真源。

具有正式写入、候选写入、外部副作用或顺序依赖的 Tool 一律串行执行。只有被契约显式标记为无副作用、相互独立并有界的 `QueryTool` 才可并行；不能仅依据模型一次返回多个 Tool Call 就推断可并行。

Kernel 保存正式的 `AgentRun`、`AgentAttempt`、`AgentTurn`、`ToolInvocation`、审批、锁定 Snapshot、预算使用和采用结果。Pi 的消息列表、队列、流式中间态和可选 Session Backend 都是 Agent Host 运行时状态，不直接连接项目数据库，也不构成独立 current。重启后由 `AgentRuntimeRehydrator` 从 Kernel 的正式记录、未完成节点与锁定快照构造新的 Pi Context；无法无歧义恢复时显式标记 interrupted/failed 或请求用户决策，不能猜测完成。

`SimpleModelRuntime` 可以作为同一 Port 的最小、无工具或单轮 Adapter；DSH 通过独立入口映射为相同的 Run 与 Tool 记录。两者都不能绕过 Kernel Workflow、Tool Gateway 和 Adoption。

## Capability and secret model

Main 或 Kernel 为单次 Agent Run/节点签发短期 Capability Token，至少约束用户、Workspace、Project、Run、节点、Tool、对象范围、数据分类、到期时间和已获审批。Agent Host 只能请求票据允许的 Tool；Kernel 每次重新验证，不能信任 Agent 自报权限。

数据库只保存 `CredentialRef`。OS-backed 凭据由 Main 的 Credential Broker 按已批准 Provider 和操作即时解析，并尽可能以短期令牌或单次调用形式提供给受信任 Provider Adapter；允许 `safeStorage` 在用户配置目录保存由系统密钥保护的固定密文，但禁止不安全后端和明文降级。Renderer 只能通过具名能力单向提交用户当前输入，不能读取或恢复已保存密钥；密钥不得进入模型上下文、Tool 参数、Pi 消息/Session、项目文件、Artifact 或日志。

子 Run 继承不可变的最小 `ContextSnapshot` 和收窄后的 Capability，必须声明 `parentRunId`，并受模型、Token、费用、时间、深度、并发和 Tool 范围限制。运行时不能提升权限、共享可变内存或传递数据库连接。

## Consequences

### Positive

- Pi Agent Core 的 Agent Loop、Tool Calling、事件流、转向和取消能力可复用，同时不建立第二个流程编排真源；
- Agent、UI、DSH 和插件共享 Kernel Command Bus、权限、审计与采用语义；
- 模型或 Agent Runtime 崩溃不会直接破坏项目数据库和桌面 UI；
- 简单任务可使用 SimpleModelRuntime，复杂度按需增加；
- Agent 结果默认是 Proposal 或 Candidate，只有拥有上下文的显式 Command 才能成为正式项目事实。

### Negative

- NarrativeOS 必须实现自己的确定性 Workflow、Run 持久化、重建和审批衔接，不能依赖 Pi Session 代替；
- 多一个进程与内部协议，需要监督、追踪、背压和重启对账；
- Pi 事件、Tool 和 Provider 语义仍需经过 Adapter 与项目契约归一化；
- 类型化 Tool、Capability 和串并行策略增加前期设计与测试工作。

### Risks and mitigations

- Pi 默认继承进程权限且无内建权限系统 → 独立 Utility Process、最小操作系统权限、无项目路径/密钥、空工具默认和 Kernel 每次鉴权；
- 通用编码工具形成文件/Shell 旁路 → 只依赖 Agent Core，不注册任何 Pi 包或宿主提供的 read/write/edit/bash 或任意执行工具；
- Pi 消息或 Session 成为第二真源 → Kernel 保存正式 Run/Turn/Tool 记录，运行时状态仅有界保留并可重建；
- Tool Gateway 变成通用远程代码执行 → 只注册显式业务 Tool，禁止任意命令、SQL、路径和网络代理；
- Prompt injection 诱导高风险操作 → 不可信来源分层、Capability 收窄、高风险 Command 人工审批；
- 多 Tool 并发导致写入乱序 → 写入/副作用工具强制串行，只有契约声明的纯 Query 可并行；
- Pi API、包命名或 Provider 行为变化 → 精确锁版、Adapter 隔离、升级评审和运行时契约一致性测试；
- 第三方类型渗入领域层 → 所有交互经过项目自有 Port/Contract，依赖规则阻止反向导入；
- Agent Host 不可用 → 手工 UI 和 Kernel Command Bus 继续可用，未完成 Run 显式恢复或失败。

## Implementation constraints

- Agent Host 与 Kernel 使用版本化、运行时校验的内部协议和关联追踪 ID；
- Renderer 只能订阅脱敏后的 Agent 事件，不接收 Provider Key 或完整私密上下文；
- Context Compiler 在 Kernel 形成已授权快照，Agent Host 不自行遍历项目或知识图谱；
- `PiAgentRuntimeAdapter` 在边界内转换 Tool Schema、消息、事件、Stop Reason 和 Error，公共协议不暴露 Pi 类型；
- 每次运行只注册 Workflow 节点允许且 Capability 覆盖的工具，默认工具集为空；
- Tool 返回稳定业务错误码；模型可根据可恢复性修正参数、请求审批或请求用户输入；
- CommandTool 的幂等键由 Run、节点、Tool、参数规范哈希和用户意图共同确定；
- Agent abort 只停止当前 Agent Loop 和未提交 Tool 请求，不自动取消已提交 Command 或 DurableOperation；
- AgentPreset、Skill、ToolPolicy、模型、ContextSnapshot、运行时 Adapter 版本和输出必须可回放关联；
- 高风险能力包括删除、覆盖、发布、付费、数据出境、密钥/权限和外部写入，默认要求显式审批；
- 流式事件有序、有界、支持取消和断线重连，UI 慢消费者不能阻塞 Agent Host；
- 不允许 Runtime 直接把自由文本写入正式领域表，必须先解析为 Proposal/Candidate 或类型化 Command；
- 安装依赖必须审查许可证、生命周期脚本、传递依赖和打包结果；实现 Task 选择并精确锁定经过验证的版本。

## Validation

- 安全测试证明 Agent Host 无法直接打开项目数据库、项目路径、任意文件、Keychain、Shell 和任意网络代理；
- 启动后的 Pi Tool Registry 不包含 read/write/edit/bash 或未被当前节点授权的工具；
- 契约测试覆盖 Tool Schema 二次校验、版本协商、Capability 拒绝、审批、幂等和稳定错误码；
- 并发测试证明 Proposal/Command/Job 和有顺序依赖的 Tool 串行，只有显式纯 Query 可并行；
- 流式、steer、followUp、abort 和 Agent Host 崩溃测试不会重复执行 Command 或外部 Job；
- Agent Host 重启可从 Kernel 正式记录与锁定 Snapshot 重建；不能恢复时产生显式状态而非静默续跑；
- Agent Host 不可用时，项目事实、已创建 Operation 和手工 UI 保持可用；
- Provider 替换不改变 AgentRuntimePort、Tool Contract 或领域模型；
- 模型输出和 Tool success 不会自动创建正式 Version、Adoption 或 Release；
- 注入测试覆盖恶意素材、网页、Prompt Fragment 和 Tool 输出。

## Revisit conditions

- Pi Agent Core 的 API 稳定性、资源占用或升级成本无法满足桌面端预算；
- Kernel Workflow 被证明无法表达必要的长流程，且有证据表明引入图运行时不会形成第二真源；
- 多用户远端执行成为主路径，需要把 Agent Host 演进为独立服务；
- Tool 数量和第三方生态需要标准化分发，再评估 MCP 是否成为更主要的外部边界；
- 本地模型或高风险第三方 Tool 需要比 Utility Process 更强的容器、虚拟机或操作系统沙箱。

## References

- [Pi Agent Harness 官方仓库](https://github.com/earendil-works/pi)
- [`@earendil-works/pi-agent-core` 官方包](https://www.npmjs.com/package/@earendil-works/pi-agent-core)
- [Pi 安全边界说明](https://github.com/earendil-works/pi/security)
