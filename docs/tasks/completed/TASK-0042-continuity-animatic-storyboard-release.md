# TASK-0042 连续性账本、Animatic 与 StoryboardRelease

状态：Completed

## 1. Goal

交付不依赖生成 Provider 的 Production Storyboard M2 发布闭环：从 current Storyboard Panel/Timing 和 ShotPlan 构建可追溯的预生成连续性账本与不可变评估报告，记录受治理的有意偏离，建立整数帧 AnimaticTimelineVersion，并显式发布可被 Media、Audio、Post 和 TASK-0043～TASK-0051 锁定消费的 StoryboardRelease。

## 2. Source requirements

- RPD 章节或需求 ID：跨镜头连续性、分镜节奏/回放、分镜发布与下游交接；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0012、ADR-0013、ADR-0016、ADR-0017；
- 架构文档：`storyboard-shot-continuity-and-workflows.md`、`media-production-and-delivery.md`、`data-and-truth-model.md`、`process-model.md`；
- 关联任务：TASK-0028、TASK-0029、TASK-0035～TASK-0041；后续由 TASK-0043～TASK-0051 消费。

## 3. Context

TASK-0041 已提供锁定 exact ShotSequenceVersion 的 current StoryboardTimingPlanVersion、稳定 Panel identity/不可变 PanelVersion、规划图片 Artifact binding 和可恢复 Draft。当前还没有把相邻 occurrence 的 entry/exit 状态、变化条件与证据分离建模的连续性账本，没有能证明 pre-generation 合同自洽的不可变报告，没有受治理的 IntentionalDeviation，也没有与 Post Timeline 隔离的 AnimaticTimelineVersion 或正式 StoryboardRelease。

### 3.1 Gap analysis

- ShotPlan 已保存 `action/camera/eyeline/lighting/look/prop/screen_direction/sound/spatial/story_state` 连续性意图和 entry/exit 文本，但 current Storyboard Query 尚未按 exact Sequence adjacency 构建 State、Edge、Obligation 或 EvaluationReport；
- VisualBibleRelease 已保存 LookBinding/ContinuityGroup，Staging/ShotPlan 已锁定空间、动作、Look 和声音输入，但系统没有只读组合投影；Observation/Finding 也尚未存在，不能把未来候选观察反写上游事实；
- Timing 已提供每个 occurrence 的连续 record frame、PanelVersion 顺序和 rational frame rate，但没有与 Post EditTimeline 分离的 AnimaticTimelineVersion、Panel clip/source/record range 或 scratch cue 规划；
- 当前最高项目迁移为 `0019_project_storyboard_panels_timing`，需追加 `0020_project_storyboard_continuity_release` 并纳入项目包外迁移前完整性备份；
- `@narrativeos/contracts` 当前 Protocol v16，尚无 Continuity State/Edge/Obligation/Report、IntentionalDeviation、Animatic Timeline、StoryboardRelease/Collection 或对应 Command/Query；
- Main/Preload/Renderer 只有 Panel/Timing 草稿与正式版本工作台；需增加具名评估、偏离、Animatic、发布/撤销和组合工作区能力。

### 3.2 上游设计就绪检查

- [x] Narrative/Visual/Staging/ShotPlan 高层事实、Continuity State 投影、Transition、Obligation、Edge、EvaluationReport、Observed Finding、Deviation 和 Release 是正交概念；本任务不引入候选 Finding，也不把报告当上游事实；
- [x] Production Storyboard 拥有 pre-generation Ledger/Report、IntentionalDeviation、AnimaticTimeline 和 StoryboardRelease；Narrative、Visual、Delivery、Library、Audio 与 Post 只提供或消费确切版本；
- [x] StateSnapshot/Edge 是锁定 EvaluationRun 的不可变投影，Obligation/Deviation/Animatic/Release 使用稳定 identity 与不可变 Version/Release；报告始终锁定 exact input IDs 和 rule version；
- [x] source/target/current 保持隔离：State 值保存来源类型与 Version Ref；未来候选 Observation 属于 post-generation Finding，不进入本任务，也不得改写 State source；
- [x] 研究阶段不保留旧公共协议兼容；数据库只追加 migration、迁移前备份、旧 Version/Release 保留，回退通过新 Evaluation/Version/Release 或 revoke；
- [x] 报告可阻断 Prompt/生成/采用，Animatic/Release 可被 Audio/Post/Export 消费，但本任务不编译 Prompt、不运行 Provider、不创建 Candidate/Adoption、不创建 Post Timeline；
- [x] ADR-0017 已固定连续性、Animatic 与 Release 边界，无需新增 ADR。

## 4. In scope

- `ContinuityEvaluationRun` 与不可变 `ContinuityStateSnapshot`：按 exact Timing/Sequence occurrence 的 entry/exit 和 ShotPlan continuity intent 构建有来源的已知值/Unknown 投影；
- `ContinuityEdge`：按 locked ShotSequenceVersion 的相邻 occurrence 建立 A exit → B entry 的 record cut frame 和 Panel evidence；
- `ContinuityObligationVersion`：逐 Edge/Dimension 表达 `must_equal / must_be_compatible / must_change / unconstrained`、来源、理由和稳定 identity；
- `ContinuityEvaluationReport`：逐义务给出 `pass / warning / fail / unknown / intentional_deviation`、A/B 值、证据 PanelVersion、修复建议、overall result、内容哈希和 rule version；Unknown 不当作 Pass；
- `IntentionalDeviationVersion`：只允许用户解释可偏离的连续性 warning/fail，锁定 exact report/edge/obligation、理由、创作意图和证据；不得绕过缺失输入、Policy、权利、安全、技术硬约束或伪造新上游事实；记录后必须显式重新评估形成新 Report；
- `AnimaticTimelineVersion`：锁定 current TimingPlanVersion/rational frame rate，按 occurrence/PanelVersion 形成连续 record clip/source range、转场和 typed scratch Dialogue/Sound Cue；可选绑定同项目 active image/audio/video preview Artifact，但结构化 Animatic 才是真源，且不等于 Post EditTimeline；
- `StoryboardRelease`：显式发布时重新校验 exact current Sequence/ShotPlan/Panel/Timing、current pre-generation ContinuityReport、IntentionalDeviation、Animatic、上游 Delivery/Script/Visual/Directing/Knowledge；manifest 锁定全部 IDs、hash、发布序号、兼容声明和 Provenance；支持显式 revoke，不删除旧 Release；
- Evaluate Continuity、Record Deviation、Create Animatic、Publish/Revoke StoryboardRelease 和组合 `getStoryboardReleaseWorkspace` 具名 Command/Query；幂等、expected-current、ChangeSet/Impact、Audit/Outbox；
- `0020_project_storyboard_continuity_release` migration、Protocol v17、Kernel/Main/Preload/Renderer 最小多视图工作台、契约/领域/SQLite/UI/packaged smoke 测试和模块文档。

## 5. Out of scope

- Candidate/VLM 自动或人工 `ObservedContinuityFinding`、post-generation 连续性 QA、候选忠实度与采用（TASK-0045～TASK-0046）；
- Workflow Catalog/Profile、CompiledPrompt、Operation、ComfyUI/Provider、模型或自定义节点（TASK-0043～TASK-0046）；
- 正式 Voice/Music/SFX、AudioRelease、Post EditTimeline、Subtitle、QC、Deliverable、OTIO/AAF/XML 和 Conform；
- 自动渲染 Animatic 视频。P0 保存结构化 AnimaticTimelineVersion 并可锁定用户导入的预览 Artifact；缓存或预览文件不是发布真源；
- 将自由文字 State、报告结果或 IntentionalDeviation 写入 Narrative、Visual Bible、Staging 或 ShotPlan。

## 6. Architecture constraints

- Ledger 是可重建的锁定投影而非第二真源；State 必须保存来源 Version Ref，报告/偏离只能解释或阻断，不能改变 Narrative/Visual/ShotPlan 值；
- `State != Transition != Obligation != Edge != Report != Finding != Deviation`；P0 不以一个连续性分数或自由 JSON 混合这些概念；
- pre-generation 评估先检查单 occurrence 合同，再检查 adjacency；Unknown 永不自动 Pass；`compatible` 不等于 `equal`；有意偏离只能解释允许偏离的连续性结果，不能降低硬门禁；
- Animatic 和 Post EditTimeline 使用不同 Aggregate；时间均为 rational rate + integer frame，并明确 source/record 与 end-exclusive；
- StoryboardRelease 只锁定正式不可变版本和 active Artifact 摘要，不读取开放 Draft、React Store、UI selection、缓存或实时外部任务；
- 发布必须 current/exact/fresh 且无未解决硬失败/Unknown；历史 Report/Animatic/Release 不因上游变化被改写，只在 Query 显示 stale/superseded/revoked；
- 正式写入只经 Kernel Command Bus；Main/Preload 严格具名路由；Renderer 不访问数据库、文件系统、通用 IPC 或 Artifact 路径。

## 7. Acceptance criteria

- [x] Given current formal Panel/Timing and ready ShotPlans，When evaluate continuity，Then锁定 exact inputs，按每个 occurrence 生成 entry/exit State，按 adjacency 生成 Edge/Obligation/Report，且幂等重放不重复写入；
- [x] Given maintain/must-change/unconstrained/Unknown 与相同/不同状态，When evaluate，Then分别得到 pass/warning/fail/unknown，Unknown 不当作 Pass，record cut frame 与证据 PanelVersion 正确；
- [x] Given 可解释的连续性冲突，When record IntentionalDeviation and re-evaluate，Then新 Report 显示 intentional_deviation 并锁定 exact deviation；缺失输入、跨项目/过期 report/edge/obligation 或硬门禁偏离被稳定拒绝；
- [x] Given current Timing，When create AnimaticTimelineVersion，Then occurrence/Panel clip source/record 范围连续、总帧/帧率一致，typed scratch Dialogue/Sound Cue 合法，可选 preview Artifact 受控绑定；
- [x] Given 内容或 Timing 改变，When create next Animatic，Then parent/current 正确推进、旧版本仍可读；非 current Timing、越界 Cue、错误 Artifact 类型/状态/摘要被拒绝且无部分写入；
- [x] Given current passing/deviated Report and Animatic，When publish StoryboardRelease，Then manifest 锁定上游、Sequence/Item/ShotPlan/Panel/Timing、State/Obligation/Report/Deviation、Animatic/Artifact 与 hash，Audit/Outbox 完整；
- [x] Given stale/blocked/unknown/failed inputs、开放 Draft、过期 expected current 或 revoked upstream，When publish，Then稳定阻断；Given released version，When revoke，Then生成可追溯生命周期变化且不删除历史；
- [x] Given Renderer 工作台，When 经具名 Preload/IPC 评估、解释偏离、建立 Animatic、发布/撤销，Then可查看 A-exit/condition/B-entry、证据、结果、帧时间线、readiness、manifest 与历史；
- [x] Given packaged Electron smoke，When 经公开协议从 TASK-0041 正式 Timing 评估连续性、建立 Animatic、发布、重启并查询 Release，Then exact manifest/history 可恢复且数据库未被测试直接写入。

## 8. Allowed changes

- 允许修改：`packages/contracts/`、`apps/kernel/`、`apps/desktop/`、相关 `docs/`；
- 允许新增：Production Storyboard Continuity/Animatic/Release domain/application/repository、追加 migration、契约/集成/UI/packaged smoke 测试和模块文档。

## 9. Forbidden changes

- 不允许修改：任何已提交 migration、TASK-0001～TASK-0041 历史内容、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、自由 JSON 领域入口、通用 IPC、绝对 Artifact 路径、自动生成/采用、候选观察反写、浮点秒真源、Post Timeline 或以缓存/预览冒充 Release 真源。

## 10. Validation

- 单元测试：State/Edge/Obligation/Report/Deviation/Animatic/Release Schema，identity/hash、结果矩阵、整数帧/source-record 范围和 manifest；
- 契约/集成测试：严格 Zod、真实 SQLite 幂等/current/历史/原子性、Unknown/硬门禁、偏离重评、Artifact、发布/revoke/Audit/Outbox、0020 迁移与备份；
- 类型与静态检查：定向 Prettier、全仓 lint、全仓 typecheck；
- 构建或冒烟测试：全仓测试、Electron package、packaged smoke；
- 人工验收：检查 Ledger 非第二真源、Finding 未提前引入、Animatic/Post 隔离、Release exact/fresh、旧历史不改写、最终 diff 与工作区状态。

## 11. Data, security and migration

- 数据变更：追加 `0020_project_storyboard_continuity_release`；规范化保存 EvaluationRun、State、Edge、ObligationVersion、Report/Item、DeviationVersion/current、Animatic identity/version/clip/cue/ArtifactRef、Release/dependency/manifest、ChangeSet/Impact、Command receipt、Audit/Outbox；应用前生成项目包外完整性备份；
- 权限/隐私影响：保存用户确认的结构化创作解释、受控 Artifact 摘要和版本引用，不保存绝对路径、原始媒体、Prompt、Provider 凭证或候选私密观察；
- 回退方案：代码按单一目的 Commit 回退；旧代码不得猜测写入 0020；历史报告/版本/Release 不变，业务回退通过新评估/版本/Release 或 revoke。

## 12. Open questions

None。P0 连续性只评估正式上游与手工分镜的 pre-generation 合同；候选观察和 post-generation QA 在 TASK-0045～TASK-0046 加入同一报告体系。Animatic 首期是结构化整数帧 Timeline，可选绑定用户导入预览，不承诺自动渲染视频。

## 13. Completion evidence

- 修改摘要：新增 Protocol v17 的 Continuity State/Edge/Obligation/Report、IntentionalDeviationVersion、AnimaticTimelineVersion/occurrence transition/Panel clip/typed cue 与 StoryboardRelease 六个具名 Command/Query；Production Storyboard 通过 `0020_project_storyboard_continuity_release` 规范化保存 identity/version/current、ChangeSet/Impact、幂等回执、Audit/Outbox；Renderer 提供按场景评估、软冲突解释重评、Animatic、发布/撤销、证据/帧/manifest/历史视图；
- 验收映射：严格契约与领域规则覆盖 Unknown 非 Pass、equal/compatible/change/unconstrained 结果、硬门禁不可偏离、exact evidence、整数帧 source/record、occurrence transition、typed cue 和 release manifest；真实 SQLite 测试覆盖幂等/current/parent、Animatic v1/v2 历史、错误 Artifact/越界 Cue 原子失败、发布/revoke、0020 迁移备份、ChangeSet/Impact、Audit/Outbox 与 foreign key；Main/Preload/UI 测试覆盖六个具名能力、非法自由字段和完整工作台操作；
- 执行的验证及结果：`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（54 files / 208 tests）；`pnpm smoke` 通过（Electron arm64 package、Protocol 17、4 State、1 Edge/Obligation、2 occurrence transition、6 Panel clip、Animatic v1、StoryboardRelease #1、Kernel 重启后 exact manifest/history 恢复）；`git diff --check` 通过；
- 未执行验证和原因：无；
- 已知限制：当前只评估 pre-generation 正式上游；Candidate/VLM Finding、post-generation QA、Workflow/Operation 与媒体采用不在本任务；Animatic preview 可导入但不自动渲染；
- Commit：`9986f77`、`b90a9f9`、`9f6863f`、`30d6da9`、`1f2c945`、`9eff1b8`、`8010970`、`a24c95f`。
