# ADR-0012 模块化生产管线与不可变阶段 Release

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0024
- 替代：None
- 被替代：None

## Context

项目需要从立项、来源、故事和剧本继续进入角色/场景视觉开发、分镜、媒体生成、配音、剪辑、质检、交付与发布。如果把这些能力放进一个 Production 万能模块和共享数据模型，Scene、Shot、Take、Asset、Clip 与 Release 会逐渐混淆，任何上游修改都可能触发不可控的全量重做。反之，立即把每个页面拆成新 Bounded Context、数据库或服务，又会增加本地桌面的分布式事务、部署和迁移成本。

ADR-0004 已确定八个 Bounded Context；ADR-0005、ADR-0009 分别确定 Artifact 和耐久执行边界。现在需要固定产品工作区与既有上下文的关系、阶段交付方式，以及下游如何响应上游版本变化。

## Decision drivers

- 正确性：每个业务事实和写操作只有一个拥有者；
- 安全与隐私：权利、审批和数据出境决策贯穿真实使用链路；
- 可靠性与恢复：阶段输入可复现，失败和撤销不破坏历史；
- 开发与维护成本：模块职责独立但首期不承担微服务复杂度；
- 性能与资源：允许增量影响分析和局部重做；
- 兼容性与演进：内部模块可以在有证据时提取为包、进程或服务。

## Options considered

### Option A：一个 Production 万能模块和通用 Asset/Scene

初始开发直接，但业务身份、不变量和版本关系会耦合；音频、剪辑和视觉变更难以精确影响分析。

### Option B：每个工作区立即成为独立上下文/服务

边界表面清晰，但本地应用需要大量协议、跨库一致性、部署、恢复和版本协调，远超首期收益。

### Option C：稳定 Bounded Context + Production 内部模块 + 不可变 Release

保留八个上下文，在 Production 内隔离 Visual、Storyboard、Media、Audio 和 Post Application/Repository；阶段间用类型化不可变 Release、Proposal、Event 和 ImpactAssessment 协作。

## Decision

采用 Option C：

1. 保持 ADR-0004 的八个 Bounded Context，不因新增页面自动创建新上下文；
2. Production 内至少拆分 Visual Development、Storyboard、Media Production、Audio Production 和 Post Production 模块，各自拥有公开 Application API、Repository、表、Command/Query 和事件；
3. 立项、来源/权利、Narrative、Production 各模块、Distribution 依次发布类型化不可变 Release manifest；
4. Release 锁定 item Version、上游 Release、Policy Snapshot、Schema 和 manifest hash；`released` 后不可修改，新 Release 替代旧 Release但不删除历史；
5. Stable Identity、Content Version、Release、Artifact、Candidate 和 Adoption 使用不同模型；
6. 上游采用新 Version 产生类型化 ChangeSet；下游根据实际 VersionDependency 和版本化兼容规则创建 ImpactAssessment；
7. `stale/blocked/unknown` 是相对指定上游版本的派生依赖状态，不原地污染旧 Version/Release；
8. 下游发现上游问题通过 Proposal 返回，不直接写对方事实；
9. UI 可以聚合跨模块 Query，但所有写入路由到唯一拥有模块；
10. 重任务继续复用 ADR-0009 DurableOperation，进程/Worker 与模块所有权分离。

详细模块、Release Payload、状态和影响规则见 `../architecture/modular-content-production-system.md` 与 `../architecture/media-production-and-delivery.md`。

## Consequences

### Positive

- 剧本、视觉、Shot、Take、Voice、Clip 和 Deliverable 身份清楚；
- 下游锁定明确输入，可复现旧版本并增量重做；
- UI 保持一体化，领域逻辑和数据仍可独立维护；
- 未来可按证据逐步提取资源密集或组织独立模块。

### Negative

- 需要更多类型化契约、Release manifest、依赖登记和影响规则；
- 组合 Query、版本比较和过期提示增加 UI/投影复杂度；
- 同一 SQLite 中也必须遵守模块表和 Repository 边界。

### Risks and mitigations

- Release 演变为万能 JSON 包 → 每类 Release 独立 Schema/DTO，公共 Envelope 只含跨阶段稳定字段；
- 上游小改动导致全量 stale → 记录字段/范围选择器和实际 VersionDependency，由下游规则评估；
- 影响投影丢失 → 从 Release、Adoption、CompiledPrompt 和 Timeline Binding 重建；
- 模块边界造成重复基础代码 → 只共享无业务含义的 Port、Value Object、Schema 与平台设施；
- 子模块被误当独立上下文 → 只有满足独立不变量、权限、资源、部署或团队证据才提取；
- 权利撤销无法阻断旧产物 → Release 锁定 Policy Snapshot，撤销产生新的 Rights Impact 并阻止后续使用/发布。

## Implementation constraints

- 跨上下文不访问对方表/Repository；Production 子模块也默认通过公开 Application API 和类型化引用协作；
- Release manifest 只引用不可变版本，不保存“latest”或 Renderer 临时状态；
- Release、Version、Candidate、Adoption 和 Dependency 使用独立稳定 ID；
- ChangeSet 表达上游事实差异，ImpactAssessment 由下游拥有规则决定；
- 不物理级联删除已被 Release、Operation、Timeline 或 Deliverable 引用的对象；
- 大文件只保存 ArtifactRef；Release 可以生成导出 Artifact，但其数据库 manifest 仍是权威结构；
- 时间线使用有理帧率和整数帧/sample，不用浮点秒作为唯一真源；
- 所有正式写入经过 Command Bus，Release/Adoption 与 Audit/Outbox 在短事务提交；
- 长任务锁定 Release/Version/Policy 和 OperationInputSnapshot，运行中不追随上游变化。

## Validation

- 从任一 DeliverableRelease 可追溯全部上游 Release、Version、Artifact、Policy、Operation 和 Adoption；
- 修改单句对白只命中对应 Voice/Subtitle/LipSync/Clip，而不是整部影片；
- 修改 Look、Location、Shot 时长和权利分别产生正确的最小影响类型；
- 旧 Release 在新 Release 发布后仍可打开和复现；
- 组合页面写操作只能命中事实拥有模块；
- 删除影响投影后可从正式依赖完整重建；
- Crash/retry 测试证明 Operation success、Candidate、Adoption 和 Release 不会被混成一个状态。

## Revisit conditions

- 某 Production 子模块出现独立权限、团队、部署或资源需求且模块 API 已稳定；
- SQLite 内模块隔离无法满足真实并发/性能目标；
- 行业标准交换格式足以替代某类内部 Release 且不损失版本/权利/血缘；
- 影响依赖规模超过本地投影能力，需要专用图实现，但正式依赖仍保持真源边界。
