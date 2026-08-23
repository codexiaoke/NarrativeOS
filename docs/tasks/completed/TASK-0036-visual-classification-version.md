# TASK-0036 VisualClassificationVersion

状态：Completed

## 1. Goal

建立 Production Visual Development 拥有的正式 `VisualClassificationVersion`，让用户在锁定当前 DeliveryBriefRelease 与 ScriptRelease 后，按正交视觉维度确认不可变的视觉媒介和高层风格方向，并通过公开契约、Project DB、组合分类快照和最小工作台为 TASK-0037 Visual Bible 提供可追溯输入。

## 2. Source requirements

- RPD：项目创作分类、视觉开发、生产主链与版本追溯；
- Accepted ADR：ADR-0003、0004、0005、0012、0013、0015；ADR-0014 的 Visual 分类结论由 ADR-0015 保留；
- 架构文档：`creative-classification-system.md`、`media-production-and-delivery.md`、`modular-content-production-system.md`、`data-and-truth-model.md`、`domain-map.md`；
- 模块文档：`creative-classification-foundation.md`、`workspace-project.md`、`narrative-foundation.md`；
- 上游 Task：TASK-0025～0027、TASK-0035；P0 顺序见 `P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context and gap analysis

当前实现已经具备权威 DeliveryClassificationVersion、按 Source/Target Canon 隔离的 NarrativeClassificationVersion、内置分类词汇和只读 `CreativeClassificationSnapshot`。TASK-0035 又发布了可锁定的 DeliveryBriefRelease 与 ScriptRelease。但 Production 尚无可写模块，Snapshot 的 Visual 固定为 `not_configured`，视觉媒介只能出现在词汇目录中，无法形成正式版本、依赖、变更或影响记录。

兼容点与边界：

- `nos.core.creative:v1` 已由 `0006_project_creative_classification` 发布并声明不可变，只含 `visual.medium`；本任务不得改变其 Term 集、hash 或历史 migration；
- Visual Classification 由 Production Visual Development 独立拥有，不能写入 Workspace & Project、Narrative 或 Story Bible 表；
- 当前 Delivery Variant 尚无独立业务身份，P0 以当前 DeliveryBriefRelease 表达所适用交付变体，并同时锁定唯一当前 ScriptRelease；未来引入多 Variant 时使用新 Task/版本扩展，不偷换此语义；
- Visual Classification 只表达高层分类；具体色值、材质、光照、线条、角色/地点/道具 Look、参考图和模型绑定属于 TASK-0037 Visual Bible；
- `dynamic_comic`、`animation` 等 Delivery Content Form 不得自动推断 2D、anime-inspired、cel-shaded 或任何 Visual Term。

### 3.1 上游设计就绪检查

- [x] Visual Medium、Style Family、Render Technique、Motion Style、Realism Level 与 Palette Mood 是正交维度，不建立“动漫/电影感”混合枚举；
- [x] Production Visual Development 是 VisualClassificationVersion、ChangeSet、ImpactAssessment、依赖和当前绑定的唯一事实所有者；组合 Snapshot 只读；
- [x] VisualClassification 稳定身份与不可变 Version 分离；Term 使用 namespaced 稳定 ID并锁定不可变 Vocabulary Release；
- [x] Narrative 的 Source/Target 隔离保持不变；Visual 只锁定 Target ScriptRelease，不覆盖原作或目标叙事分类；
- [x] 新增独立 `nos.core.visual:v1` Vocabulary Release 和 Project `0014` migration；不修改 `nos.core.creative:v1`、`0001`～`0013` 或用旧值推断新分类；
- [x] 分类只影响后续 Visual Bible、Prompt、Workflow、Storyboard、Asset 和 QC 的约束/复核，不自动写 Look、Story Assertion、资产或提示词；
- [x] 现有 ADR 已明确所有权、版本和影响规则；本 Task Spec 收敛首个 Production 纵向切片，无需新增 ADR。

## 4. In scope

- 新增不可变 `nos.core.visual:v1` Vocabulary Release，定义六个 Production-owned 维度：`visual.medium`、`visual.style_family`、`visual.render_technique`、`visual.motion_style`、`visual.realism_level`、`visual.palette_mood`；
- 复用 v1 已有七个 Visual Medium 稳定 Term ID，并为其他维度发布最小 P0 受控词表；Release 通过固定 schema version、内容 hash、发布时间和严格 taxonomy 校验；
- 定义稳定 `VisualClassification` 与不可变 `VisualClassificationVersion`，包含六维 selection、用户确认 provenance/review status、理由、版本号、Vocabulary Release、明确 DeliveryBriefRelease/ScriptRelease 引用和实际依赖；
- 设置命令只接受 Term ID，不接受自由风格 JSON；服务验证 Term 已发布且属于正确维度，列表去重并规范排序；
- 首次确认创建 version 1；后续确认使用 `expectedCurrentVersionId` 乐观并发，保留所有历史并推进唯一 current binding；无实际变化明确拒绝；
- 发布前门禁要求 DeliveryBriefRelease 和 ScriptRelease 均为当前、未撤销且属于同一项目，并且 ScriptRelease 锁定该 Delivery Brief；
- 每个版本生成 Visual-owned 类型化 ChangeSet 和 ImpactAssessment：仅记录实际变化维度；按媒介、风格、渲染、运动、写实度和色调分别标记 Visual Bible、Prompt、Workflow、Storyboard、Asset 与 QC 的最小复核范围，不修改任何下游事实；
- 提供 `production.setVisualClassification` Command、`production.getVisualClassification` Query、Protocol v11、严格请求/响应、幂等回执、Audit/Outbox；
- `creativeClassification.getSnapshot` 通过 Production 公共 Query 把 Visual 从 `not_configured` 组合为 `ready`，返回当前版本及其精确 Visual Vocabulary Release，不建立跨上下文写 Aggregate；
- 新增 Project `0014_project_visual_classification`、`0013 -> 0014` 项目外备份、真实 SQLite Repository、Kernel 组合、具名 Main/Preload 能力、最小视觉分类 UI、测试、文档和打包态 smoke。

## 5. Out of scope

- VisualStyleBible/VisualBibleRelease、Character/Location/Prop Look、LookBinding、ContinuityGroup、参考 Artifact、色值/材质/光照/线条与模型绑定；
- AI/Preset ClassificationProposal、项目自定义 Term、词汇治理 UI、模糊自然语言“动漫”自动拆维；
- 多 Delivery Variant 编辑、Visual Classification 分支/合并、多人评审状态机和 RBAC；
- Prompt 编译、Workflow 选择、Storyboard、生成任务、Candidate/Adoption、Asset、QC 或实际下游 stale 投影；
- 修改现有 Delivery/Narrative 分类、Story Bible、ScriptRelease manifest 或任何已提交 migration。

## 6. Architecture constraints

- Production 模块只能通过 Workspace & Project/Narrative 的公开 Application Query 读取 Release，不能导入其 Infrastructure、访问其表或伪造跨模块数据库事务；
- `nos.core.creative:v1` 的 Release、Term、hash 和 seed 函数保持字节级语义不变；Visual 新词汇只能由 `0014` 追加发布；
- Visual Version 的 selection 使用六个类型化字段，不使用 `tags[]`、`metadata`、自由 Prompt、CSS 色值或万能 JSON；
- 稳定 identity、不可变 version、current binding、dependency、change set 和 impact assessment 分表/分模型；不得用 Version ID 同时充当全部身份；
- 写事务同时提交 Version、selection、binding、dependency、ChangeSet、ImpactAssessment、幂等回执、Audit 和 Outbox；上游查询在事务外完成；
- 幂等指纹基于规范化意图；同键同意图返回原版本，同键不同意图冲突；并发 current 变化以 stable `CONFLICT` 失败；
- 视觉变化不会重写 Narrative Truth、ScriptRelease、Visual Bible 或资产；Impact 只是版本化评估记录；
- Renderer/Main/Preload 不保存第二套分类规则，只暴露严格具名能力并进行双边运行时校验。

## 7. Acceptance criteria

- [x] 六个视觉维度具有稳定 Term ID、正确 owner/dimension/status 和不可变 `nos.core.visual:v1` hash；历史 `nos.core.creative:v1` 的内容和 `0006` checksum 不变；
- [x] 用户可基于当前 DeliveryBriefRelease/ScriptRelease 创建正式 VisualClassificationVersion；版本锁定两个明确 Release 及实际 dependency，重启后完整读回；
- [x] 错维度、未知/未发布 Term、重复项、混入自由字段、非当前/已撤销/跨项目 Release、Script 与 Delivery 不匹配均失败且无部分写入；
- [x] 同键同意图、同键不同意图、stale expected current、无实际变化和并发提交行为确定；新版本保留旧版本并只推进 current；
- [x] ChangeSet 只包含实际变化维度；单改 Palette Mood 不把 Medium/Motion 标为变化；Impact 仅标记规则命中的下游领域且不产生 Look、Story、Prompt 或 Asset 记录；
- [x] `dynamic_comic`/`animation` Delivery 值在未确认 Visual 分类前仍为 `not_configured`，且任何路径都不暗推 2D/anime/cel-shaded；
- [x] CreativeClassificationSnapshot 在未设置时保持显式 `not_configured`，设置后组合 `ready` current Visual Version、其 Vocabulary Release和稳定 snapshot hash；
- [x] Renderer 通过具名 Main/Preload 能力选择六维 Term、确认理由、查看当前/历史版本、上游锁定、ChangeSet 和 Impact；不暴露 SQL、路径、通用 IPC 或自由 JSON；
- [x] `0013 -> 0014` 升级前生成 `before-0014_project_visual_classification` 外部备份，原有 Narrative/Script/Release 数据保持，Visual 集合为空；
- [x] 打包态 smoke 在 ScriptRelease 后确认 VisualClassificationVersion，并经 get Query 与 CreativeClassificationSnapshot 读回相同 current Version、六维 selection 和两项上游 dependency。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Platform Vocabulary、Production 新模块、递增 Project migration/备份、Kernel 组合根、Creative Classification composer、Desktop 具名 Main/Preload/Renderer、smoke、测试和相关文档；
- 允许新增：`apps/kernel/src/modules/production/visual-development`、Visual Vocabulary seed、Visual 分类 UI 与 fixture/test。

## 9. Forbidden changes

- 不允许修改：已提交 migration SQL/ID/checksum、已完成 Task、Narrative/Workspace 私有 Repository、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、通用分类 CRUD、万能 Release/Dependency 表、Visual Bible 占位表、旧 Delivery 值到 Visual Term 的兼容推断、自动采用或跨上下文 SQL。

## 10. Validation

- 单元/契约：六维规范化、词汇 taxonomy/hash、严格 Zod、幂等指纹、ChangeSet、Impact 最小范围、Snapshot hash；
- 集成/迁移：真实 SQLite 首次/更新/历史/重启、上游门禁、幂等/并发/回滚、Audit/Outbox/dependency、外键完整性和 `0013 -> 0014` 备份；
- UI/IPC：Main/Preload 双边校验、Renderer 选择/提交/错误/历史显示；
- 门禁：受影响 Prettier、`git diff --check`、全仓 lint/typecheck/test、Electron package、打包态 smoke；
- 人工验收：未配置和已配置状态可区分，用户能看见 Delivery 与 Visual 正交且必须显式确认。

## 11. Data, security and migration

- 数据变更：新增 Project `0014_project_visual_classification`，追加 Visual Vocabulary Release/Term definitions，以及 `production_visual_*` identity/version/selection/current/dependency/change/impact/command/audit/outbox 表；
- 隐私与日志：只保存受控 Term ID、Release/Version ID、理由和影响摘要；Audit/Outbox/日志不得包含剧本文本、绝对路径、SQL、Prompt 或私密 Artifact 内容；
- 回退：代码按单一 Commit 回退；研究库从项目外 `before-0014_*` 备份恢复副本，不逆写 migration 或删除历史版本。

## 12. Open questions

None。P0 明确采用“每项目当前 DeliveryBrief + 当前 ScriptRelease 对应一个 VisualClassification identity”的单变体路径；多 Delivery Variant 和多套并行视觉方向在后续真实需求出现时以新稳定身份扩展，不阻塞本切片。

## 13. Result

完成日期：2026-08-24。

- 实现提交：`bab74ad feat(visual): add visual classification versions`；
- 新增独立 `nos.core.visual:v1` 六维词汇、Protocol v11 严格契约、Production Visual Development 服务、真实 SQLite Repository 和 Project migration `0014_project_visual_classification`；
- Visual Version 显式锁定当前 DeliveryBriefRelease/ScriptRelease，单事务写入 identity/version、六维 selection、current binding、两项 dependency、ChangeSet、ImpactAssessment、幂等回执、Audit 与 Outbox；
- CreativeClassificationSnapshot 可组合 `not_configured`/`ready` Visual 状态；具名 Main/Preload 和 Renderer 工作台支持显式选择、理由、上游锁定及当前/历史/影响查看；
- 迁移测试验证 `0013 -> 0014` 外部备份、旧数据保留、空 Visual 集合、词汇 seed 与外键；领域/集成测试覆盖规范化幂等、并发、历史查询、词汇防篡改、门禁与无跨上下文写入；
- 验证通过：受影响文件 Prettier、`git diff --check`、全仓 ESLint、全仓 TypeScript、36 个测试文件共 145 项、Electron Forge package、打包态 smoke；smoke 实际输出 Protocol v11、VisualClassification v1、两项 dependency，并从 Query/Snapshot 读回同一版本；
- 唯一非阻断提示为 Forge/Vite 既有的 `inlineDynamicImports` deprecation warning；未降低规则或跳过检查。
