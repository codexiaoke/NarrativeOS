# IPC 与领域契约规范

## 1. 契约分类

```text
Command       修改状态，必须有明确结果和审计
Query         读取状态，不产生业务副作用
Event         已发生事实，可供订阅和投影更新
Subscription  事件流或任务进度，必须可取消
```

禁止使用一个含糊的 `request(action, payload)` 通道承载全部能力。

## 2. 命名

- 对外操作名使用稳定命名空间：`project.create`、`job.cancel`。
- Command 类型使用动词：`CreateProjectCommand`。
- Query 使用读取意图：`GetProjectQuery`、`ListProjectsQuery`。
- Event 使用过去式事实：`ProjectCreatedEvent`。
- 已发布操作名不得因内部重构随意修改。

## 3. 信封结构

跨进程消息至少包含：

- `protocolVersion`；
- `requestId` 或 `eventId`；
- `operation`；
- `payload`；
- 必要的调用上下文；
- 时间戳仅用于追踪，不用于鉴权判断。

身份、权限和可信工作区信息由 Main/Kernel 注入，不接受 Renderer 自我声明。

## 4. 校验与序列化

- 请求和响应都必须运行时校验。
- 只传输可稳定序列化的数据，不跨边界传类实例、函数、Stream、原始 Error 或数据库连接。
- 时间传 ISO 8601，二进制传 Artifact 引用或受控流标识。
- 大结果使用分页、游标或 Artifact，不通过单次 IPC 传输全部数据。
- 可选字段的缺省和空值语义必须在契约中说明。

## 5. Command 语义

- 写命令包含幂等键或具备明确的幂等策略。
- 一个命令对应一个业务意图，不映射为任意字段补丁。
- Command Handler 负责权限、校验、领域规则、事务和事件提交。
- 成功返回稳定结果 DTO；不要返回内部实体或 ORM/数据库对象。
- 长任务返回 Job ID，不让 IPC 请求持续等待生成完成。

## 6. Query 语义

- Query 不修改业务状态；访问时间等统计写入应由独立机制处理。
- 查询 DTO 针对读取场景设计，不直接复用领域实体。
- 列表默认分页并有稳定排序。
- 查询结果包含必要版本或更新时间，以支持前端并发更新判断。

## 7. 错误契约

跨边界错误统一为：

```text
code        稳定机器错误码
message     可安全展示的摘要
details     经脱敏的结构化上下文
retryable   是否建议重试
traceId     诊断追踪标识
```

内部栈、SQL、绝对路径和供应商原始敏感响应不得返回 Renderer。

## 8. 版本兼容

- Kernel 协议版本与应用版本分开维护。
- 新增可选字段通常是向后兼容；删除、重命名或语义变化属于破坏性修改。
- 破坏性修改必须有迁移计划、兼容窗口和 ADR。
- 每个公开契约必须有契约测试覆盖合法、非法和兼容输入。
