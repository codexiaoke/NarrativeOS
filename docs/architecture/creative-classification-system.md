# 多维创作分类体系

状态：Accepted

本文定义 NarrativeOS 如何表达“古代、现代、都市、悬疑、动漫、竖屏短剧”等创作类型，并把分类安全地用于剧本、剧情、人物、Prompt、视觉和交付。它细化 ADR-0004、ADR-0006、ADR-0007、ADR-0010、ADR-0012 与 ADR-0014。

## 1. 问题与原则

“古代、都市、悬疑、动漫、短剧”不属于同一维度：

| 用户表达 | 规范维度 |
|---|---|
| 古代、当代、近未来 | Story Era（故事时代） |
| 真实历史、架空历史、奇幻世界 | World Mode（世界模式） |
| 都市、校园、宫廷、太空 | Setting（核心场域） |
| 悬疑、爱情、喜剧、权谋 | Genre（故事题材） |
| 真人、2D、3D、插画动效 | Visual Medium（视觉媒介） |
| 短剧、电影、连续剧、互动故事 | Content Form（交付形态） |
| 克制、热血、暗黑、治愈 | Tone（叙事基调） |

如果将它们加入一个 `ProjectType` 枚举，会产生错误互斥和组合爆炸，也会混淆 Workspace、Narrative 和 Production 的事实所有权。

设计原则：

1. 分类按交付、叙事和视觉三个事实域分离；
2. 分类是创作意图、模板和诊断输入，不是 Story Bible 事实；
3. 核心词汇使用稳定 namespaced ID，显示标签、别名和本地化不构成身份；
4. 分类版本化并锁定 Vocabulary Release，不使用漂移的“当前标签”；
5. Source、Target 和不同输出实现分别分类，不把原著分类自动复制为改编分类；
6. AI 只提出 ClassificationProposal，用户/规则采用后才形成正式版本；
7. 词汇扩展不能让核心查询退化为自由字符串标签搜索。

## 2. 三类分类与所有权

### 2.1 DeliveryClassificationVersion

拥有者：Workspace & Project。

表达“要交付成什么”：

- `contentFormTermId`；
- Delivery Variant（同一项目可有多个目标版本）；
- 主平台、画幅、语言、单篇/系列结构；
- 目标时长、集数、单集时长；
- 受众、内容等级、质量档位；
- 交付/发布规格和隐私策略引用。

现有 `ProjectBaseline.contentType` 保持 Content Form 语义，是 Delivery 分类的首期输入，不承载时代、题材或视觉媒介。

### 2.2 NarrativeClassificationVersion

拥有者：Narrative。

表达“讲什么样的故事”：

- `storyEraTermId`；
- `worldModeTermId`；
- `primaryGenreTermId`；
- `secondaryGenreTermIds[]`；
- `settingTermIds[]`；
- `toneTermIds[]`；
- `culturalContextTermIds[]`；
- `themeTermIds[]`（可选受控分类，不取代 StoryDesign 中的主题陈述）；
- Vocabulary Release、理由、来源和审核状态。

NarrativeClassificationVersion 绑定 CanonScope，并由 StoryDesignVersion 引用。Source Canon 与 Target Canon 使用独立分类版本。

### 2.3 VisualClassificationVersion

拥有者：Production Visual Development。

表达“以什么视觉媒介和风格实现”：

- `visualMediumTermId`；
- `styleFamilyTermIds[]`；
- `renderTechniqueTermIds[]`；
- `motionStyleTermIds[]`；
- `realismLevelTermId`；
- `paletteMoodTermIds[]`；
- 适用 Delivery Variant、VisualBibleVersion 和 Vocabulary Release。

VisualClassification 是 VisualStyleBible 的高层索引与创作方向；具体颜色、材质、线条、光照、Look 和模型绑定仍由 VisualStyleBible/LookVersion 表达。

## 3. 组合视图而非跨域 Aggregate

UI 可以显示统一“项目创作档案”，但数据库不存在一个同时由三个上下文修改的 `CreativeClassification` Aggregate。

```text
CreativeClassificationSnapshot（只读组合）
├── DeliveryClassificationVersionRef
├── NarrativeClassificationVersionRef
├── VisualClassificationVersionRef（可选，视觉阶段前可能为空）
├── DeliveryVariantRef
├── CanonScopeRef
└── composedAt / schemaVersion / hash
```

Snapshot 由 Query/Context Compiler 按指定项目、Target Canon、Delivery Variant 和 VisualBible 组合。Prompt、GenerationRun 和 Release 锁定 Snapshot 或三个明确 VersionRef，不读取“当前分类”。

跨模块编辑由工作流分别提交类型化 Command。部分模块尚未初始化时，UI 显示 `not_configured`，不能用空字符串、猜测值或另一个模块的分类代替。

## 4. 项目、来源、正典和实现的分类关系

### 4.1 项目默认与 Delivery Variant

项目可以有多个 Delivery Variant，例如：

```text
Variant A：竖屏短剧 / 24 集 / 每集 90 秒
Variant B：横屏动画电影 / 90 分钟
Variant C：动态漫画 / 60 集 / 每集 2 分钟
```

每个 Variant 有独立 DeliveryClassificationVersion；“项目默认”只是 UI/创建便利引用，不能让已锁定任务自动追随默认变化。

### 4.2 Source Work

SourceWork 可以拥有 `SourceClassificationVersion`，由 Narrative 管理并引用来源证据。自动分类只形成 Proposal；来源没有明确时代或题材时允许 `unspecified`/空维度，不为了完整度伪造分类。

### 4.3 Target Canon

Target Canon 使用独立 NarrativeClassificationVersion。改编计划明确说明从 Source 分类到 Target 分类的保留、重定位或重解释，例如“古代权谋小说改编为现代都市商战”。改变 StoryEra 或 WorldMode 通常意味着广泛事实影响，但不必创建新的 NarrativeProject；它创建新分类/StoryDesign/Baseline 版本并执行影响评估。

### 4.4 NarrativeRealization

NarrativeRealization 引用 Target Canon 的 NarrativeClassificationVersion 和一个 Delivery Variant。若仅改变真人/动画/动态漫画，Target Canon 可以不变，只创建不同 VisualClassification/VisualBible 和生产 Release。

若所谓“风格调整”实际改变时代、世界规则、人物身份或剧情事实，必须回到 Narrative 创建新的分类和 Target Story Baseline，不能藏在 Realization/Visual override 中。

## 5. 核心词汇模型

### 5.1 ClassificationTermDefinition

每个核心词汇至少包含：

- `termId`：稳定 namespaced ID；
- `dimensionId`；
- `canonicalKey`；
- 本地化 label、description、aliases；
- `broaderTermIds[]`，形成无环 taxonomy；
- 可选 `relatedTermIds[]`；
- `status`：draft/review/published/deprecated/revoked；
- `replacementTermIds[]` 和迁移说明；
- 来源、所有者、Package/Release 和 Schema Version。

已发布 `termId` 不得复用或改变维度语义。重命名只改 label；拆分/合并通过新词汇、deprecated/replacement 和显式映射。

### 5.2 命名空间

```text
nos.delivery.form.short_drama
nos.narrative.era.ancient
nos.narrative.world.alternate_history
nos.narrative.genre.suspense
nos.narrative.setting.urban
nos.narrative.tone.restrained
nos.visual.medium.two_d_animation
nos.visual.style.ink_painting
project:<projectId>:genre.custom_x
```

项目自定义词汇只在该项目范围内有效。需要跨项目复用时，先发布为 Library Vocabulary Package 并建立映射，不能直接复制项目 ID。

### 5.3 Vocabulary Package 与 Release

- 各事实拥有模块定义和校验自身维度；
- Library 拥有跨项目 Vocabulary Package 的目录、发布、授权和兼容元数据；
- 项目/Canon/VisualBible 锁定不可变 Vocabulary Release；
- 内置词汇以可评审种子进入仓库，运行时发布后进入 Registry；
- 题材包可以组合 Narrative、Visual 和 Prompt 资源，但应用时分别产生各拥有模块的 Proposal；
- Release 升级先生成 Term Diff、使用影响和迁移 Proposal，不静默重解释旧分类。

### 5.4 分类词汇与 Narrative 本体

Classification Term 和 Ontology Definition 使用不同身份与 Schema：

- 分类回答“作品倾向于什么时代、题材、场域或媒介”；
- 本体回答“哪些实体、关系、字段和规则可以成为 Story Bible 事实”；
- `nos.narrative.genre.suspense` 不是 StoryEntity Type；
- `nos.narrative.era.ancient` 不自动成为每个 Event 的时间值；
- 两者可以通过版本化 Mapping/Rule 产生模板和诊断，但不能共享可变定义或互相冒充。

它们可以复用 Registry、发布、哈希、本地化和 Library 目录基础设施，但必须使用独立业务表、公开契约和升级影响规则。

## 6. P0 词汇维度

P0 只建立稳定骨架和高频核心词汇；完整行业词库通过后续题材包扩展。

### 6.1 Content Form

- advertisement（广告）；
- dynamic_comic（动态漫画）；
- film（电影）；
- film_previsualization（影视预演）；
- interactive_story（互动故事）；
- series（连续剧/系列）；
- short_drama（短剧）；
- story_video（故事视频）；
- animation（动画作品）；
- unspecified（未确定）。

### 6.2 Story Era

- ancient（古代）；
- modern_history（近现代历史）；
- contemporary（当代）；
- near_future（近未来）；
- far_future（远未来）；
- timeless（无明确时代）；
- alternate_era（架空时代）；
- multi_era（跨时代）；
- unspecified。

“古代”不自动等于真实历史，“当代”也不自动等于都市。

### 6.3 World Mode

- historical_realistic（真实历史）；
- historical_fictionalized（历史演绎）；
- real_world（现实世界）；
- alternate_history（架空历史）；
- fictional_world（完全架空）；
- fantasy_world（奇幻世界）；
- science_fiction_world（科幻世界）；
- mythological_world（神话世界）；
- multi_world（多世界）；
- unspecified。

### 6.4 Genre

P0 包含：drama、romance、suspense、crime、comedy、family、action、adventure、political_intrigue、wuxia、xianxia、fantasy、science_fiction、horror、history、war、coming_of_age、slice_of_life、healing、revenge。

必须选择至多一个 Primary Genre；Secondary Genre 去重且不能与 Primary 重复。项目可以保持未确定，不能为了校验随意指定。

### 6.5 Setting

P0 包含：urban、rural、campus、workplace、family_home、hospital、police_station、courtroom、palace、jianghu、sect、battlefield、post_apocalypse、space、virtual_world、road、confined_space。

Setting 可多选并带重要度/适用范围。`urban` 是场域；若产品市场也使用“都市剧”标签，可以建立 Marketing Alias/Genre mapping，但内部不混成同一个维度。

### 6.6 Tone

P0 包含：lighthearted、healing、romantic、passionate、restrained、realistic、dark、oppressive、absurd、satirical、epic、fast_paced、slow_burn。

快节奏/慢热可以作为 Tone/Pacing 词汇用于创作模板，但具体场景节奏仍由 Plot/Scene Contract 决定。

### 6.7 Visual Medium

- live_action；
- two_d_animation；
- three_d_animation；
- illustrated_motion；
- stop_motion；
- mixed_media；
- unspecified。

用户说“动漫”时 UI 应提供解释或预设，而不是写入模糊 `anime` 值：它可能组合 `animation` Content Form、`two_d_animation` Visual Medium，以及 anime-inspired/cel-shaded Style Term。

## 7. CreativePreset

`CreativePresetVersion` 是跨维度选择建议，不是新事实拥有者。例如：

```text
都市悬疑竖屏短剧
├── contentForm: short_drama
├── aspectRatio: 9:16
├── storyEra: contemporary
├── worldMode: real_world
├── primaryGenre: suspense
├── setting: urban
├── tone: fast_paced / realistic
└── visualMedium: live_action（可调整）
```

应用 Preset 时：

1. 展示每个维度和拥有模块；
2. 用户可取消或替换任一建议；
3. 分别创建 Delivery/Narrative/Visual ClassificationProposal；
4. 各模块独立校验和采用；
5. 保存 Preset Version Provenance；
6. Preset 后续升级不自动修改项目。

Preset 不能用一个跨上下文事务直接写三个 Aggregate，也不能把建议的世界规则、人物或剧情自动写入 Story Bible。

## 8. 对创作和生产的影响

### 8.1 允许驱动的能力

| 分类 | 可以驱动 |
|---|---|
| Delivery | 剧本格式、集数/时长预算、场景/镜头长度建议、画幅、交付和 QC Profile |
| Era/World | 世界观问题清单、人物/地点/道具模板建议、连续性诊断、检索过滤和 Prompt 语境 |
| Genre | Plot/Arc/Climax 模板、伏笔/节奏诊断、角色功能建议和检索排序 |
| Setting | 地点/职业/组织模板、场景库、视觉参考和生产资产搜索 |
| Tone | 文本风格、对白密度、节奏/音乐/色彩建议和软诊断 |
| Visual | 模型/Workflow 推荐、Prompt Adapter、Look/Location 设计和媒体 QA Profile |

分类版本进入 StoryDesign、ContextSnapshot、CompiledPrompt、VisualBible 和相关 Release 的依赖血缘。

### 8.2 禁止自动推导的事实

- `ancient` 不自动创建皇帝、宫廷、冷兵器或禁用所有现代物品；
- `urban` 不自动修改角色职业或地点；
- `suspense` 不自动创建凶手、秘密或反转；
- `romance` 不自动建立人物恋爱关系；
- `anime`/2D 不自动决定人物年龄、脸型、服装或模型；
- `dark` 不自动改变结局、内容等级或安全策略。

这些只能成为模板建议、检查问题或 Proposal。正式世界规则、角色、关系、事件和 Look 仍由其拥有模块采用。

### 8.3 规则优先级

```text
已批准 Story/World/Character Fact
> 当前 Scene/Shot/Look/Delivery Contract
> 已采用 Classification Version
> Preset/推荐/模型推断
```

例如分类为 ancient 时出现手机，系统应报告“与默认时代预期冲突”；若 Story Bible 明确这是穿越设定，则事实和世界规则优先，诊断关闭或转为允许例外。

## 9. Prompt、检索和模型选择

- Context Compiler 注入 term ID、版本和规范 description，不只注入可能歧义的中文标签；
- Prompt Template 声明需要的分类维度和允许缺省策略；
- 模型/Workflow 推荐使用 Capability Match，分类只是输入之一，用户采用后才锁定执行配置；
- 语义检索可以使用分类作为 filter/boost，但不能用分类排除硬事实；
- Source 自动分类保存证据片段和模型版本，只形成 Proposal；
- 用户输入“做成都市动漫”时，解析器返回多维候选和歧义问题，不把自然语言原样存为唯一分类。

## 10. 分类变化与影响分析

`ClassificationChangeSet` 至少包含：dimension、old/new TermRef、适用 Canon/Delivery Variant/VisualBible、理由、变更者和 Vocabulary Diff。

| 变化 | 默认影响 |
|---|---|
| Content Form/结构/时长 | Realization 结构、Plot/Scene 时长预算、Storyboard、Timeline、QC/Deliverable review |
| Story Era/World Mode | StoryDesign、WorldRule、Character/Location/Prop、Scene、Prompt 和全部视觉下游 review；按实际依赖决定重做 |
| Primary Genre | Plot/Arc/Climax、DramaticObligation 和 Prompt/诊断 review，不自动改写事实 |
| Secondary Genre/Tone | Prompt、文本/节奏/音乐/色彩软评估，通常不阻断既有 Release |
| Setting | 命中的 Location/Scene、检索和视觉设计 review |
| Visual Medium | VisualBible、Storyboard 表达、模型/Workflow、Asset、Timeline/QC review；不影响 Narrative Truth |
| 词汇 deprecated/mapped | 使用项提示迁移；旧 Version 仍按锁定 Vocabulary Release 可读 |

下游按 VersionDependency 和兼容规则生成 ImpactAssessment。禁止仅因为分类版本号改变就全量标记 stale；也禁止高影响 Era 变化在没有检查 StoryBaseline 的情况下直接发布新 ScriptRelease。

## 11. UI 与创作流程

项目创建首屏只收集高价值 Delivery 信息，不要求一次填完所有创作分类。Narrative 初始化后再逐步完成故事分类，Visual Development 开始时再选择视觉分类。

统一“项目创作档案”建议展示：

```text
内容形态：竖屏短剧
故事时代：架空古代
世界模式：奇幻世界
主类型：权谋
辅助类型：爱情 / 悬疑
核心场域：宫廷 / 江湖
基调：克制 / 暗黑
视觉媒介：2D 动画
视觉风格：国风 / 水墨 / 电影感
```

UI 必须：

- 标明每个字段属于项目、故事还是视觉；
- 支持搜索、别名、分层浏览、最近使用和 Preset；
- 区分 `unspecified`、`not_configured` 和真正的空多选；
- 显示来源、Vocabulary Release、版本 Diff 和影响预览；
- 允许保存 Narrative/Visual Draft，但正式采用分别调用拥有模块 Command；
- 冲突只在单选维度或明确 Vocabulary Rule 下阻止，其余显示解释和建议；
- 普通模式显示中文标签，专业模式可查看 term ID、版本和映射。

## 12. 旧项目兼容

现有 `ProjectContentType` 值保持原语义并一对一映射到 Delivery Content Form：

| 旧值 | 新 Term |
|---|---|
| `advertisement` | `nos.delivery.form.advertisement` |
| `dynamic-comic` | `nos.delivery.form.dynamic_comic` |
| `film-previsualization` | `nos.delivery.form.film_previsualization` |
| `interactive-story` | `nos.delivery.form.interactive_story` |
| `short-drama` | `nos.delivery.form.short_drama` |
| `story-video` | `nos.delivery.form.story_video` |
| `unspecified` | `nos.delivery.form.unspecified` |

迁移不得从 `dynamic-comic` 推断 `two_d_animation`、动漫风格、时代或题材。实现时新增分类版本和 Vocabulary Binding；既有 migration 文件不可改写。旧项目可以先只有 Delivery 分类，Narrative/Visual 显示未配置并由用户补充。

## 13. 验证

组合验收至少覆盖：

- 架空古代 + 奇幻世界 + 权谋/爱情/悬疑 + 宫廷/江湖 + 2D 动画 + 竖屏短剧；
- 当代 + 现实世界 + 都市场域 + 犯罪悬疑 + 真人电影；
- 同一 Target Canon 同时输出真人短剧和动态漫画；
- 古代分类但 Story Rule 明确允许穿越手机；
- Source 为古代小说、Target 为现代都市商战；
- 未配置 Era/Genre/Visual 的旧 dynamic-comic 项目；
- 词汇重命名、deprecated、拆分、项目自定义和 Vocabulary 升级；
- AI 分类建议被拒绝、修改、采用和追溯；
- Era、Genre、Tone、Visual Medium 的不同最小影响范围。

评测记录多维分类准确率、歧义率、人工修正率、模板/检索收益和错误硬约束率，不能只评估“是否命中一个总类型”。

## 14. 分阶段交付

### P0

- 三类 Version、组合 Snapshot 和基础 Vocabulary Registry；
- Content Form、Era、World Mode、Primary/Secondary Genre、Setting、Tone、Visual Medium；
- Source/Target 隔离、Delivery Variant、旧 contentType 兼容；
- Prompt/Release 锁版和 ClassificationChangeSet/ImpactAssessment；
- 项目创作档案最小 UI。

### P1

- CreativePreset、题材包、Visual Style/Technique、文化语境；
- AI 分类 Proposal、证据、批量评审和分类驱动模板；
- 词汇发布、deprecated/replacement 和项目自定义词汇。

### P2

- 企业词汇包、跨项目治理、第三方分类映射；
- 多语言语义对齐、市场分类与创作分类映射；
- 基于真实效果的受控推荐和分类组合分析。

不得在 P0 预建完整行业词库、通用规则引擎或跨上下文万能分类表。
