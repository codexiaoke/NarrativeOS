# 进程模型、关键流程与故障边界

状态：Accepted

## 1. 启动顺序

1. Electron `app.ready`；
2. Main 注册导航、权限、自定义协议、IPC 和外部打开的默认拒绝策略；
3. Main 启动 Production Kernel Utility Process，进行协议/Schema/健康握手；
4. Kernel 打开 `workspace.sqlite`，检查迁移、恢复标记、Outbox 和待对账任务；
5. 按配置延迟启动 Agent Host、DSH 和必要 Sidecar，不阻塞基础项目管理；
6. 普通模式创建 BrowserWindow；冒烟模式在隔离 Workspace 中执行健康、项目创建、列表和打开；
7. Renderer 通过 Preload 获取脱敏后的系统、项目和 Sidecar 状态。

Kernel 不可用时不创建可写业务会话。Agent Host、DSH 或 ComfyUI 不可用时，手工 UI 和不依赖它们的 Kernel 能力继续工作。

## 2. Command/Query 生命周期

```text
Renderer
  -> Preload schema validation
  -> Main injects trusted caller/workspace context
  -> Kernel protocol validation
  -> Authorization / Approval / Idempotency
  -> CommandBus or QueryBus
  -> Domain handler + short transaction
  -> Outbox/Audit in same commit
  -> versioned response DTO
  -> validation at every trust boundary
```

- Query 不产生业务副作用，列表必须分页和稳定排序；
- Command 表达单一业务意图，由唯一上下文拥有；
- 长任务 Command 返回 `operationId`，IPC 不等待外部执行完成；
- Renderer 提供的角色、路径、权限、价格或审批状态均不可信；
- 重复请求通过幂等键返回原结果或稳定冲突，不重复产生副作用。

## 3. 文件导入流程

1. Renderer 请求选择或导入文件，不获得任意路径能力；
2. Main 通过系统对话框获得选择，并签发短期 `FileGrant`；
3. Kernel 校验项目、权限、配额、媒体类型和 Grant；
4. DurableOperation 在 Staging 中流式复制，执行大小、哈希、媒体和安全校验；
5. 文件原子接纳到 Artifact Store；
6. Library 或拥有上下文在短事务中创建版本、来源和 ArtifactRef；
7. 生成缩略图、FTS/Graph/Vector 等派生任务；
8. 失败时留下可恢复记录或清理 Staging，不创建悬空正式引用。

## 4. Agent 与 Tool 流程

1. 用户或系统创建 `AgentRun`，锁定 AgentPreset、Skill、模型、预算和目标；
2. Kernel Context Compiler 按权限、故事时间、页面选择和 Token 预算生成 `ContextSnapshot`；
3. Main 确认 Agent Host 健康并传递短期 Capability，不传数据库连接和任意路径；
4. PiAgentRuntimeAdapter 或 SimpleModelRuntime 执行，并把每次 Tool 请求发送给 Kernel Tool Gateway；Pi 只运行当前 Kernel Workflow 节点允许的模型/工具循环；
5. QueryTool 返回受限证据；ProposalTool 保存候选；CommandTool/JobTool 经过权限、审批、幂等和领域规则；
6. Kernel 保存 Turn、ToolInvocation、审批和正式结果；Agent Host 的 Pi 消息与流式状态仅作有界运行时缓存；
7. 中断、用户输入或进程退出后，从正式 Run、未完成 Workflow 节点和锁定 Snapshot 重建运行时；无法恢复时显式中断或失败；
8. Agent 结束只完成 Run，不隐式采用候选，也不自动取消已提交 Operation。

### 4.1 生成、修订与采用

1. 拥有模块创建 `GenerationIntent`，锁定目标范围、保留/允许/禁止变化和 BoundaryContract；
2. Kernel Workflow 锁定 Baseline/Release、Policy、Prompt、Context、模型、预算和允许的 Agent；
3. 创意输入形成不可变 `GenerationRun`，技术失败只新增 Attempt；调整 Prompt、上下文、模型或创意方向必须新增 Run；
4. 已校验输出登记为 CandidateVariant，保存 ChangeSet、验证、成本和血缘；
5. 用户以 RevisionDirective 从任一候选继续派生，或合成一个重新校验的 CompositeCandidate；
6. 拥有模块通过独立 Adopt Command 创建正式 Version、Adoption、Audit/Outbox 和 ChangeSet；
7. 下游根据 VersionDependency 创建 ImpactAssessment；仅生成候选不修改正式版本或下游新鲜度。

详细规则见 `generative-iteration-and-review.md` 和 ADR-0013。

## 5. DurableOperation 流程

```text
Create domain intent + operation envelope + immutable input (scope DB transaction)
  -> queued
  -> Worker lease with expiry/fencing token
  -> submit outside transaction with idempotency key
  -> persist ExternalExecutionRef
  -> reconcile progress / heartbeat
  -> stage and validate outputs
  -> succeeded validated operation outputs
  -> owning context creates proposal/candidate/result
  -> separate QA / adopt / publish commands
```

外部调用状态未知时先对账，不盲目重试。取消是耐久意图；只有 Executor 确认或策略完成收敛后才进入终态。ComfyUI/Provider 队列丢失不能改写项目历史，Kernel 根据 Attempt、外部 ID 和输入快照决定重连、重试、失败或 `orphaned`。Workspace Scope 使用 `workspace.sqlite`，Project Scope 使用对应 `project.sqlite`；跨 Scope 拆为父子 Operation/Saga。

媒体生产链使用同一流程：Execution 成功只生成技术校验后的 OperationOutput；Production 分别登记 Take/Voice/Audio Candidate，Distribution 登记 Export/Deliverable Candidate，各自完成业务 QA 并采用后才创建正式版本。导出锁定 MasterTimelineRelease、QcProfile 和 Policy Snapshot，FFmpeg/Provider 不读取实时草稿。

ComfyUI/Provider 镜头执行在提交前额外锁定 `CapabilityRequirementVersion`、WorkflowSelectionPlan、ShotWorkflowBinding、CompiledPrompt 与 ExecutableWorkflowSnapshot。Adapter 才能把逻辑槽解析为节点 ID，并用 `/prompt`、WebSocket/History 或 Provider API 对账。导入图、节点备注和模型 metadata 都是不可信数据；缺失自定义节点只生成 DependencyProposal，禁止自动安装或执行。多镜头独立 Batch 使用 Child Operation；耦合输出通过 ResultBundle 和 OutputAllocationManifest 交给各业务模块分别登记 Candidate。

## 6. 订阅、流式输出与背压

- Event/Subscription 带协议版本、序列号、traceId 和取消句柄；
- 进度与 Token 流可以合并或丢弃中间帧，正式状态事件不能静默丢失；
- UI 重新连接先 Query 当前快照，再从可用游标补事件；
- 慢消费者不能阻塞 Kernel、Agent Host 或 Worker；
- 大正文、二进制和日志使用 Artifact/受控流引用，不塞入单次 IPC；
- 关闭页面必须取消订阅，但不会取消正式任务。

## 7. 凭据与 Provider 调用

1. Kernel 根据 Rights/Policy、费用、数据分类和用户审批选择 Provider Capability；
2. 数据库只提供 `CredentialRef`；
3. Main Credential Broker 从 OS-backed 安全存储解析，限制到已批准 Adapter/调用；固定位置可保存由系统密钥保护的密文，不允许明文降级；
4. 受信任 Adapter 在单次调用期间接收凭据并发起请求，凭据不进入消息、Tool、持久化、日志或错误；
5. Kernel 保存 Provider/模型/能力版本、费用和外部 ID，不保存密钥；
6. 数据出境范围、模型或费用越过审批快照时重新请求审批。

## 8. 故障策略

| 故障 | 行为 |
|---|---|
| 非法/越权消息 | 拒绝当前请求，返回稳定错误，记录不含敏感 Payload 的审计 |
| Kernel 超时或退出 | 挂起请求失败；停止可写业务；Main 有界重启并触发恢复检查 |
| Agent Host 退出 | Run 标记 interrupted；正式事实和已创建 Operation 不受影响 |
| Worker/Sidecar 退出 | Lease 到期后对账；不直接重提未知外部任务 |
| 协议不匹配 | 返回 `PROTOCOL_MISMATCH`，不猜测兼容 |
| 磁盘不足/Artifact 校验失败 | 停止接纳，保留可诊断状态，不提交悬空引用 |
| 网络/Provider 不可用 | 按错误分类退避；费用或状态未知时人工/自动对账 |
| Derived Index 损坏 | 标记 stale，后台重建；正式事实继续可读写 |

重启策略必须有次数、退避和熔断上限。连续崩溃进入降级/恢复 UI，不能无限重启造成数据或资源压力。

## 9. 关闭与更新

1. Main 停止接受新的 Renderer 请求和高风险操作；
2. Kernel 停止发放新 Lease，提交当前短事务，刷新 Outbox/Checkpoint；
3. Agent Host 收到中断并在期限内保存 Checkpoint；
4. Worker 停止领取新任务，正在执行的外部任务保存可对账引用；
5. Kernel 关闭数据库连接，Main 按顺序终止子进程；
6. 超时强制退出前写入恢复标记，不把强退当成功取消。

更新前检查迁移兼容和正在进行的不可逆操作。安装包更新不会删除项目、Artifact、Keychain 凭据或仍需对账的外部任务记录。
