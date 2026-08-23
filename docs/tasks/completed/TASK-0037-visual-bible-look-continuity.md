# TASK-0037 Visual Bible、Look 与连续性绑定

状态：Completed

## 1. Goal

建立 Production Visual Development 拥有的完整 P0 `VisualBibleVersion` 与 `VisualBibleRelease`：用户在当前 ScriptRelease 和 VisualClassificationVersion 上编辑具体 Style Bible、Character/Location/Prop Look、参考 Artifact、最小 ContinuityGroup 与精确 ScriptSceneVersion LookBinding，保存不可变版本并显式发布，为 TASK-0038～0042 的导演设计、ShotPlan 和 StoryboardRelease 提供可追溯的正式视觉输入。

## 2. Source requirements

- RPD：视觉开发、角色/地点/道具设计、版本锁定、生产交接和可追溯性；
- Accepted ADR：ADR-0003、0004、0005、0012、0013、0015、0017；
- 架构文档：`modular-content-production-system.md`、`media-production-and-delivery.md`、`narrative-design-and-memory.md`、`storyboard-shot-continuity-and-workflows.md`、`data-and-truth-model.md`、`domain-map.md`；
- 模块文档：`production-visual-development.md`、`artifact-platform.md`、`narrative-foundation.md`；
- 上游 Task：TASK-0031、0034～0036；P0 顺序见 `P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context and gap analysis

TASK-0036 已建立 Production 模块、六维 VisualClassificationVersion、当前 DeliveryBriefRelease/ScriptRelease 门禁、实际依赖、ChangeSet/ImpactAssessment、Project migration `0014`、具名桌面边界和打包态 smoke。当前仍缺少：

- Visual Classification 只能表达高层媒介和风格方向，不能表达具体色板、光线、材质、线条、角色妆造、地点空间或道具形态；
- Production 尚无 StyleBible、Character/Location/Prop Look、LookBinding、ContinuityGroup 或 VisualBibleRelease 真源；
- Artifact 平台已能按 Project 解析 active Artifact，但 Visual Development 还不能以类型化角色引用图片；
- Narrative 已提供锁定 StoryBaseline 的 Story Entity/World State Query，Structured Script 与 ScriptRelease 也提供明确 Scene member version；Production 尚未通过这些公开 Query 验证 Look subject 和 scene binding；
- 当前没有专门的 `CharacterAppearanceState` Aggregate。P0 不在 Production 补建或复制 Narrative 事实，而以 ScriptRelease 锁定的 Canon/Branch/RealityFrame/StoryBaseline 加明确 world range 作为 Narrative state ref；未来 Narrative 增加专门 AppearanceState Version 时以新依赖扩展；
- `ContinuityLedgerProjection`、Shot entry/exit State、Obligation、Finding、IntentionalDeviation 和跨镜头评估属于 TASK-0042；本任务只建立 Visual Bible 内可被账本消费的最小 ContinuityGroup 与 LookBinding 真源。

### 3.1 上游设计就绪检查

- [x] Visual Classification、Style Bible、Look、Binding、Continuity Group 和 Release 是不同概念，不使用 `visualConfig`、tag 或混合枚举；
- [x] Production Visual Development 拥有视觉实现；Narrative 拥有角色/地点/道具及剧情必须成立的状态；Artifact 只拥有文件字节和技术记录；
- [x] VisualBible、StyleBible、Look、ContinuityGroup、LookBinding 均有稳定 identity 与不可变 version；Release 有独立 ID/sequence/manifest；
- [x] Visual Bible 只绑定 Target ScriptRelease，不覆盖 Source Canon、Target Narrative 分类或 Story Truth；
- [x] 新增 Project `0015` migration 和 `0014 -> 0015` 外部备份；研究阶段不保留临时旧 Payload，但不修改任何已提交 migration；
- [x] 下游 Prompt、Workflow、Storyboard、Asset 和 QC 只读取已保存版本/Release；变化形成 ImpactAssessment，不直接重写下游；
- [x] Accepted ADR 已确定所有权、Artifact/Release/显式采用边界；本任务无需新增 ADR。

## 4. In scope

- 定义稳定 `VisualBible` 和不可变 `VisualBibleVersion`；保存完整、类型化视觉圣经草稿，锁定一个当前 VisualClassificationVersion 与当前 ScriptRelease，并派生锁定同一 DeliveryBriefRelease；
- 定义稳定 `VisualStyleBible`/Version，保存命名色板、构图、光线、线条/形状、材质和禁止项；不使用 Prompt、Provider 参数或万能 JSON；
- 定义 `CharacterLook`、`LocationLook`、`PropLook` 的统一稳定 identity 与 discriminated immutable Version：公共字段保存 label、design intent、silhouette、具体色板、材质、禁止项和参考 Artifact；各 kind 追加明确妆发/服装/配饰、建筑/空间/陈设/天气、形态/功能/状态/标记字段；
- ReferenceArtifact 使用类型化 role（identity/color/material/shape/spatial）和 rights basis，必须解析为同项目 active image Artifact；只登记人工参考，不把 Artifact 自动采用为 Look 或下游 Asset；
- 定义最小 `ContinuityGroup`/Version：绑定一个明确 subject、baseline Look、受控连续性维度、适用 scene/world range、变化原因和允许覆盖策略；
- 定义 `LookBinding`/Version：把 subject、明确 LookVersion、ContinuityGroupVersion、ScriptRelease 中精确 `scriptSceneId + version`、锁定 Story context 与 world range 绑定；禁止模糊 `sceneRef`；
- `production.saveVisualBibleVersion` 以完整 draft 保存 root/style/look/group/binding 版本；每个稳定对象携带 expected current version，规范化后未变化的子对象复用原 Version，变化才追加 Version；root 无实际变化拒绝；
- 保存时通过 Narrative 公共 World State Query 验证 subject 存在且类型与 Look kind 匹配，通过 ScriptRelease member refs 验证 scene version，通过 Artifact 公共 resolver 验证参考图；不跨模块 SQL；
- 每个 root Version 创建只含实际 style/look/group/binding 变化的 `VisualBibleChangeSet` 和类型化 `ImpactAssessment`，只标记 Prompt、Workflow、Storyboard、Asset、QC/Continuity 的复核范围；
- `production.publishVisualBibleRelease` 发布独立 Release envelope/manifest，显式包含 VisualBibleVersion、VisualClassificationVersion、StyleBibleVersion、LookVersion、ContinuityGroupVersion、LookBindingVersion 以及 Script/Delivery 上游 Release refs；发布前重新验证 current、完整性和 expected current release；
- 新 Release 将旧 current 推为 superseded；`production.revokeVisualBibleRelease` 保留不可变 manifest；`production.getVisualBible` 返回 current/history draft、current/history Release 和用于编辑的 current subject/scene/reference selectors；
- 新增 Protocol v12 严格契约、Project migration `0015_project_visual_bible`、外部备份、真实 SQLite Repository、Kernel 组合、具名 Main/Preload、最小可用 Visual Bible 工作台、测试、模块文档和打包态 smoke。

## 5. Out of scope

- 改写或新增 Narrative CharacterAppearanceState/LocationState/PropState；从剧本文本自动抽取 Look；AI/Preset 自动采用；
- Prompt 编译、LoRA/模型/Workflow Binding、GenerationRun、Candidate、Adoption 或生成定妆图；
- ShotPlan、StoryboardPanel、Animatic、Continuity Ledger/State/Obligation/Finding/Evaluation、跨镜头 QA 或 IntentionalDeviation；
- VoiceProfile、声音连续性、复杂 Rights/Policy Decision、Library 共享 Look、团队评审/RBAC；
- 任意自由 JSON、Provider-specific 参数、跨项目 Artifact、跨 Production 子模块 SQL 或修改既有 migration。

## 6. Architecture constraints

- Production Visual Development 只通过 Narrative、Artifact、Workspace & Project 和自身公开 Application API 读取上游；Repository 只访问 `production_visual_bible_*` 所拥有表；
- Stable identity、immutable content version、current binding、VisualBible root version 和 Release 必须分离；不得用 Artifact ID、Story Entity ID 或 Release ID 代替 Look/Binding identity；
- Look subject 必须是 Target Canon Story Entity，kind 只允许 character/location/prop 且与 Ontology type 一致；Production 文本不成为 Story Assertion；
- 每个 scene binding 使用 ScriptRelease member refs 中的精确 scene member ID/version，并保存 release 锁定的 StoryBaseline/Canon/Branch/RealityFrame；
- Reference Artifact 只保存公开 Artifact ID/hash/media type/role/rights snapshot，不保存绝对路径或复制文件；trashed、跨项目、非图片引用失败；
- 保存事务同时提交实际新增的 child versions、root version/binding、ChangeSet、ImpactAssessment、幂等回执、Audit 和 Outbox；发布/撤销各自使用独立事务和 receipt；
- 幂等指纹基于规范化完整意图；同键同意图返回原结果，同键不同意图冲突；expected current 在事务内再次比较；
- Release manifest 使用 canonical hash，released 后不可修改；新发布只推进生命周期，不删除或覆盖历史；
- Renderer/Main/Preload 不复制领域验证，只暴露具名能力并双边运行时校验。

## 7. Acceptance criteria

- [x] 用户可在当前 VisualClassificationVersion/ScriptRelease 上保存 Style Bible、至少一个 Character Look 和一个 Location Look，并通过明确 scene/world range 建立 LookBinding/ContinuityGroup；Prop Look 使用同一正式模型；
- [x] root/style/look/group/binding 均保留稳定 identity 和不可变版本；未变化 Style/Location 复用旧 Version，引用所指 Look/Group Version 变化时 Binding/Group 依法追加 Version，ChangeSet 不夸大无关成员；
- [x] subject 类型错误、Source/跨项目/不存在 Entity、模糊或不在 Release 的 scene、无效 world range、Look/Group/Binding 关系不一致均失败且无部分写入；
- [x] Reference Artifact 必须为同项目 active image；trashed、文档、跨项目或不存在 Artifact 失败；引用保存 hash/media type/role/rights，绝不保存路径；
- [x] current/stale expected、同键同/不同意图、并发、root no-op 行为确定；重启后可读完整历史且历史版本不变；
- [x] VisualBibleChangeSet/ImpactAssessment 只记录实际 style/look/group/binding 变化，不创建 Prompt、Workflow、Storyboard、Asset、Narrative 或 Continuity Ledger 事实；
- [x] VisualBibleRelease manifest 显式锁定 root/style/look/group/binding、VisualClassificationVersion、ScriptRelease 与 DeliveryBriefRelease；上游非 current/已撤销/不匹配或 draft 不完整时拒绝发布；
- [x] Release publish/revoke/supersede、expected current、manifest hash、幂等回执、Audit/Outbox 和历史读取行为确定；发布不复制 Artifact；
- [x] `production.getVisualBible` 通过公开模块组合 current subject、精确 script scene 和 active image selector；UI 支持具体 Style、三类 Look、参考图、最小连续性/Binding、保存、发布及历史/影响查看；
- [x] Protocol v12 在 Contracts/Kernel/Main/Preload 双边拒绝额外字段、伪造 kind/scene/ref、通用 IPC 和错误响应泄漏；
- [x] `0014 -> 0015` 前生成 `before-0015_project_visual_bible` 外部备份；已有 Visual Classification/Narrative/Script/Release 保持，Visual Bible/Release 集合为空；
- [x] 打包态 smoke 在 VisualClassificationVersion 后保存并发布 VisualBibleRelease，经公开 get Query 读回相同 manifest、Character/Location Look、精确 scene binding、上游 refs 和 reference Artifact hash。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Production Visual Development、Project migration/备份、Kernel composition、Desktop Main/Preload/Renderer、smoke、测试和相关文档；
- 允许扩展 Artifact/Narrative 模块公开只读 Application Port 或类型导出，但不得修改其事实/Repository 或表。

## 9. Forbidden changes

- 不允许修改：已提交 migration SQL/ID/checksum、已完成 Task、Narrative/Artifact 私有表、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、万能 Asset/Release/Version 表、跨模块 Repository、自动生成/采用、外部 Provider、自由 metadata/Prompt JSON、模糊 scene ref 或视觉事实反写 Story Bible。

## 10. Validation

- 单元/契约：strict discriminated DTO、规范化/hash、child version reuse、关系不变量、ChangeSet/Impact、Release manifest；
- 集成：真实 SQLite save/update/no-op/history/restart/concurrency、subject/scene/reference 门禁、发布/supersede/revoke、Audit/Outbox、外键和跨模块零写入；
- 迁移：`0014 -> 0015` 项目外备份、旧数据保留、空集合和 checksum；
- UI/IPC：具名双边校验、三类 Look/参考/Binding 编辑、保存发布、错误与历史；
- 门禁：受影响 Prettier、`git diff --check`、全仓 lint/typecheck/test、Electron package、打包态 smoke。

## 11. Data, security and migration

- 数据变更：新增 Project `0015_project_visual_bible` 与 `production_visual_bible_*` identity/version/member/binding/release/dependency/change/impact/command/audit/outbox 表；
- 隐私：数据库只保存受控视觉文本、稳定 ID、公开 Artifact hash/media type 和权利枚举；日志只记录 project/version/release ID，不记录剧本文本、参考图内容、绝对路径或私密 Prompt；
- 恢复：代码按单一提交回退；研究库从项目外 `before-0015_*` 备份恢复副本，不逆写 migration 或删除历史。

## 12. Open questions

None。P0 采用完整 VisualBible root + 最小 Style/Character/Location/Prop Look + scene/world-range Binding/ContinuityGroup；专业连续性账本和生成 Provenance 分别由 TASK-0042、TASK-0043～0046 实现。Narrative 专门 AppearanceState Version 出现前，绑定明确锁定 ScriptRelease 的 StoryBaseline 与 world range，不以 Production 字段替代 Narrative Truth。

## 13. Completion evidence

- Protocol v12 提供四个严格具名能力，Kernel/Main/Preload/Renderer 均做运行时校验；
- migration `0015_project_visual_bible`、项目外备份、真实 SQLite Repository、公开上游门禁、版本复用、ChangeSet/Impact、Release lifecycle、Audit/Outbox 和幂等已落地；
- 工作台支持 Style Bible、三类 Look、图片参考、精确 Scene/world-range 连续性绑定、保存、发布、撤销和历史查看；
- 验证通过：全仓 ESLint、全仓 TypeScript、39 个测试文件共 155 项、Electron Forge package、打包态 smoke；smoke 输出 Protocol v12、VisualBible v1、VisualBibleRelease 1、2 个 Look，并读回同一 manifest、Scene binding 和参考图 hash。
