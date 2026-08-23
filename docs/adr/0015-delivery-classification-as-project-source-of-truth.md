# ADR-0015 Delivery Classification 作为项目交付事实真源

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0027
- 替代：ADR-0014
- 被替代：None

## Context

ADR-0014 正确建立了 Delivery、Narrative 与 Visual 三类正交、版本化分类，但为了兼容已实现的 `ProjectBaseline.contentType`，同时保留旧枚举并增加只读 Content Form 映射。NarrativeOS 尚未上线，当前数据和公共协议都只用于研究验证。继续维护旧枚举、兼容映射和正式 Delivery 分类两个模型，会制造双重事实、额外迁移路径和长期认知成本，却没有真实用户兼容收益。

## Decision drivers

- 正确性：Content Form 只有一个正式、版本化事实来源；
- 安全与隐私：不改变现有进程、项目访问和受控写入边界；
- 可靠性与恢复：已提交 migration 保持不可变，破坏性收口仍通过新 migration 和项目外备份执行；
- 开发与维护成本：删除旧枚举、兼容投影和双契约，避免长期双写；
- 性能与资源：读取直接返回当前 Delivery Classification，不再组合兼容视图；
- 兼容性与演进：研究阶段明确不提供旧协议或旧 `contentType` 语义兼容窗口。

## Options considered

### Option A：继续保留 contentType 兼容视图

风险最低，但正式 Delivery Version 落地后仍要维护旧枚举、映射、测试和迁移语义，形成两个事实入口。

### Option B：直接修改历史 migration

能得到最干净的空库 Schema，但破坏 migration 校验和、备份与可恢复性规则，也会让已经运行过当前代码的研究数据库无法可靠识别版本。

### Option C：用新 migration 和破坏性公共契约收口

保留历史和数据库演进证据，同时删除运行时旧模型。已有研究项目不解释旧 `contentType`，Content Form 明确重置为 `unspecified`；其他仍属 Delivery 的正交设置可以迁入首个正式版本。

## Decision

采用 Option C，并继承 ADR-0014 中除旧 `contentType` 兼容之外的多维分类结论：

1. 删除 `ProjectContentType`、`ProjectBaseline.contentType` 和 Delivery compatibility mapping；
2. Workspace & Project 以不可变 `DeliveryClassificationVersion` 和当前 Binding 作为唯一交付分类事实；
3. 项目创建直接提交稳定 `contentFormTermId` 与 Vocabulary Release，不接受旧字符串枚举；
4. Content Form 与平台、语言、画幅、结构、时长、质量、隐私和权利声明共同进入首个 Delivery Version；后续修改创建新版本；
5. `CreativeClassificationSnapshot.delivery` 返回正式 Delivery Version，不再返回 `source`、旧值或 `inferredDimensionIds`；
6. 公共协议直接升级且不提供旧 Payload 兼容窗口；
7. 新 migration 删除旧设置/创建意图中的 `content_type` 运行时结构。已有研究项目保留仍正交有效的设置，但 Content Form 统一写为 `nos.delivery.form.unspecified`，不根据旧值映射；
8. 已提交 migration、已完成 Task 和 Git 历史不得改写；ADR-0014 标记为 Superseded；
9. Narrative 与 Visual 分类、Source/Target 隔离、Vocabulary Release、Proposal、ChangeSet 和 ImpactAssessment 规则保持不变。

## Consequences

### Positive

- Content Form 不再存在双重身份或兼容映射；
- 新项目从第一条记录开始就是正式、可追溯的 Delivery Version；
- 公共契约、UI 和组合快照只使用稳定 Term ID；
- 后续 Delivery Variant 和影响分析可以直接扩展正式 Aggregate。

### Negative

- 当前研究数据库升级后丢弃旧 `contentType` 选择，需要重新确认 Content Form；
- 公共协议发生破坏性变化，旧桌面端或调用方不能与新 Kernel 混用；
- 新 migration 需要重建已有设置与创建意图表，验证范围扩大。

### Risks and mitigations

- 误把旧 `dynamic-comic` 解释为新视觉/题材 → 一律重置 Content Form 为 `unspecified`，Visual/Narrative 保持独立；
- 破坏性迁移失败 → 使用项目外 SQLite 备份、事务迁移、校验和和迁移测试；
- Delivery Version 再次混入 Narrative/Visual → Schema 只接受 `delivery.content_form` Term，组合 Query 保持只读；
- 研究调用方继续发送旧字段 → 严格运行时契约拒绝，并通过协议版本和契约测试显式暴露。

## Implementation constraints

- 不修改 `0001`–`0006` 等已提交 migration，只新增严格递增 Workspace/Project migration；
- 新表使用稳定 Version ID、项目所有权复合外键、Vocabulary Release 外键、当前 Binding、Audit 和 Outbox；
- 项目创建必须在一个受控 Saga 中写 Workspace 创建意图和 Project Delivery Version；
- Renderer/Main/Preload/Kernel 只暴露具名、严格校验的破坏性新契约；
- 迁移不得从任何旧 `contentType` 推断 Narrative 或 Visual Term；
- 完成实现前同步 Task Spec、架构、模块和协议文档。

## Validation

- 新项目只提交 namespaced Content Form Term，并返回正式 Delivery Version v1；
- 数据库和公共 DTO 不再存在 `contentType`；
- 旧研究项目升级后 Content Form 为 `unspecified`，其他正交 Delivery 设置保留，且存在项目外备份；
- `dynamic-comic` 不再是合法公共输入，也不产生 2D、动漫、时代或题材；
- Creative Classification Snapshot 组合正式 Delivery/Narrative 版本且不含兼容元数据；
- 类型检查、契约/迁移/Renderer 测试与打包态 smoke 通过。

## Revisit conditions

- 产品首次对外发布或出现必须跨版本打开的真实用户项目；
- Delivery Variant 需要独立于项目默认同时存在多个当前目标；
- 权利/隐私等字段迁移到独立治理上下文并需要跨上下文引用。
