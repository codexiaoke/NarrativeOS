# 领域设计与依赖规范

## 1. 分层

每个已经进入真实纵向切片的领域模块按需要划分：

```text
domain/        实体、值对象、领域服务、规则、领域事件
application/   Command、Query、Handler、DTO 和用例编排
ports/         Repository、Clock、ID、外部能力等接口
infrastructure/SQLite、Provider、文件等 Port 实现
migrations/    该领域拥有的数据迁移
module.ts      向 Kernel 注册能力
index.ts       唯一公共出口
```

默认落点是 `apps/kernel/src/modules/<bounded-context>/`。没有真实用例的目录不预建；只有满足架构门槛后才提取为 workspace 包。

领域层必须能够在没有 Electron、SQLite、网络和 UI 的环境下运行测试。

## 2. 领域对象

- Entity 由稳定 ID 标识，负责维护自身不变量。
- Value Object 按值比较，创建时完成合法性验证。
- Aggregate 定义一致性和事务边界，不允许外部绕过根对象修改内部状态。
- Domain Service 只承载无法自然归属单个实体的领域规则。
- Application Service 负责用例编排，不复制实体内部规则。

## 3. 依赖方向

```text
Renderer/Main/Agent/Worker → contracts/ports → application → domain
Kernel bootstrap → infrastructure → domain/application owned ports
```

- Domain 不依赖 Application 和 Infrastructure。
- Infrastructure 实现 Port，但 Port 由需要能力的内层拥有。
- 不同领域不能访问对方数据库表或 Repository 实现。
- 跨领域只能从公开模块入口调用，不能导入对方 Domain、Infrastructure 或内部 Handler。
- 跨领域强一致性必须显式定义事务边界；其余通过事件和可恢复流程协作。

## 4. 事实所有权与跨领域协作

- 每个正式事实和写命令必须有唯一拥有上下文；页面、Agent 和工作流不是拥有者。
- 跨领域引用使用稳定 ID、不可变版本、Release 或 Snapshot，不共享可变 Entity。
- 同步读取或小用例调用公开 Application/Query API；异步事实通过 Outbox Event；长流程通过 DurableOperation/Saga。
- AI 输出、检索命中和外部生成默认是 Proposal/Candidate，只有拥有上下文的 Command 才能采用为正式事实。
- Library 拥有目录、发布、授权和兼容元数据；项目上下文仍拥有自身业务对象和采用关系。
- Durable Operation 平台只拥有 OperationEnvelope/Attempt/Lease 等技术记录；发起上下文拥有任务意图和结果语义。
- Artifact 平台只拥有二进制完整性/位置；语义 Asset、Candidate、Adoption 和 Deliverable 由对应上下文拥有。

## 5. Command 与事务

- 每个 Command Handler 建立明确事务边界。
- 领域状态和对应 Outbox/Audit 记录应在同一事务提交。
- 外部网络调用不得占用数据库事务；使用预留状态、任务或 Outbox。
- 事务提交后再发布进程内通知；失败必须可安全重试。
- 删除、发布、云上传等高风险命令必须经过权限和审批策略。
- 跨数据库、文件系统或外部 Provider 不伪造全局事务，必须保存可恢复 Operation/Saga 状态。

## 6. 事件

- 领域事件描述已发生业务事实，不表达“请求做某事”。
- 事件名称和字段稳定、可追踪并带版本。
- Handler 必须考虑重复投递；副作用消费者具备幂等策略。
- 不把事件总线当作隐藏函数调用，关键业务流程需要可观察状态。
- 领域事实、Audit 和 Outbox 必须在同一数据库事务提交。

## 7. 时间、随机数和 ID

- 通过 Port 注入 Clock、ID Generator 和 Random Source。
- 测试中使用确定性实现。
- 业务逻辑不直接读取系统时间或生成随机 ID。

## 8. 版本、候选与发布

- 稳定业务身份与不可变版本分离，运行任务锁定具体版本或快照。
- 草稿、候选、审核、发布、废弃和撤销使用显式状态机。
- Provenance 记录来源、父版本、创建者、模型/Prompt/工具、时间和审批。
- 删除前执行影响分析；已被版本、任务、发布或血缘引用的对象不得静默物理删除。

## 9. 禁止事项

- 贫血实体配合巨型 Service 承载全部规则；
- Repository 返回可被任意修改的数据库行；
- 用布尔字段组合隐式状态机；
- 领域异常携带 UI 文案；
- 跨领域级联删除而没有影响分析和恢复策略；
- 仅因为可能复用就提前建立抽象基类；
- 全局 `BaseEntity`、万能 CRUD、万能 JSON metadata 或共享领域 DTO；
- 把 Graph、Vector、Agent Checkpoint、React Store 或外部队列当作领域事实真源。
