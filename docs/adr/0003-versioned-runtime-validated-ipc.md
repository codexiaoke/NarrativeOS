# ADR-0003 使用版本化且运行时校验的能力型 IPC

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0001
- 替代：None
- 被替代：None

## Context

TypeScript 类型在运行时不存在，Renderer、Preload、Main 和 Kernel 又处于不同信任和故障边界。任何未校验消息都可能造成权限扩大、崩溃或兼容性错误。

## Decision drivers

- 正确性：请求和响应在每个边界保持同一语义；
- 安全与隐私：UI 只能调用显式授权能力；
- 可靠性与恢复：错误、超时和协议不匹配可预测；
- 开发与维护成本：类型与校验来源统一；
- 性能与资源：健康检查等本地消息校验开销可接受；
- 兼容性与演进：协议可检测不兼容版本。

## Options considered

### Option A：能力型命名 API + Zod envelope

Preload 暴露窄 API，Contracts 同时导出静态类型和运行时 schema。安全和演进清晰，但需要维护 envelope、错误映射和契约测试。

### Option B：通用 `send(channel, payload)` 桥

样板少，但把 Electron 通道能力泄露给 Renderer，难以审计和限制权限。

### Option C：只使用 TypeScript 类型

开发期方便，但无法抵御过期 Renderer、损坏消息或非预期运行时输入。

## Decision

采用能力型命名 API。每个操作拥有固定名称、版本化 request/response envelope、请求 ID、运行时 schema 和稳定错误码。Preload 不暴露 `ipcRenderer`、channel 字符串或任意 payload 发送能力。

## Consequences

### Positive

- 权限面可以按 API 枚举和评审；
- 不兼容和损坏消息在边界处尽早失败；
- 超时、追踪和错误显示具有统一结构。

### Negative

- 新增操作需要同步契约、处理器和测试；
- Zod 增加少量包体和运行时开销。

### Risks and mitigations

- schema 与业务实现脱节 → 类型从 schema 推导，契约测试覆盖成功和失败；
- 错误泄露内部信息 → 跨边界只传稳定错误码和安全消息；
- request ID 冲突 → 使用 UUID，并由 Client 维护挂起映射。

## Implementation constraints

- 任一跨进程输入在使用前、输出在转发前必须解析；
- 未知操作、协议版本、重复请求 ID 和超时必须显式失败；
- 日志不得默认记录请求 payload、密钥、路径或用户内容；
- 破坏性契约变化必须提升协议版本并提供迁移策略。

## Validation

契约测试覆盖合法消息、非法 payload、错误响应、未知操作和版本不匹配；Client 测试覆盖关联、超时、退出和挂起请求清理。

## Revisit conditions

当操作数量使手写适配器不可维护，或需要流式、大文件传输时，评估代码生成、MessagePort 或专用数据通道。
