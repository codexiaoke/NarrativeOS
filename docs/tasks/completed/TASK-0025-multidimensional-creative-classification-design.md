# TASK-0025 设计多维创作分类体系

状态：Done

## 1. Goal

形成可扩展、可版本化且所有权清晰的创作分类架构，使内容形态、故事时代、世界模式、题材、场域、基调和视觉媒介能够组合并可靠驱动剧本、剧情、人物、Prompt 与视觉生产。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 中项目基线、故事设计、角色、视觉和目标平台范围；
- Accepted ADR：ADR-0004、ADR-0006、ADR-0007、ADR-0010、ADR-0012、ADR-0013；
- 架构文档：`docs/architecture/narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`modular-content-production-system.md`、`media-production-and-delivery.md`；
- 关联 Issue/Task：TASK-0019、TASK-0023、TASK-0024。

## 3. Context

当前项目 `contentType` 只表达动态漫画、短剧、故事视频等交付形态，不能正确表达“古代、现代、都市、悬疑、动漫”等不同维度。把它们加入同一枚举会导致不可能的互斥和组合爆炸，也会混淆 Workspace、Narrative 与 Production 的事实所有权。

## 4. In scope

- Delivery、Narrative 和 Visual 三类创作分类及唯一拥有者；
- 时代、世界模式、主/次题材、场域、基调、文化语境、视觉媒介和风格维度；
- 核心受控词汇、namespaced ID、题材包、项目自定义词汇和版本迁移；
- 项目默认、Source Work、Target Canon、Narrative Realization 和 VisualBible 的继承/覆盖规则；
- 分类对 StoryDesign、Story Bible、人物/世界模板、Prompt、检索、模型建议和质量规则的作用边界；
- 分类变更的 ChangeSet、ImpactAssessment、兼容与发布规则；
- UI 组合展示、渐进式填写和旧 `contentType` 兼容方向。

## 5. Out of scope

- 修改 TypeScript、数据库迁移、项目创建 UI、Prompt 或生成 Runtime；
- 一次性收录所有行业题材和视觉风格词汇；
- 用分类自动创建或修改 Story Bible 正式事实；
- 用机器分类结果自动覆盖人工选择；
- 修改用户未跟踪文件或其他会话代码。

## 6. Architecture constraints

- `ProjectContentType` 保持交付形态语义，不混入时代、题材和视觉媒介；
- Workspace & Project、Narrative、Production 分别拥有自己的分类版本，不共享可变 Aggregate；
- 核心词汇稳定 ID 与显示标签分离，项目锁定 Vocabulary Release；
- 分类是创作意图和约束，不取代世界规则、StoryAssertion、CharacterState 或 Visual Look；
- 下游使用不可变分类 Version/Release，变化通过 ChangeSet 与 ImpactAssessment 传播；
- AI 只能提出 ClassificationProposal，采用后才形成正式分类版本。

## 7. Acceptance criteria

- [x] “古代、都市、悬疑、动漫、竖屏短剧”可在不同维度同时表达；
- [x] 项目默认、来源作品、目标正典和不同 NarrativeRealization 可表达差异且不互相污染；
- [x] 分类词汇可扩展、重命名、弃用和迁移而不改写稳定 ID；
- [x] 分类只提供模板、Prompt、检查和推荐输入，不伪造剧情/人物事实；
- [x] 分类变化能够精确影响剧情计划、Prompt、VisualBible 和下游 Release；
- [x] 旧项目 `contentType` 有明确兼容语义，不被错误重解释；
- [x] 相关 INDEX、Narrative、本体、模块化生产和媒体架构保持一致。

## 8. Allowed changes

- 允许修改的目录、包或契约：`docs/`；
- 允许新增的文件类型：Markdown 架构、ADR 和 Task 文档。

## 9. Forbidden changes

- 不允许修改的区域：应用代码、测试、Schema、依赖、RPD 和其他未跟踪文件；
- 不允许引入的依赖或行为：万能 ProjectType、自由字符串替代核心词汇、分类跨上下文双写、自动事实生成。

## 10. Validation

- 单元测试：Not applicable，纯架构文档；
- 契约/集成测试：Not applicable，未改变运行时契约；
- 类型与静态检查：目标文档 Prettier、引用解析、`pnpm lint`、`git diff --check`；
- 构建或冒烟测试：Not applicable，未改变构建输入；
- 人工验收：组合案例、所有权、覆盖、迁移、影响和旧项目兼容审查。

## 11. Data, security and migration

- 数据变更：None；后续实现需要新增版本表和显式迁移，不能重解释已保存 `contentType`；
- 权限/隐私影响：分类本身通常非敏感，但随 Source/Project 权限和 ContextPolicy 输出；
- 回退方案：Task Spec 和架构 Commit 可独立回退，无业务数据变化。

## 12. Open questions

- 首期完整词汇表由后续产品语料和用户研究校准；
- 第三方行业分类映射在出现真实导入/导出需求后设计；
- 自动分类模型在有标注评测集前仅产生建议。

## 13. Completion evidence

- 修改摘要：新增多维创作分类架构和 ADR-0014，定义 Delivery/Narrative/Visual 分类、Vocabulary、Preset、Source/Target/Realization 关系、创作驱动、影响和旧 contentType 兼容；同步 INDEX、系统/领域/数据、Narrative、本体、生成、模块化生产和媒体架构；
- 验收映射：架构文档第 2–7 节覆盖维度、所有权、组合、词汇和 Preset；第 8–10 节覆盖剧情/人物/Prompt/视觉驱动和影响边界；第 11–12 节覆盖 UI 和旧项目兼容；第 13–14 节覆盖验证与交付顺序；
- 执行的验证及结果：12 份目标文档 Prettier 检查通过；其中 114 个 Markdown 文档引用唯一解析通过；`pnpm lint` 通过；`git diff --check` 通过；人工核对“架空古代权谋爱情悬疑 2D 竖屏短剧”、同一 Target 真人/动态漫画、古代穿越例外、古改今和旧 dynamic-comic 组合与影响边界；
- 未执行验证和原因：未运行类型检查、单元测试、构建或桌面冒烟，因为本任务只修改 Markdown，不改变 TypeScript、Schema、契约、依赖或构建输入；未运行自动分类质量评测，因为标注集和 Runtime 属于后续实现任务；
- 已知限制：P0 只给出核心词汇骨架，完整题材/视觉/文化词库、第三方映射、自动分类阈值和具体 UI 交互需要后续纵向切片校准；
- Commit：`b3afbc6`（Task Spec）；架构完成 Commit 以 Git 历史为准。
