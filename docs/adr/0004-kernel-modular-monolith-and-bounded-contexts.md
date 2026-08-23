# ADR-0004 Kernel 采用模块化单体与八个业务上下文

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0016
- 替代：None
- 被替代：None

## Context

NarrativeOS 的完整产品范围包含 38 个功能章节，但这些章节同时混合了导航、工作台、领域能力和平台能力。若将每个章节直接映射为包、数据库或进程，会产生大量跨包事务、循环依赖和空模块；若继续把所有能力放在 Kernel 根目录，又会形成无法审查的巨型应用。

系统需要在本地桌面单机部署中保持简单，同时为未来的团队服务、插件和独立执行器保留可演进边界。领域规则必须保持独立于 Electron、SQLite、Agent 框架和外部 Provider。

## Decision drivers

- 正确性：每类业务事实必须有唯一所有者，跨域修改路径必须显式；
- 安全与隐私：权限、权利、项目和生产执行边界能够独立审查；
- 可靠性与恢复：关键流程具有可观察状态，不依赖隐藏的跨模块调用；
- 开发与维护成本：避免 38 个包、微服务和重复基础设施；
- 性能与资源：本地进程内调用满足交互性能，不引入网络序列化；
- 兼容性与演进：稳定模块可以在出现真实需求后抽包或独立部署。

## Options considered

### Option A：Kernel 内八个业务上下文的模块化单体

在 `apps/kernel/src/modules/` 内按事实所有权组织业务模块，以公开 Application API、Query DTO 和领域事件协作。优点是事务和部署简单、所有权清晰、能够渐进抽包；缺点是需要自动依赖检查和严格评审防止内部越界。

### Option B：按 38 个产品章节建立 workspace 包

导航和需求映射直观，但大量章节没有独立写模型，会产生包爆炸、循环依赖、通用 DTO 和跨包深层导入。

### Option C：领域微服务与本地网络 API

隔离和独立部署最强，但当前单机产品会额外承担服务发现、端口、认证、分布式事务和版本协调，不符合本地优先阶段的成本与可靠性目标。

## Decision

Production Kernel 采用模块化单体，目标业务上下文为：

1. `workspace-project`：工作区、项目注册、项目生命周期、成员范围和项目设置；
2. `market-portfolio`：赛道、热点、竞品、机会和运营计划；
3. `rights-governance`：IP、授权约束、合规、审批策略和来源账本；
4. `narrative`：来源文档、Story Bible、本体、叙事知识图谱、改编和剧本；
5. `production`：素材语义、分镜、画布、Prompt 实例、时间线和质检；
6. `execution`：模型、Provider 能力、工作流、生成与媒体执行；
7. `library`：跨项目可发现、发布、授权和锁版的素材及模板目录；
8. `distribution-intelligence`：包装、发行、监控、归因、增长和收益。

系统设置、备份、Artifact、搜索、耐久任务、Agent、插件和 Sidecar 属于平台能力或扩展机制，不拥有上述业务事实。

平台 Durable Operation Runtime 只拥有 `OperationEnvelope`、Attempt、Lease、Dependency 等技术运行记录；任务所表达的业务意图和结果仍由发起上下文拥有。Execution 上下文拥有 RenderJob、Provider/模型/工作流执行和外部执行语义，不接管导入、备份、迁移等其他上下文的业务事实。

模块初始保留在 Kernel 内，只有同时具备稳定公共入口、真实调用者以及独立测试、权限或发布价值时才抽为 workspace 包。产品章节仍可作为 UI 路由和交付追踪单元，但不决定代码边界。

跨上下文只允许三种协作方式：

1. 由架构文档显式批准的极小强一致性事务；
2. 同步调用对方公开 Query/Application API，不访问对方表和 Repository；
3. 通过同事务 Outbox 发布事件，由幂等消费者更新投影或推进 Saga。

## Consequences

### Positive

- 业务事实拥有者和依赖方向可被明确审查；
- 本地单机保持一个 Kernel 部署单元和短事务；
- 可以按真实切片逐步建立模块，不预建完整产品空壳；
- 未来抽包或远程化时以公开 API 和事件为迁移边界。

### Negative

- 模块隔离主要依赖 TypeScript、Lint、测试和评审，不是物理进程强制；
- 某些跨域流程需要显式投影或 Saga，初期代码量高于直接跨表更新；
- 八个上下文仍会随真实用例调整内部聚合边界。

### Risks and mitigations

- `workspace-project` 或 `production` 演变为上帝模块 → 按事实所有权和聚合边界拆内部子模块，不以通用 Service 汇总规则；
- 通过共享类型绕过边界 → 共享层只保留技术信封和值对象，领域实体不进入全局包；
- 事件成为隐藏函数调用 → 关键流程保存显式 Saga/Operation 状态，事件只描述已发生事实；
- 为未来过早抽包 → 新包继续受 ADR-0001 的真实调用者和稳定入口门槛约束。

## Implementation constraints

- Kernel 启动层负责组合模块，模块不得反向依赖启动层；
- 每个模块至少包含 `domain`、`application`、`ports`、`infrastructure`、`migrations` 和 `module.ts` 中实际需要的部分；
- 不建立通用 `BaseAggregate`、万能 CRUD、万能 JSON metadata 或全局业务 DTO；
- `@narrativeos/contracts` 只承载跨进程传输契约，不成为领域模型仓库；
- 同一模块内部从相对路径导入，跨模块只从公开入口导入；
- 每个写命令只由一个上下文拥有，跨上下文流程由显式编排者负责；
- Library 只拥有目录、发布和授权元数据，不接管被索引对象的领域事实。

## Validation

- 依赖检查能够阻止跨模块内部路径和循环依赖；
- 第一个项目纵向切片在不访问其他模块 Repository 的前提下完成创建、查询和恢复；
- 通过架构测试或静态规则验证 Domain 不依赖 Electron、React、SQLite 和 Agent SDK；
- 评审每个新增模块是否具有唯一事实所有权和真实调用者。

## Revisit conditions

- 某一上下文需要独立部署、独立权限域或独立发布节奏；
- Kernel 规模使模块级门禁和增量构建不可接受；
- 团队协作需要远程服务并出现明确的网络一致性边界；
- 真实用例证明某个上下文同时拥有多个无法共同演进的写模型。
