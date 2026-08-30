# 格式中立 Narrative 基础

状态：Accepted

本页记录 ADR-0006、ADR-0010、ADR-0011、ADR-0013、ADR-0018、ADR-0019 与 ADR-0020 的 Narrative 基础纵向切片。当前实现建立故事身份、正典范围、不可变版本血缘、项目锁定的内置 Ontology Release，以及 Target Canon 下可写、双时间、可追溯的 Story Graph、角色一阶认知、观众披露、独立发布的 PlotPlanVersion、锁定剧情契约的 StructuredScriptVersion 和可从明确 ScriptRelease 重建的 DialogueFlowSnapshot；Kernel 持有八阶段故事开发 Workflow，Brief Analyst、Story Architect、World Architect、Storyline、Plot 与 Scene Agent 基于锁定上下文生成候选，并由用户显式采用，但不进行正文解析、无审查 AI 事实提取、向量检索或自动完成阶段。

当前 Protocol v18 的 Structured Script 已实现 ActionBlock、连续发声单元 DialogueLine、DialogueInteraction 与 ScriptPerformanceBeat。DialogueLine 保存 continuation 和受控 presentation intent，旧 `isVoiceOver` 只作为严格兼容投影；Action、Dialogue 与 PerformanceBeat 共享 Beat 内 element order。普通轮流接话仍只由顺序表达，只有 overlap、same-start、interruption 和 chorus 等非默认关系才创建 Interaction。DialogueFlowSnapshot 是从明确 ScriptRelease 锁定版本确定性重建的只读投影，没有独立写入口或 current。

Protocol v39 依据 ADR-0023 将当前 Agent 执行面切换为 DSH Headless Runtime，并由 Workspace 统一管理多 Provider Profile。DSH 内置传输 Adapter 不拥有 Workflow 或项目事实；主对话与 Kernel 结构化子 Agent 共用同一 Profile/模型配置。每个正式 Run 保存实际 Endpoint、Model、CredentialRef 和数据出境确认，Main 只在单次执行时解析对应 OS-backed API Key；`local-only` 仍只允许无凭据 loopback Profile。下文关于 Pi Agent Core 与固定 DeepSeek Adapter 的段落保留为早期协议实现历史，当前执行边界以本段和 ADR-0023 为准。

当前 Protocol v32 的各阶段 Agent 共用隔离的 Pi Agent Core 执行边界。Kernel 按 P0–P6 编译并保存不可变 Prompt 与 ContextSnapshot；Creative Setting Author 锁定 Delivery 摘要、Source/Target Canon、当前 Target 分类、发布词汇、有界历史 Q&A、近期完整候选、创作决策和当前候选的 Research Dossier。用户以自然语言提出首次创作或后续增加、修改、删除要求，Agent 每轮通过单一 Proposal Tool 提交新的完整作品设定快照、分析、待调研问题、类型化创作决策和分类候选。每项创作决策包含 2–4 个互斥方案、方案影响、一个 AI 推荐项及理由；待补信息继续作为独立澄清问题。用户在中间工作区直接选择方案时，系统把选择转换为新的 RevisionDirective 并调用同一 Agent Run，生成新完整 Candidate；不会原地改写旧候选、自动采用正式设定或写 Story Bible。Candidate 完成后，Kernel 自动把调研问题持久化为耐久任务；隔离 Agent Host 只访问固定 Bing Web 搜索 Endpoint，以确定性关键词压缩、语言 market 和最低相关性门槛过滤同名/主题偏移结果，然后保存真实公共 HTTPS 来源、摘录、语言、抓取时间和内容哈希。失败有界重试，最终失败、空结果和隐私阻断进入 `needs_attention` 并反馈到对话流；来源仅作为 P5 不可信证据进入后续 Run，不自动改写 Candidate、Story Bible 或 Story Graph。Story Architect 消费已确认 Creative Setting、Target 分类、可用调研证据、当前正式 StoryDesign、旧候选和有界对话，每轮提交完整 `StoryCoreDocument` 以及默认可选的高影响决策；故事核心工作台采用同样的自然语言修订、选择后重生成和显式采用机制。其他阶段继续锁定所需 StoryBaseline、Ontology、Branch、RealityFrame、Story Graph 和 PlotPlan 摘要。故事工作台在每次新 Run 启动前解析 Workspace 全局默认文本模型，本机 loopback OpenAI-compatible Provider 与受项目隐私策略约束的固定 DeepSeek Provider 都只能提交当前阶段的结构化候选；已启动 Run 保存实际 Provider 快照，不受后续全局设置变更影响。模型结果经 Kernel 再校验后仍不是正式事实；只有用户显式采用才调用拥有模块的正式 Command。

Desktop Renderer 把上述八阶段 Workflow 作为 Kernel 状态与门禁保留，但不再把它直接暴露为故事模块主导航。故事工作台使用稳定内容目录与 URL section 组织故事总览、作品设定、故事核心、人物、世界、关系与规则、故事线、剧情结构、场景、待确认、诊断与影响及版本历史；中间画布组合正式投影和对应候选，右侧 AI 对话保持同一位置并映射到现有阶段能力。切换内容仅改变 Renderer 导航，不调用 Activate、Complete、Adopt，也不创建第二套 Story 状态；集中页只读汇总 Candidate、Decision、Workflow Finding 和已有版本血缘。浏览尚未激活的内容时，中间画布隐藏生成操作，右侧对话变为只读并说明应先完成或激活的内容；Kernel 的 Workflow Validation 不得被 Renderer 误报为 Provider 凭据失败。尚未初始化的原创故事只要求用户输入一段自然语言想法；Renderer 先用确定性的临时标题和未经改写的原始想法调用正式初始化 Command，成功后立即把同一段原文提交给 Creative Setting Author，并进入作品设定工作区。AI 负责整理第一版设定、自动建立调研任务和提出带选项的高影响决策；用户不需要填写分类表单、JSON 或领域标识，候选仍须显式确认才成为正式内容。改编作品继续使用独立的来源导入流程，简化入口不伪造或覆盖 Source Canon。

主对话的 `workflow.start_current_stage` 由 Kernel 当前阶段确定性路由，不要求用户说出 Agent、Stage ID 或工具名。自然语言创作请求可依次启动 Creative Setting、Story Core、World Building、Storyline、Plot Structure 与 Scene Planning 的既有专业候选工作区；模型选择、项目隐私、幂等、锁定 Context 和显式 Adoption 边界保持不变。Validation 与 Script Handoff 不伪装成生成式候选，仍由各自确定性 Command 处理。

Protocol v32 为 Creative Brief、Story Core、World/Storyline 与 Plot/Scene Agent Workspace 增加 Kernel 派生的 `reviewReadiness`。只有仍为 pending 且锁定的 Target Canon、分类版本、StoryBaseline 与 PlotPlanVersion 均未变化的最新候选才是 `actionable`；过期候选保持原状态和完整历史，但标记为 `stale` 并携带稳定原因。Renderer 的待确认数量、决策选项和 Adopt/Reject 控件只消费 actionable 最新候选，旧 Revision 中未被最新候选继续提出的问题不再作为当前待办。

右侧项目空间的“待确认”统一读取 Creative Brief、Story Core、World Building、Storyline、Plot Structure、Scene Planning 与 Screenplay Workspace。普通用户看到的是候选摘要、改动规模、分集/场景覆盖和仍需决定的问题，不展示模型 rationale、内部 Stage ID 或原始 JSON；只有 `pending + actionable` 候选提供采纳与放弃操作，采纳仍通过各拥有模块的正式 Command 写入不可变版本。任一专业 Agent 或分集批次仍在运行时，Renderer 只做有界轮询，不触发额外生成或隐式写入。

主对话把阶段确认、故事检查和剧本交接暴露为三个面向用户意图的受控工具。用户可以自然表达“这版没问题，继续下一步”“检查一下故事有没有硬伤”或“把通过的版本交给剧本”；工具参数只接受用户理由，不接受 Project、StoryBaseline、PlotPlan 或 ValidationReport ID。Main 从项目绑定能力和 Kernel Workflow Completion 中解析已经确认的锁定引用，再调用既有 Stage Completion/Activation、Story Validation 和 Script Handoff Command；所有硬门禁、新鲜度、幂等与版本一致性仍由 Kernel 复验。Agent Run 成功不会触发这些工具，blocked Finding 只返回有界修复建议，不自动改写故事或推进阶段。

完成剧本交接后，主对话继续提供按自然集数启动单集、启动剩余已规划分集批次，以及采用/放弃指定集当前候选的受控工具。DSH 不接收 Project、Episode Contract、Candidate 或 Structured Script ID；Main 只从项目绑定能力与 Screenplay Workspace 解析普通集数，并复用当前会话选择的 Provider Profile。每次生成仍先形成逐集 Candidate，只有明确采用才由 Kernel 创建 StructuredScriptVersion。右侧“剧本”分集页组合剧情契约与耐久生成状态，场景页只读取当前正式分集版本和同一 StoryBaseline 的人物名，按顺序展示 Action、Dialogue、PerformanceBeat 与非默认 DialogueInteraction；不显示 UUID、rationale、原始 JSON 或完整模型上下文，也不因用户手动切换视图调用模型。

Protocol v33 在上述边界上把 Plot Agent 补齐为连续 Q/A：Workspace 返回有界消息、完整候选历史和确定性重建的剧情决策，每轮 Context 编译当前正式 PlotPlan、最新可执行 Candidate、最近 Revision 和对话。剧情结构主画布完整展示主题、主副线、义务、弧光、高潮、Scene/Beat 结构锚点、正式/候选 Diff、决策和历史；选择决策只会生成新完整 Candidate，只有显式采用才发布 PlotPlanVersion。剧情结构执行契约把场景与节拍限制为各一个结构锚点，完整展开归属后续 Scene Planning；DeepSeek 结构化工具调用显式关闭默认 thinking，并通过阶段化 JSON Schema 约束单轮输出大小，但不缩小正式 PlotPlan 领域容量。Agent 返回的 Narrative UUID 仍由 Plot Repository 复验，虚构 Entity/Event/Assertion/Proposition 引用不能发布。

Protocol v34 把 Scene Planner 从重复整份 PlotPlan 的输出改为有界 Scene/Beat ChangeSet。每轮最多提出少量 SceneContract/BeatContract upsert 和受控撤回，并说明当前覆盖范围、是否完成与下一批范围；长篇通过连续批次扩展，不提高模型单次输出上限。采用时 Kernel 在候选锁定的当前 PlotPlanVersion 上按稳定 ID 合成完整草案，保留主题、故事线、戏剧义务、人物弧和高潮，随后复验场景引用、每场至少一个节拍、节拍顺序与锚点、Narrative UUID 和全部 Plot 领域规则，再发布新的不可变 PlotPlanVersion。场景规划主画布显示正式序列、本轮增改撤、Scene Contract、Beat 顺序、人物/地点绑定、义务/披露/状态变化、创作决策和候选历史；右侧仍只有连续 Q/A。生成、失败或覆盖状态都不会自动采用或完成工作流阶段。

Protocol v35 为每条确定性 StoryValidationFinding 增加 Kernel 拥有的受控 remediation：Story Graph 冲突路由到人物与世界，结构诊断路由到剧情结构，Scene/Beat 问题路由到场景规划。验证主画布显示报告版本、当前性、硬/软 Finding、事实归属和“一键交给 AI 修复”；点击后显式重访对应阶段并使用既有专业 Agent 启动最小修订 Candidate。Agent 成功不会修改报告或正式事实，用户仍须在目标工作台评审采用；采用产生新 StoryBaseline/PlotPlanVersion 后，旧报告按锁定坐标自然变为历史，必须重新运行验证。旧报告 JSON 没有 remediation 时由 Repository 在读取边界确定性补全，不修改历史行。

Protocol v36 在 PlotPlan 内增加随版本发布的 SceneTreatment：每个 Treatment 依附一个 SceneContract，保存环境氛围、戏剧行动、参与人物的表面/隐藏目标与策略、按顺序交错的 Action/Dialogue 草案、转折和离场钩子。Treatment Dialogue 只是剧本前的可读实现意图，正式 DialogueLine 仍只归 StructuredScript 所有；`preserve_exact` 关键台词会进入 Screenplay Agent Context，并在剧本候选采用前按场景与说话者逐字校验。Scene Planner 的 Provider 工具使用统一元素传输结构，Kernel 只归一化空引用数组、技术 UUID 和唯一 Treatment 的确定性层级偏差，再以严格公共契约、Story Graph 引用与 PlotPlan 领域规则复验；额外模型字段不会成为事实。迁移 `0039_project_scene_treatments` 保存不可变 PlotPlanVersion 子结构，旧版本确定性读取为空。场景工作台直接展示人物博弈、动作、自然对白、潜台词和关键台词，生成、失败或拒绝仍不修改正式计划，只有显式采用才发布新 PlotPlanVersion。

Desktop 剧本工作台默认使用紧凑语义创作视图：Action、DialogueLine 与 ScriptPerformanceBeat 按正式 element order 连续呈现，多人物对白使用固定人物轨道，现有 interruption、overlap、same-start、chorus、continuation 和声音呈现意图投影为轻量标记。说话者连接到同一 StoryBaseline 的正式人物文字档案和关系投影，不包含妆造或视觉生产事实；当前场景、人物和 DialogueLine 选择会被编译成普通自然语言范围并随下一次 Screenplay Agent 指令提交，不要求用户填写 ID 或 JSON。选择状态只是 Renderer 临时上下文，Agent 输出仍为 Candidate，必须显式采用才创建新的 StructuredScriptVersion。

Desktop “故事 → 人物”只读组合两个拥有模块的正式投影：Narrative World State 提供人物功能、目标、弧光、对白风格、稳定外貌、日常装造和剧情状态造型；Production Visual Bible 提供已经确认的具体服装、发妆、配饰、材质、色板与跨场 Look Binding。界面只读取 `currentVersionId` 指向的 Visual Bible Version；尚未建立或被阻塞的 Visual Bible 不影响人物档案展示，也不得把叙事文字装造冒充为已确认制作 Look。主 Agent 的人物查询只返回有界的人物档案摘要，不注入完整 Visual Bible、内部 UUID、哈希或模型 rationale。

Protocol v37 在 PlotPlanVersion 内增加版本化 EpisodeContract。项目交付目标只约束分集数量和单集时长，PlotPlan 正式拥有季/集/场景归属；每集采用独立 Episode-to-Realization Binding 定位自己的 NarrativeRealization 与 StructuredScript 版本线。剧本 Agent 的 Run、Candidate、对话、新鲜度检查和 Adoption 均按 Episode 隔离，未绑定分集不得退化为读取项目内其他集剧本。Desktop 左侧按季/集/场景导航，右侧自然语言只修改当前集候选。

迁移 `0041_project_episodic_screenplay` 新增 Episode Binding 和耐久 ScreenplayGenerationBatch/Entry/Attempt。批次锁定 StoryBaseline、PlotPlan、ScriptHandoff 与 Provider 配置，Kernel 以单并发逐集生成待审候选；关闭页面不取消。重启时尚未调用 Provider 的 queued 条目继续运行，调用结果未知的条目进入 needs_attention 并只能由用户显式重试。取消保留已完成 Candidate，批次永不自动 Adopt 或发布 ScriptRelease。

迁移 `0037_project_plot_stage_conversation` 为 Plot/Scene Agent 新增按 Project、Stage 与 Run 绑定的有界 Message。旧 Run/Candidate 原样保留，不伪造迁移前未保存的原始用户指令；右侧只显示连续对话，候选评审、剧情决策、Diff 和版本历史在中间画布完成。

研究阶段的递增迁移 `0043_project_legacy_plot_stage_candidate_cleanup` 与 `0044_project_legacy_scene_planning_candidate_cleanup` 清理无法通过当前 Plot/Scene Proposal Contract 的旧 Agent 临时候选：前者删除缺少 EpisodeContract 集合的旧 Plot Structure 历史，后者删除仍未声明 Scene 所属 EpisodeContract 的旧 Scene Planning 历史，并同步删除关联 Run、Message、Review、Adoption、Audit 与 Outbox 过程记录。已经正式采用形成的 Story Graph、PlotPlanVersion、EpisodeContract、SceneTreatment、StructuredScript 与 Release 不受影响；迁移不从旧自由内容猜测或补造分集归属。

迁移 `0038_project_screenplay_agent` 新增剧本 Agent 的 Run、锁定 Context、Prompt、Candidate、Message、Adoption Saga、Audit 与 Outbox。每次运行必须绑定当前 ScriptHandoffVersion、StoryBaseline、PlotPlan、Ontology Release 和采用态 Story Graph；模型只按顺序提交嵌套的 Scene/Beat/Element 和锁定引用，Kernel 受控创建内部 UUID、连续 order 与兼容字段，再编译为严格 `StructuredScriptDraft` 候选。人物、事件、场景与 Beat 引用随后在 Kernel 内重新校验。生成成功不修改正式剧本，只有用户显式采用才复用 `narrative.saveStructuredScriptVersion` 创建新的不可变版本；任何锁定输入或当前正式剧本变化都会使旧候选过期。

## 1. 当前职责

- 显式初始化 `original` 或 `adaptation` NarrativeProject；
- 创建唯一 Target Canon、StoryDesignVersion 1、空事实 StoryBaseline 1、默认主分支和显式 `core:narrative:v1` Ontology Binding；
- 改编项目把活动 TXT、Markdown 或 PDF 登记为 SourceWork、独立 Source Canon 和 SourceDocumentVersion；
- 原创项目把活动文档登记为 Target Canon 下的 screenplay/prose NarrativeRealizationVersion，并锁定当前 StoryBaseline；
- 通过有界 Overview 查询恢复模式、正典范围、设计、基线、来源和实现版本；
- 按 Source/Target Canon 独立维护当前 NarrativeClassificationVersion，并锁定 `nos.core.creative:v1`；
- 分类正式变更保存 ChangeSet、ImpactAssessment、Audit 和 Outbox，不自动写入 Story Bible；
- 发布不可变 `core:narrative:v1` Type/Field/Relation Definition，以稳定 namespaced ID、domain/range、逆关系、基数、时间性、冲突策略和内容哈希约束后续事实写入；
- `StoryBaseline`、`NarrativeProject` 和当前 `ProjectOntologyBinding` 必须解析到同一 Release，读取时校验引用图和内容完整性；
- 创建稳定 `StoryEntity/Version`、`StoryEvent/Version` 和带 Evidence 的 `StoryAssertion`；关系和字段分别校验 Ontology domain/range 与 owner/value kind；
- `StoryEntityVersion` 以类型化文字档案表达 Character 的故事功能、目标、需要、矛盾、弧光、语言特征和剧情状态妆造，以及 Location/Organization/Prop/Concept/WorldRule 各自的叙事约束；文字形象不包含图片、生成参数或 Production Visual 的最终 Look；
- 每次正式图谱变更生成 `FactChangeSet` 和新 `StoryBaseline`，通过 expected baseline 乐观并发、幂等回执、Audit 与 Outbox 保留完整血缘；
- 世界状态查询显式锁定 Canon、Baseline、Branch、RealityFrame、world ordinal 和 review scope；世界时间采用半开区间，discourse range 独立表达闪回等披露顺序；
- `located_at` 等互斥关系拒绝重叠，允许冲突的关系返回受控 conflict set；逆关系仅作为带 `sourceAssertionId` 的查询视图返回，不双写事实；
- 创建稳定 `Proposition/Version` 作为可知、可误解和可披露的对象；结构化 claim 复用 Ontology 校验，但不自动创建 World Truth Assertion；
- `CharacterEpistemicState` 按 world range 保存 `unknown/suspects/believes/knows/denies/misinformed/forgotten`，`AudienceDisclosureState` 按 discourse range 保存 `hidden/hinted/partial/revealed/disconfirmed`；
- 认知与披露状态分别锁定 Canon、Branch、RealityFrame、Evidence、受控 cause/source 和 supersession；查询缺失状态时返回未记录，不从世界事实、角色状态或观众状态互相推导；
- 发布项目唯一 PlotPlan 的不可变版本，以稳定 PlotThread、DramaticObligation、Arc/Scene/Beat/Disclosure/Climax Contract 表达作者计划；发布锁定 StoryBaseline 和叙事坐标，但不推进或改写事实、认知和披露；
- Scene Planner 只提交绑定 base PlotPlanVersion 的 Scene/Beat ChangeSet；Kernel 负责合成完整 PlotPlan、拒绝过期或破坏引用的候选并通过正式 Plot Command 发布新版本，Renderer 的合成预览不具有正式写入语义；
- PlotPlan 运行时强制唯一主线、内部引用、Beat 连续顺序、义务生命周期、required/forbidden 互斥、高潮选择/代价和认知/披露前置；按话语序位确定性诊断义务 pending/due/overdue/resolved；
- 保存 screenplay NarrativeRealization 的不可变 StructuredScriptVersion，以稳定 ScriptScene、ScriptBeat、ActionBlock、DialogueLine、DialogueInteraction 和 ScriptPerformanceBeat 实现明确 Scene/Beat Contract；版本锁定 PlotPlanVersion 及其 StoryBaseline/Canon/Branch/RealityFrame；
- Structured Script 校验父子关系、连续顺序、说话者、Event/Proposition 坐标和披露授权；部分草稿只产生稳定诊断，不把文本、对白或 Contract requirement 写入 Story Truth、认知或披露；
- 把诊断为零且锁定当前 Plot/Story/分类/Ontology 的 StructuredScriptVersion 发布为不可变 `ScriptRelease` v2，保存所有基础结构成员版本、PerformanceBeat/Interaction 版本、DialogueFlow hash/rule version、六类明确上游依赖、粒度 ChangeSet 和 Delivery Brief replacement ImpactAssessment；
- 编译版本化 Story Architect Preset、Skill/Policy 与 P0–P6 Prompt，锁定 Target Canon、StoryBaseline、Ontology 和有界图谱/剧情上下文，并保存内容哈希；
- Story Architect 将已确认作品设定、Target Classification、调研证据、当前 StoryDesign、近期完整候选和最多 12,000 字符对话编译为锁定上下文；输出完整故事前提、戏剧问题、主角驱动力、核心冲突、三层赌注、主题论证、故事引擎、情感承诺和类型化决策；
- 编译 Creative Setting Author Preset、Context 与 Output Contract，把自然语言对话转换为可复核的完整作品设定快照、类型化创作决策和当前 Target Canon 的 Narrative Classification Candidate；后续 Run 锁定当前草稿、近期完整候选、创作决策和有界研究证据并返回完整修订快照；工作台提供作品设定稿、自动调研依据、可直接选择的 AI 决策方案和完整版本历史，不提供分类表单；选择方案只启动新 Agent Run，采用仍复用正式分类 Command，不能覆盖 Source Canon 或写 Story Graph；
- Candidate 完成后幂等建立 `CreativeResearchDossier/Task` 和项目级 `DurableOperation/Attempt`，以租约、fencing token、最大尝试和中断恢复驱动隔离 Bing Web Provider；来源只读保存，调研成功、Candidate 采用和阶段完成是独立状态；
- 异步运行隔离 Pi Agent Core，持久化 AgentRun、Attempt、ContextSnapshot、CompiledPrompt 与 StoryCoreCandidate，支持轮询、取消、拒绝和重启中断恢复；
- AgentRun 保存稳定 Provider ID、Model ID、CredentialRef 和逐次数据出站确认；Main Credential Broker 只对匹配固定 DeepSeek Policy 的单次执行解析凭据，项目数据库不保存密钥；
- 采用故事核心候选时执行当前 StoryBaseline 乐观并发检查，创建新的 StoryDesignVersion、StoryBaseline、Adoption、Audit 与 Outbox，并复制未改变的 Graph/Cognition baseline membership；
- 为每个写命令保存幂等意图，并在同一 SQLite 短事务写正式状态、Audit 与 Outbox。

改编项目当前不能登记目标实现，因为 `AdaptationPlanVersion` 尚未进入实现范围。来源文档不会自动成为 Target Canon，也不会自动生成角色、事实、章节或情节。锁定的 SourceDocumentVersion 可以作为 Target `adaptation_decision` 的证据，但 `source_explicit` 不得借此写入 Target Canon；Source Canon 的手工图谱编辑将在来源解析/采用切片中开放。

## 2. 上下文边界

```text
Renderer 故事与剧本页面
  -> Preload narrative.initialize/getOverview/getOntology/registerSourceDocument/registerTargetRealization
             startStoryAgentRun/getStoryAgentWorkspace/cancelStoryAgentRun
             adoptStoryAgentCandidate/rejectStoryAgentCandidate
             start/get/cancelCreativeBriefAgentRun
             adopt/rejectCreativeBriefAgentCandidate
             createStoryEntity/recordStoryEvent/assertStoryFact/endStoryAssertion/getWorldState
             createProposition/setCharacterEpistemicState/setAudienceDisclosureState
             getCharacterKnowledgeAt/getAudienceDisclosureAt
             publishPlotPlanVersion/getPlotPlan/analyzePlotPlanAt
             saveStructuredScriptVersion/getStructuredScript/analyzeStructuredScript
             getDialogueFlowSnapshot(scriptReleaseId, scriptSceneId?)
             publishScriptRelease/getScriptReleases/revokeScriptRelease/assessScriptReleaseImpact
  -> Main 具名 IPC
  -> Production Kernel Command/Query Bus
  -> StoryAgentService -> Context Compiler/Prompt Compiler -> Project DB
     -> AgentRuntimePort -> Main 受控反向路由 -> 隔离 Agent Host -> Pi Agent Core
        -> 本机 loopback OpenAI-compatible Provider
        -> 或 Main Credential Broker 单次解析 -> 固定 DeepSeek Adapter -> https://api.deepseek.com
  -> NarrativeService
     -> Artifact 公开 Application API（只解析活动、无路径 ArtifactRef）
     -> Narrative Repository -> Project DB
  -> TemporalNarrativeGraphService -> Project DB（规范事实与基线成员关系）
  -> NarrativeCognitionService -> Project DB（命题、角色认知与观众披露）
  -> NarrativePlotService -> Project DB（作者剧情计划 Release 与确定性诊断）
  -> StructuredScriptService/ScriptReleaseService
     -> Project DB（连续对白草稿、发布锁与只读 DialogueFlow）
  -> ScriptReleaseService
     -> Workspace & Project 公开 DeliveryBriefService（不跨上下文 SQL）
     -> Project DB（剧本发布、依赖、ChangeSet 与影响评估）
```

- Narrative 不读取 Artifact 表、对象 Store 或相对路径；
- Artifact 仍拥有文件技术生命周期，Narrative 只保存登记时的不可变技术快照；
- Renderer 不接收正文、绝对/相对路径、数据库行或通用 IPC；
- Renderer 只能通过具名能力读写非敏感 Workspace 默认文本模型、单向提交刚输入的 DeepSeek Key，并读取脱敏配置状态；不能读取已保存密钥、直接调用 Provider、访问 Pi 或内部 Agent 协议；
- Main 拥有 Credential Broker 和 Electron `safeStorage`，固定位置只保存 OS-backed 加密密文；Linux `basic_text` 或加密不可用时拒绝保存和解析；
- Agent Host 不读取项目文件、SQLite、Artifact Store 或 Narrative 内部对象，只接收 Kernel 编译后的有界 Prompt 和单一结构化 OutputContract；
- 已登记版本可继续引用后来被移除的 Artifact，但被移除 Artifact 不能用于新登记；
- 相同字节或哈希不等于同一个 SourceWork 或 NarrativeRealization，业务身份始终使用独立 UUID。

## 3. 持久化模型

Project DB 迁移 `0005_project_format_neutral_narrative` 新增：

- `narrative_projects`：项目级 Narrative 身份、原创/改编模式和当前版本指针；
- `canon_scopes`：互相隔离的 `source/target` 正典范围；
- `story_design_versions` 与 `story_baselines`：不可变设计和故事基线；首个基线只表达空事实锁定范围；
- `source_works` 与 `source_document_versions`：来源业务身份、独立 Source Canon 和 ArtifactRef 快照；
- `narrative_realizations` 与 `narrative_realization_versions`：格式中立实现身份、版本和锁定的 StoryBaseline；
- `narrative_commands`：命令、意图指纹和幂等键；
- `narrative_audit_log` 与 `narrative_outbox`：`NarrativeInitialized`、`SourceDocumentRegistered`、`TargetRealizationRegistered` 事件。

版本快照仅保存 `artifactId/storeId/sha256/byteSize/mediaType/displayName`，不保存路径或正文。列表按创建时间倒序和稳定 ID 排序，上限 100。

迁移 `0006_project_creative_classification` 在不修改 `0005` 的前提下新增内置 Vocabulary、Source/Target Narrative 分类版本/绑定、幂等回执、ChangeSet、ImpactAssessment、Audit 和 Outbox。正式 Delivery 由 Workspace & Project 的 `0007` 迁移拥有；详细组合规则见 `creative-classification-foundation.md`。

迁移 `0008_project_narrative_ontology_release` 发布 `core:narrative:v1`：

- `narrative_ontology_releases` 及 Type/Field/Relation、domain/range 表保存不可变定义和内容哈希；
- `narrative_ontology_binding_versions` 与 `narrative_ontology_bindings` 保存 NarrativeProject 的版本化当前绑定；
- `narrative_ontology_audit_log` 与 `narrative_ontology_outbox` 保存同事务的 `OntologyReleaseBound`；
- 新初始化创建唯一 Binding；已有 NarrativeProject 显式绑定其已声明的 Release；未初始化项目不会生成 NarrativeProject 或 Binding。

Ontology Definition 是允许写入哪些叙事事实的 Schema，不是 Creative Classification Term，也不是项目 Story Bible 事实。Migration seed、运行时查询和完整性测试共用同一 TypeScript 定义源，禁止在已发布 Release 上原地修改标签或语义。

迁移 `0009_project_temporal_narrative_graph` 新增：

- `narrative_story_branches`、`narrative_reality_frames` 与 `story_graph_baselines`：显式图坐标、父基线和锁定的 Ontology Release；
- `story_entities/story_entity_versions` 与 `story_events/story_event_versions/story_event_participants`：稳定身份和不可变领域版本；
- `story_assertions/story_assertion_terminations/story_evidence`：关系/标量事实、双时间终止和受控证据；
- 四张 `story_baseline_*` 成员表与 `narrative_fact_change_sets`：从规范事实重建任意历史基线；
- `narrative_graph_commands/audit_log/outbox`：幂等回执和同事务可追溯事件。

数据库不保存逆关系副本、图布局或“当前地点”等覆盖字段。查询投影始终从规范 Entity/Event/Assertion 与基线成员关系重建。

迁移 `0010_project_epistemic_disclosure` 新增：

- `narrative_propositions/narrative_proposition_versions`：稳定命题身份、不可变规范表达与结构化 relation/field claim；
- `narrative_character_epistemic_states` 与 `narrative_audience_disclosure_states`：分别保存世界时间认知和话语时间披露；
- 两类 termination、Evidence 和五张 `story_baseline_*` 成员表：在新基线结束旧状态，同时保持历史基线可重建；
- `narrative_cognition_commands/audit_log/outbox`：幂等回执、FactChangeSet 关联和同事务领域事件。

Story Graph 与 Cognition 的任一正式写入都会复制对方的完整 baseline membership，避免出现只含事实或只含认知的残缺 StoryBaseline。

迁移 `0011_project_plot_contracts` 新增：

- `narrative_plot_plans/narrative_plot_plan_versions`：项目唯一稳定 PlotPlan 身份、不可变版本、StoryBaseline/Canon/Branch/RealityFrame/Ontology 锁定和内容哈希；
- `narrative_plot_threads`、`narrative_dramatic_obligations`、`narrative_arc_contracts`、`narrative_scene_contracts`、`narrative_beat_contracts` 与 `narrative_climax_contracts`：按版本保存类型化、确定排序的作者计划快照；
- `narrative_plot_change_sets`、`narrative_plot_commands/audit_log/outbox`：乐观并发、幂等意图、版本血缘和同事务领域事件。

Contract 内有界复合值以经严格公共 Schema 和领域校验的 JSON 存储；不存在通用 JSON Patch、自由 DSL 或公共 CRUD。PlotPlanVersion 是独立作者计划 Release，不是 StoryBaseline，发布时不会执行任何 StateDelta requirement。

迁移 `0012_project_structured_script` 新增：

- `narrative_structured_scripts/narrative_structured_script_versions`：复用 screenplay NarrativeRealization 稳定身份，保存唯一当前指针、不可变草稿版本、Plot/Story 坐标锁定和内容哈希；已有外部 Artifact realization 可在首次保存时附加该类型化子类；
- `narrative_script_scenes/beats/action_blocks/dialogue_lines`：按版本保存严格、有界的结构快照，稳定对象 ID 与版本号不依赖文本偏移；
- `narrative_script_change_sets` 与 `narrative_script_commands/audit_log/outbox`：保存版本血缘、幂等意图和同事务事件，日志载荷只含 ID、版本和计数，不含剧本文本；
- 复合外键约束父子和版本归属；跨表 element order、Contract 映射、Story 引用与披露权限由同事务领域校验补充，公共边界不接受自由 JSON、路径或 SQL。

StructuredScriptVersion 保持 `draft`，可以不完整；`analyzeStructuredScript` 确定性报告未实现 Scene/Beat/allowed reveal、空 Beat，以及缺少明确关系的疑似打断、无法解释的 continuation、缺 Action 的反应/长静默。软诊断不创建关系或改写台词。StructuredScriptVersion 不是 ScriptRelease，也不会执行 Plot 中的 StateDelta requirement。

迁移 `0013_project_delivery_script_release` 与追加迁移 `0021_project_continuous_dialogue` 的 Narrative 部分新增：

- `narrative_script_releases/bindings/members`：保存不可变发布 envelope、当前指针以及 Scene/Beat/Action/DialogueLine 稳定成员版本；
- `narrative_dialogue_line_performance`、`narrative_dialogue_interactions`、`narrative_script_performance_beats/*`：追加保存 presentation/continuation、非默认对白关系和表演节拍；
- `narrative_script_release_dialogue_flow_locks/flow_members`：为 ScriptRelease v2 保存 Flow rule/hash 及 PerformanceBeat/Interaction 明确版本；旧 v1 Release 不补锁、不重算 manifest；
- `narrative_script_release_dependencies` 及字段/成员 selector 表：保存 Delivery Brief、Target Classification、Ontology、StoryBaseline、PlotPlan 和 StructuredScript 的实际明确版本依赖；
- `narrative_script_release_change_sets/items/fields/kinds`：保存相对前一 Script Release 的类型化差异，单句对白只命中其稳定 ID、字段和 semantic/audio/timing 类别；
- `narrative_script_release_impact_assessments/items/evidence`：保存候选 Delivery Brief 的确定性兼容结论和 `current/stale/blocked/unknown` freshness 历史；
- Command receipt、Audit 与 Outbox：发布、撤销和影响评估的幂等回执与同事务事件，不记录剧本文本。

Script Release 发布要求明确 Delivery Brief 为当前且 `released`、项目权利为 `original/authorized`、Target Classification 已确认，并且 Ontology、StoryBaseline、PlotPlan、StructuredScript 都是同一目标坐标的当前版本且剧本诊断为零。新发布生成 schema v2 Flow 锁，只 supersede 旧 current；revoke 保留 manifest 和历史读取。`getDialogueFlowSnapshot` 只接受明确 ScriptRelease ID，并在返回前核对重建 hash 与成员 refs。影响评估不改写旧 Release，也不因候选 ID 不同就自动 stale。

迁移 `0024_project_story_architect_agent` 在不修改既有 migration 的前提下新增：

- `agent_context_snapshots`、`agent_compiled_prompts`、`agent_runs` 与 `agent_attempts`：保存锁定输入、P0–P6 层、版本、Hash、状态、Token 摘要和安全错误码；
- `narrative_story_core_candidates` 与 `narrative_story_core_adoptions`：保存结构化候选、评审状态以及 Run/Prompt/Context/StoryDesign/StoryBaseline 完整血缘；
- `story_design_versions.theme_direction`：为故事核心正式版本增加可空主题方向，旧版本保持 `null`；
- Agent review command、Audit 与 Outbox：保存幂等采用/拒绝和同事务领域事件，拒绝、取消与运行失败不改变 StoryBaseline。

迁移 `0026_project_story_development_workflow`、`0027_project_world_storyline_stage_agents`、`0028_project_plot_scene_stage_agents` 与 `0029_project_story_finalization` 在不修改既有 migration 的前提下新增：

- 八阶段 `StoryDevelopmentWorkflowRun`、显式 StageCompletion、输出引用/指纹、审计和 Outbox；门禁从 Narrative 正式资产重建，Agent 运行与采用都不会自动完成阶段；
- world/storyline 专用 ContextSnapshot、CompiledPrompt、Run、Attempt 和 Candidate；Context 固定 Target Canon、StoryBaseline、Ontology Release、正式 World State 与当前 Plot；
- World Proposal 提交批量 Ontology-typed Entity/Assertion；Storyline Proposal 提交事件新建/不可变修订、目标/触发/行动/转折/结果、参与者、地点、双时间、显式直接因果和类型化 `assert_fact` / `end_fact` StateDelta；Agent Host 只得到当前阶段的单一 Proposal Tool；
- World 与 Storyline Candidate 都作为原子 ChangeSet 在单一事务形成一个 StoryBaseline。Storyline 采用同时保存 Event Version、`nos.rel.causes`、`event_effect` Assertion 与 Event-StateDelta 关联；任一版本、本体、时间或因果校验失败整体回滚。Candidate 拒绝、取消、失败和采用历史全部保留。
- Plot/Scene 专用 Run、Context、Prompt、Candidate、Review、Audit 与 Outbox；Proposal 必须提交完整严格 `PlotPlanDraft`，采用复用正式 Plot publish Command；
- PlotPlanVersion 同时保存结构与场景内容指纹。Scene Planner 只能细化 Scene/Beat，采用时再次校验结构指纹，scene-only 发布不会使已确认的 `plot_structure` 阶段过期。
- `narrative_story_validation_report_versions` 保存针对明确 Target Canon、Ontology Release、StoryBaseline 与 PlotPlanVersion 的不可变确定性报告；Story Graph 硬冲突、Plot 合法性以及 Scene/Beat 覆盖共同决定 `blocked/passing`，Finding 携带由 Kernel 计算的事实归属、修复阶段与最小修订指令，但不会自动修复正式事实；
- `narrative_script_handoff_versions` 保存通过报告和上述四类输入的不可变锁定。当前输入变化后旧报告与交接继续可读，但 workflow 完成记录变为 stale，剧本工作台不得继续把旧交接当作当前输入；
- Finalization command receipt、Audit 与 Outbox 保存验证/交接幂等意图和版本事件，不复制 Story Graph、PlotPlan 或自由剧本文本。

迁移 `0030_project_creative_brief_agent` 追加 Creative Brief Run、Candidate、Adoption、Review Command、Audit 与 Outbox。旧项目不伪造 Target Classification 或 Agent 历史；若历史 `creative_brief` Completion 缺少新的 Target Classification 硬门槛，该阶段显示 `blocked`，下游沿依赖链显示 `stale`，不能继续完成。

迁移 `0031_project_creative_brief_conversation` 追加项目级用户/AI Message，绑定明确 Run 与可选 Candidate。用户发送与 Run 准备在同一事务持久化，AI 完成时把自然语言回复与 Candidate 同事务保存；刷新按稳定时间顺序恢复最多 100 条消息，下一轮只编译最近 40 条且总计不超过 12,000 字符的历史上下文。Message 不拥有分类或故事事实。

迁移 `0032_project_creative_brief_research` 追加项目级最小 `durable_operations/durable_operation_attempts` 与 Narrative `CreativeResearchDossier/Task/Source`、Audit 和 Outbox。Dossier 唯一绑定不可变 Candidate；Task 保存问题、目的与受控语言；Source 保存 Bing Web 返回的公共 HTTPS 来源、纯文本摘录、抓取时间和内容哈希。Operation 通过短事务领取、租约、fencing token、有界重试和中断 Attempt 恢复，外部请求不在 SQLite 事务内执行。旧 Candidate、Message、正式分类与 Story Graph 不迁移、不补造研究结果。

迁移 `0033_project_story_core_workbench` 为 `story_design_versions` 追加可空 `story_core_json`，并新增项目级 `narrative_story_core_messages`。新 Story Architect Run 与用户消息同事务登记，完成时 Assistant 消息与完整 Candidate 同事务保存；Workspace 按稳定顺序恢复消息、候选历史和从历史确定性重建的决策状态。采用完整 Candidate 创建新的 StoryDesignVersion/StoryBaseline；`story_core` Workflow Gate 要求正式版本携带通过严格 Schema 校验的完整文档，并把文档内容哈希纳入输出指纹。

迁移 `0034_project_world_workbench` 为 World/Storyline Stage Agent Run 追加可空原始指令，并新增按 Project、Stage 与 Run 绑定的有界 Message。World Workspace 在不建立第二份 World Bible 的前提下返回连续对话、完整候选历史和从带选项 Proposal 确定性重建的创作决策；用户选择方案会生成新的 Candidate，只有显式采用才改变正式 Story Graph。

迁移 `0036_project_causal_storyline_changesets` 为 StoryEventVersion 增加目标、触发、行动、转折与结果，保存逐 Event Version 的 Evidence 和 StateDelta 关联，并新增 Storyline ChangeSet 幂等回执、Audit 与 Outbox。旧 Event 以空叙事细节、空 Delta 和从正式 `causes` Assertion 重建的直接前因兼容读取。故事线工作台默认在中间画布审阅正式/候选事件链、Diff、决策、问题、因果与状态变化；时间线和知识图谱提供同一事实的正式/候选投影，右侧为连续自然语言 Q/A。

迁移 `0035_project_character_world_dossiers` 为 `story_entity_versions` 追加可空、受 Contract 校验的 `narrative_profile_json`，旧实体保持 `null`；新增 World ChangeSet 幂等回执、Audit 与 Outbox。World Proposal 可使用稳定 StoryEntity ID 与 expected StoryEntityVersion ID 修订已有档案，并通过 `assertionEnds`/`supersedesAssertionId` 显式替换事实。工作台以正式 Story Graph 为底，只叠加 pending Candidate 的新建、修订和 Diff；adopted/rejected Candidate 不再覆盖正式投影。`world_building` 硬门禁要求每个正式人物都有完整人物核心与文字形象档案，地点、关系和世界规则作为软缺口报告。

## 4. 公开操作

- `narrative.initialize` Command：建立原创或改编故事基线；
- `narrative.getOverview` Query：未初始化时返回 `null`，初始化后返回完整的有界版本概览；
- `narrative.getOntology` Query：未初始化时返回稳定 `not_initialized`，初始化后返回项目 Binding 和严格、有界、确定排序的 Release Snapshot；
- `narrative.registerSourceDocument` Command：仅允许改编项目登记来源文档；
- `narrative.registerTargetRealization` Command：仅允许原创项目登记目标 screenplay/prose 实现。
- `narrative.setClassification` Command：按 CanonScope 确认不可变 Narrative 分类版本，使用幂等与乐观并发；
- `narrative.createStoryEntity` Command：按受控 Type 创建稳定实体与第一个不可变版本；
- `narrative.recordStoryEvent` Command：保留为单事件兼容命令；Storyline Agent 采用使用内部原子 Storyline ChangeSet，一次创建/修订多事件及其 Delta 和直接因果；
- `narrative.assertStoryFact` Command：确认关系或类型化标量 Assertion，并绑定 Evidence；
- `narrative.endStoryAssertion` Command：在新基线中结束时态 Assertion，历史基线不变；
- `narrative.getWorldStateAt` Query：读取明确基线和世界序位的实体、事件、Assertion、冲突集与逆关系视图；
- `narrative.createProposition` Command：创建经 Ontology/Baseline 校验但不等同于事实的稳定命题；
- `narrative.setCharacterEpistemicState` Command：确认角色对 Proposition 的一阶立场和 world range；
- `narrative.setAudienceDisclosureState` Command：确认 general audience 的披露状态和 discourse range；
- `narrative.getCharacterKnowledgeAt` Query：按明确 Baseline/Branch/RealityFrame/world ordinal 读取角色认知；
- `narrative.getAudienceDisclosureAt` Query：按明确 Baseline/Branch/RealityFrame/discourse ordinal 读取观众披露；
- `narrative.publishPlotPlanVersion` Command：发布完整类型化 PlotPlan 快照，首版建立稳定身份，后续版使用 expected current version 并保留历史；
- `narrative.getPlotPlan` Query：读取当前或明确历史 PlotPlanVersion；
- `narrative.analyzePlotPlanAt` Query：按话语序位返回义务到期状态和稳定、非阻断剧情诊断；
- `narrative.saveStructuredScriptVersion` Command：首次创建或为已登记 screenplay realization 附加类型化剧本，修订时使用 expected current version 并保留完整历史；
- `narrative.getStructuredScript` Query：按项目、realization 或明确版本读取当前/历史类型化剧本集合；
- `narrative.analyzeStructuredScript` Query：针对版本锁定的 PlotPlan 返回稳定、非阻断实现诊断；
- `narrative.getDialogueFlowSnapshot` Query：按明确 ScriptRelease ID 和可选 ScriptScene ID 返回只读、有 hash/rule version 的确定性 Flow；
- `narrative.publishScriptRelease` Command：通过完整门禁后发布显式依赖和 ChangeSet，并以 expected current release 执行乐观并发；
- `narrative.getScriptReleases` Query：读取当前/历史 Script Release 及已保存的影响评估；
- `narrative.revokeScriptRelease` Command：推进当前 Release 为 revoked，保留不可变 manifest；
- `narrative.assessScriptReleaseImpact` Command：比较锁定与候选 Delivery Brief，保存类型化结果、证据和 freshness；
- `narrative.startStoryAgentRun` Command：快速登记锁定 Context/Prompt/Run/Attempt，并异步提交隔离 Agent Host；
- `narrative.getStoryAgentWorkspace` Query：读取当前活动 Run、最新非拒绝故事核心候选、有界消息、完整候选历史和可重建决策，不返回完整 Prompt 或 Provider 内部错误；
- `narrative.cancelStoryAgentRun` Command：取消活动执行并保留状态历史，不修改正式故事；
- `narrative.adoptStoryAgentCandidate` Command：显式采用待评审候选并创建新的 StoryDesignVersion 与 StoryBaseline；
- `narrative.rejectStoryAgentCandidate` Command：显式拒绝候选并保留可追溯记录；
- `narrative.start/get/cancelCreativeBriefAgentRun`：只在激活的 `creative_brief` 节点锁定分类上下文并执行/读取 Brief Analyst；
- `narrative.getCreativeBriefAgentWorkspace` 同时返回当前非拒绝 Candidate、完整有界候选历史、可重建创作决策与当前 Research Dossier；读取会幂等恢复缺失任务并触发后台协调器，不提供手工调研写入口；
- `narrative.adopt/rejectCreativeBriefAgentCandidate`：显式采用或拒绝目标分类候选；采用创建正式 Target Narrative Classification Version，拒绝不改变正式分类；
- `narrative.getStoryDevelopmentWorkflow` Query、`activateStoryDevelopmentStage` 与 `completeStoryDevelopmentStage` Command：读取真实阶段/门禁/过期状态，并分别显式激活和确认阶段；
- `narrative.start/get/cancelStoryStageAgentRun`：只在当前 `world_building` 或 `storyline` 节点执行和读取专用 Agent；World Workspace 额外返回有界消息、候选历史和可重建决策，普通开放问题不会伪装成无选项决策；
- `narrative.adopt/rejectStoryStageAgentCandidate`：显式评审批量人物世界或故事线候选；采用通过有界原子 ChangeSet 形成单一新 StoryBaseline，但不自动完成 Workflow Stage；
- `narrative.start/get/cancelStoryPlotStageAgentRun`：只在当前 `plot_structure` 或 `scene_planning` 节点运行锁定上下文的 Plot/Scene Agent；
- `narrative.adopt/rejectStoryPlotStageAgentCandidate`：显式评审完整 PlotPlan 候选；采用走既有 Plot Aggregate，场景候选必须保持结构语义且不会自动完成 Workflow Stage；
- `narrative.runStoryValidation` Command：只在当前 `validation` 阶段针对正式当前输入发布确定性 ValidationReportVersion；硬 Finding 产生 blocked 报告，软 Finding 保留给用户在显式阶段确认时判断；每条 Finding 的 remediation 只允许回到 `world_building`、`plot_structure` 或 `scene_planning` 形成既有受控 Candidate；
- `narrative.getStoryFinalizationWorkspace` Query：返回当前报告/交接及其相对正式输入的 current 状态；旧报告缺少 remediation 时确定性补全，只读查询不写入数据库；
- `narrative.createScriptHandoff` Command：只在当前 `script_handoff` 阶段锁定仍为当前且 passing 的报告、Target Canon、Ontology、StoryBaseline 与 PlotPlan，生成剧本工作台唯一可消费的 ScriptHandoffVersion；
- `narrative.startScreenplayAgentRun` Command：接收普通自然语言，只在当前 Script Handoff 有效时锁定本地正式故事、人物关系、剧情计划和 Story Graph，并异步执行只有一个 Proposal Tool 的剧本 Agent；
- `narrative.getScreenplayAgentWorkspace` Query：返回可恢复的有界 Q/A、活动 Run、最新候选与历史，并重新计算 Handoff、Baseline、PlotPlan 和当前正式剧本的 freshness；
- `narrative.cancelScreenplayAgentRun`、`narrative.rejectScreenplayAgentCandidate` Command：停止或拒绝候选但不改变正式剧本；
- `narrative.adoptScreenplayAgentCandidate` Command：重新校验锁定输入和候选引用后，通过既有 Structured Script Command 创建新版本；
- `aiProvider.getTextModelSettings/setTextModelSettings` 具名能力：经 Kernel Query/Command Bus 读取或保存 Workspace 非敏感默认 Provider、Model ID 与本地 loopback Endpoint；每个故事 Agent 只在启动时解析一次，项目隐私门禁可拒绝云端且不能静默回退；
- Main `aiProvider.getCatalog/saveDeepSeekCredential/deleteDeepSeekCredential/testDeepSeekConnection` 具名能力：只返回固定 Provider Catalog、配置状态或脱敏连通性结果；保存操作单向接收 Key，连通性检查只访问固定官方 `/models`，不发送项目或 Prompt 内容，任何响应都不回显密钥和 Provider 原始 Body；
- `creativeClassification.getSnapshot` Query：组合正式 Delivery Version、Narrative 分类，以及 Production 返回的 Visual 未配置或当前正式版本状态。

同一幂等键重放相同意图返回当前稳定 Overview，不重复正式记录或事件；复用该键提交不同意图返回 `CONFLICT`。

## 5. 迁移与恢复

- 旧项目打开时在 Workspace 的项目外备份目录创建 `before-0005_project_format_neutral_narrative` 一致性备份；
- `0007` 项目升级 Ontology Schema 前创建 `before-0008_project_narrative_ontology_release` 外部一致性备份；
- `0008` 项目升级 Story Graph Schema 前创建 `before-0009_project_temporal_narrative_graph` 外部一致性备份；既有 StoryBaseline 只补齐主现实帧和空图成员关系，不伪造事实；
- `0009` 项目升级 Cognition Schema 前创建 `before-0010_project_epistemic_disclosure` 外部一致性备份；既有图事实和当前 Baseline 保持不变，新增命题、认知与披露集合为空；
- `0010` 项目升级 Plot Contract Schema 前创建 `before-0011_project_plot_contracts` 外部一致性备份；StoryBaseline、Proposition、认知和披露保持不变，新增 PlotPlan 集合为空；
- `0011` 项目升级 Structured Script Schema 前创建 `before-0012_project_structured_script` 外部一致性备份；PlotPlan、StoryBaseline、认知和披露保持不变，新增 Structured Script 集合为空；
- `0012` 项目升级 Delivery/Script Release Schema 前创建 `before-0013_project_delivery_script_release` 外部一致性备份；既有 Story、Plot、StructuredScript 与分类保持不变，两类 Release 集合为空；
- `0020` 项目升级连续对白 Schema 前创建 `before-0021_project_continuous_dialogue` 外部一致性备份；旧 `isVoiceOver=true/false` 只确定性映射为 `voice_over/unspecified`，Interaction/PerformanceBeat 为空，不从标点或 cue 推断关系；
- `0023` 项目升级 Story Architect Agent Schema 前创建 `before-0024_project_story_architect_agent` 外部一致性备份；旧 StoryDesign 的 `themeDirection` 为 `null`，不生成 Run、Candidate 或 Adoption；
- `0024` 项目升级 DeepSeek Provider Schema 前创建 `before-0025_project_deepseek_cloud_provider` 外部一致性备份；旧 Run 确定性映射为 `loopback_openai`，CredentialRef 为空且数据出站确认为 false；
- `0025`/`0026` 项目升级故事 Workflow 与 Stage Agent Schema 前分别创建 `before-0026_project_story_development_workflow`、`before-0027_project_world_storyline_stage_agents` 外部一致性备份；不初始化 WorkflowRun，也不伪造 Candidate 或 Adoption；
- `0027` 项目升级 Plot/Scene Agent Schema 前创建 `before-0028_project_plot_scene_stage_agents` 外部一致性备份；既有 PlotPlan 仅在后续正式发布时写入双指纹，不伪造 Agent 历史；
- `0028` 项目升级 Story Finalization Schema 前创建 `before-0029_project_story_finalization` 外部一致性备份；既有 Target Canon、Ontology、StoryBaseline、PlotPlan 和 Workflow 历史保持不变，不伪造 ValidationReport 或 ScriptHandoff；
- `0029` 项目升级 Creative Brief Agent Schema 前创建 `before-0030_project_creative_brief_agent` 外部一致性备份；既有分类、Workflow Completion 与正式故事资产保持不变，不伪造 Run、Candidate 或 Adoption；
- `0030` 项目升级 Creative Brief Conversation Schema 前创建 `before-0031_project_creative_brief_conversation` 外部一致性备份；既有 Run/Candidate 保持不变，不从旧 Prompt 伪造历史消息；
- `0031` 项目升级 Creative Brief Research Schema 前创建 `before-0032_project_creative_brief_research` 外部一致性备份；旧 Candidate 首次读取只会从其明确调研问题建立任务，不伪造来源或决策答案；
- `0034` 项目升级 Character/World Dossier Schema 前创建 `before-0035_project_character_world_dossiers` 外部一致性备份；旧 StoryEntityVersion 档案保持 `null`，不从描述或旧 Candidate 推断文字形象，也不伪造 ChangeSet 回执；
- `0037` 项目升级 Screenplay Agent Schema 前创建 `before-0038_project_screenplay_agent` 外部一致性备份；既有 ScriptHandoff、Story Graph、PlotPlan 与 StructuredScript 保持不变，不伪造 Run、消息、Candidate 或 Adoption；
- `0039`/`0040`/`0041` 依次增加 SceneTreatment、EpisodeContract 和分集剧本耐久批次；不修改旧 migration，旧 PlotPlan 确定性归入第 1 季第 1 集，旧剧本 Run 绑定该集，批次与重试记录保持为空；`0043`/`0044` 只清理无法通过当前 Contract 的研究期 Plot/Scene Agent 临时历史，正式叙事资产保持不变；
- 备份清单包含数据库、项目 Manifest 和已有 Artifact 对象清单；
- 新旧项目都会获得空 Narrative 表，但不会隐式初始化 Narrative；
- Kernel 重启后通过 Project DB 恢复 Overview，React 状态、检索索引和 Artifact 队列都不是真源。

## 6. 后续演进边界

后续任务将分别加入其他云 Provider 与多凭据 Profile、多 Agent/子 Run、Prompt Studio，以及 Storyboard 对 DialogueFlow 的 Coverage/Scratch Timing 编译、DialoguePerformancePlan/VoiceProfile、VoiceTake 执行与采用、来源解析与 Source Graph 采用、Source Classification Proposal、AdaptationPlanVersion、混合检索。连续对白已按 `continuous-dialogue-and-performance.md` 和 ADR-0018 扩展现有 StructuredScriptVersion，没有建立第二 Script Aggregate；旧版本维持基础 DialogueLine 的默认顺序语义。Script Scene/Beat 只能实现或引用已发布 Contract，不反向成为 PlotPlan 真源；Production 下游必须锁定明确 ScriptRelease ID，不能读取“当前剧本”。任何模型抽取或检索结果都必须先保持 Proposal 身份，经明确命令接受后才能进入正式分类或 StoryBaseline。

## 7. 验证入口

- Contract/领域测试覆盖严格命令、半开时间范围、Ontology Snapshot、认知/披露词汇、Plot 引用互斥、义务状态机、Script 结构/内容哈希、披露授权、确定性诊断和无路径 DTO；
- 真实 SQLite 集成测试覆盖实体/事件/关系/标量、Proposition、认知/披露、PlotPlan、连续对白 StructuredScript、ScriptRelease v2/DialogueFlow 首发/修订/历史、已有 realization 附加、Evidence、幂等、乐观并发、冲突、Branch/RealityFrame 隔离、`0008 -> 0009`、`0009 -> 0010`、`0010 -> 0011`、`0011 -> 0012`、`0020 -> 0021` 备份和重启恢复；
- Main 与 Preload 通过具名、运行时校验能力暴露 Story Graph、Cognition、Plot 与 Structured Script，不暴露通用 IPC；
- Agent 集成测试覆盖真实 Pi Agent Core 结构化 Tool 循环、本机 loopback 与固定 DeepSeek Provider 策略、CredentialRef 即时解析、P0–P6 Prompt/Context 锁、Run/Candidate 持久化、Target 分类/世界/故事线/剧情/场景/剧本 Proposal、可恢复 Adoption Saga、幂等、显式 Adoption 与正式分类/StoryBaseline/PlotPlan/StructuredScript 版本血缘；分集剧本用例额外验证两集串行后台执行、逐集候选、不同 NarrativeRealization、重启 needs_attention、显式重试与取消；
- 故事工作流集成测试覆盖八阶段依序确认、blocked/passing ValidationReport、当前输入锁定、ScriptHandoff、命令重放，以及最终 `8/8 complete`；Renderer 测试覆盖刷新、历史前进后退、项目切换和剧本工作台只消费当前交接；
- Renderer 故事工作台明确区分 World Truth、角色立场、观众披露、作者剧情计划与剧本文本，剧本工作台显示锁定 Contract 且没有“同步为事实”或“执行 Delta”入口；
- Packaging smoke 在打包应用中完成 Entity → Assertion → Proposition → Epistemic/Disclosure → PlotPlan → 连续对白 StructuredScript → DeliveryBriefRelease → ScriptRelease v2 → DialogueFlow → Kernel 重启恢复 → dependency/impact assessment，并继续验证 Ontology、分类、Artifact 与目标实现。
