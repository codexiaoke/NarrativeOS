# IPC、Tool 与执行契约规范

## 1. 契约分类

```text
Command       修改状态，必须有明确结果和审计
Query         读取状态，不产生业务副作用
Event         已发生事实，可供订阅和投影更新
Subscription  事件流或任务进度，必须可取消
ToolCall      Agent/DSH/插件请求受控领域能力
ExecutorCall  Kernel 请求外部执行器运行不可变任务输入
```

禁止使用一个含糊的 `request(action, payload)` 通道承载全部能力。

ToolCall 必须映射为 Query、Proposal、Command 或 Job；ExecutorCall 只能报告执行事实和已技术校验的 OperationOutput，不能直接创建业务 Candidate 或修改正式领域状态。

## 2. 命名

- 对外操作名使用稳定命名空间：`project.create`、`job.cancel`。
- Command 类型使用动词：`CreateProjectCommand`。
- Query 使用读取意图：`GetProjectQuery`、`ListProjectsQuery`。
- Event 使用过去式事实：`ProjectCreatedEvent`。
- 已发布操作名不得因内部重构随意修改。
- Tool 与 Executor 操作同时包含独立 `contractVersion`，不能把 SDK 方法名直接作为稳定业务操作名。

## 3. 信封结构

跨进程消息至少包含：

- `protocolVersion`；
- `requestId` 或 `eventId`；
- `operation`；
- `payload`；
- 必要的调用上下文；
- 时间戳仅用于追踪，不用于鉴权判断。

身份、权限和可信工作区信息由 Main/Kernel 注入，不接受 Renderer 自我声明。

凭据配置必须使用 Provider 专用的具名 IPC。Renderer 只能单向提交当前输入并读取 `configured/secureStorageAvailable` 等脱敏状态；禁止通用 Secret IPC、读取已保存密钥、任意 Provider URL/Header 或把凭据转发到 Kernel。

Agent/插件信封还必须携带短期 Capability 标识和 Run/Session 关联；Worker 报告携带 Attempt ID、Lease fencing token 和外部执行引用。

## 4. 校验与序列化

- 请求和响应都必须运行时校验。
- 只传输可稳定序列化的数据，不跨边界传类实例、函数、Stream、原始 Error 或数据库连接。
- 时间传 ISO 8601，二进制传 Artifact 引用或受控流标识。
- 大结果使用分页、游标或 Artifact，不通过单次 IPC 传输全部数据。
- 可选字段的缺省和空值语义必须在契约中说明。
- 第三方 SDK、ORM、Pi Agent 消息/状态、数据库 Row 和绝对路径必须在 Adapter 内转换，不进入公共契约。

## 5. Command 语义

- 写命令包含幂等键或具备明确的幂等策略。
- 一个命令对应一个业务意图，不映射为任意字段补丁。
- Command Handler 负责权限、校验、领域规则、事务和事件提交。
- 成功返回稳定结果 DTO；不要返回内部实体或 ORM/数据库对象。
- 长任务返回 Job ID，不让 IPC 请求持续等待生成完成。
- 需要批准的命令返回稳定 Approval/Operation 引用；批准前后的重试不得重复执行。

## 6. Query 语义

- Query 不修改业务状态；访问时间等统计写入应由独立机制处理。
- 查询 DTO 针对读取场景设计，不直接复用领域实体。
- 列表默认分页并有稳定排序。
- 查询结果包含必要版本或更新时间，以支持前端并发更新判断。

## 7. Tool 与 Executor 语义

- QueryTool 只读、分页、有最大结果；ProposalTool 只创建候选；CommandTool 和 JobTool 进入相同 Command Bus。
- 每个 Tool 声明输入/输出 Schema、所需权限、数据分类、风险、审批、幂等、超时和结果上限。
- Agent Context 和 Tool 输出中的外部/用户文本始终作为不可信数据，不得提升为系统指令或权限。
- Executor 输入引用不可变 OperationInputSnapshot；执行器不得在运行时解析“当前模板/素材/模型”。
- Executor 输出是 ArtifactRef 和技术校验结果；拥有上下文通过独立 Command 创建 Candidate、Adoption 或正式结果。
- Worker 事件包含 Attempt、序列、状态、进度、费用和追踪信息；过期 fencing token 的更新无条件拒绝。
- 外部状态未知、取消未确认和输出未校验必须使用明确状态，不能猜测为成功或失败。

## 8. 订阅与背压

- 订阅必须返回取消句柄，并支持页面关闭、进程退出和断线清理。
- 事件带有序列号/游标；重连先查询当前快照，再补可用事件。
- Token 和高频进度允许合并中间帧；正式状态转换不能静默丢弃。
- 慢消费者不能阻塞 Kernel、Agent Host 或 Worker；超限时返回明确截断/重连信号。

## 9. 错误契约

跨边界错误统一为：

```text
code        稳定机器错误码
message     可安全展示的摘要
details     经脱敏的结构化上下文
retryable   是否建议重试
traceId     诊断追踪标识
```

内部栈、SQL、绝对路径和供应商原始敏感响应不得返回 Renderer。

## 10. 版本兼容

- Kernel 协议版本与应用版本分开维护。
- 新增可选字段通常是向后兼容；删除、重命名或语义变化属于破坏性修改。
- 破坏性修改必须有迁移计划、兼容窗口和 ADR。
- 每个公开契约必须有契约测试覆盖合法、非法和兼容输入。
- IPC、Kernel 内部协议、Tool 和 Executor 协议独立版本化，不以应用版本代替兼容协商。
