# Narrative 首期本体与剧情契约

状态：Accepted

本文定义 ADR-0006 的 P0/P1 领域对象、本体词汇、时态事实、角色认知、戏剧义务与剧情契约。目标是让不同纵向切片共享稳定语义，同时避免把 Narrative 退化为通用 EAV/三元组系统。

## 1. 建模原则

1. 具有核心不变量和高频用例的概念使用明确领域 Aggregate/Value Object；
2. 可扩展声明和关系使用 `StoryAssertion`，但核心对象不能只存在于 Assertion；
3. 同一正式事实只有一个规范写模型，其他表和图边是事务内派生或可重建投影；
4. 世界真相、来源声称、角色信念、观众披露和作者计划使用不同对象；
5. 所有时态查询携带 Canon、Baseline、Branch、WorldTime 和 DiscoursePosition；
6. 模型抽取、规则推断和 Agent 建议先形成 ChangeSet/Proposal，不直接进入批准基线；
7. 核心本体 ID 稳定、带命名空间并版本化；显示名称和用户别名不是身份。

## 2. 核心 Aggregate

| Aggregate/对象 | P0 职责 |
|---|---|
| `NarrativeProject` | 原创/改编模式、Target Canon 和当前工作范围 |
| `CanonScope` | Source/Target、分支家族和正典隔离 |
| `StoryDesignVersion` | 主题、NarrativeClassificationVersion、受众、基调和核心创作承诺 |
| `StoryBaseline` | 锁定事实、Ontology、Branch 与审核边界 |
| `StoryEntity/Version` | 角色、地点、组织、道具、概念等稳定身份与版本 |
| `StoryEvent/Version` | 发生在世界时间中的行动、变化、决定或揭示 |
| `StoryAssertion` | 主体—谓词—客体/值的可扩展时态声明 |
| `Proposition` | 可被判断真假、相信、隐瞒或披露的稳定命题 |
| `CharacterEpistemicState` | 角色对 Proposition 的立场与有效范围 |
| `AudienceDisclosureState` | 观众对 Proposition 的披露状态 |
| `PlotThread/Version` | 主线/支线的目标、冲突、阶段和终态 |
| `DramaticObligation` | 伏笔、承诺、问题、债务和待兑现关系 |
| `ArcContract/Version` | 人物/主线状态变化与关键选择 |
| `SceneContract/Version` | 场景边界、目标、冲突、转折、披露和状态增量 |
| `BeatContract/Version` | 场内最小目标—行动—反应—变化单元 |
| `ClimaxContract/Version` | 主冲突解决、主角选择、代价、铺垫和余波 |

ScriptScene、DialogueLine、DialogueInteraction 和 ScriptPerformanceBeat 是 Narrative Realization 的结构对象；它们引用 SceneContract/Beat/Proposition/Event，但不成为第二套 StoryEvent。DialogueInteraction 只表达默认 element order 无法表达的重叠/同起/打断，PerformanceBeat 表达剧本必须保留的停顿、呼吸、迟疑、非词声和反应；二者随 StructuredScriptVersion 发布，不进入通用 StoryAssertion。详细模型见 `continuous-dialogue-and-performance.md`。

Story Era、World Mode、Genre、Setting 和 Tone 属于 NarrativeClassificationVersion，不作为无证据 StoryAssertion 写入 Story Bible。分类可以驱动模板和诊断；具体时代规则、地点、角色、关系和事件仍需要正式事实。分类词汇和组合规则见 `creative-classification-system.md`。

## 3. P0 核心实体类型

核心类型使用稳定 ID，例如 `nos.core.character`，不得依赖中文显示名称。

| Type ID | 含义 | 专用字段示例 |
|---|---|---|
| `nos.core.character` | 有意图和认知的角色 | 名称、别名、角色功能、稳定生理特征 |
| `nos.core.location` | 可发生事件或包含对象的地点 | 地点层级、空间规则 |
| `nos.core.organization` | 组织、阵营、家庭、机构 | 目标、成员规则 |
| `nos.core.prop` | 剧情相关物品、证据或载体 | 类型、唯一性、可转移性 |
| `nos.core.concept` | 主题、制度、抽象概念或术语 | 定义、适用范围 |
| `nos.core.world_rule` | 世界运行的正式规则 | 条件、约束、例外和严重度 |
| `nos.core.proposition` | 可知、可误解和可披露的命题 | 规范表达和论元引用 |

Character、Location、Organization 和 Prop 使用 Stable Identity + Immutable Version。仅影响某个时间/分支的状态不改写实体基础版本，而通过 StoryAssertion、Event/StateDelta 或专用时态状态表达。

P1 可以通过题材包增加能力、种族、法术、科技、势力等级等类型；自定义类型必须声明基类型和兼容规则。

## 4. StoryAssertion

P0 Assertion 至少包含：

- `assertionId`、`canonScopeId`；
- `subjectEntityRef`、`predicateDefinitionRef`；
- 互斥的 `objectEntityRef` 或类型化 `scalarValue`；
- `branchId/realityFrame`；
- `validWorldRange` 与可选 `discourseRange`；
- `assertionKind`；
- `reviewStatus`、`confidence`；
- `sourceLocator/evidenceRefs[]`；
- `ontologyVersionRef`；
- `createdBy/At`、`supersedes/retracts`。

### 4.1 assertionKind

| Kind | 含义 |
|---|---|
| `source_explicit` | 来源文本明确陈述 |
| `source_inferred` | 根据来源证据推断，采用前需核对 |
| `author_decision` | 作者对 Target Canon 的明确决定 |
| `adaptation_decision` | 由已批准改编决策形成 |
| `event_effect` | 批准 StoryEvent 的确定性状态结果 |
| `rule_derived` | 版本化规则推导，可由来源事实重算 |
| `model_proposal` | 模型候选，默认不属于批准基线 |

`rule_derived` 和 `model_proposal` 不得伪装为 `source_explicit`。Confidence 不是审核状态；高置信候选仍需采用，低置信批准事实仍可表达刻意不确定叙事。

### 4.2 时间范围

- 能确定时间时使用半开区间 `[start, end)`；
- 只知道顺序时使用分支内稳定 Narrative Ordinal/Anchor，不伪造公历时间；
- `worldTime` 表达虚构世界发生顺序；`discoursePosition` 表达观众接收顺序；
- 闪回改变 discourse，不改变事件 world time；
- 梦境、幻觉和不可靠叙述使用独立 realityFrame，不能默认投影为主线真相。

## 5. P0 关系定义

关系 Definition 必须声明 domain、range、方向、逆关系、基数、是否时态、冲突策略和显示语义。

| Relation ID | Domain → Range | 说明 |
|---|---|---|
| `nos.rel.located_at` | Character/Prop → Location | 时态位置 |
| `nos.rel.contains` | Location → Entity | `located_at` 的受控逆视图 |
| `nos.rel.member_of` | Character → Organization | 时态成员/阵营 |
| `nos.rel.has_member` | Organization → Character | `member_of` 的受控逆视图 |
| `nos.rel.possesses` | Character/Organization → Prop | 持有而非所有权万能关系 |
| `nos.rel.controls` | Character/Organization → Entity | 控制权，可与 possesses 区分 |
| `nos.rel.related_to` | Character → Character | 必须携带受控 RelationshipKind |
| `nos.rel.participates_in` | Entity → StoryEvent | 参与角色和 Role |
| `nos.rel.occurs_at` | StoryEvent → Location | 事件地点 |
| `nos.rel.causes` | StoryEvent → StoryEvent/Assertion | 直接因果，不等于时间先后 |
| `nos.rel.requires` | Event/Scene/Obligation → Fact/Event | 前置条件 |
| `nos.rel.prevents` | Fact/Event → Event/Goal | 阻止条件 |
| `nos.rel.supports` | Evidence/Event → Proposition | 支持命题 |
| `nos.rel.contradicts` | Evidence/Assertion → Proposition/Assertion | 冲突证据，不自动决定真值 |

禁止用 `related_to` 表达所有语义；RelationshipKind 至少区分亲属、伴侣、盟友、对手、上下级、师徒和未知社会关系，并允许项目扩展。

## 6. StoryEvent 与 StateDelta

StoryEventVersion 至少包含：

- Event Type、世界时间范围、分支/realityFrame；
- 参与者及 EventRole；
- Location、目标和触发条件；
- Preconditions；
- Action/Decision；
- `StateDelta[]`；
- causal predecessor/successor；
- 来源/作者决策、审核和 Provenance。

P0 Event Type：`action`、`decision`、`movement`、`transfer`、`revelation`、`deception`、`discovery`、`injury`、`death`、`relationship_change`、`rule_effect`。

StateDelta 使用类型化操作：建立/结束/替代 Assertion，改变目标/义务状态，或触发认知/披露转移。它不允许通用 JSON Patch 修改任意 Aggregate。Event 采用和其确定性 Delta 在同一 Narrative Command 中校验；图和“某时刻状态”投影可重建。

## 7. Proposition、角色认知与观众披露

Proposition 使用稳定身份和规范论元，例如“角色 A 是凶手”“道具 K 在地点 L”。文字表述可以多版本、多语言，但认知和披露引用同一 Proposition。

### 7.1 CharacterEpistemicState

字段：holder Character、Proposition、stance、validWorldRange、branch/realityFrame、cause Event、evidence、confidence 和 supersession。

P0 stance：`unknown`、`suspects`、`believes`、`knows`、`denies`、`misinformed`、`forgotten`。

变化原因限制为受控认知事件：`perceives`、`told`、`infers`、`deceived`、`discovers`、`revises`、`forgets`。角色认知不从 World Truth 临时推测。

P1 增加高阶信念：使用受限 `BeliefAboutAgent`，最大嵌套深度和查询预算由 Policy 限制；不构建无界递归信念图。

### 7.2 AudienceDisclosureState

字段：AudienceScope、Proposition、状态、discourse range、披露来源 Scene/Beat/Dialogue/Shot、前后状态和 Evidence。

P0 状态：`hidden`、`hinted`、`partial`、`revealed`、`disconfirmed`。

`DisclosureContract` 规定允许窗口、目标前后状态、方式、`mustNotReveal` 和 payoffRef。生成后的披露抽取只是 Finding/Proposal；经确定性或人工审核后更新正式披露记录。

## 8. 剧情目标与戏剧义务

### 8.1 PlotThread

包含：主/支线 Kind、目标、冲突、参与者、起止 Contract、阶段、关联 Arc 和结局要求。PlotThread 不复制 Scene 列表；通过 SceneContract 的推进/关闭引用形成视图。

### 8.2 DramaticObligation

Kind：`foreshadow`、`promise`、`question`、`goal`、`debt`、`threat`、`setup`。

生命周期：

```text
opened -> advanced -> fulfilled
        \-> intentionally_abandoned
        \-> invalidated
```

`intentionally_abandoned` 必须有作者理由；`invalidated` 表示上游新版本使义务不再适用。新鲜度和旧版本历史仍遵守 Release/Impact 模型。

Obligation 保存 setupRef、允许兑现窗口、expectedPayoff、actualPayoffRef、PlotThread 和重要度。自动检查区分“当前仍未到期”和“已越过允许窗口”。

## 9. 剧情契约

### 9.1 ArcContract

- subject（Character/PlotThread）；
- startState、desire/need、obstacle；
- turningPoints、criticalChoice；
- cost、endState、themeRelation；
- required/forbidden Events 和 Obligation refs。

### 9.2 SceneContract

- Canon/Branch/World/Discourse 范围；
- entry World/Character/Audience State；
- POV、在场角色、Location；
- goal、obstacle/conflict、preconditions；
- required Action/Choice、turn；
- DisclosureContract；
- StateDelta、Obligation advanced/closed；
- exitState、next preconditions、hook；
- realization constraints 和 production notes（后者不是 ShotPlan）。

### 9.3 BeatContract

包含稳定 Beat ID、父 Scene、目标、行动、反应、信息变化、StateDelta、前后 Beat Anchor 和 DialogueLine/Event refs。Beat 调序创建新 SceneContractVersion，不原地修改已发布 Scene。

### 9.4 ClimaxContract

- 主 PlotThread 和主题问题；
- 主角必须做出的主动选择；
- 选择的真实代价；
- 所需 setup/foreshadow/predecessor；
- 对抗力量与失败风险；
- 不可逆 StateDelta；
- 必须解决/允许保留的义务；
- aftermath 与最终角色状态。

高潮诊断是软评估；违反世界规则、认知边界和因果前置是硬错误。

## 10. 本体版本与扩展

核心结构：

- `OntologyTypeDefinition`；
- `OntologyRelationDefinition`；
- `OntologyFieldDefinition`；
- `StoryRuleDefinition`；
- `OntologyPackageVersion/Release`；
- `ProjectOntologyBinding`。

扩展规则：

- 新类型声明稳定 namespaced ID、基类型、字段和兼容策略；
- 新关系声明 domain/range/时间/基数/逆关系/冲突策略；
- 核心定义只能通过新的 Ontology Release 演进，不复用已发布 ID 改语义；
- 项目锁定 Release，升级先生成 Diff、受影响 Assertion 和迁移 Proposal；
- 显示标签、别名和本地化可以变更，不影响定义 ID；
- StoryRule 使用受限声明式条件/结果，不执行 JavaScript、SQL、文件或网络。

## 11. Query 契约

所有正式 Narrative Query 接受 `NarrativeCursor`：canonScope、baseline、branch/realityFrame、worldTime、discoursePosition、POV/Audience Scope 和 review scope。

P0 Query：

- `getWorldStateAt(cursor, entityRefs)`；
- `getCharacterKnowledgeAt(cursor, characterRefs, propositionRefs?)`；
- `getAudienceDisclosureAt(cursor, propositionRefs?)`；
- `getCausalPredecessors(event/scene)`；
- `getOpenObligations(cursor, plotThread?)`；
- `validateSceneContract(versionRef, baselineRef)`；
- `getImpactOfFactChange(changeSetRef)`。

DTO 返回 Version、Evidence、ReviewStatus、有效范围和冲突；不暴露数据库行、图实现或“系统猜测的唯一答案”。存在冲突事实时返回受控 conflict set，而不是按最新记录静默覆盖。

## 12. 硬不变量与软诊断

硬不变量至少包括：类型/domain/range/基数、同一分支的互斥状态、死亡/位置/持有物、世界规则、Event 前置、角色认知、披露窗口、Source/Target Canon 和 realityFrame 隔离。

软诊断至少包括：动机缺口、因果链过弱、场景无变化、转折缺铺垫、伏笔未兑现、节奏平、主角能动性不足和高潮代价不足。

硬错误阻止采用或要求显式建立新的解释事实；软诊断允许用户带理由采用。规则必须版本化，报告保存规则版本和证据。

## 13. P0/P1/P2 边界

### P0

- 核心实体、StoryEvent/Assertion、时间/分支/证据；
- Proposition、一阶角色认知、观众披露；
- PlotThread、DramaticObligation；
- Arc/Scene/Beat/Climax Contract；
- Structured Script 的 DialogueLine、连续对白关系和基础 PerformanceBeat；
- 核心 Query、硬校验和 Ontology Release 锁定。

### P1

- 高阶受限信念、不可靠叙述和复杂欺骗；
- 题材包、声明式 StoryRule、项目本体扩展；
- 因果/义务高级诊断和可视化编辑；
- 多人连续表演、项目表演词汇和配音交换高级映射；
- 来源自动抽取、消歧和批量 FactChangeSet 评审。

### P2

- 企业本体发布、跨项目映射和外部标准交换；
- 互动叙事的状态可达性、模拟和分支约束求解；
- 专用 Graph Adapter 和高级图分析。

不得为 P1/P2 提前创建无用空 Aggregate、表或通用规则引擎。

## 14. 验证场景

金样本必须覆盖：闪回、梦境、平行分支、失忆、欺骗、误判、物品转移、角色死亡、地点移动、来源与改编冲突、伏笔提前/延迟兑现、结局重写和本体升级。

验收查询能够回答并给证据：

- 指定世界时间角色在哪里、持有什么；
- 某角色和观众分别知道/相信什么；
- 某 Scene 使用了哪些尚未满足的前置；
- 哪个事件导致当前状态；
- 哪些义务即将或已经错过兑现窗口；
- 修改某个事实会影响哪些 Scene、Look、Shot、Voice 和 Timeline 使用。
