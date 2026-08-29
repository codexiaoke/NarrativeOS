# ADR-0023 DSH 作为默认 Agent 执行面，Workspace 统一管理多模型 Provider

- 状态：Accepted
- 日期：2026-08-29
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0106
- 替代：ADR-0008 中“Pi Agent Core 作为默认运行时”的部分
- 被替代：None

## Context

NarrativeOS 已把 DSH 的本地 Headless Runtime 作为主对话和 Kernel 结构化子 Agent 的实际执行面，但当前实现仍把 DeepSeek Provider、两款模型、凭据引用和启动环境写死在 Electron Main 与 `runtime-dsh`。Workspace 的“默认文本模型”只保存 DeepSeek 或本机 OpenAI-compatible 二选一，和 DSH 当前会话、模型选择器以及子 Agent Run 没有形成同一配置链。

DSH 原版提供 Provider 目录、自定义 Provider、API 协议、Base URL、模型目录、模型发现、逐模型上下文/输出容量、逐模型推理强度和写入式凭据配置。NarrativeOS 是不依赖登录和中央模型代理的 C 端本地应用，需要恢复这些能力，同时不能让 Renderer、DSH Session 或第三方 Provider 配置成为第二事实源，也不能把密钥回传到页面。

## Decision

1. DSH Headless Runtime 成为主对话与 Kernel 结构化子 Agent 的默认 Agent 执行 Adapter；不引入 Pi Agent Core 或 Pi Coding Agent。DSH 内部可使用其锁定版本自带的多 Provider 模型传输 Adapter，但该 Adapter 不是 Agent Runtime，也不能拥有业务 Workflow、工具权限或项目事实。
2. Workspace Kernel 保存唯一的非敏感文本模型配置：Provider Profile、协议、Base URL、模型目录、模型能力和默认选择。配置使用递增 revision、幂等 Command、Audit 与 Outbox；Renderer 和 DSH 不直接持久化正式配置。
3. 每个 Provider Profile 使用稳定、用户可见的 route ID。内置 DSH 模型目录是固定版本资源，可用于创建 Profile；用户也可以创建 `openai-completions`、`openai-responses` 或 `anthropic-messages` 自定义 Profile，并手工维护模型。
4. API Key 只由 Electron Main 的 Credential Broker 以 Profile 对应的 `CredentialRef` 写入系统安全存储。Renderer 只能提交当前输入、查看 `configured` 状态以及删除凭据，永远不能读取、枚举或恢复密钥。
5. 模型发现只对 OpenAI-compatible 协议调用受限的 `GET <baseURL>/models`。HTTPS Endpoint 与显式 loopback HTTP 可用；拒绝 URL userinfo、fragment、非 HTTP(S) 协议、过大响应和跨重定向到不允许目标。发现结果是候选，必须由用户保存后才进入 Workspace 配置。
6. DSH 主会话模型目录从 Workspace 配置投影，模型标识由 `(providerProfileId, modelId)` 联合确定，推理强度来自该模型能力。新会话使用 Workspace 默认选择；会话内选择只影响该会话，配置改变后已有运行中的回答不被热切换。
7. Kernel 创建结构化 Agent Run 时锁定实际 Endpoint、Model、CredentialRef 与 DSH Provider route/protocol。子 Agent 使用同一 Provider Profile，不再由 Main 强制改回 DeepSeek；项目隐私、数据出境批准、Candidate 与显式 Adoption 边界保持不变。
8. DSH 原始 catalog 由锁定的 DSH/pi-ai 版本生成到应用资源，和 Runtime 一起升级。运行时配置只为本轮所选 Provider 编译，秘密通过单次子进程环境注入，不进入命令行、JSONL Session、Kernel、Tool 参数或日志。

## Security constraints

- 不提供通用 Secret IPC、任意 IPC、任意 Header 编辑器或任意网络代理。
- Profile ID、模型 ID、显示名、URL、容量和推理强度都在进程边界运行时校验；文件名由 CredentialRef 哈希生成，不拼接用户路径。
- 自定义远端 Provider 属于数据出境；`local-only` 项目仍禁止使用，loopback 无凭据 Provider 不视为云端出境。
- 连接测试和模型发现不得发送项目内容；错误不得包含 API Key、Authorization Header、绝对路径或原始响应正文。
- 已启动的正式 Agent Run 保存 Provider 快照；删除或修改 Profile 不改写历史记录。

## Consequences

### Positive

- 设置页、输入框、主会话和子 Agent 使用同一模型事实源，不再出现“可以选择但实际仍跑 DeepSeek”；
- C 端用户可直接配置 OpenAI、Anthropic、Google、OpenRouter 等 DSH 目录 Provider，也可接入自建兼容服务；
- 密钥保持写入式和本机安全存储，Provider 扩展不扩大 Renderer 权限；
- Provider 与模型目录可随锁定 DSH 版本再生成，避免手工维护另一份长期漂移的目录。

### Negative

- Workspace 设置契约和数据库需要新 migration；
- Provider/Profile 编辑、模型发现和运行时编译需要更多契约与回归测试；
- DSH 原生需要 OAuth、AWS/Vertex 等复合身份的 Provider，首期只支持可由 API Key 或无凭据描述的调用方式；需要复合身份时必须新增独立 Credential 类型和审批设计。

## Validation

- Workspace migration 能从旧 DeepSeek/loopback 选择迁移并在重启后恢复；
- 多 Profile 凭据相互隔离且永不回显，非法引用和路径穿越被拒绝；
- Provider 配置、手工模型、目录模型、发现模型和逐模型推理强度均有契约与 UI 测试；
- DSH 主会话和 Kernel 结构化子 Agent 至少各用一个非 DeepSeek Profile 完成启动配置验证；
- `pnpm check`、桌面打包、Smoke 与真实 Electron 交互验收通过。

## Revisit conditions

- DSH Headless JSON-RPC 原生暴露稳定的 Provider/模型配置 API，可移除本地 catalog 资源投影；
- 需要 OAuth、AWS SigV4、Vertex ADC、Azure 多字段身份或组织级远端策略；
- Provider 配置需要跨设备同步或多人权限治理。
