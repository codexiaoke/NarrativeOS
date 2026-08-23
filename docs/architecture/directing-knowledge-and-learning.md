# 导演知识、规则评估与受治理学习架构

状态：Accepted

本文定义 NarrativeOS 如何把锁定的故事与剧本转化为场面调度、覆盖、镜头、剪辑和声音意图，如何用可解释规则辅助评审，以及如何从项目经验中形成候选改进而不让系统在线自我改写。本文细化 ADR-0012、ADR-0013 与 ADR-0016；对象命名是领域设计约束，不代表首期必须一次实现全部表。

## 1. 目标与非目标

### 1.1 目标

- 剧情事实、人物动机、观众已知信息和高潮义务能被逐级落实到可追踪的视听决策；
- 连续性、空间、时长、权利和技术要求可确定性检查，创作建议保留语境、证据和解释；
- 同一场戏允许多种同样合理的导演方案，用户可以锁定意图、偏离惯例和反复生成；
- 每个作品都能形成项目内经验，明确同意后才能晋升为个人或工作区知识；
- 所有知识、评估和学习结果可版本化、可复现、可比较、可回滚。

### 1.2 非目标

- 不建立“景别 + 运镜 = 情绪”的固定导演公式；
- 不让语言模型、向量相似度、ComfyUI 工作流或单一评分替代创作判断；
- 不从一次采用、点击、导出或播放数据直接推导因果规律；
- 不进行默认在线微调、自动发布规则或跨项目采集原作与用户内容；
- 不在 Storyboard 中接管 Narrative、Visual Development、Audio、Post 或 Execution 的正式事实。

## 2. 调研结论与采用边界

本设计优先采用专业机构、标准组织、同行评审研究和公开制作案例。研究给出约束与风险，不直接等于产品决策。

| 证据 | 可支持的结论 | NarrativeOS 的采用方式 |
|---|---|---|
| [AFI 学习成果](https://conservatory.afi.com/learning-outcomes/) | 导演把人物目标、表演、动作、摄影和叙事转折组织为视听表达；摄影、剪辑分别有自己的专业判断 | 建立从戏剧分析到调度、覆盖、镜头和编辑意图的分层对象，不用一个 Shot Prompt 代替导演过程 |
| [USC Production 专业划分](https://cinema.usc.edu/production/) | 导演、摄影、剪辑、制作设计与声音既协作又有不同责任 | 保留 Production 内部模块和类型化 Release，不建立万能媒体模块 |
| [ASC 剧本分析与覆盖规划](https://theasc.com/article/shot-craft-analyzing-a-script/) | 人物目标、观点、Beat、走位、机位和覆盖需要逐层推导；不存在唯一正确视觉选择 | `SceneDramaticAnalysis → StagingPlan → CoveragePlan → ShotPlan`，建议可替代、可解释 |
| [AFI 声音与视觉叙事](https://conservatory.afi.com/sound-and-visual-storytelling/) | 对白、音乐、Foley 和音效共同塑造叙事与情绪 | 声音意图在分镜期进入 Cue Sheet，实际声音资产仍归 Audio |
| [The Third Floor 预演案例](https://thethirdfloorinc.com/5557/house-of-the-dragon/) 与 [ASC 预演案例](https://theasc.com/magazine/june05/sith/page1.html) | 预演用于探索 Story Beat、走位、机位与技术可行性，是迭代协作物 | 区分 Blocking Previs、Camera Previs、Animatic 与 Techvis；都先是 Candidate/Artifact |
| [Attentional Theory of Cinematic Continuity](https://ualresearchonline.arts.ac.uk/id/eprint/21187/) 与 [Edit Blindness](https://bop.unibe.ch/JEMR/article/view/2264) | 轴线、动作匹配、视线和镜头反打等连续性约定帮助观众跨剪辑维持注意与空间预期 | 连续性作为可诊断规则；有意破坏时记录预期效果和理由，不一律禁止 |
| [景别、画面杂乱度与情绪识别研究](https://pubmed.ncbi.nlm.nih.gov/26728045/) | 面部尺寸与视觉杂乱度会影响情绪识别速度，宽景通常需要更多观看时间 | 作为带证据和适用条件的概率性建议，不写成“特写必然更有情绪”的硬规则 |
| [SKOS](https://www.w3.org/TR/skos-reference/)、[PROV-O](https://www.w3.org/TR/prov-o/) 与 [SHACL](https://www.w3.org/TR/shacl/) | 概念体系需要稳定身份、多语言标签、关系、来源和可验证约束 | 借鉴语义建立版本化关系/JSON 模型；首期不引入 RDF/OWL 运行时 |
| [MovieLabs OMC](https://mc.movielabs.com/docs/ontology/v2.0/assets/introduction/) 与 [AdA Filmontology](https://www.cinepoetics.fu-berlin.de/en/methods/3_Tools/1_Vocabulary-of-the-AdA-Filmontology/index.html) | 媒体概念应模块化、可映射、可演进，并将词汇身份和时间段注释分离 | 使用 namespaced Concept、ConceptScheme、VocabularyRelease 与带时间 Anchor 的 Annotation |
| [DMN 1.5](https://www.omg.org/spec/DMN/1.5/PDF) | 决策表需要显式条件、优先级和命中策略 | 使用 DMN 启发的受限规则 DSL；不执行任意 JavaScript、Python 或 SQL |
| [NIST AI RMF Playbook](https://airc.nist.gov/airmf-resources/playbook/measure/) | 上线前与生产中都要评估、监控、记录限制、提供监督和申诉/回滚 | 学习结果先成为 Proposal，经锁定评估套件、人工发布和项目绑定才生效 |
| [Model Cards](https://research.google/pubs/model-cards-for-model-reporting/)、[Data Cards](https://research.google/pubs/data-cards-purposeful-and-transparent-dataset-documentation-for-responsible-ai/) | 数据与模型需要说明用途、来源、限制、分布和评估 | ExperienceDatasetRelease 配 Data Card；未来模型候选配 Model Card |
| [持续学习综述](https://arxiv.org/abs/2302.00487) 与 [ML 技术债](https://research.google/pubs/machine-learning-the-high-interest-credit-card-of-technical-debt-reduction/) | 持续适应存在遗忘、反馈环和不可见依赖 | 首期只做统计、检索与提案，禁止生产规则在线自修改和默认持续微调 |

由证据到系统行为仍包含工程推论。例如认知实验说明某些剪辑/景别会影响注意，但不能证明某个镜头选择在所有题材、文化、媒介和创作目标下更好。因此规则必须携带适用域、证据等级、置信和反例。

## 3. 五层模型与事实所有权

| 层 | 核心对象 | 唯一拥有者 | 是否可直接改变项目 |
|---|---|---|---|
| 叙事真相 | Scene、Beat、Character Goal、Audience Knowledge、Climax/Contract | Narrative | 只能由 Narrative Command 改变 |
| 电影语言 | CinematicConcept、ConceptScheme、VocabularyRelease | Library | 只在项目显式绑定新 Release 后改变可用词汇 |
| 导演知识 | DirectingRuleVersion、RulePackRelease、DirectorEvalSuiteRelease | Library | 只在项目显式绑定后参与建议/校验 |
| 项目导演实现 | DirectingProfileVersion、SceneDramaticAnalysisVersion、Staging/Coverage/ShotPlan、RuleEvaluationReport、IntentionalDeviationVersion | Production Storyboard | 由 Storyboard Command 创建正式版本 |
| 经验与学习 | CreativeDecisionEpisode、Retrospective、ExperienceDatasetRelease、LearningRun、Rule/Preference/Ranker Proposal | Distribution & Intelligence | 只能提出候选，不能直接写 Production 或 Library |

补充边界：

- Workspace & Project 拥有项目对 Vocabulary、RulePack、EvalSuite 和 DirectingProfile 的当前 Binding；
- Rights & Governance 对导入作品、用户反馈、声音/肖像、跨项目学习和数据出境给出锁定 Policy Decision；
- Execution 拥有 Learning/Analysis/Previs Operation 的调度、Attempt、资源与技术输出，不拥有规则含义、评估结论或采用；
- Artifact Store 保存大文本、板图、预演、报告与数据集文件；数据库保存身份、结构、关系、哈希和受控相对路径；
- `bge-small-zh-v1.5` 生成的本地向量是可删除重建的派生索引，不是电影知识、项目事实或质量判定。

## 4. 电影术语本体

### 4.1 Concept 与 Release

`CinematicConcept` 使用稳定 namespaced ID，例如 `nos.cinema.shot_scale.close_up`。一次 `CinematicVocabularyRelease` 至少锁定：

- Concept ID、Scheme ID、版本和状态；
- `prefLabel`、`altLabel`、`hiddenLabel` 与 locale；
- 定义、适用范围和非含义；
- `broader`、`narrower`、`related`；
- `deprecated`、`replacedBy` 与兼容映射；
- 来源、证据等级、贡献者和 Provenance；
- Shape/约束版本和校验结果。

显示标签不替代 Concept ID。Release 不可变；修正含义发布新 Release，旧项目仍可解释。项目可以增加 namespaced Extension Scheme，但不能覆盖内置 Concept 的含义。

### 4.2 首期 Concept Scheme

1. **Dramatic Function**：目标、障碍、策略、转折、价值变化、潜台词、信息披露、POV；
2. **Staging & Space**：Blocking、位置、距离、朝向、视线、屏幕方向、轴线、出入口和空间关系；
3. **Camera**：景别、角度、高度、镜头运动、主体运动、镜头意图与焦点变化；
4. **Composition & Attention**：视觉重心、层次、留白、遮挡、景深、信息密度和注意目标；
5. **Editing**：动作/视线/方向匹配、切点、反打、插入、平行、蒙太奇、转场与节奏；
6. **Sound**：对白、Foley、音效、环境、音乐、静默、声画同步、主客观声、Pre-lap/Post-lap；
7. **Audience Effect Intent**：紧张、亲密、疏离、惊奇、压迫、清晰度等“预期效果”，不是已证明效果；
8. **Production Feasibility**：时长、比例、设备/模型能力、空间、连续性、预算、权利和交付限制。

术语描述“这是什么”；规则描述“在某条件下应检查什么”；项目计划描述“这次选择什么”。三者禁止混成自由标签或 Prompt 文本。

### 4.3 注释与时间 Anchor

`CinematicAnnotationVersion` 绑定一个 Concept 与明确目标：ScriptScene/Beat/DialogueLine、人物/空间状态、ShotPlan、Timeline 区间或 Artifact 时间码。它必须锁定被注释对象版本、Anchor Schema、来源和置信。自动注释只能是 Candidate；采用后仍保留人工/模型 Provenance。

## 5. 导演规则模型

### 5.1 规则类型

| 类型 | 含义 | 默认行为 |
|---|---|---|
| `hard_constraint` | 权利、安全、交付、物理/技术不可违反条件 | 失败阻断采用，不能用创作理由绕过 |
| `domain_invariant` | 身份、版本、时间、空间或连续性必须自洽 | 失败阻断或要求修复数据 |
| `diagnostic` | 暴露风险、缺口和未知信息 | 生成 Finding，不替用户决定 |
| `recommendation` | 带语境、证据与替代方案的导演建议 | 可忽略或带理由偏离 |
| `ranking_feature` | 对候选排序有帮助的弱信号 | 只能影响排序，不能自动采用 |

艺术惯例通常是 `diagnostic` 或 `recommendation`。只有事实、权利、技术和明确项目锁定条件才能成为硬约束。

### 5.2 DirectingRuleVersion

每条规则至少包含：

- 稳定 Rule ID、不可变版本、标题、分类和规则包；
- `applicabilitySelector`：交付形态、媒介、比例、题材/时代、场景类型、镜头/声音类型和排除项；
- `requiredInputs` 与受限条件表达式；
- 输出 Finding、建议、替代策略、严重度和排序权重；
- 命中策略：`unique`、`first`、`priority`、`any`、`collect` 或 `rule_order`；
- 优先级、可覆盖策略、冲突分组和依赖规则；
- EvidenceRef、证据等级、置信、适用限制、反例和最后复核时间；
- 示例、反例、确定性测试和 Schema 版本；
- 作者、来源、变更理由、审核与发布 Provenance。

条件 DSL 只允许已注册字段、比较、集合、布尔/三值运算、版本化函数和 Concept ID，不允许运行任意代码、网络、文件系统或 SQL。

### 5.3 三值判定与结果

输入事实采用 `true / false / unknown`，避免缺失信息被当作不满足。规则评估状态为：

- `matched`：条件成立并生成明确结果；
- `not_applicable`：适用域或条件明确不成立；
- `insufficient_evidence`：关键输入为 Unknown；
- `conflict`：多个同级规则或锁定意图互斥；
- `error`：规则/输入版本不兼容或执行失败。

`RuleEvaluationReport` 锁定全部输入版本、RulePackRelease、EvaluatorVersion、逐条判定、冲突、被抑制规则、建议、时长和 Provenance。报告不能只保存汇总分。

### 5.4 优先级与有意偏离

从高到低：

1. 权利、安全、内容政策与技术硬约束；
2. 领域身份、版本、时间和空间不变量；
3. 用户明确锁定的导演意图与不可变化项；
4. 项目规则和连续性约束；
5. 个人/工作区已发布偏好；
6. 交付形态、视觉媒介、题材和类型规则包；
7. 通用电影工艺建议；
8. AI 或学习产生的未发布建议。

`IntentionalDeviationVersion` 只能覆盖软规则，必须记录目标规则、范围、理由、预期观众效果、风险、替代保护措施和 Actor。它不是关闭校验；后续评估仍展示该风险及偏离理由。硬约束需要 Rights/Governance 或拥有模块的正式变更，不能伪装成艺术例外。

## 6. 从剧本到 Storyboard 的导演链

```text
ScriptRelease + StoryContextSnapshot + VisualBibleRelease
DeliveryBriefRelease + DirectingProfileVersion + locked knowledge releases
                         │
                         ▼
SceneDramaticAnalysisVersion
  → StagingPlanVersion
  → CoveragePlanVersion
  → ShotSequenceVersion / ShotPlanVersion
  → EditorialIntentVersion + RhythmPlanVersion
  → SoundIntentVersion + CueSheetVersion
  → Storyboard / BlockingPrevis / CameraPrevis / Animatic / Techvis Candidates
  → RuleEvaluationReport + Creative Review
  → explicit adoption → StoryboardRelease
```

### 6.1 DirectingProfileVersion

项目导演档案锁定：叙事 POV、观众关系、表演倾向、视觉/声音原则、节奏策略、允许与禁止手法、连续性策略、交付比例/媒介限制、所绑定 Vocabulary/RulePack/EvalSuite Release。它是项目实现意图，不是对 Narrative Canon 的复制。

### 6.2 SceneDramaticAnalysisVersion

逐场引用 Narrative 的 Scene/Beat/Character/Audience Knowledge 版本，表达：

- 场景目标、冲突、人物策略、价值变化、转折和离场状态；
- POV、观众应该知道/误解/期待的信息；
- 关键表演动作、潜台词、不可丢失台词与高潮/铺垫义务；
- 本场必须保留、允许压缩、禁止提前披露和待确认项。

若发现剧情因果或角色动机问题，只能创建 `ScriptChangeProposal`；不得在镜头计划里悄悄改写。

### 6.3 StagingPlanVersion

表达角色与道具在空间和时间中的走位、朝向、距离、视线、出入口、交互和关键动作，引用锁定 Location/Look/Prop 状态。它先解决“人在做什么、空间关系如何变化”，再决定摄影机如何观察。

### 6.4 CoveragePlanVersion

表达需要被看见/听见的 Beat、表演、信息与连续性保护，以及建议的 Master、Single、Two-shot、Insert、Reaction、POV 或其他覆盖策略。Coverage 是风险和可剪辑性设计，不是要求生成尽可能多的镜头。

### 6.5 ShotPlan、剪辑与声音意图

ShotPlan 除既有机位、动作、时长和 Cue 外，必须引用 DramaticAnalysis/Staging/Coverage 版本，并说明镜头选择服务的 Beat、注意目标、进入/退出状态和替代覆盖。`EditorialIntentVersion` 表达切点动机、信息节奏、匹配/故意不匹配与可接受替代；`SoundIntentVersion` 表达声画关系、主客观听觉、静默、Pre-lap/Post-lap 和 Cue 目的。

Shot、ShotSequenceItem、StoryboardPanel、连续性 State/Obligation、镜头卡字段、Draft 工作台、多工作流 Binding 和 Animatic/NLE 交接的详细生产合同见 `storyboard-shot-continuity-and-workflows.md` 与 ADR-0017。导演知识解释“为什么这样拍”，镜头合同表达“这次必须怎样生产”，外部工作流只负责执行。

实际 Voice/Music/SFX/AudioAsset 归 Audio；实际 EditTimeline/Clip 归 Post。Storyboard 只发布稳定规划与依赖。

### 6.6 预演类型

- `BlockingPrevis`：验证人物、道具、空间和动作；
- `CameraPrevis`：探索机位、镜头、运动、构图和注意目标；
- `Animatic`：验证镜头顺序、节奏、对白与声音占位；
- `Techvis`：验证设备/模型/工作流、运动范围、资源和实现条件。

无论由人工、3D、AI 还是 ComfyUI 产生，预演输出都先登记 Candidate。工作流可以一体化输出分镜和片段，但每个输出仍要关联系统的 ShotPlan、输入快照、技术 Provenance、业务 QA 与显式采用；工作流不能创建剧情、决定镜头正式性或发布 StoryboardRelease。

## 7. 生成、评审与重复调整

导演分析、调度、覆盖和镜头都服从 ADR-0013：

- 用户可版本化编辑 Project Style、Stage Template 与 RevisionDirective；P0 系统/权利边界和 P6 输出/写入边界不可删除；
- 每次创作条件变化创建新 GenerationRun；技术失败重试只创建新 Attempt；
- 可以从任意父 Candidate 分支，锁定部分 Beat/Shot，并只重新生成目标范围；
- AI 只输出 `DirectingPlanCandidate`、`ShotPlanCandidate` 或 `PrevisCandidate`；
- 采用前重新执行锁定版本、硬约束、规则评估和影响分析；
- 局部采用先形成完整 `CompositeCandidate`，重新检查全场覆盖、时长、空间、连续性和声音/剪辑依赖。

规则报告与 AI 评分服务解释和排序，不产生 Adoption。用户可以比较“更紧张”“更清晰”“更省成本”等多个意图方向，而不是只看到一个伪精确总分。

## 8. 导演评估实验室

### 8.1 评估对象

`DirectorEvalCaseVersion` 锁定输入 Release/快照、目标能力、必须发现的硬问题、可接受的多种策略、禁止失败、审阅证据和权利范围。`DirectorEvalSuiteRelease` 由不可变 Case 清单、分层标签、评分协议、审阅者要求和基线构成。

首批套件至少包含：对白双人戏、多人调度、动作、悬疑信息控制、高潮/情绪转折、竖屏、动态漫画、旁白驱动、互动分支、声音先行、空间/时间连续性和不可拍输入。

### 8.2 评估模式

1. 规则 Schema、DSL、命中策略和硬约束的确定性单元测试；
2. 历史项目不可变输入的 replay/shadow 评估，不改变当前项目；
3. 反例、边界条件、Unknown、规则冲突和有意偏离测试；
4. 专家/用户对候选的盲化成对评审与理由编码；
5. 条件允许时的受控 A/B；观测日志只能报告关联，不能冒充因果实验。

### 8.3 分开报告的指标

- 硬问题 precision/recall、误阻断率和 Unknown 覆盖；
- 空间、动作、视线、声音和时间连续性；
- Beat/剧情契约覆盖、信息披露与高潮义务覆盖；
- 冲突解释完整度、建议可操作性和人工修正工作量；
- 成对偏好一致率、候选最终保留率和偏离理由分布；
- 按交付形态、视觉媒介、题材、比例、语言和规则包切片的回归；
- 时延、CPU/GPU/RAM/磁盘、费用与失败恢复。

不发布“导演质量总分”。硬失败不能被美学分数抵消；偏好指标不能声称客观质量；最终保留率是受曝光、成本和工具能力影响的弱信号。

### 8.4 发布门禁

```text
Rule / Preference / Ranker Proposal
  → Draft knowledge version
  → Schema + deterministic tests
  → locked EvalSuite evaluation
  → regression and slice review
  → human approval + release notes
  → Library Release
  → explicit Workspace/Project binding
```

旧 Release 永久可解释。出现回归时将 Binding 指回已知良好 Release；不覆盖旧规则、不静默重算旧报告。

## 9. 从每个作品学习

### 9.1 CreativeDecisionEpisode

一次创作选择不是简单“喜欢/不喜欢”。Episode 至少记录：

- 锁定的项目、剧本、导演档案、知识 Release、Prompt/Context 和生成配置；
- **完整候选集合**、展示顺序、排序/曝光策略版本，以及用户实际看过哪些候选；
- 选择、拒绝、编辑、锁定或偏离及明确理由；
- 时间、预算、Provider 失败、缺失素材、权利限制等混杂因素；
- 被采用方案在 Storyboard、Timeline 与最终 Deliverable 中是否仍保留；
- Actor、作用域、同意/权利依据和 Provenance。

若只记录被采用项，会产生选择性标签和曝光偏差。系统不得把“未选择”自动解释为差，也不得把“被导出”自动解释为好。

### 9.2 信号等级

- **强信号**：用户明确比较后给出理由、人工修正、主动创建/撤销有意偏离、项目复盘确认；
- **中信号**：候选在后续阶段持续保留、多次相似语境下重复选择、专家盲评；
- **弱信号**：单次采用、查看、停留、导出、最终保留和播放指标；
- **不可用信号**：用户未实际看到的候选、Provider 失败项、权利阻断项和无可比基线的结果。

### 9.3 经验作用域与项目复盘

经验作用域为 `project_only`、`personal_local`、`workspace_shared`、`global_opt_in`。默认 `project_only`。项目 Release 或完成里程碑可自动生成 `ProjectDirectingRetrospectiveCandidate`，汇总有效策略、失败、例外和未解决问题；只有用户确认后才形成正式 Retrospective，并逐条决定是否可泛化及其作用域。

项目内“记住这位用户在本项目偏好长镜头”不等于跨项目“长镜头更好”。个人偏好与通用电影知识必须使用不同 Proposal、RulePack 和评估标签。

### 9.4 ExperienceDatasetRelease

跨 Episode 聚合前生成不可变、最小化、可撤回的 Dataset Release，锁定：

- 数据来源、时间、项目/用户分布、去标识方法和权利/同意范围；
- 标签定义、标注者、暴露策略、混杂因素和未知值；
- 包含/排除规则、训练/验证/测试切分和泄漏检查；
- 题材、交付形态、媒介、比例、语言等覆盖与盲区；
- Data Card、内容哈希、父 Release 和撤回/重建状态。

外部小说、剧本、影片、参考图、音视频和其嵌入默认留在项目范围；没有权利依据不得进入跨项目 Dataset 或 Library。

## 10. 后台学习与持续改进

### 10.1 LearningRun

后台可以在项目 Release、复盘确认或用户配置的空闲时段启动，但它不是持续自训练。每次 `LearningRun` 必须锁定 DatasetRelease、基线知识/模型、算法/配置、随机种子、EvalSuiteRelease、Policy、资源预算和发起原因。

首期允许：

- 统计高频 Finding、人工修正和有意偏离；
- 用本地混合检索发现相似语境与已确认经验；
- 生成规则条件、反例、解释或个人偏好 Proposal；
- 对候选规则/排序器执行 shadow replay 和回归评估。

首期禁止：

- 在线修改正式 RulePack、PromptTemplate、DirectingProfile 或模型权重；
- 根据单次反馈自动创建永久个人偏好；
- 默认跨项目训练、上传原始作品或向云端发送嵌入；
- 在没有锁定 Dataset/EvalSuite 和基线的情况下宣称“系统进步”。

未来若引入微调，必须是独立 Task/ADR，并具备 `ModelCandidateVersion`、Model Card、显式 opt-in、数据权利检查、基线/切片评估、人工发布、灰度、回滚和灾难性遗忘测试。

### 10.2 后台运行边界

Learning Worker 只读取不可变、已净化的 Dataset Snapshot，不直接访问 Renderer、项目可写 Repository、Keychain 或外部工作流。Execution 的 DurableOperation 必须支持：

- CPU/GPU/VRAM/RAM/磁盘/网络/费用与隐私预算；
- 空闲/供电/温度策略、优先级、限流和项目隔离；
- pause、cancel、resume、checkpoint、crash recovery 和重复提交幂等；
- 进度、输入 Release、输出 Proposal/Report、错误码和审计；
- 用户可见的全局开关、每项目作用域、最近运行、资源占用和待审提案。

运行成功只表示技术输出有效。Distribution & Intelligence 登记学习结果后仍是 Proposal；Library/Workspace/Production 各自通过正式 Command 审核、发布或绑定。

### 10.3 本地检索边界

`bge-small-zh-v1.5` 用于检索中文规则说明、决策理由、复盘和案例摘要，并与 stable ID、时间、适用域、权利过滤和关键词检索结合。检索顺序必须先做 Scope/Policy/Version 过滤，再向量召回、精排和证据装配。

向量相似只回答“哪些文本可能相关”，不能回答规则真假、导演方案质量、因果效果或是否采用。Embedding Model Profile、分块、规范化和索引版本变化只触发派生索引重建，不改写原知识或 Episode。

## 11. 隐私、权利与撤回

- 原作、导入剧本、生成媒体、评语、偏好和行为日志分别声明用途与作用域，不以“改善产品”为笼统授权；
- 项目内学习默认本地；个人/工作区/全局晋升逐级显式，且只能使用最小必要内容；
- 删除同意或权利撤销后，受影响 DatasetRelease 标记不可用于新运行，并创建派生索引/数据集/模型影响报告；
- 隐私要求物理删除时删除内容和可重建派生物，只保留不含内容的安全 tombstone、时间、范围和审计理由；
- 已发布规则若只保留不可逆统计仍需记录来源范围；无法证明可继续使用时撤销 Release 并回滚 Binding；
- 日志不保存原始作品、Prompt 全文、声音/人脸样本、Embedding 或密钥，只保存安全摘要、ID 和 ArtifactRef。

## 12. 影响与过期传播

| 上游变化 | 最小影响范围 |
|---|---|
| ScriptScene/Beat/Character Goal/Audience Knowledge | 对应 DramaticAnalysis、Staging、Coverage、Shot、Editorial/Sound Intent 和其候选 |
| Location/Look/Prop 状态 | 命中范围的 Staging、Shot、Storyboard/Previs 与媒体资产 |
| DirectingProfile | 使用被改维度的分析/计划；锁定不相关维度可保持有效 |
| VocabularyRelease | 使用废弃/含义变化 Concept 的注释、规则和计划；旧 Release 仍可读 |
| RulePackRelease | 不静默改写旧报告；对指定计划创建新 EvaluationRun/Report |
| EvalSuiteRelease | 仅影响后续知识/模型候选的发布资格，不改变项目事实 |
| Rights/Consent | Dataset、索引、学习运行、Library Release 和相关外部执行 |
| Workflow/Model | 影响可执行性和候选重放，不改变已采用的导演计划含义 |

过期是针对指定上游版本的派生状态。ImpactAssessment 必须说明 `fresh / stale / blocked / unknown`、原因、受影响对象和可选动作，不级联删除历史。

## 13. 首期领域命令与查询边界

建议后续纵向切片使用明确意图：

- Library：`PublishCinematicVocabularyCommand`、`PublishDirectingRulePackCommand`、`PublishDirectorEvalSuiteCommand`、`RevokeKnowledgeReleaseCommand`；
- Storyboard：`CreateDirectingProfileVersionCommand`、`AnalyzeScriptSceneCommand`、`CreateStagingPlanCommand`、`CreateCoveragePlanCommand`、`RegisterDirectingCandidateCommand`、`AdoptShotPlanCandidateCommand`、`RecordIntentionalDeviationCommand`、`EvaluateStoryboardCommand`；
- Distribution & Intelligence：`RecordCreativeDecisionEpisodeCommand`、`ConfirmProjectRetrospectiveCommand`、`PublishExperienceDatasetCommand`、`StartLearningRunCommand`、`RegisterKnowledgeProposalCommand`；
- Workspace & Project：`BindDirectingKnowledgeReleaseCommand`、`RollbackDirectingKnowledgeBindingCommand`；
- Query 可组合当前导演方案、规则解释、相似经验和运行进度，但不能提供通用 `updateEntity` 或跨上下文写入口。

所有公共输入经过运行时校验；正式写操作通过 Production Kernel Command Bus；Renderer 和 Learning Worker 不直接访问 SQLite、文件系统、ComfyUI 或外部密钥。

## 14. 分阶段路线

### P0：可解释导演基础

- 内置 Vocabulary 骨架、Rule DSL/Engine、RulePack Release；
- DirectingProfile、DramaticAnalysis、Staging、Coverage、ShotPlan 引用；
- RuleEvaluationReport、IntentionalDeviation 和 Storyboard Release 门禁；
- 确定性 Eval Case；不启用学习。

### P1：项目经验闭环

- CreativeDecisionEpisode、项目复盘和 `project_only/personal_local`；
- 完整曝光集合、理由、混杂因素和最终保留跟踪；
- 本地混合检索、确定性聚合、Rule/Preference Proposal；
- ExperienceDataset/Data Card、shadow evaluation、人工发布和回滚。

### P2：多模态与受控跨项目学习

- 自动镜头/声音/剪辑注释 Candidate、多模态 QA；
- `workspace_shared/global_opt_in` 数据治理；
- RankerCandidate、盲化成对评审和条件允许的受控实验；
- 更多媒介、文化、语言和无障碍切片。

### P3：可选模型适应

只有数据规模、权利、评估和回滚成熟后，才考虑离线微调或连续学习；默认关闭，绝不成为 P0/P1 的前置依赖。

## 15. 必须验证的不变量

- 导演分析和镜头计划不能修改 Narrative 正典；
- RulePack、EvalSuite、Dataset 和 Binding 均锁定不可变 Release；
- 规则 Unknown 不被当成 False，规则冲突不被总分吞掉；
- 软规则可带理由偏离，硬约束不可由艺术偏离绕过；
- 学习 Output 永远先是 Proposal/Candidate，运行成功永远不等于发布/采用；
- 候选学习日志包含完整曝光集和混杂因素，未曝光项不产生负标签；
- 项目默认不参与跨项目学习，撤回可阻止后续使用并追踪派生影响；
- ComfyUI 一体化工作流仍不能拥有剧情、镜头正式性、采用或 Release；
- 向量索引可删除重建，删除它不损失项目真源；
- 任一正式结果可追溯输入 Release、规则、评估、Prompt、Operation、Actor 和采用决定。
