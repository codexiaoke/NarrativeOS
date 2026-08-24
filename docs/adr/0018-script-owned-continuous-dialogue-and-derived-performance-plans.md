# ADR-0018 剧本拥有连续对白语义，Production 编译表演执行计划

- 状态：Accepted
- 日期：2026-08-24
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0052、未来 TASK-0047
- 替代：None
- 被替代：None

## Context

当前 StructuredScript 已拥有稳定 DialogueLine，Storyboard 已能引用对白并建立 Scratch Cue，媒体架构也规划了 VoiceTake、LipSync 和 Timeline 影响。但是 DialogueLine 之间的打断、重叠、同时说话、被打断后继续，以及有叙事意义的停顿/呼吸/反应尚未类型化。若把这些关系交给 ComfyUI/TTS 从提示词推断，外部 Workflow 会成为隐藏剧情真源；若由 Production Audio 再设计一套连续对白，ScriptRelease 与 AudioRelease 会产生冲突；若把精确音轨、SSML 和帧级参数全部塞回剧本，又会使 Narrative 依赖 Provider 和后期实现。

行业格式和标准显示了清晰分层：Fountain/Final Draft/BBC 剧本格式表达同时对白、parenthetical、pause/beat 和 continued dialogue；SSML 表达语音合成控制；DAPT 表达带时间的配音交换；OTIO/ADM 表达时间线和节目音频。它们解决不同问题，不能合并成一个万能对象。

## Decision drivers

- 正确性：谁说、说什么、何时打断/继续只有一个叙事真源；
- 可维护性：剧本语义不依赖 ComfyUI 节点、TTS 方言、声轨或 NLE 格式；
- 可扩展性：单句、上下文条件化单句、多人整段和真人录音使用同一合同；
- 可追溯性：单句与关系变化具有稳定身份、版本和最小影响；
- 创作体验：创作者在剧本工作台完成对白设计，下游只精确化、生成、评审和采用；
- 生产现实：允许画外延续、反应镜头、重叠音频、不可分整段候选和有损外部交换。

## Options considered

### Option A：只保存独立 DialogueLine，由 ComfyUI/TTS 推断连续关系

字段最少，但相同剧本在不同 Workflow 中会得到不同打断、停顿和重叠；局部重生成无法稳定保留前后关系，也无法解释结果为什么变化。

### Option B：Production Audio 重新建立 Conversation Script

声音团队可自由工作，但会形成第二对白真源。剧本修改、字幕、分镜、口型和剪辑无法判断应信任哪套关系。

### Option C：把精确 SSML、音轨和帧级时间直接保存到 Narrative

表面统一，实际把剧本绑定到 Provider/语速/镜头版本；换 Voice、Shot 时长或 Workflow 会迫使改写 ScriptRelease。

### Option D：Structured Script 保存语义，Production 编译精确执行计划

DialogueLine、Interaction 和 PerformanceBeat 作为同一 StructuredScriptVersion 的类型化结构；Storyboard/Audio 锁定 ScriptRelease 后生成自己的时间与执行计划；Execution 只实现能力并返回候选。

## Decision

采用 Option D：

1. `DialogueLine` 精确定义为一名说话者的一次连续发声单元；被打断后继续或需要稳定定位的句中停顿使用新的 DialogueLine，并以稳定 continuation/PerformanceBeat 连接；
2. 普通接话沿用 ScriptBeat 的 element order，不保存冗余 `follows` 边；`DialogueInteraction` 只表达 `overlap/same_start` 及 `interruption/chorus` 等非默认关系；
3. `ScriptPerformanceBeat` 与 Action/Dialogue 共享 element order，表达 pause、silence、breath、hesitation、nonverbal vocalization 和 reaction；
4. DialogueInteraction、PerformanceBeat 和 presentation intent 是 StructuredScriptVersion 的类型化子结构，不建立独立 Script/Conversation Aggregate 或 current 指针；
5. ScriptRelease 锁定这些成员的明确版本；DialogueFlowProjection 从它们确定性重建，只读且可删除重建；
6. Storyboard 从 ScriptRelease 编译镜头覆盖、Scratch Timing、Pre/Post-lap 和反应 Shot；Production Audio 编译精确 `DialoguePerformancePlanVersion`；二者都不能改写 Script；
7. 剧本保存作者意图和可选时长范围，Production 使用 rational frame rate 与整数 frame/sample 精确化，并声明 `script_scratch/storyboard_locked/post_conform` timing basis；不可同时满足时返回 Finding/Proposal，不静默降级；
8. SSML、Fountain/FDX、DAPT、OTIO/AAF/XML 和 ADM/BW64 是 Adapter/交换产物，不成为项目事实真源；
9. Audio 能力至少区分单句、上下文条件化单句、多人整段、声音转换、对齐和口型；ComfyUI/TTS/真人录音实现同一 Port；
10. 多人整段输出只有在 OutputAllocationManifest 能可靠映射每个说话者、DialogueLine 和时间区间时才允许局部采用，否则作为不可分 ConversationTakeCandidate；
11. Generation success、Candidate、Adoption、Voice/Conversation TakeVersion 和 AudioRelease 使用独立状态/Command；任何生成都不能自动修改剧本或成为正式音频；
12. 旧剧本没有显式关系时保持当前顺序语义；迁移不得从标点或自由文本猜测 interruption/continuation。

详细模型见 `../architecture/continuous-dialogue-and-performance.md`。

## Consequences

### Positive

- 创作者只在剧本阶段设计一套连续对白，下游不会出现平行剧情；
- 可机械检查打断、同时对白、继续链、停顿和镜头/音频覆盖；
- ComfyUI、TTS、真人录音和未来 Provider 可替换，ScriptRelease 保持稳定；
- 单句重生成可以锁定邻接上下文、重叠和声场，并精确计算影响；
- Fountain、DAPT、SSML 和 OTIO 能按各自职责导入导出而不污染内部模型。

### Negative

- Structured Script 需要新增稳定关系和 PerformanceBeat，编辑器与迁移复杂度增加；
- 精确编译需要协调 Script、Storyboard、VoiceProfile、发音和时间基准；
- 多人整段模型可能只能整体采用，局部修改需要 CompositeCandidate 和完整复核；
- 情绪与表演无法靠一个固定枚举覆盖，需维护词汇版本、自由说明和模型能力映射。

### Risks and mitigations

- DialogueFlow 演变为第二剧本 → 它只是 StructuredScriptVersion 子结构/可重建投影，没有独立 current 或写入口；
- 关系图过度建模 → 默认顺序不建边，只保存非默认并发和 continuation；
- Production 偷改时长后改变剧情 → 精确计划锁定允许范围，越界返回 Proposal；
- Provider 不支持重叠 → 返回能力缺口或使用独立轨道合成，不静默改成轮流说；
- 标点被错误推断为打断 → 导入只产生 Finding，用户采用后才形成关系；
- 整段音频无法局部定位 → 无可靠 OutputAllocationManifest 时整体不可分；
- 情绪字段绑定特定模型 → 剧本保存表演意图，Provider 参数由版本化编译器/Adapter 生成；
- 关系变化导致全片重做 → 用稳定 ID、字段/关系选择器和下游 ImpactAssessment 计算最小范围。

## Implementation constraints

- Narrative Runtime Schema、数据库和公共 Contract 只能通过未来独立 Task 和递增 migration 修改；
- PerformanceBeat/Interaction 引用、顺序、continuation、循环和时长关系在发布前做确定性硬校验；
- Production 只能读取明确 ScriptRelease/DialogueFlowSnapshot，不读取 Renderer Draft 或“当前最新”；
- DialoguePerformancePlan、Compiled SSML/Prompt、Operation 和 Take 必须锁定全部输入版本与 Policy；
- Renderer 不直接调用 ComfyUI/TTS、访问声音样本路径或提交通用 JSON/IPC；
- 音频样本、大波形、SSML/DAPT/OTIO 文件进入 Artifact Store，数据库保存类型化关系、哈希和受控 ArtifactRef；
- 真人声音、克隆、转换和云执行必须经过权利/隐私门禁；日志不得包含台词正文或声音样本；
- 下游发现脚本问题只能创建 ScriptChangeProposal；采用 Proposal 仍由 Narrative 创建新 ScriptRelease。

## Validation

- 普通接话无需显式关系即可按 order 稳定编译；
- 打断、同起、部分重叠、三人交叉和 continuation 具有确定关系且无环；
- 动作打断、沉默、呼吸、迟疑、非词声和反应 Beat 可以进入 Coverage/Timing/Audio；
- 同一 ScriptRelease 在不同 Provider 上保持相同对白语义，只允许执行质量不同；
- 单句重新生成不改变邻接文本、关系和正式 Take，采用前完整 QA；
- 不可分多人候选拒绝非法局部采用；
- Shot 时长变化只重编译相关 PerformancePlan/Timeline，不修改 ScriptRelease；
- Fountain/DAPT/OTIO 往返报告有损字段且不覆盖正式版本；
- ComfyUI/TTS 不可用时剧本、分镜占位和真人录音路径仍可工作；
- 从任一正式 VoiceTake/TimelineClip 可追溯 ScriptRelease、DialogueLine、Interaction/Beat、PerformancePlan、Operation、Candidate 和 Adoption。

## Revisit conditions

- 专业编剧/配音用户证明“一次连续发声单元”无法稳定覆盖主流写作与录音流程；
- DAPT 成为成熟且能无损表达 NarrativeOS 全部剧本/版本/采用语义的内部候选；
- 多说话人模型稳定提供可寻址、可独立采用的声源/词/音素输出，允许简化不可分 Candidate；
- 实际项目显示 PerformanceBeat 与 ActionBlock 边界持续产生重复事实，需要重新划分；
- 互动叙事或实时对话要求运行时动态调度，超出线性 ScriptRelease 的能力。
