# ADR-0014 多维版本化创作分类

- 状态：Superseded
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0025
- 替代：None
- 被替代：ADR-0015

## Context

当前 ProjectBaseline 的 `contentType` 表达动态漫画、短剧、故事视频等交付形态。产品还需要表达古代/现代、真实/架空、都市/宫廷、悬疑/爱情、真人/动漫和克制/热血等会影响故事、人物、Prompt 与视觉的创作方向。这些概念不是同一维度，也分别属于 Workspace & Project、Narrative 和 Production。

若扩展一个 `ProjectType` 枚举，会出现组合爆炸、错误互斥和跨上下文双写；若只使用自由标签，则无法稳定验证、版本锁定、迁移或驱动模板；若分类直接生成 Story Bible 事实，会把创作建议误当正典。

## Decision drivers

- 正确性：不同维度和事实所有权不混淆；
- 安全与隐私：分类只在已批准 Context/Provider 范围内使用；
- 可靠性与恢复：历史 Prompt、Release 和项目可以按锁定词汇复现；
- 开发与维护成本：核心词汇稳定，题材/项目扩展无需修改核心枚举；
- 性能与资源：结构化过滤和推荐不依赖自由文本全库扫描；
- 兼容性与演进：旧 contentType 保持语义，词汇可重命名、弃用和映射。

## Options considered

### Option A：扩展单一 ProjectType 枚举

实现直观，但“古代动漫短剧”等组合无法表达，新增词汇需要协议/Schema/代码同步升级，且跨越三个上下文。

### Option B：项目自由标签

输入灵活，但同义词、语言、版本、迁移和规则无法可靠管理，也不能区分时代、题材和媒介。

### Option C：多维分类 Version + 锁定 Vocabulary Release

Delivery、Narrative、Visual 分别拥有分类版本，使用稳定 Term ID 和可扩展 Vocabulary；组合只形成只读 Snapshot。

## Decision

采用 Option C：

1. Workspace & Project 拥有 `DeliveryClassificationVersion`，表达 Content Form、Delivery Variant、平台、结构、时长、受众和交付目标；
2. Narrative 拥有按 CanonScope 隔离的 `NarrativeClassificationVersion`，表达 Story Era、World Mode、Primary/Secondary Genre、Setting、Tone 和文化/主题分类；
3. Production Visual Development 拥有 `VisualClassificationVersion`，表达 Visual Medium、Style Family、Render/Motion Technique、Realism 和 Palette Mood；
4. UI/Context Compiler 通过三个 VersionRef 组成只读 `CreativeClassificationSnapshot`，不创建跨上下文可写 Aggregate；
5. `StoryDesignVersion` 引用 Target Narrative Classification；Source Work 使用独立 Source Classification；NarrativeRealization 引用 Target 分类和 Delivery Variant；VisualBible 引用 Visual Classification；
6. 分类词汇使用 namespaced `ClassificationTermDefinition` 和不可变 Vocabulary Release；显示名称、别名和本地化可变但 Term ID/维度语义稳定；
7. 内置/题材/项目词汇可扩展，已发布词汇通过 deprecated/replacement/显式映射演进，不复用 ID；
8. 分类用于模板、Prompt、检索、推荐和诊断，但不自动创建 StoryAssertion、角色、关系、事件、世界规则或 Look；
9. AI 和 Preset 只创建各拥有模块的 ClassificationProposal，显式采用后形成正式 Version；
10. 分类变化产生 ClassificationChangeSet，并按实际 VersionDependency 执行 ImpactAssessment，不全量失效。

详细维度、核心词汇、覆盖、兼容和影响规则见 `../architecture/creative-classification-system.md`。

## Consequences

### Positive

- 可以组合表达古代、都市、悬疑、动漫和短剧；
- 同一故事可输出真人、动画和动态漫画而不复制正典；
- 词汇、题材包和项目自定义可以独立演进；
- Prompt、模板、检索和质量规则获得结构化、可追溯输入；
- 旧项目不会被新分类错误重解释。

### Negative

- 用户界面、版本和影响模型比一个下拉框复杂；
- 需要 Vocabulary Registry、发布、别名、迁移和项目绑定；
- 跨模块“项目创作档案”需要组合 Query 和分步采用。

### Risks and mitigations

- 分类演变为自由标签堆 → 核心维度使用受控 Term ID，自由标签只用于搜索/草稿；
- 分类自动限制创作 → 硬事实/Contract 优先，Genre/Tone 多为模板和软诊断；
- 词汇包跨域写入 → Preset/Package 分别向拥有模块提交 Proposal；
- Vocabulary 更新改变旧项目 → 项目锁定 Release，升级先做 Diff/Impact/Migration Proposal；
- 维度过多导致创建流程复杂 → 渐进式填写，项目创建先收 Delivery，Narrative/Visual 在对应阶段补充；
- `anime`/都市等歧义 → UI 用解释和多维 Preset，不保存模糊总类型；
- 分类版本变化全量重做 → 类型化 ChangeSet、范围依赖和下游兼容规则。

## Implementation constraints

- 现有 `ProjectContentType` 只映射 Delivery Content Form，不推断 Era、Genre、Setting 或 Visual Medium；
- 不修改已提交 migration；新增 Version/Binding/Vocabulary Schema 使用新迁移；
- Term Definition 至少包含稳定 ID、dimension、canonical key、本地化 label/alias、层级、状态、Release 和 replacement；
- Taxonomy 层级必须无环，Primary Genre 至多一个，Secondary 去重且不与 Primary 重复；
- Source/Target Canon 分类分离；模型分类保存证据和版本且默认是 Proposal；
- Prompt/GenerationRun/Release 锁定具体 Classification/Vocabulary Version；
- 分类建议不得绕过 Story Bible、VisualBible、权利、受众或内容政策；
- 项目自定义 Term 使用项目命名空间，跨项目前必须发布/映射；
- 组合 UI 的写入分别路由到 Workspace、Narrative 和 Production Command。

## Validation

- 组合测试表达“架空古代 + 奇幻世界 + 权谋/爱情/悬疑 + 宫廷/江湖 + 2D 动画 + 竖屏短剧”；
- 同一 Target Canon 的真人和动态漫画输出具有不同 Delivery/Visual 分类且共享 Narrative Truth；
- Source 古代小说改编为现代都市商战时分类、Adaptation 和事实影响可追溯；
- 旧 dynamic-comic 项目只获得 Delivery 映射，Narrative/Visual 保持未配置；
- 词汇重命名、弃用、拆分、映射和 Release 升级不改变旧 Version 解释；
- Era/World、Genre/Tone、Visual Medium 和 Delivery 变化命中不同最小影响范围；
- AI 分类被拒绝不会修改正式分类、Prompt Baseline 或下游新鲜度。

## Revisit conditions

- 真实项目证明某个维度所有权需要移动到不同 Bounded Context；
- 核心 Vocabulary 规模或查询方式超过 SQLite Registry/FTS 能力；
- 行业标准分类成为必要交换格式并可保留内部版本/语义；
- 用户研究证明三类组合 UI 无法在渐进式流程中被理解，需要调整呈现而非合并事实模型。
