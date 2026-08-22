# 领域设计与依赖规范

## 1. 分层

每个领域包统一划分：

```text
domain/        实体、值对象、领域服务、规则、领域事件
application/   Command、Query、Handler、DTO 和用例编排
ports/         Repository、Clock、ID、外部能力等接口
migrations/    该领域拥有的数据迁移
module.ts      向 Kernel 注册能力
index.ts       唯一公共出口
```

领域层必须能够在没有 Electron、SQLite、网络和 UI 的环境下运行测试。

## 2. 领域对象

- Entity 由稳定 ID 标识，负责维护自身不变量。
- Value Object 按值比较，创建时完成合法性验证。
- Aggregate 定义一致性和事务边界，不允许外部绕过根对象修改内部状态。
- Domain Service 只承载无法自然归属单个实体的领域规则。
- Application Service 负责用例编排，不复制实体内部规则。

## 3. 依赖方向

```text
apps → application → domain
apps → infrastructure → domain ports
renderer → contracts/kernel-client
```

- Domain 不依赖 Application 和 Infrastructure。
- Infrastructure 实现 Port，但 Port 由需要能力的内层拥有。
- 不同领域不能访问对方数据库表或 Repository 实现。
- 跨领域强一致性必须显式定义事务边界；其余通过事件和可恢复流程协作。

## 4. Command 与事务

- 每个 Command Handler 建立明确事务边界。
- 领域状态和对应 Outbox/Audit 记录应在同一事务提交。
- 外部网络调用不得占用数据库事务；使用预留状态、任务或 Outbox。
- 事务提交后再发布进程内通知；失败必须可安全重试。
- 删除、发布、云上传等高风险命令必须经过权限和审批策略。

## 5. 事件

- 领域事件描述已发生业务事实，不表达“请求做某事”。
- 事件名称和字段稳定、可追踪并带版本。
- Handler 必须考虑重复投递；副作用消费者具备幂等策略。
- 不把事件总线当作隐藏函数调用，关键业务流程需要可观察状态。

## 6. 时间、随机数和 ID

- 通过 Port 注入 Clock、ID Generator 和 Random Source。
- 测试中使用确定性实现。
- 业务逻辑不直接读取系统时间或生成随机 ID。

## 7. 禁止事项

- 贫血实体配合巨型 Service 承载全部规则；
- Repository 返回可被任意修改的数据库行；
- 用布尔字段组合隐式状态机；
- 领域异常携带 UI 文案；
- 跨领域级联删除而没有影响分析和恢复策略；
- 仅因为可能复用就提前建立抽象基类。
