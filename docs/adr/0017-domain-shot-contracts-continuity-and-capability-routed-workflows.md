# ADR-0017 领域镜头合同、连续性账本与能力路由工作流

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0029
- 替代：None
- 被替代：None

## Context

ADR-0012 已建立模块化生产管线，ADR-0013 已规定生成候选与显式采用，ADR-0016 已建立导演分析、调度、Coverage 与规则知识。系统仍需把 ShotPlan 落成可操作的分镜工作台，并支持多个 ComfyUI/Provider 工作流生成图片、视频、分镜或完整片段。

若以 Workflow JSON 为镜头模型，业务语义会绑定节点 ID、自定义节点和模型参数；若以一个万能 Asset 表示 Panel、Take、Clip 和 Sequence，重排、局部重生、连续性和剪辑交接都会失去身份；若只在 Prompt 写“保持一致”，无法知道应该保持什么、何时允许变化、候选是否真的符合。还必须处理自定义节点是可执行代码、外部任务不可可靠取消、工作流可多输出以及 NLE 往返可能有损等现实约束。

## Decision drivers

- 正确性：镜头服务锁定剧情、调度、视觉、连续性、声音和交付合同；
- 可维护性：镜头语义与 ComfyUI 节点图、模型和 Provider 独立演进；
- 可扩展性：单镜头、批量、耦合多镜头和完整片段使用同一候选/采用语义；
- 可恢复性：重排、重生、取消、断线、部分失败和外部 Conform 不覆盖历史；
- 安全：Workflow、节点、模型、路径和外部 API 经过批准、锁版和最小权限；
- 互操作：时间线可导入导出但不替代项目真源；
- 创作体验：缩略图、镜头详情、时间线、连续性和候选比较共享选择与范围。

## Options considered

### Option A：ComfyUI Workflow-first

把 Workflow JSON、节点参数和输出文件直接绑定分镜卡。实现快，但模型/节点升级会改变领域含义，非 ComfyUI Provider 难接入，也无法稳定做连续性、采用和历史重放。

### Option B：万能 Shot/Asset/Timeline 对象

用一个对象贯穿场景、镜头、Panel、素材和 Clip。表面简单，实际会形成多拥有者共享可变对象，无法区分规划、候选、采用和素材使用。

### Option C：领域 Shot Contract + Continuity Ledger + Capability-routed Workflow Profile

用稳定 Shot/Sequence/Panel 身份和不可变 ShotPlan 表达业务；用可重建 Ledger 对齐跨镜头状态；用逻辑槽和 Profile 封装外部图；执行输出按业务所有者登记 Candidate。

## Decision

采用 Option C：

1. `ScriptSceneVersion`、`ShotSequence/Version`、`ShotSequenceItem`、`Shot/ShotPlanVersion`、`StoryboardPanel/Version`、`ShotTakeCandidate`、`ShotAssetVersion` 和 `TimelineClipVersion` 使用不同身份；镜号和顺序不是 ID；
2. `ShotSequenceVersion` 是不可变有序 Manifest；Item 表达 ShotPlan 的一次使用；重排只创建新 SequenceVersion，拆分/合并创建新 Shot 并保留 lineage；
3. `ShotPlanVersion` 是镜头生产合同，锁定叙事/导演、调度/摄影、时间/剪辑/声音、视觉/连续性、生成能力、Policy、Variation/Lock/Fallback 和上游版本；不保存节点 ID；
4. `ContinuityLedgerProjection` 从 Narrative、Visual Bible、Staging、ShotPlan、Candidate Finding 和 Post adjacency 构建；State、Transition、Obligation、Edge 与 Report 分离，观察不能反写事实；
5. 连续性在生成前检查合同，在生成后检查候选；Unknown 不当作 Pass，单镜头忠实度失败不能被跨镜头相似度掩盖；
6. StoryboardDraft 使用持久化 Command、乐观并发和 DraftCheckpoint；正式评审/发布构建不可变 Version/Release；UI undo 和 autosave 不是真源；
7. Production 拥有 GenerationIntent、CapabilityRequirement 和项目 ShotWorkflowBinding；Execution 拥有 Capability/Model/Workflow Profile 与 ExecutableWorkflow；Library 只发布跨项目目录 Release；
8. WorkflowProfile 同时锁定作者图、API 图、逻辑输入/输出槽、节点/模型依赖、权限、资源、许可、验证器和复现声明；只有 Adapter 解析节点 ID；
9. 工作流选择依次执行 Policy/安全、能力、环境健康、资源预算硬过滤，再做可解释软排序；Fallback 只能改变预先允许的维度，无兼容项返回明确能力缺口；
10. Workflow Import 只产生 Candidate。禁止自动安装/升级/执行未知自定义节点；节点包需要来源、精确版本、哈希、安全/权限审核、人工批准和回滚；
11. 每次执行锁定 `CompiledPrompt + ExecutableWorkflowSnapshot`，外部 `prompt_id/job_id` 只用于 Attempt 对账；Execution success 只产生已校验 OperationOutput；
12. 独立 Batch 使用 Child Operation，单镜头独立失败/采用；耦合多镜头使用 ResultBundle 与 OutputAllocationManifest，无法安全拆分时登记 SequenceTakeCandidate；
13. 一个工作流跨 Storyboard/Media 输出时，各拥有模块分别登记 Candidate 和采用；统一 Review Bundle 不创建跨模块万能 Adoption；
14. OTIO/AAF/EDL/XML 是版本化交换 Artifact；导入变化形成 Conform Proposal 和有损字段报告，不能直接修改项目版本或 Release；
15. 工作台采用 Scene/Sequence/Shot 导航、Storyboard/Stage/Camera/Animatic 主视图、Shot Inspector、Candidate Tray 与连续性证据面板，并保持生成与采用为两个明确动作。

详细模型见 `../architecture/storyboard-shot-continuity-and-workflows.md`。

## Consequences

### Positive

- 镜头可插入、重排、拆分、重生和复用而不破坏引用或历史；
- 连续性从模糊 Prompt 变成有来源、边界状态、证据和影响范围的系统能力；
- ComfyUI、多 Provider 和未来模型可替换，而 ShotPlan 与 StoryboardRelease 仍稳定；
- 一体化工作流可以充分利用，但不能绕过模块所有权与显式采用；
- NLE 往返、断线恢复、部分失败和旧 Workflow 重放具有清晰语义；
- 自定义节点供应链风险被纳入正式审批和最小权限边界。

### Negative

- 需要维护更多身份、版本、Manifest、槽映射、连续性维度和报告；
- Workflow 注册、依赖审核、dry run 与逻辑槽适配需要持续工程投入；
- 批量/耦合输出和跨模块 Review Bundle 增加 UI 与编排复杂度；
- OTIO/AAF/XML 往返无法保证无损，需要 Diff 与人工决策。

### Risks and mitigations

- Shot/Panel/Clip 概念被 UI 混用 → 公共契约使用类型化 Ref，显示术语可本地化但 ID 类型不可互换；
- 连续性 Ledger 成为第二真源 → 只存来源 Ref/观察/报告，可重建投影，事实修改路由原拥有者；
- Profile 槽位退化成自由 metadata → 版本化 Slot Schema、注册校验、受限纯映射和契约测试；
- 工作流升级破坏旧项目 → 旧图/依赖/Profile 不可变，Binding 显式升级，历史 Operation 锁定 Snapshot；
- 自定义节点恶意或越权 → 默认拒绝、隔离 Sidecar、版本/哈希/权限审查、无自动安装、ArtifactGrant；
- 多镜头 Bundle 被错误局部采用 → OutputAllocationManifest、可分性声明、CompositeCandidate 和全范围重验；
- 自动相似度奖励一致错误 → 先做忠实度门禁，事实/视觉/创作指标分开；
- 外部编辑覆盖项目 → Conform Proposal、stable ID/Version、loss report 和拥有模块 Command。

## Implementation constraints

- Renderer 不得直接访问 Workflow JSON、ComfyUI Endpoint、项目文件路径、SQLite 或 Credential；
- Main 只监督 Sidecar 和受控路由，不编译 Shot 业务规则；
- ShotPlan、Sequence、Panel、Continuity 和 Adoption 的正式写操作经过 Production Kernel Command Bus；
- Workflow/Provider 输入使用不可变 Snapshot 与 ArtifactGrant，不读取实时 Draft；
- 参数映射禁止任意代码、动态 SQL、Shell、文件系统或网络访问；
- 未批准节点/模型/外部 API 不得进入执行环境，缺失依赖不得自动修复；
- Candidate 注册和 Adoption 使用不同 Command/事务；跨模块结果分别登记；
- 时间使用 rational rate/整数 frame，所有时间值声明 source/record/parent 域；
- 外部交换文件和预演/媒体进入 Artifact Store，数据库保存结构、哈希、关系和受控路径；
- Profile 声明复现等级，未证明时不得声称 deterministic；
- 自动 QA Finding 必须保存模型/规则版本、置信和证据；
- StoryboardRelease 锁定上游、Sequence/Item/ShotPlan/Panel、Timing、连续性/规则报告、偏离和 Policy。

## Validation

- 在 Sequence 中插入/重排 Shot 不改变 Shot ID，旧 Release 仍按旧顺序重放；
- 拆分/合并保留 lineage，已引用旧 Shot 不被删除或偷换；
- 相邻 Shot entry/exit 的相等、兼容、变化和 Unknown 可分别报告；
- 候选中错误 Look 只产生 Finding，不修改 Narrative/Visual Bible；
- ShotPlan 不含 ComfyUI 节点 ID，切换 Profile 不改变镜头创作语义；
- 导入缺失自定义节点的 Workflow 不安装代码、不执行图，只产生依赖提案；
- `/prompt` 成功或外部 Job 完成不自动创建 Candidate/Adoption；
- 独立 Batch 部分失败保留其他结果，耦合 Bundle 不可分时拒绝局部采用；
- 单镜头重生保留旧 Candidate，并对 continuation 后代产生影响提示；
- OTIO 往返的未知、删除、复制、重排和重定时形成 Proposal/Diff，不直接覆盖 Release；
- 删除 UI/Animatic/Comfy 缓存不损失 ShotPlan、Candidate、Adoption 或 Release 真源；
- 从已采用结果可追溯全部业务合同和技术执行血缘。

## Revisit conditions

- 某类外部标准能无损表达 NarrativeOS 全部 Shot/Continuity/Adoption 语义并提供稳定实现；
- ComfyUI 提供经过验证的沙箱、细粒度权限和可移植依赖锁，改变当前自定义节点信任模型；
- 专业用户证明 ShotSequenceItem 或 Panel 分层无法支持真实动画/真人/VFX 项目；
- 多用户实时协作要求 CRDT 且 DraftCheckpoint/乐观并发无法满足；
- 多镜头模型稳定提供可寻址、可独立采用的结构化输出，允许简化 ResultBundle；
- OTIO 或其他交换格式成为权威协作真源，需重新决定服务器、锁和冲突语义。
