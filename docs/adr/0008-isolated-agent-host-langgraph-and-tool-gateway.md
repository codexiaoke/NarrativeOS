# ADR-0008 使用隔离 Agent Host、LangGraph 运行时与 Kernel Tool Gateway

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0016
- 替代：None
- 被替代：None

## Context

NarrativeOS 需要研究、拆解、续写、分镜、视觉设计、生产编排和质检等多类 Agent。它们会使用大量版本化指令、检索故事事实、调用项目命令，并在长流程中暂停、审批、恢复和派生子 Agent。DSH 可以继续作为交互入口，但其 Session 不是项目事实真源，也不能成为唯一运行时。

若直接在 Electron Renderer、Main 或 Production Kernel 内运行模型 SDK、LangGraph 和第三方 Tool，会扩大密钥、文件、数据库和进程崩溃的影响面。若让 LangGraph 节点直接修改项目数据库，又会形成绕过 Command Bus 的第二套业务逻辑。

## Decision drivers

- 安全：模型和第三方代码不能直接获得项目文件、数据库、密钥或通用 IPC；
- 正确性：UI、Agent、DSH 和插件使用同一套领域命令与审批规则；
- 可靠性：Agent 运行可暂停、恢复、审计，运行时故障不影响项目事实；
- 可替换性：LangGraph、模型 Provider、DSH 和 MCP 都可替换；
- 成本与性能：按任务选择模型、预算、上下文和并发，不把整个项目注入模型；
- 开发效率：保留 LangGraph 对分支、循环、中断和检查点的价值，不自研完整编排框架。

## Options considered

### Option A：隔离 Agent Host + AgentRuntimePort + Kernel Tool Gateway

Agent Runtime 在独立 Utility Process 中运行，LangGraph 只是一个可替换实现；所有业务能力通过 Kernel 的类型化工具网关。边界清晰且可渐进实现，但需要定义进程协议、能力票据和检查点接口。

### Option B：LangGraph 直接嵌入 Production Kernel

部署简单，但会把第三方依赖、长耗时模型调用和领域事务放入同一故障域，也更容易直接访问数据库。

### Option C：只使用 DSH 或单轮模型调用

适合早期交互，但无法稳定表达分支、人工审批、检查点、多 Agent 和后台恢复。

### Option D：从零自研 Agent 图运行时

控制力最大，但开发和维护成本过高，且会重复实现成熟的图执行、状态和中断能力。

## Decision

新增可选的 `apps/agent-host` Utility Process，由 Electron Main 监督启动、健康检查和重启。Agent Host 只承载模型适配、上下文消费、图编排和工具请求，不承载领域规则，不直接访问 Electron、项目 SQLite、Artifact Store、Keychain、ComfyUI 或 DSH 内部状态。

定义稳定的 `AgentRuntimePort`，首批实现可以包括：

- `LangGraphRuntime`：复杂的分支、循环、人工中断、检查点和子 Agent；
- `SimpleModelRuntime`：单轮或少量步骤任务，降低复杂度和成本；
- `DshRuntimeAdapter`：把 DSH 交互映射为相同的 Agent Run 与 Tool 调用记录。

LangGraph 使用 TypeScript/JavaScript 版本，并只存在于 Agent Host。其 Graph State、Node 和 Checkpoint 是运行时实现细节，不能成为领域模型、项目事实或生产任务调度器。模型 SDK 通过 Provider Adapter 接入；初始可采用 AI SDK Core 统一流式调用和 Tool Calling，但端口不暴露其类型，允许替换为 OpenAI Responses SDK、本地模型或其他兼容实现。

Agent Host 的每次业务调用都经过 Production Kernel `ToolGateway`。工具按影响分为：

1. `QueryTool`：只读、分页、范围受限；
2. `ProposalTool`：生成候选或变更提案，不修改正式事实；
3. `CommandTool`：转换为正式领域 Command，经过验证、授权、审批和审计；
4. `JobTool`：创建耐久任务意图，不在 Agent 进程内直接运行外部生产。

每个 Tool 都有版本化输入/输出 Schema、权限范围、数据分类、风险等级、幂等策略、审批策略、超时与结果大小限制。MCP 仅作为外部扩展协议和 Adapter；内部领域工具的权威契约仍由 Kernel 维护。

Kernel 保存正式的 `AgentRun`、`AgentSession`、`AgentTurn`、`ToolInvocation`、`ApprovalRequest`、`ContextSnapshot`、预算和采用结果。LangGraph Checkpoint 通过 `AgentCheckpointPort` 保存为隔离、可恢复的运行状态或受控 Artifact，不允许 LangGraph Saver 直接连接项目数据库。

## Capability and secret model

Main 或 Kernel 为单次 Agent Run 签发短期 Capability Token，至少约束用户、Workspace、Project、Session、Tool、对象范围、数据分类、到期时间和已获审批。Agent Host 只能请求票据允许的 Tool；Kernel 每次重新验证，不能信任 Agent 自报权限。

数据库只保存 `CredentialRef`。Keychain 凭据由 Main 的 Credential Broker 按已批准 Provider 和操作即时解析，并尽可能以短期令牌或单次调用形式交给受信任 Adapter。密钥不得进入 Renderer、模型上下文、Tool 参数、Checkpoint、项目文件或日志。

子 Agent 继承不可变的最小 `ContextSnapshot` 和收窄后的 Capability，必须声明 `parentRunId`，并受模型、Token、费用、时间、深度、并发和 Tool 范围限制。子 Agent 不能共享可变内存或直接传递数据库连接。

## Consequences

### Positive

- LangGraph 的优势可用于复杂 Agent，同时保持领域和运行时解耦；
- Agent、UI、DSH 和插件共享 Command Bus、权限和审计；
- 模型或图运行时崩溃不会直接破坏项目数据库和桌面 UI；
- 简单任务可以绕过 LangGraph，减少依赖、延迟和 Token 成本；
- Agent 结果默认是提案或候选，只有显式命令才能成为正式项目事实。

### Negative

- 多一个进程与内部协议，需要监督、追踪和背压；
- LangGraph Checkpoint 与领域记录需要清晰映射，调试链路更长；
- 类型化 Tool、权限票据和审批策略增加前期设计工作；
- 不同模型 Provider 的 Tool Calling 和流式语义仍需适配。

### Risks and mitigations

- Tool Gateway 变成通用远程代码执行 → 只注册显式业务 Tool，禁止任意命令、SQL、路径和网络请求；
- Prompt injection 诱导高风险操作 → 不可信来源分层、Capability 收窄、高风险 Command 必须人工审批；
- 检查点包含敏感上下文 → 保存前按字段分级、脱敏和加密，设置保留期，日志只记录摘要和 ID；
- LangGraph 类型渗入领域层 → 所有交互经过项目自有 Port/Contract，依赖规则阻止反向导入；
- DSH 或 Agent Host 不可用 → 手工 UI 和 Kernel Command Bus 继续可用，未完成 Run 标记可恢复或失败；
- 子 Agent 失控扩张 → 深度、并发、预算、超时和 Tool 数量硬限制，父 Run 汇总与取消。

## Implementation constraints

- Agent Host 与 Kernel 使用版本化、运行时校验的内部协议和关联追踪 ID；
- Renderer 只能订阅脱敏后的 Agent 事件，不接收 Provider Key 或完整私密上下文；
- Context Compiler 在 Kernel 形成已授权快照，Agent Host 不自行遍历项目；
- Tool 返回稳定业务错误码；模型可根据可恢复性决定重试、修正或请求用户输入；
- CommandTool 的幂等键由 Run、Tool、参数规范哈希和用户意图共同确定；
- Agent 中止只停止 Agent Run 和未提交 Tool 请求，不自动取消已经创建的 DurableOperation；
- AgentPreset、Skill、ToolPolicy、模型、上下文、Checkpoint 和输出版本必须可回放关联；
- 高风险能力包括删除、覆盖、发布、付费、数据出境、密钥/权限和外部写入，默认要求显式审批；
- 流式事件有序、有上限、支持取消和断线重连，UI 慢消费者不能阻塞 Agent Host；
- 不允许 Agent Runtime 直接把自由文本写入正式领域表，必须先解析为 Proposal 或类型化 Command。

## Validation

- 安全测试证明 Agent Host 无法直接打开项目数据库、任意路径和 Keychain；
- 契约测试覆盖 Tool Schema、版本协商、权限拒绝、幂等和稳定错误码；
- 人工审批前后恢复测试不会重复执行 Command 或外部 Job；
- Agent Host 和 DSH 崩溃后，项目事实、已创建 Job 和手工 UI 保持可用；
- 同一 ContextSnapshot、AgentPreset、模型和运行时版本可关联回放结果；
- 注入测试覆盖恶意素材、网页、Prompt Fragment 和 Tool 输出；
- 子 Agent 超预算、超时或被取消时，不遗留未追踪的正式写入。

## Revisit conditions

- LangGraph 的升级成本或运行模型无法满足桌面端资源预算；
- 多用户远端执行成为主路径，需要把 Agent Host 演进为独立服务；
- Tool 数量和第三方生态需要标准化分发，再评估 MCP 是否成为更主要的外部边界；
- 本地模型运行需要 GPU 进程隔离或更强的操作系统沙箱。
