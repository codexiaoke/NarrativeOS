# ADR-0009 使用数据库耐久任务运行时协调外部执行

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0016
- 替代：None
- 被替代：None

## Context

图片、视频、音频生成，素材导入、转码、分析、索引、批量导出和发布都可能持续数秒到数小时，并依赖 ComfyUI、FFmpeg、本地模型、云 Provider 或其他 Sidecar。桌面进程会关闭、睡眠、升级和崩溃；外部执行器可能重复提交、丢失连接、只完成部分输出或无法原生暂停。

这些任务不能依赖 React Store、Electron Main 内存、Agent Graph State 或 ComfyUI 队列作为事实真源。若每类功能自行实现队列和重试，会产生不一致的取消、进度、幂等、审批和恢复语义；若过早引入 Redis、BullMQ 或 Temporal，则增加本地部署与运维成本。

## Decision drivers

- 可靠性与恢复：应用重启后能恢复、重连或安全判定任务状态；
- 正确性：同一意图不会因超时或重试产生重复付费、重复写入和错误采用；
- 安全：外部执行前经过权限、费用、隐私和数据出境审批；
- 可观测性：任务、尝试、外部 ID、输入、输出、错误、费用和日志可追踪；
- 性能与资源：支持并发、背压、优先级、资源预算和大文件流转；
- 演进成本：单机 SQLite 起步，端口允许未来远端 Worker 和专业调度器。

## Options considered

### Option A：Kernel 内数据库耐久运行时 + 外部 Executor Adapter

项目数据库保存意图和状态，短事务领取任务，外部调用在事务外执行。无需额外基础设施，适合本地优先桌面端，但需要自行实现租约、恢复和状态机。

### Option B：内存队列或 Electron Main 调度

实现快，但进程退出即丢失，难以保证幂等、审批、历史和崩溃恢复。

### Option C：Redis/BullMQ

Node 生态成熟，但要求常驻 Redis，增加安装、升级、备份和用户支持成本，且仍需项目事实映射。

### Option D：Temporal 等工作流平台

适合大规模分布式长流程，但对当前单机桌面产品过重，部署和运维复杂度远超收益。

## Decision

在 Production Kernel 平台层建设一个通用、数据库驱动的 `DurableOperation` 运行时。平台拥有任务调度的技术记录和状态机；每种任务的业务意图、规则和采用结果仍由发起上下文拥有。Execution 上下文拥有 `RenderJob`、Provider/模型/工作流执行和外部媒体执行；导入、备份、迁移、索引、导出和发布只复用同一运行时，不因此成为 Execution 业务事实。

每个 Operation 声明 `workspace` 或 `project` Scope。工作区级记录进入 `workspace.sqlite`，项目级记录进入对应 `project.sqlite`；跨 Scope 工作流拆为带关联 ID 的父子 Operation/Saga，不建立跨库 Lease 或事务。

核心记录至少包括：

- `OperationEnvelope`：类型、Scope、业务意图引用、所有者、优先级、策略和技术状态；
- `OperationInputSnapshot`：锁定的领域版本、Prompt、资产、模型、工作流、权限与成本估算；
- `OperationDependency`：任务依赖与阻塞原因；
- `OperationAttempt`：一次领取和执行尝试、租约、心跳、错误、费用与计时；
- `ExternalExecutionRef`：需要外部执行时的 Provider、Executor、外部任务 ID 和协议版本；
- `OperationOutput`：暂存输出、ArtifactRef、哈希、媒体信息和技术校验状态；
- `RetryPolicy`：最大尝试、退避、可重试错误与费用约束。

标准状态机为：

```text
draft -> awaiting_approval -> queued -> blocked -> leased
leased -> submitting -> submitted -> running
running -> pausing -> paused -> queued
running/submitting/submitted -> retrying -> queued
running/submitted -> succeeded | failed | orphaned
active states -> cancelling -> cancelled
```

不是所有任务都经过每个状态；状态转换由显式 Command 和守卫控制。`succeeded` 表示执行与输出技术校验成功，不表示输出已经成为业务 Candidate、被用户采用、批准或写入 Story Bible。发起上下文通过独立 Command 接收 `OperationOutput`，再创建 Proposal/Candidate 或正式结果；质检、采用和事实写入仍由该上下文负责。

创建任务时，在 Scope 对应数据库的同一短事务中保存领域意图、OperationEnvelope、不可变输入快照、幂等键、所需审批引用和 Outbox 事件。Worker 使用带到期时间的 Lease 领取任务后提交外部执行；网络、文件和 Provider 调用始终在数据库事务之外。获得外部 ID 后立即写入 `ExternalExecutionRef`。如果进程在提交与记录之间崩溃，Adapter 通过幂等键或外部查询进行对账，不盲目重提。

Electron Main 只监督 Sidecar 和 Worker 进程、系统休眠/唤醒及退出协调。Kernel 拥有任务状态、并发策略、权限和业务结果。ComfyUI、FFmpeg、本地模型和云服务通过类型化 `ExecutorPort` 连接；Executor 自身的队列、进度和日志只是外部观测，不是项目真源。

## Cancellation, pause, and recovery semantics

- `cancel requested` 是耐久意图，不等于外部执行已经停止；
- Adapter 支持取消时发出幂等取消请求，随后对账；不支持时停止后续采用并等待/忽略输出；
- 暂停只对明确支持暂停的 Executor 生效，否则表现为取消后从检查点重建或“不支持”；
- Agent Run 取消不会自动取消已创建的 Operation，除非任务策略明确绑定且仍未产生不可逆外部影响；
- 应用启动、Sidecar 重启和网络恢复时，Reconciler 扫描过期 Lease、未决提交和运行中外部 ID；
- 无法判断外部结果的任务进入 `orphaned`，由自动对账或用户处理，不直接标记失败并重试。

## Consequences

### Positive

- 所有长任务复用统一的领取、重试、恢复、进度和审计机制，同时保留各上下文的审批与业务语义；
- Electron 或 Agent 崩溃不会丢失正式任务意图；
- 排队任务锁定确切输入，不受后续 Prompt、素材和模型升级影响；
- 可以先使用本机 Worker，未来通过 ExecutorPort 演进到远端执行；
- 生产完成、候选质检和正式采用被明确分离。

### Negative

- 需要实现状态机、租约、心跳、对账、背压和任务管理 UI；
- 不同 Executor 的取消、进度和幂等能力差异需要适配；
- SQLite 单写者要求任务状态更新短小并批量节流；
- 大量任务历史、日志和输出需要保留与归档策略。

### Risks and mitigations

- 提交成功但本地未记录外部 ID → 使用稳定幂等键、Provider 查询标签和周期性对账；
- Worker 崩溃导致永久占用 → Lease 到期、心跳和 Attempt fencing token；
- 重试重复付费 → 区分提交未知、明确失败和可重试错误，费用操作需要 Provider 幂等或人工确认；
- 进度事件淹没数据库/UI → 内存聚合、频率限制，只持久化关键里程碑和最终摘要；
- 非法输出污染项目 → 输出先进入 Staging，校验格式、大小、哈希和来源后原子接纳为 Artifact；
- 任务依赖形成死锁 → 创建时检测环，运行时展示阻塞链和可取消节点；
- 高并发耗尽 GPU、磁盘或 API 配额 → 按 Executor、模型、资源池、费用和项目设置并发/速率预算。

## Implementation constraints

- Operation 输入必须引用不可变版本或完整快照，禁止执行时解析“当前版本”；
- 幂等键包含 Scope、对应的 `workspaceId` 或 `projectId`、任务类型、规范化意图和用户确认边界，不能只使用随机 ID；
- 状态转换使用乐观并发版本或条件更新，Attempt 使用 fencing token 拒绝过期 Worker；
- 外部调用、哈希大文件和媒体探测不得占用 SQLite 写事务；
- Worker 不直接写正式领域表，只通过 Kernel 报告技术事件和已校验 OperationOutput；
- 大日志写入 Artifact Store，数据库只保存摘要、级别、时间、追踪 ID 和受控引用；
- 输出接纳遵循 staging、fsync、哈希/媒体校验、原子 rename、数据库关联流程；
- RetryPolicy 区分配置错误、权限错误、内容拒绝、配额、临时网络、Provider 故障和结果未知；
- 审批锁定费用上限、Provider、模型、数据出境范围和输入摘要，越界必须重新审批；
- Outbox 负责提交后事件传播，跨数据库或文件系统使用 Saga/补偿，不伪造全局事务；
- Operation 和 Attempt 指标包含排队、执行、重试、失败、取消、费用、资源和采用率，但不得记录密钥和完整私密 Prompt。

## Validation

- 在创建、领取、提交、记录外部 ID、下载和接纳输出各阶段强制终止进程，重启后无丢失和重复副作用；
- 同一幂等键重复请求只返回原 Operation，参数冲突返回稳定错误；
- 过期 Worker 的心跳和完成事件被 fencing token 拒绝；
- Executor 无取消能力、网络断开和外部状态未知均进入定义明确的状态；
- 排队后修改模板、素材或模型不会改变 OperationInputSnapshot；
- 非法、超限和哈希不匹配的输出不会进入正式 Artifact Store，也不会创建业务 Candidate；
- UI 慢消费者或关闭不影响 Worker 与 Kernel 的任务推进；
- 压力测试覆盖 SQLite 写争用、数千历史任务、批量进度和磁盘空间不足。

## Revisit conditions

- 单机 SQLite 调度在实测吞吐、远端协作或多设备执行中成为瓶颈；
- 业务需要跨天、跨服务、多人协作和复杂补偿，专业工作流平台收益超过运维成本；
- Provider 普遍提供可靠持久队列，可将更多执行责任下推但仍保留本地意图和对账；
- 沙箱和资源隔离要求需要独立 Worker 服务或容器运行时。
