# TASK-0035 DeliveryBriefRelease、ScriptRelease 与依赖影响

状态：Completed

## 1. Goal

把当前项目交付约束与已完成的结构化剧本分别发布为 Workspace & Project 拥有的不可变 DeliveryBriefRelease 和 Narrative 拥有的不可变 ScriptRelease，并用实际版本依赖、类型化 ChangeSet 与可追溯 ImpactAssessment 为后续 Visual/Storyboard/Audio/Post 提供可复现、可判断新鲜度的正式阶段输入。

## 2. Source requirements

- RPD 需求：PJ-002、PJ-003、项目生产主链与剧本发布交接；
- Accepted ADR：ADR-0003、0004、0005、0006、0010、0011、0012、0013、0015；
- 架构文档：`modular-content-production-system.md`、`data-and-truth-model.md`、`narrative-design-and-memory.md`、`media-production-and-delivery.md`、`domain-map.md`；
- 模块文档：`workspace-project.md`、`creative-classification-foundation.md`、`narrative-foundation.md`；
- 关联 Task：TASK-0024、0027、0030～0034；P0 顺序见 `P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context and gap analysis

TASK-0034 已能保存锁定 PlotPlan/StoryBaseline 的 StructuredScriptVersion，但它仍是允许不完整的 `draft` 工作对象，Production 不能安全依赖“当前剧本”。项目创建时已经形成正式 DeliveryClassificationVersion，却没有把预算约束与技术交付目标组合为下游可锁定的阶段 Release。仓库也没有正式 VersionDependency、Script ChangeSet 或依赖评估记录。

当前兼容点与边界：

- Workspace & Project 是 DeliveryBriefRelease 的唯一所有者；它从项目当前 DeliveryClassificationVersion 解析分类，Renderer 不能伪造分类快照；
- Narrative 是 ScriptRelease、ScriptReleaseChangeSet 以及“ScriptRelease 使用 DeliveryBriefRelease”的依赖记录/评估的唯一所有者；Narrative 通过 Workspace & Project 公开 Application Query 读取 DeliveryBriefRelease，不访问其表或 Repository；
- StructuredScriptVersion、PlotPlanVersion、StoryBaseline、Ontology Release 和 Target NarrativeClassificationVersion 均已有稳定身份与不可变版本，可组成 P0 NarrativeReleaseBaseline；
- Release 是不可变 manifest，不是内容副本或导出文件；当前指针和 lifecycle 状态可推进，released payload/manifest/hash 不得修改；
- 当前没有 Production 下游 Version，因此本任务建立可被后续模块消费的 ScriptRelease ChangeSet 和实际上游依赖，并实现 DeliveryBrief 替换对 ScriptRelease 的 Narrative-owned 评估；Visual/Shot/Voice/Timeline 的具体 ImpactAssessment 由各后续拥有模块创建。

### 3.1 上游设计就绪检查

- [x] DeliveryClassification、DeliveryBrief、Structured Script、ScriptRelease、VersionDependency、ChangeSet、ImpactAssessment 与 freshness 是正交概念，不共用混合状态或万能 Release JSON；
- [x] Workspace & Project 写 DeliveryBriefRelease；Narrative 写 ScriptRelease、其实际依赖、ChangeSet 和依赖评估；组合 UI 不改变所有权；
- [x] 两类 Release、Dependency、ChangeSet、ImpactAssessment 均有独立稳定 ID；Release 使用严格 schemaVersion、sequence、manifest hash 和不可变类型化 payload；
- [x] P0 只发布 Target Canon 的当前实现；Source Canon、AdaptationPlan 和 SourcePackageSnapshot 不与目标 ScriptRelease 混合；`current` 只作为发布前门禁，Release 内永远保存明确 ID；
- [x] 新增递增 Project `0013` migration 和 `0012 -> 0013` 项目外备份，不修改 `0001`～`0012`；研究阶段不建立旧值猜测或静默发布；
- [x] 后续 Prompt、AI、Visual、Storyboard、Audio、Timeline、QC 和导出只能锁定 Release ID；新上游只生成 ChangeSet/Assessment，不原地改写旧 Release 或自动重做资产；
- [x] ADR-0012 已接受跨阶段不可变 Release 与依赖影响模型；本 Task Spec 将其收敛为首个可运行垂直切片，无需新增 ADR。

## 4. In scope

- 定义独立、严格的 DeliveryBriefRelease 与 ScriptRelease envelope/payload，包含稳定 ID、sequence、schemaVersion、manifestHash、owner、released/superseded/revoked lifecycle、创建/批准/发布时间、provenance、变更摘要、兼容声明、上游 Release refs 和 Policy refs；P0 用户发布命令同时表达显式人工批准；
- DeliveryBriefRelease 锁定当前 DeliveryClassificationVersion，并增加类型化预算约束：ISO 4217 币种、可空的项目成本上限（最小货币单位）和云执行是否需批准；
- DeliveryBriefRelease 锁定 P0 技术交付规格：整数分辨率、rational frame rate、音频 sample rate、容器、视频/音频编码、色彩空间和声道布局；不使用浮点帧率或自由 metadata；
- ScriptRelease 锁定唯一 DeliveryBriefRelease、Target NarrativeClassificationVersion、Ontology Release、StoryBaseline/Canon/Branch/RealityFrame、PlotPlanVersion、StructuredScriptVersion/NarrativeRealization，以及明确 Scene/Beat/Action/DialogueLine version refs；
- 发布门禁要求所有锁定对象属于同一项目与坐标、均为各自当前正式版本，Structured Script 实现其锁定 PlotPlan 且 `analyzeStructuredScript` 无诊断；缺少 DeliveryBrief、Target 分类、完整脚本或坐标漂移时明确失败；
- 首次发布创建 Release sequence 1；后续发布使用 expected current release 乐观并发，创建新不可变 Release、把旧 current 标记 `superseded` 并保留历史；显式 revoke 只推进 lifecycle，不删除 manifest；
- ScriptRelease 发布时登记它对 DeliveryBrief、Narrative Classification、Ontology、StoryBaseline、PlotPlan 和 StructuredScript 的实际 VersionDependency，使用受控 dependency kind、类型化 selector、compatibility policy version 和 createdFrom；
- ScriptRelease 新版本相对上一版本生成粒度到 Scene/Beat/Action/DialogueLine stable ID 与字段路径的类型化 ChangeSet；仅变更一句对白时 ChangeSet 不命中无关 Scene；
- 提供 Narrative-owned DeliveryBrief replacement ImpactAssessment：比较 ScriptRelease 锁定的 DeliveryBrief 与明确候选 Release，按实际 selector 返回 `unaffected/compatible/review_required/regeneration_required/blocked` 和派生 freshness `current/stale/blocked/unknown`，保存规则版本、理由、证据与时间，不重写历史评估；
- 提供具名 publish/get/revoke/assess Command/Query、Protocol v10、`0013` migration、幂等回执、Audit/Outbox、最小发布交接 UI、测试、模块文档和打包态 smoke。

## 5. Out of scope

- 通用跨上下文 Release CRUD/万能表、可配置兼容规则 DSL、专用图数据库或可变 impact projection；每类 Release 与评估保持类型化；
- Rights/PolicyDecisionSnapshot 的真实发布、审批 RBAC、电子签名和多人 `draft -> in_review -> rejected` 协作；P0 policy refs 为空且必须显式显示，revocation 入口保留权利/安全撤销语义；
- 修改 DeliveryClassificationVersion、项目模型/Workflow/Style/Sound 配置、完整财务预算与成本台账；本任务预算只表达 Delivery Brief 的上限/审批约束；
- SourcePackageSnapshot、AdaptationPlanVersion、改编目标 ScriptRelease、Prompt/Context 编译、AI Writer Candidate 或自动采用；
- VisualBibleRelease、StoryboardRelease、ProductionAssetRelease、AudioRelease、Timeline/Deliverable Release 及其领域专用影响规则；
- 导出 Release 文件、压缩包、FDX/Fountain、媒体探测、生成或外部 Provider 调用。

## 6. Architecture constraints

- Release payload 必须是每类独立公共 Schema；不得使用 `itemVersionRefs[]`、`metadata: Record<string, unknown>`、通用 JSON Patch 或数据库行 DTO；
- DeliveryBrief 的分类值来自 Workspace & Project 权威 DeliveryClassificationVersion；请求只能提交预算/规格与 expected current release，不能覆盖分类或 content form；
- Narrative 不得访问 `project_delivery_*` 表；通过注入的 Workspace & Project Application Port 解析明确 DeliveryBriefRelease；跨上下文不伪造单事务；
- 发布命令先在事务外解析/验证上游公开快照，再在拥有模块短事务内写 Release/current pointer/Dependency/ChangeSet/Audit/Outbox；失败不得留下部分 Release；
- manifestHash 对 envelope 的不可变身份字段和类型化 payload canonicalize 后计算，不包含可变 current/lifecycle 投影；内容相同也创建独立业务 Release，幂等键才用于重放；
- `released` payload 永远不可更新；supersede/revoke 是独立 lifecycle 记录或受控状态推进，历史 Get 必须仍能返回原 manifest；
- freshness 是相对候选上游的 Assessment 结论，不写回旧 Version/Release；不得仅因 candidate Release ID 不同就全量 stale；
- ChangeSet 表达 Narrative 自己的事实差异；ImpactAssessment 表达下游拥有规则的判断，两者不得合并；
- 公共引用使用 `{kind, id, version}` 或领域专用 version ref，不使用 `latest`、React 状态、SQL rowid、路径、Artifact 字节或显示标签作身份；
- 所有写操作经过 Kernel Command Bus；Main/Preload 只暴露严格具名能力。

## 7. Acceptance criteria

- [x] 发布 DeliveryBriefRelease 时锁定权威 DeliveryClassificationVersion、预算和有理时间基准/技术规格，生成稳定 manifest hash、sequence、Audit/Outbox；伪造分类字段无法进入请求；
- [x] 发布 ScriptRelease 时锁定 DeliveryBrief、Target 分类、Ontology、StoryBaseline、PlotPlan、StructuredScript 与所有结构成员明确版本引用，且 manifest 可从重启后的 Project DB 完整恢复；
- [x] 缺少当前 Target 分类/DeliveryBrief、脚本有任一稳定诊断、锁定坐标不一致、选择非当前上游或已 revoked Release 时发布失败且无残行；
- [x] 同一幂等意图重放不重复发布，复用键不同意图冲突；stale expected current release 失败；后续发布保留历史并只 supersede 前一 current；
- [x] revoke 不删除或修改 manifest；被 revoke 的 DeliveryBrief 不能用于新 ScriptRelease，被 revoke 的 ScriptRelease 仍可历史查询但不能作为后续当前输入；
- [x] ScriptRelease 的 VersionDependency 只登记实际使用的明确上游版本、受控 dependency kind/selector/policy/createdFrom，列表有界、稳定排序且可从 Release 重建；
- [x] 修改单句 DialogueLine 后的新 ScriptRelease ChangeSet 只标识该 DialogueLine/文本字段及 audio/timing/semantic 依赖，不把无关 Scene/项目全量标记；
- [x] 对相同语义 DeliveryBrief 的候选评估为 unaffected/compatible；结构、语言或时长约束变化按规则产生 review/regeneration 与 stale；revoked/必要前置缺失产生 blocked，历史 Assessment 不被规则重跑覆盖；
- [x] Renderer 通过具名 Main/Preload 能力发布/读取 Delivery Brief 和 Script Release、查看门禁/依赖/ChangeSet/Impact/freshness、执行显式 revoke，不暴露路径、SQL、通用 IPC 或自由 JSON；
- [x] `0012` 项目升级前生成 `before-0013_project_delivery_script_release` 外部备份，StructuredScript/Plot/Story/分类数据保持不变，两类 Release 集合为空；
- [x] 打包态 smoke 在 StructuredScript save/get/analyze 后发布 DeliveryBriefRelease 与 ScriptRelease，读回依赖并完成一次确定性 impact assessment，日志输出 release sequence、manifest hash 摘要和 freshness。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Workspace & Project/Narrative Application/Domain/Infrastructure、递增迁移与备份、Kernel 组合根、Desktop 具名 Main/Preload/Renderer、相关测试和文档；
- 允许新增：两类类型化 Release 契约、领域模型/服务/Repository、`0013` migration、发布交接面板和测试 Fixture。

## 9. Forbidden changes

- 不允许修改：已有 migration、已完成 Task、其他上下文私有表/Repository、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新生产依赖、通用 Release/Dependency CRUD、自由规则 DSL、跨上下文 SQL、浮点金额/帧率、自动发布/撤销/采用、空 Production 模块或下游 Release 占位表。

## 10. Validation

- 单元测试：canonical manifest hash、rational frame rate/金额、Release lifecycle、Script member ref、Dialogue 粒度 ChangeSet、compatibility/freshness 规则；
- 契约/集成测试：严格 Zod、真实 SQLite、两类首发/替换/历史/revoke、幂等/并发、发布门禁、跨模块公开 Query、实际 Dependency、ChangeSet、Assessment 历史、事务回滚、重启和 `0012 -> 0013` 备份；
- 类型与静态检查：全仓 typecheck、lint、受影响文件 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态 DeliveryBriefRelease → ScriptRelease → dependency/impact query；
- 人工验收：发布面板明确区分工作草稿与已发布 Release；显示锁定 ID/sequence/freshness，撤销操作有明确语义且不会删除历史。

## 11. Data, security and migration

- 数据变更：新增 Project `0013_project_delivery_script_release`；Workspace & Project 前缀表保存 Delivery Brief release/current/lifecycle/command/audit/outbox，Narrative 前缀表保存 Script release/member refs/dependency/change set/assessment/command/audit/outbox；迁移前创建项目外一致性备份；
- 权限/隐私影响：发布仅保存结构化引用、预算上限、技术规格和受控摘要；Audit/Outbox/日志不得包含剧本文本、Dialogue 内容、绝对路径、SQL 或私密 Artifact 内容；
- 回退方案：代码按单一 Commit 回退；研究库从项目外 `before-0013_*` 备份恢复副本，不修改或逆写已提交 migration。

## 12. Open questions

None。P0 采用“用户显式发布即批准”的最小 Release 路径；多人评审、真实 Policy Snapshot、通用投影重建和各 Production 模块影响规则均已有明确后续所有者，不阻塞 M1 发布门禁。

## 13. Completion evidence

- 修改摘要：新增 Protocol v10 的 DeliveryBriefRelease/ScriptRelease 严格契约、生命周期一致性和错误响应；新增 `0013` 规范化迁移与 `0012 -> 0013` 项目外备份；Workspace & Project 发布权威分类/预算/技术规格，Narrative 通过公开服务发布剧本、六项实际依赖、成员版本、Dialogue 粒度 ChangeSet 和可追溯 ImpactAssessment；补齐 Kernel Command/Query、具名 Main/Preload、发布中心 UI、模块文档和打包态 smoke。
- 验收映射：真实 SQLite 集成覆盖两类首发/替换/历史/revoke、相同意图并发重放、不同意图冲突、stale expected current、非当前上游和剧本诊断门禁、单句对白 ChangeSet、unaffected/compatible/blocked 评估、重启、外键完整性、Command/Audit/Outbox 无残行以及 `0012 -> 0013` 备份；契约、IPC、Preload 和 Renderer 测试覆盖伪造分类、严格具名边界与最小 UI。
- 执行的验证及结果：`git diff --check` 通过；受影响范围 Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（32 files / 132 tests）；`pnpm package` 通过；一次完整 `pnpm smoke` 通过，生产包日志输出 Protocol 10、DeliveryBriefRelease v2、ScriptRelease v1、6 项依赖、manifest hash 摘要和 `current` freshness。
- 未执行验证和原因：未单独进行人工 Electron 点击走查；Renderer 交互测试、双边 IPC 运行时校验和打包态业务 smoke 已覆盖同一纵向路径。完整 smoke 成功后两次最终重跑均在 Forge 原生依赖准备阶段因外部地址 `20.205.243.166:443` 超时，业务 bundle 已构建且未进入应用断言，未继续无界重试。
- 已知限制：P0 Policy refs 为空且发布即表示用户批准；兼容规则固定为 `nos.release.compatibility:v1`，本切片只评估 Delivery Brief 对 Script Release 的影响；发布中心使用受控默认技术规格，复杂多变体交付、真实审批和 Production 下游评估由后续 Task 拥有。
- Commit：`7c19722 feat(release): add delivery and script release flow`；`374bc95 test(release): cover compatibility policy`。
