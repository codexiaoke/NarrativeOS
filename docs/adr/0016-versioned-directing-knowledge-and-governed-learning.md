# ADR-0016 版本化导演知识与受治理学习

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0028
- 替代：None
- 被替代：None

## Context

ADR-0012 已确定模块化生产管线，ADR-0013 已确定 AI 输出是候选并由拥有模块显式采用。系统还需要把剧本转换为连贯、有高潮、可剪辑且可执行的导演方案，并在每个作品完成后积累经验。

“导演规则库”若只是 Prompt 片段或固定公式，无法表达适用语境、证据、冲突和艺术例外；若后台根据采用/点击直接改写规则或持续微调，则会把曝光偏差和个人偏好误当客观质量，引入反馈环、灾难性遗忘、权利风险和不可复现变化。需要固定知识、项目实现、经验、评估、学习与发布的边界。

## Decision drivers

- 叙事正确性：镜头服务锁定的 Scene、Beat、角色目标、信息披露和高潮义务；
- 创作自由：同一场景允许多个合理方案，软惯例可有意偏离；
- 可解释性：规则显示输入、适用范围、证据、冲突和替代策略，不只给总分；
- 可维护性：术语、规则、评估套件和项目绑定独立版本化；
- 学习可靠性：区分相关与因果、个人偏好与通用知识、技术成功与质量改进；
- 隐私权利：外部作品和用户反馈默认项目隔离，跨项目使用必须显式授权；
- 运行安全：后台任务受资源预算、暂停/恢复、审计、发布和回滚约束。

## Options considered

### Option A：固定导演公式与单一自动评分

实现简单，但会把艺术惯例伪装成确定事实，难以覆盖媒介、文化、题材和导演意图，也会用综合分掩盖硬失败。

### Option B：由大模型/ComfyUI 端到端决定导演方案并从反馈在线自改

演示速度快，但项目事实和知识权威落到不可控外部执行，无法稳定复现、解释、评估或回滚，并放大反馈偏差和权利风险。

### Option C：版本化电影术语 + 分级规则 + 项目导演实现 + 评估实验室 + 受治理学习提案

用领域对象和 Release 固定含义；确定性规则处理硬边界；概率性建议保留语境；每次经验先进入不可变数据集和评估，只有人工发布与项目显式绑定后生效。

## Decision

采用 Option C：

1. Narrative 继续拥有剧情、Scene、Beat、角色目标/认知、信息披露和高潮契约；Production Storyboard 引用锁定版本形成导演实现，不能直接改写正典；
2. Library 以 `CinematicVocabularyRelease`、`DirectingRulePackRelease` 和 `DirectorEvalSuiteRelease` 发布跨项目知识；项目通过 Workspace & Project 的不可变 Binding 显式选择 Release；
3. 电影术语、规范性规则、项目选择、观众效果假设和经验数据分离；首期借鉴 SKOS/PROV/SHACL 语义，但不依赖 RDF/OWL 运行时；
4. 规则分为 hard constraint、domain invariant、diagnostic、recommendation 和 ranking feature，使用受限 DMN 启发 DSL、三值条件、显式命中策略、证据、反例和优先级；禁止任意脚本；
5. 软规则允许创建 `IntentionalDeviationVersion`，硬权利/安全/技术约束不得用创作理由绕过；
6. 导演生产链为 `SceneDramaticAnalysis → StagingPlan → CoveragePlan → ShotPlan → Editorial/Sound Intent → Storyboard/Previs Candidate → Evaluation → Adoption → StoryboardRelease`；
7. ComfyUI、模型和一体化工作流只执行锁定计划并产生 Candidate/Artifact，不拥有剧情、镜头正式性、采用或 Release；
8. Distribution & Intelligence 记录完整候选曝光集、选择理由、混杂因素和最终保留，形成 `CreativeDecisionEpisode`；默认作用域为 `project_only`；
9. 跨 Episode 学习必须先形成带 Data Card 的不可变 `ExperienceDatasetRelease`；`LearningRun` 锁定数据集、基线、算法、种子、评估套件、Policy 和预算；
10. 学习输出只能是 Rule/Preference/Ranker Proposal，经确定性测试、锁定 EvalSuite、切片回归、人工审核、Library 发布和项目显式绑定后才生效；
11. P0/P1 只允许统计、检索、规则提案和 shadow 评估，禁止生产知识在线自修改和默认持续微调；未来微调必须另立 ADR，并提供 Model Card、opt-in、评估、灰度和回滚；
12. `bge-small-zh-v1.5` 只作为本地中文文本混合检索组件；向量索引是可重建派生物，不判断规则真假、质量或采用；
13. 评估分开报告硬正确性、连续性、剧情覆盖、解释、人工工作量、偏好、回归、成本和时延；不发布单一导演质量总分，不从观测数据声称因果改进。

详细模型见 `../architecture/directing-knowledge-and-learning.md`。

## Consequences

### Positive

- 剧情到镜头的每层决策可追踪，剧情衔接和高潮义务不会被生成工具吞掉；
- 系统既能检查连续性与硬条件，又不把电影语言固化成唯一正确答案；
- 项目经验可以积累，但不会从一次反馈自动污染全局知识；
- 规则、评估、数据和后台运行都有版本、证据、审计和回滚；
- 外部工作流可替换或组合，而不改变 NarrativeOS 的系统边界。

### Negative

- 需要维护术语、规则 DSL、评估案例、候选曝光日志、数据卡和发布流程；
- 早期不会获得“自动越用越强”的营销效果，改进必须等待足够证据和审核；
- 多套 Release、报告和 Proposal 增加存储、UI 解释和治理成本；
- 专家评审、反例和跨媒介回归需要持续人工投入。

### Risks and mitigations

- 规则库膨胀或冲突 → namespaced ID、适用域、优先级、冲突组、测试与 Release 门禁；
- 建议趋同、扼杀风格 → 多候选、替代策略、项目 DirectingProfile 和 IntentionalDeviation；
- 采用率形成自我强化偏差 → 记录完整曝光集、排序策略、混杂因素，区分弱/强信号；
- 个人偏好污染通用知识 → 独立作用域、不同 Proposal 类型和跨项目 opt-in；
- 数据撤回后派生物残留 → Dataset 血缘、影响报告、禁用新运行、索引重建和必要物理删除；
- 新规则导致旧项目变化 → 旧 Release 不可变，报告不静默重算，项目显式重绑定；
- 后台消耗不可控 → DurableOperation 资源/费用/隐私预算、空闲策略、暂停/取消/恢复和全局开关。

## Implementation constraints

- 所有正式写操作经过 Production Kernel Command Bus，并由唯一拥有上下文处理；
- 规则条件只访问版本化、运行时校验的输入字段，不访问网络、文件系统、数据库或任意代码；
- Evaluation/Learning 输入引用不可变 Snapshot/Release，输出登记为 Proposal/Report；
- Project Binding 锁定确切知识 Release，不在长任务中读取“最新”；
- Candidate Adoption 重新校验硬规则、Policy、base Version 和影响范围；
- 原作、反馈和偏好默认项目隔离；跨项目 Dataset 必须有明确权利、同意与作用域；
- Learning Worker 不能直接访问 Renderer 或项目可写 Repository；
- 日志不得保存原始作品、私密 Prompt、媒体样本、Embedding 或密钥；
- 评估集允许多个可接受导演策略，不强制单一黄金镜头答案；
- 未经新的 Accepted ADR，不得启用在线规则自修改或模型持续微调。

## Validation

- 改变 Narrative Scene/Beat 会精确标记相关导演计划过期，但不会被 Storyboard 反写；
- 同一输入、RulePack 与 Evaluator 产生确定性逐条报告，Unknown 与 Conflict 不丢失；
- 软规则可记录有意偏离，硬规则拒绝同一操作；
- ComfyUI 成功输出仍是 Candidate，未采用时不进入 StoryboardRelease；
- LearningRun 技术成功只创建 Proposal/Report，不改变 Library Release 或项目 Binding；
- 未曝光候选不产生负标签，Provider/预算/权利阻断记录为混杂因素；
- 数据撤回阻止后续运行，并可列出受影响 Dataset、索引、Proposal、Release 和模型候选；
- 旧 RulePack 可重绑定回滚，新规则不改变旧 EvaluationReport；
- 向量索引删除后可从权威文本和版本重建，项目事实不丢失。

## Revisit conditions

- 受控、可复现实验表明某类规则可以安全提升为跨媒介硬不变量；
- RDF/知识交换成为真实互操作需求，关系/JSON 映射不足；
- 项目与用户授权数据达到足够规模，离线微调在锁定评估中稳定优于检索/规则且无明显遗忘；
- 协作或云端学习要求改变本地真源、身份、同意和撤回语义；
- 专业制作实践证明当前 DramaticAnalysis/Staging/Coverage 分层无法表达关键导演工作。
