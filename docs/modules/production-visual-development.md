# Production Visual Development

状态：Accepted

本模块由 Production 上下文拥有。TASK-0036 建立高层 `VisualClassificationVersion`；TASK-0037 已建立具体 Style Bible、角色/地点/道具 Look、参考图、连续性绑定、`VisualBibleVersion` 与 `VisualBibleRelease`。

## 1. 正式模型

- 一个项目拥有稳定 `VisualClassification` identity 和不可变版本历史，唯一 current binding 只推进、不覆盖旧版本；
- 六个正交维度为 Visual Medium、Style Family、Render Technique、Motion Style、Realism Level 与 Palette Mood；多选字段规范排序，Term 必须已发布且属于正确 Production 维度；
- 每版锁定当前、未撤销且互相匹配的 `DeliveryBriefRelease` 与 `ScriptRelease`，并保存两项实际 Version Dependency；
- 版本只能由用户显式确认，保存理由、`user-confirmed / accepted` provenance、ChangeSet、ImpactAssessment、Audit、Outbox 和幂等回执；
- 分类不写 Story Truth、剧本、Visual Bible、Prompt 或 Asset。Delivery Content Form 也不反向推断视觉分类。

## 2. 词汇与存储

`nos.core.visual:v1` 是独立、不可变的 Production Vocabulary Release。它复用稳定 Visual Medium Term ID，并追加其他五维最小 P0 词汇；固定 schema version、发布时间、内容 hash 和 taxonomy 校验保证发布内容不可静默改变。

Project migration `0014_project_visual_classification` 追加 `production_visual_*` 词汇、identity/version、六维 selection、binding、dependency、change/impact、command、audit 和 outbox 表。复合外键保证每个 selection Term 与其版本锁定同一 Vocabulary Release。`0013 -> 0014` 前生成项目包外 `before-0014_project_visual_classification` 备份；升级不创建伪造分类。

Project migration `0015_project_visual_bible` 追加 VisualBible、StyleBible、Look、ContinuityGroup、LookBinding 的稳定 identity、不可变 version、root member manifest、current binding、Release/dependency、ChangeSet/ImpactAssessment、command receipt、Audit 与 Outbox。`0014 -> 0015` 前生成项目包外 `before-0015_project_visual_bible` 备份，升级后的 Visual Bible 集合保持为空。

## 3. 公共能力

- `production.setVisualClassification`：校验上游 current Release、Vocabulary/Term、expected current 与规范化幂等意图，在单事务中提交完整版本；
- `production.getVisualClassification`：按项目读取 current/历史集合，或读取明确版本；
- `creativeClassification.getSnapshot`：Kernel 只读组合 Production 公开 Query；未设置为 `not_configured`，设置后为 `ready` 并携带精确 current Version 和 Visual Vocabulary Release。

Protocol v12 对 Kernel、Main、Preload 和 Renderer 双边运行时校验。Renderer 只有具名能力，不接触 SQL、路径或通用 IPC。

## 4. Visual Bible 与正式发布

- `production.saveVisualBibleVersion` 保存完整草稿；未变化子对象复用旧 Version，变化子对象才追加版本，root 无变化拒绝；
- Look 使用 character/location/prop 判别模型，保存具体色板、材质、轮廓、禁止项及各类型专有字段；参考图必须是同项目 active image Artifact，并仅保存 Artifact ID、媒体类型、hash、role 与 rights 快照；
- ContinuityGroup 和 LookBinding 锁定 subject、world range、ScriptRelease 中精确 `scriptSceneId + version`，并记录 Branch/Canon/RealityFrame/StoryBaseline；Production 不写 Narrative Truth；
- 保存前只通过公开服务验证当前 ScriptRelease、VisualClassificationVersion、Story Entity、Structured Script Scene 和 Artifact，不跨上下文读取私有表；
- `production.publishVisualBibleRelease` 创建独立 manifest，显式锁定 root/style/look/group/binding、Visual Classification、Script 与 Delivery；新发布 supersede 旧 current，撤销保留历史 manifest；
- `production.getVisualBible` 组合版本/发布历史及当前 Story subject、Scene、active image 选择器；blocked 状态不会伪造上游。

## 5. 工作台与门禁

视觉分类编辑器先读取当前 Delivery Brief 与 Script Release。两者未发布时禁止提交；就绪后用户逐维选择 Term 并填写确认理由。Visual Bible 工作台从锁定的 Story Entity/Scene selector 添加三类 Look、选择参考图、维护 Style Bible 和最小 scene/world-range 连续性绑定，并提供保存、发布、撤销及版本/影响历史。两者都不提供自由 JSON。

首次确认创建 v1；更新必须携带 `expectedCurrentVersionId`。同键同规范化意图重放原结果，同键不同意图、错维度/未知/重复 Term、过期 current、无实际变化、非当前或不匹配 Release 均稳定失败且无部分写入。

## 6. 验证与后续

契约和领域测试覆盖严格六维输入、词汇 hash/taxonomy、规范化幂等、精确 ChangeSet/Impact；真实 SQLite 测试覆盖历史、重启、并发、门禁、Audit/Outbox、外键和迁移备份；Main/Preload/Renderer 测试覆盖具名边界与显式确认；打包态 smoke 覆盖 ScriptRelease 后设置、查询并从组合快照读回同一 Visual Version。

打包态 smoke 已通过公开 Kernel 契约导入图片参考、保存包含 Character/Location Look 和精确 Scene binding 的 VisualBibleVersion、发布 VisualBibleRelease，并从 Query 读回相同 manifest、上游引用和 Artifact hash。专业 Continuity Ledger、Shot entry/exit state、Obligation/Finding 与跨镜头评估仍由 TASK-0042 实现。
