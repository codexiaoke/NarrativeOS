# 叙事设计、认知与记忆架构

状态：Accepted

本文定义 NarrativeOS 如何在原创、小说改编和纯剧本创作之间共享同一套叙事事实，如何维护角色认知与观众信息差，以及如何通过本地混合检索为生成提供可追溯上下文。本文细化 ADR-0006、ADR-0007、ADR-0010 和 ADR-0011，不改变 SQLite 作为项目事实真源的原则。

## 1. 设计目标

NarrativeOS 的叙事系统需要同时保证：

- 原创项目可以不经过小说正文，直接形成剧本；
- 已有小说可以提取来源事实，再形成一个或多个改编版本；
- 小说、剧本、短剧、漫画脚本和交互叙事共享角色、世界、事件与因果事实；
- AI 生成只能使用当前场景允许知道和允许揭示的信息；
- 连贯性、前置条件和信息泄漏可以机械检查，戏剧强度可以结构化评估；
- 全部索引和嵌入在本地生成，离线可用且可删除重建；
- 模型输出、检索结果和视觉候选都不能直接改写正式事实。

它不能承诺“消除 AI 幻觉”或自动保证作品精彩。系统提供的是分层真源、受控上下文、约束检查、证据链和人工审批，以显著降低无依据生成和剧情矛盾。

## 2. 格式中立的叙事核心

“小说设计”和“剧本设计”不是两个事实系统。Narrative 上下文使用格式中立的叙事核心，小说与剧本是来源或实现形式。

```text
原创：
创作意图
  -> Narrative Design
  -> Target Story Baseline
  -> Plot Plan
  -> Episode / Scene / Beat
  -> Narrative Realization（剧本、小说等）

改编：
Source Work / Source Document Version
  -> Source Story Baseline（来源正典）
  -> Adaptation Plan
  -> Target Story Baseline（目标正典）
  -> Plot Plan / Scene / Beat
  -> Narrative Realization
```

### 2.1 核心对象

| 对象 | 职责 |
|---|---|
| `NarrativeProject` | 叙事项目身份、创作模式和范围 |
| `SourceWork` / `SourceDocumentVersion` | 可选来源作品、不可变导入版本、来源与权利信息 |
| `StoryDesignVersion` | 主题、NarrativeClassificationVersion、受众、基调、叙事承诺和宏观结构 |
| `StoryBaseline` | 在指定正典范围内锁定的角色、世界、事件、关系和规则集合 |
| `PlotPlanVersion` | 事件如何组织为幕、集、章、场和节拍 |
| `AdaptationPlanVersion` | 来源正典到目标正典的显式转换决策 |
| `NarrativeRealization` | 小说正文、电影剧本、短剧、漫画脚本或游戏叙事等表现形式 |
| `NarrativeBaseline` | 一次正式生成锁定的设计、剧情、Story Bible、本体和父稿版本集合 |

正式生成必须锁定 `NarrativeBaseline`，不得在一次运行中隐式追随“最新版本”。

### 2.2 来源正典与目标正典

导入小说后的自动抽取先形成 Proposal；经来源证据核对和采用的事实才进入 `Source Canon`，且它仍不是项目最终要拍摄的事实。改编后的 `Target Canon` 是独立范围；同一来源可以派生多个目标分支，例如电影版、竖屏短剧版和重写结局版。

`AdaptationDecision` 至少支持：

- 保留、删除、合并、拆分；
- 重排、替换、弱化、强化；
- 原创新增、结局重写；
- 来源对象、目标对象、理由、决策者和审核状态。

所有目标事实必须保留来源映射和 Provenance。系统不得把来源事实、模型推断和人工改编混成同一置信等级。

故事时代、世界模式、题材、场域和基调由按 CanonScope 隔离的 NarrativeClassificationVersion 表达；交付形态和视觉媒介分别属于 Workspace & Project 和 Production。它们通过只读 Snapshot 组合，不能塞进一个 ProjectType。详细规则见 `creative-classification-system.md`。

### 2.3 连续对白属于剧本实现

Structured Script 不只保存孤立台词。台词文字、说话者、默认顺序、打断/重叠/同起、被打断后继续，以及具有叙事意义的停顿、沉默、呼吸、迟疑和无词反应，都是 Narrative Realization 的正式结构。它们作为 DialogueLine、DialogueInteraction 和 ScriptPerformanceBeat 随同一 StructuredScriptVersion/ScriptRelease 发布，不建立第二个 Conversation Script。

精确帧位、音频 sample、轨道、VoiceTake、SSML、声场、口型和 Timeline Clip 属于 Production/Execution 派生执行。下游只能从锁定 ScriptRelease 确定性编译；无法实现时提交 Proposal，不能重新设计或反写对白。详细身份、校验、生成和迁移规则见 `continuous-dialogue-and-performance.md` 与 ADR-0018。

## 3. 多视图时态叙事图

Story Bible 的正式事实仍由领域对象和 `StoryAssertion` 承载。图是这些事实的逻辑视图或可重建投影，而不是第二真源。

同一批已审核事实形成以下协作视图：

| 视图 | 主要回答的问题 |
|---|---|
| World State Graph | 当前世界中谁、在哪里、拥有什么、处于什么状态 |
| Temporal Event Graph | 事件在虚构世界里何时发生，持续多久，先后关系是什么 |
| Causal Graph | 哪个事件、目标、资源或选择导致了哪个结果 |
| Epistemic Graph | 某时刻角色相信、知道、误解或否认什么 |
| Dramatic Obligation Graph | 哪些承诺、伏笔、目标、债务和悬念仍待推进或兑现 |

### 3.1 四类坐标

任何对顺序敏感的叙事对象都必须显式区分：

- `worldTime`：虚构世界中真实发生的时间；
- `discoursePosition`：观众看到或读到它的位置；
- `recordedAt`：系统何时记录该版本；
- `branchId` / `realityFrame`：主线、分支、梦境、幻觉、回忆或不可靠叙述范围。

闪回只改变话语位置，不应篡改事件的世界时间；梦境和幻觉不能默认写入主线正典。

## 4. 角色认知与观众信息

剧情真相、角色认知和观众认知必须分离：

```text
World Truth
  ├── Character Epistemic State
  ├── Audience Disclosure State
  └── Information Release Plan
```

### 4.1 角色认知状态

一阶认知至少支持：

`unknown`、`suspects`、`believes`、`knows`、`denies`、`misinformed`、`forgotten`。

认知变化必须由可追溯事件触发，例如 `perceives`、`told`、`infers`、`deceived`、`discovers`、`revises`、`forgets`。P0 先实现角色对命题的一阶认知；P1 再支持“A 认为 B 知道 X”等高阶信念、不可靠叙述和复杂欺骗。

### 4.2 观众披露状态

观众对命题的状态至少包括：

`hidden`、`hinted`、`partial`、`revealed`、`disconfirmed`。

`DisclosureContract` 应锁定：

- `propositionRef`、目标角色或观众群；
- 披露前后状态；
- 披露方式和允许窗口；
- `mustNotReveal` 禁泄漏约束；
- 对应伏笔或兑现引用。

### 4.3 生成隔离

不同生成阶段只能得到职责所需的信息：

| 阶段 | 可见上下文 |
|---|---|
| 故事规划 | `AUTHOR_TRUTH`，用于构造完整因果链 |
| 场景/节拍规划 | 当前角色认知、观众已知信息、允许披露计划 |
| 小说/剧本写作 | `POV_AVAILABLE`、`AUDIENCE_KNOWN`、`ALLOWED_REVEALS`、`DO_NOT_REVEAL` |

生成后需抽取实际披露的命题，与 `DisclosureContract` 比较，发现提前泄密、漏揭示或角色越权知识。

## 5. 戏剧结构与合理性约束

事实图只能帮助避免矛盾，不能单独保证剧情有高潮。Narrative 同时维护结构契约。

### 5.1 结构契约

- `ArcContract`：角色或主线的起始状态、欲望、阻力、关键选择、终态和兑现；
- `SceneContract`：入场状态、目标、障碍、前置条件、行动/选择、转折、披露、状态增量、推进/关闭的线索和离场钩子；
- `BeatContract`：场内最小目标—行动—反应—变化单元；
- `ClimaxContract`：主冲突、主题问题、主角主动选择、代价、所需铺垫、因果前驱、不可逆变化和余波。

场景不是一段文本，而是一次可验证的状态转换。没有状态变化、信息变化、关系变化或义务推进的场景应被提示为弱场景。

### 5.2 校验分级

硬错误可以阻止进入正式版本：

- 已死亡角色无解释地行动；
- 地点移动、时间跨度或物品状态不可能；
- 角色使用了尚未获得的信息；
- 世界规则、因果顺序或前置条件被违反；
- 来源正典、目标正典、时间分支或梦境范围被混用。

软诊断不自动否决创作：

- 动机跳跃、转折缺少铺垫、机械降神；
- 节奏平、主角缺少主动选择；
- 伏笔未兑现、兑现与承诺不匹配；
- 高潮没有解决主冲突或没有真实代价。

AI 只能产出 `ScriptProposal`、`FactChangeSet` 或 `PlotChangeProposal`。通过校验和明确采用命令后，才形成新的正式版本。

## 6. 记忆层不是事实层

“记忆层”是面向生成和分析的检索/组合门面，不是独立 Bounded Context，也不拥有正式事实。

| 记忆类型 | 内容 | 真源 |
|---|---|---|
| Canonical Memory | 已审核角色、世界、规则和断言 | Narrative 正式记录 |
| Episodic Memory | 已发生的事件、场景、状态变化 | 事件和剧本版本 |
| Prospective Memory | 目标、伏笔、承诺、债务、待兑现关系 | Dramatic Obligation |
| Decision Memory | 人工/Agent 决策、理由和采用历史 | Proposal、Command、Audit |
| Working Memory | 单次运行的锁定输入 | 不可变 `ContextSnapshot` |

### 6.1 Narrative Cursor

每次检索都必须携带 `NarrativeCursor`：

- `canonScopeId`、`baselineVersionId`；
- `branchId`、`worldTime`、`discoursePosition`；
- `realizationType`；
- POV 角色、在场角色；
- 观众模式和知识范围。

没有这些坐标的“搜索整个项目”不能直接进入正式生成上下文。

### 6.2 上下文层级

参考 PlotPilot 的分层上下文思路，NarrativeOS 使用四级预算：

- T0：硬事实、世界规则、禁泄漏约束；
- T1：当前目标、因果链、伏笔、戏剧义务和阶段摘要；
- T2：最近场景、章节和局部原文；
- T3：语义相关的远距离回忆。

T0/T1 不能因向量相似度低而被丢弃。`ContextSnapshot` 是不可变产物，记录证据、查询条件、权限、模型/索引版本、预算、截断原因和内容哈希。

## 7. 本地混合检索

检索按以下顺序组合，而不是只做向量搜索：

```text
精确状态查询 + FTS/BM25 + 图/因果查询 + BGE 向量召回
  -> Reciprocal Rank Fusion
  -> 正典/分支/时间/权限/审核状态过滤
  -> 重复消除与上下文预算编排
  -> ContextSnapshot
```

### 7.1 本地嵌入配置

默认嵌入模型为 `BAAI/bge-small-zh-v1.5`：512 维、最大序列长度 512、约 2400 万参数、MIT License。实现必须：

- 使用 CLS pooling 和 L2 normalization；
- 短查询到段落检索使用模型建议的中文 query instruction：`为这个句子生成表示以用于检索相关文章：`；正文不加此前缀；
- 固定模型 revision、Tokenizer、Pooling、Normalization、Query Instruction 和 Chunker 版本；
- 不在同一索引中混用不同 `EmbeddingProfile`；配置变化时新建索引并重建；
- 模型文件进入工作区共享模型缓存，校验来源、版本和哈希。

叙事对象按语义边界分块。来源长文本初始建议 256–384 tokens、48–64 tokens 重叠；最终参数由中文语料评测决定，不按字符数拍脑袋固定。

### 7.2 向量索引

首选 `sqlite-vec` 作为本地向量引擎，但必须位于 `VectorIndexPort` 后。因为其仍处于 pre-v1 阶段，业务 Schema、领域对象和 Query 不得依赖扩展专有结构。

向量数据写入项目 `indexes/` 下的独立可重建数据库，例如 `indexes/vector-v1.sqlite`。扩展只能从应用打包的可信路径加载，不能从项目文件或用户任意路径加载。

每条向量元数据至少包含：

- 来源对象 ID、不可变版本、对象类型和内容哈希；
- 正典范围、分支、世界时间、话语位置和审核状态；
- 本体版本、权限范围；
- EmbeddingProfile 和 Chunker 版本。

嵌入与索引构建运行在受监督的 `IndexerWorker` Utility Process，不占用 Renderer、Main、Kernel 领域事务或 Agent Host 模型循环。索引 `stale/rebuilding/unavailable` 时，正式事实查询仍可工作。

### 7.3 召回判定

不设置跨模型、跨内容通用的绝对相似度阈值。先使用 `topK` 和结构化过滤，再通过代表性评测校准最低分、融合权重与上下文预算。

## 8. 角色妆造与视觉连续性边界

角色外观分为“叙事语义”和“生产实现”，避免在 Story Bible 中保存某个模型生成的具体图像方案。

### 8.1 Narrative 拥有

`CharacterAppearanceState` 保存剧情必须成立的语义事实：年龄阶段、稳定体貌、伤疤/伤势、发型状态、伪装、服装意图、必需配饰/道具、整洁度，以及对应故事时间、分支和来源断言。

### 8.2 Production 拥有

`CharacterLook` / `CharacterLookVersion` 保存实际妆发、服装、颜色、材质、轮廓、参考图、生成资产和 Prompt/LoRA/模型/工作流绑定。

`LookBinding` 将 `characterId + scriptSceneVersionRef + lookVersionRef + continuityGroupId` 绑定到镜头范围，并允许经审核的局部覆盖。

Library 可以发布可复用造型模板，但不拥有当前项目绑定。Narrative 事实变化后通过影响分析把相关 Look/Shot 标为过期；视觉候选永远不能反向改写角色正典。

## 9. 评测与分阶段交付

### 9.1 对照组

- A：仅长上下文；
- B：本地向量召回；
- C：向量 + 时态/因果图 + 场景契约；
- D：完整方案 + 角色认知与观众披露。

### 9.2 核心指标

- 连续性冲突率、未来信息泄漏率；
- 错误信念保持准确率、“第 N 场谁知道什么”准确率；
- 因果前置条件覆盖率、伏笔兑现率、无铺垫转折率；
- 高潮中的主角能动性、代价和主冲突解决率；
- 人工评审的一致性、趣味性和高潮满意度；
- 检索 Recall@K、MRR、误召回率和 ContextSnapshot 证据覆盖。

首期优先级：

1. P0：格式中立核心、来源/目标正典、版本与来源；
2. P0：世界时间/话语顺序/分支、基础连续性硬校验；
3. P0：本地混合检索、ContextSnapshot 和一阶角色认知；
4. P1：观众披露回检、高阶信念和完整高潮诊断；
5. P1：妆造绑定、跨场视觉连续性和变更影响分析。

## 10. 公开研究与参考实现

- [PlotPilot](https://github.com/shenminglinyi/PlotPilot)：借鉴其面向长篇创作的上下文分层与记忆组织思路；NarrativeOS 不复制其事实边界，而是把记忆限定为正式记录的派生视图。
- [DOC: Improving Long Story Coherence With Detailed Outline Control](https://aclanthology.org/2023.acl-long.190/)：支持“分层详细大纲 + 受控生成”优于仅依靠上下文延长的方向。
- [DOME: Dynamic Hierarchical Outlining with Memory-Enhancement](https://aclanthology.org/2025.naacl-long.63/)：支持动态层次大纲与时序知识图记忆可减少长故事冲突；其样本规模、英文模型和高算力条件意味着结果不能直接外推到本地中文小模型。
- [OpenToM](https://aclanthology.org/2024.acl-long.466/) 与 [FANToM](https://aclanthology.org/2023.emnlp-main.890/)：表明现有 LLM 对心理状态和信息不对称的追踪仍不可靠，因此角色认知必须显式建模和测试。
- [Character Beliefs in Story Generation](https://ojs.aaai.org/index.php/AIIDE/article/view/12990)：支持使用动态认知逻辑维护角色信念一致性。
- [Narrative Planning: Balancing Plot and Character](https://auld.aaai.org/Library/JAIR/Vol39/jair39-005.php)：支持同时表达因果正确性与角色意图。
- [Dramatis: A Computational Model of Suspense](https://ojs.aaai.org/index.php/AAAI/article/view/8836)：支持从主角规避负面结果的可能性评估悬念，而不是把高潮简化为情绪词频。
- [BGE small zh v1.5 model card](https://huggingface.co/BAAI/bge-small-zh-v1.5)：默认本地嵌入配置的权威来源。
- [sqlite-vec](https://github.com/asg017/sqlite-vec)：首选本地向量扩展及其稳定性状态来源。

这些研究证明方向合理，不证明 NarrativeOS 已达到相同效果。产品结论必须由第 9 节的中文原创与改编数据集评测给出。
