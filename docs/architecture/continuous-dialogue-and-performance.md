# 连续对白、表演节拍与声音编译架构

状态：Accepted

本文细化现有 `StructuredScriptVersion` 中的连续对白表达，并定义它如何确定性地交接给导演、分镜、配音、口型和剪辑。本文遵守 ADR-0010、ADR-0012、ADR-0013、ADR-0017 与 ADR-0018；它不建立第二套剧本，也不把 ComfyUI、TTS、SSML 或时间线交换文件变成剧情真源。

## 1. 当前基线与真实缺口

当前运行时已经实现：

- 稳定 `ScriptScene`、`ScriptBeat`、`ScriptActionBlock` 和 `DialogueLine`；
- DialogueLine 的说话者、文本、语言、情绪意图、表达意图、画外音和目标时长；
- ActionBlock 与 DialogueLine 在 Beat 内共享连续 `order`；
- ScriptRelease 对 Scene/Beat/Action/DialogueLine 明确版本的锁定；
- ShotPlan、Panel 和 Animatic Scratch Cue 对 DialogueLine 稳定 ID 的引用；
- 单句对白变化对 audio/timing/semantic 下游的 ChangeSet 分类。

现有模型尚不能无歧义表达：

- 一句是否在另一句结束前进入，是打断、普通重叠还是同起合说；
- 被动作或他人对白打断后，后一句是否继续前一句；
- 具有叙事意义的停顿、沉默、呼吸、迟疑、非词发声和无词反应；
- 画内、画外、旁白等呈现意图的可扩展区别；
- 单句局部重生成时必须保留的前后接话、表演状态和声场上下文；
- ScriptRelease 如何确定性编译成精确音频、口型和 Timeline 计划。

因此，缺口是现有 Structured Script 的语义粒度和下游编译合同，不是缺少一套独立“连续对白创作系统”。

## 2. 研究依据与采用边界

| 来源 | 可验证能力 | NarrativeOS 采用方式 |
|---|---|---|
| [Fountain Syntax](https://fountain.io/syntax/) | Character Extension 表达 O.S./radio 等呈现提示，Parenthetical 表达表演提示，`^` 表达 simultaneous/dual dialogue；Fountain 自身明确不包含锁页、修订色等生产能力 | 导入导出映射到类型化字段；Fountain 文本不是项目真源，也不直接承担版本、影响和采用 |
| [Final Draft Dual Dialogue](https://kb.finaldraft.com/hc/en-us/articles/44416569659796-How-do-I-use-Dual-Dialogue-side-by-side-dialogue-in-Final-Draft-Writer) | 两个 Character/Dialogue 元素可以形成同时对白 | 证明并发对白属于剧本表达；内部使用稳定关系，不依赖页面左右排版 |
| [BBC TV Screenplay Format](https://downloads.bbc.co.uk/writersroom/scripts/screenplaytv.pdf) | `(pause)`、`(beat)`、动作打断后新的 Character Cue 和可选 `(CONT'D)` | PerformanceBeat 与 continuation 是正式剧本语义；分页和排版记号仅用于导出 |
| [W3C SSML 1.1](https://www.w3.org/TR/speech-synthesis/) | `break`、`prosody`、`phoneme`、`voice`、`mark` 控制单次语音合成 | 由 Audio Compiler/Adapter 生成 Provider 方言；不得把 SSML 当剧本或跨 Provider 正式合同 |
| [W3C EmotionML 1.0](https://www.w3.org/TR/emotionml/) | 情绪可用类别、维度、评价、行动倾向和时间轨迹表达；规范同时指出不存在适合所有场景的固定情绪词表 | 情绪意图允许锁定项目词汇与可选强度/轨迹，不硬编码一个“万能情绪枚举” |
| [W3C DAPT](https://www.w3.org/TR/dapt/) | 面向配音/音频描述交换的 Character、Script Event、时间、录音/合成音频和 Mixing Instruction；明确允许不同角色 Script Event 时间重叠 | 作为未来配音表导入导出 Adapter；当前仍是 Candidate Standard/交换格式，不替代 ScriptRelease 或 AudioRelease |
| [OpenTimelineIO Data Model](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/docs/tutorials/otio-serialized-schema.md) | RationalTime、TimeRange、Track、Gap、Marker、Transition 与 inclusive/exclusive 时间语义 | 精确时间使用 rational rate 和整数 frame/sample；OTIO 只用于交换和 Conform Proposal |
| [ITU-R BS.2076-3 Audio Definition Model](https://www.itu.int/rec/R-REC-BS.2076/) | 音频内容、对象、轨道、时间、位置、增益和响度等节目音频元数据 | 影响 AudioRelease/混音/交付映射，不进入 Narrative 剧本语义 |
| [ScreenSkills Script Supervisor](https://www.screenskills.com/media/7610/final-jd-script-supervisor-110523.pdf) | 场记记录对白/动作变化并在补拍和连续拍摄中维护连续性 | 对白和动作变化必须版本化、形成影响报告，生成结果不得静默修改剧本 |

上述标准支持“写作语义、语音执行、时间线和最终音频元数据分层”的方向，不证明任一生成模型能自动产出自然表演。实际效果仍需中文金样本与人工听评验证。

## 3. 唯一真源与模块所有权

```text
Narrative StructuredScriptVersion
  DialogueLine + DialogueInteraction + ScriptPerformanceBeat
                    │
                    ├──► Storyboard：镜头覆盖、Scratch Timing、Pre/Post-lap
                    └──► Audio：DialoguePerformancePlan、VoiceTake、精确音频时间
                                      │
                                      └──► Execution：TTS / ComfyUI / 真人录音接纳
                                                        │
                                                        └──► Post：Clip、LipSync、字幕、混音
```

| 事实 | 唯一拥有者 | 禁止行为 |
|---|---|---|
| 台词文字、说话者、顺序、打断/同时/继续关系、具有叙事意义的表演节拍 | Narrative | Storyboard/Audio/Execution 不得重新写对白或猜测正式关系 |
| 镜头如何覆盖说话者、听者反应、画外延续、Pre/Post-lap 与 Scratch Timing | Production Storyboard | 不得改变对白内容或 continuation |
| VoiceProfile、发音词典、精确录音区间、音轨、Take Candidate/Adoption、声场与混音前规格 | Production Audio | 不得把一次合成结果反写为 ScriptRelease |
| 模型、Workflow、SSML 方言、技术参数、Job、Attempt 和已验证输出 | Execution | 不得决定谁说、何时打断、哪个候选正式生效 |
| 采用素材后的 Clip、口型绑定、字幕 Cue、混音和最终时间线 | Production Post | 不得以剪辑改动静默覆盖上游 Release |

发现剧本无法实现时，下游创建 `ScriptChangeProposal`；只有 Narrative Command 创建新 StructuredScriptVersion/ScriptRelease。

## 4. 身份与版本模型

### 4.1 DialogueLine 的精确定义

`DialogueLine` 是“一名说话者的一次连续发声单元”。另一人物开始打断、场面动作明确中断，或作者决定把同一说话者的发声拆成两个可独立编排的单元时，后半段使用新的 DialogueLine stable ID。

需要稳定控制的句中停顿也采用相同规则：把停顿前后拆成两个 DialogueLine，在中间放置 ScriptPerformanceBeat，并让后一句 `continuationOf` 前一句。只用于自然断句、无需跨模块定位的标点仍保留在一条 DialogueLine 中，避免过度碎片化。

这样可以避免依赖字符偏移拆分台词，并使每个 VoiceTake、字幕、口型和影响范围都有稳定 Anchor。

```text
DialogueLine A：我只是想说——
DialogueLine B：你已经说得够多了。
DialogueLine C：——这不是我的决定。

B overlaps/interruption A
C continuationOf A
```

DialogueLine 的文字仍只有一个正式来源。Production 可以按音素/词生成临时时间对齐，但不得把不稳定字符区间登记为新的对白身份。

### 4.2 DialogueInteraction

`DialogueInteraction` 是 StructuredScriptVersion 内的不可变关系对象，只记录默认顺序无法表达的互动：

- `interactionId`：跨剧本修订可保留的稳定 ID；
- `entrantDialogueLineId`：进入说话的 DialogueLine；
- `anchorDialogueLineId`：被参照的 DialogueLine；
- `timingRelation`：`overlap` 或 `same_start`；
- `interactionIntent`：`neutral_overlap`、`interruption`、`chorus`；
- `overlapIntent`：可选的定性 `brief/partial/substantial` 或作者明确的毫秒目标/范围；
- `reason`：有界创作说明。

普通前后接话不创建 `follows` 边，由 Scene 内的 Beat order 和 Beat 内 element order 确定。`responds_to`、反驳、说服等剧情关系优先由 Beat/Action/Proposition/作者意图表达，不把 DialogueInteraction 扩成通用语义图。

### 4.3 continuation

DialogueLine 可选引用 `continuationOfDialogueLineId`：

- 只能指向同一 ScriptSceneVersion 中话语顺序更早的 DialogueLine；
- 默认要求说话者和语言一致；确需多人接句使用 `chorus` 或独立台词，不滥用 continuation；
- continuation 链不得成环；
- continuation 表示作者语义上的“继续未完发声”，不要求两个 VoiceTake 使用同一个文件；
- `(CONT'D)` 是导出排版投影，不是独立领域事实。

### 4.4 ScriptPerformanceBeat

`ScriptPerformanceBeat` 与 ActionBlock、DialogueLine 共享 Beat 内连续 element order，用于保存对节奏或表演有意义、但不能只靠标点可靠推断的事件：

| kind | 含义 | 典型下游 |
|---|---|---|
| `pause` | 说话中的有意停顿 | TTS break、Timing、字幕断句 |
| `silence` | 对话之间保留的戏剧性沉默 | Animatic Gap、Room Tone、反应镜头 |
| `breath` | 可听或不可听的呼吸意图 | Voice performance、音频把手 |
| `hesitation` | 犹豫、寻找措辞 | 表演、语速变化；不自动添加文字 |
| `nonverbal_vocalization` | 笑、叹、哭声、吞咽等非词发声 | Voice/SFX 候选及字幕策略 |
| `reaction` | 无词反应节拍 | Coverage、Panel/Shot；可引用 ActionBlock 防止复制动作文本 |

至少包含：稳定 ID、父 ScriptBeat、order、kind、相关 Character refs、可选 ActionBlock ref、可听性意图、作者说明和 `DurationIntent`。

`DurationIntent` 是：

- `unspecified`；
- 定性 `short/medium/long`；
- 或作者明确的 `preferred/min/max milliseconds`。

只有节拍长度本身具有叙事意义时才在剧本写精确目标。Production 编译出的精确帧/sample 是派生执行事实，不反写 DurationIntent。

### 4.5 声音呈现意图

现有 `isVoiceOver` 未来演进为受控 `speechPresentationIntent`：

- `on_screen`：预期说话者可在画内；
- `off_screen`：同一场景声源在画外；
- `voice_over`：非当前画面同步发声的旁白/内心/跨时空声音；
- `unspecified`：剧本不锁定，由导演方案决定。

电话、广播、头盔、梦中听觉等具体声源处理属于 Script 声音意图 + Story/Action Anchor，最终滤波、空间位置和混音由 Audio/Storyboard 锁定。旧 `isVoiceOver=true` 可无损映射为 `voice_over`，`false` 映射为 `unspecified`，不得伪造 `on_screen`。

### 4.6 表演意图与情绪连续性

现有 `emotionalIntent` 与 `deliveryIntent` 继续作为作者意图，不直接保存 TTS 的 pitch/rate/temperature：

- 可引用项目锁定的情绪/表演 Vocabulary Term；
- 可选强度、变化方向 `hold/rise/fall/turn/break`；
- 保留潜台词、策略和禁止表演方向的有界说明；
- 没有统一词汇时允许自由文本，但 Context Compiler 必须保留原文和来源；
- 同一角色的前一正式 DialogueLine/PerformanceBeat 是上下文依赖，不复制成当前行的“状态快照”。

Audio 可以生成 `VoicePerformanceStateSnapshot` 作为可重建执行投影，记录音高、能量、语速、距离、声场等观测；该投影不能反写 Narrative 情绪事实。

## 5. StructuredScript 内部结构

连续对白不创建独立根 Aggregate 或独立 current 指针。未来 StructuredScriptVersion 的类型化快照增加：

```text
StructuredScriptVersion
├── ScriptSceneVersion[]
├── ScriptBeatVersion[]
├── ScriptActionBlockVersion[]
├── DialogueLineVersion[]
│   ├── continuationOfDialogueLineId?
│   └── speechPresentationIntent
├── ScriptPerformanceBeatVersion[]
└── DialogueInteractionVersion[]
```

`DialogueFlowProjection` 是从 element order、continuation 和 Interaction 确定性构建的有向投影，用于查询、校验、Prompt Context 和影响分析。它可以缓存，但删除后必须能从 StructuredScriptVersion 重建；不得提供单独写入口。

ScriptRelease 的类型化 Payload 必须锁定所含 PerformanceBeat/Interaction 的明确版本引用。不存在“发布后再选择最新 DialogueFlow”。

## 6. 硬不变量与软诊断

### 6.1 保存前硬校验

- Scene/Beat/element order 连续且同一 order 只能属于 Action、Dialogue 或 PerformanceBeat 之一；
- Interaction 与 continuation 的所有引用属于同一 StructuredScriptVersion；
- Interaction 两端属于同一 ScriptSceneVersion，entrant 在默认话语顺序中不早于 anchor；
- `same_start` 至少涉及两个不同 DialogueLine；`interruption` 必须配合 `overlap`；
- 同一 entrant/anchor/timingRelation 不得重复；
- continuation 指向更早 DialogueLine、说话者/语言兼容且无环；
- PerformanceBeat 的 Character/ActionBlock 引用属于同一 Scene，ActionBlock 不能跨 Beat 冒充局部反应；
- min/preferred/max 时长关系合法，所有时间非负且有上限；
- ScriptRelease 不能包含 dangling、未知版本或未通过硬校验的关系。

### 6.2 非阻断诊断

- 标点或文本显示被打断，但没有 interruption/continuation；
- 双人/多人台词意图可能同时发生，但没有 Interaction；
- 精确目标时长与文字长度、语言或 Delivery Intent 明显冲突；
- 大段多人重叠可能导致对白不可懂；
- 同一角色相邻台词的情绪/策略无解释跳变；
- 长沉默没有反应 Action/Coverage，或 reaction 没有可拍动作；
- `voice_over/off_screen` 与 Scene/Shot 设计可能冲突；
- continuation 跨越过多无关元素，可能应改写为新发言。

软诊断保存规则版本和证据，允许用户带理由发布；权利、引用完整性和结构矛盾仍是硬错误。

## 7. 两阶段确定性编译

### 7.1 剧本语义投影

Narrative 从锁定 ScriptRelease 生成只读 `DialogueFlowSnapshot`：

- Scene/Beat/DialogueLine/PerformanceBeat/Interaction 明确版本；
- 默认顺序、并发边和 continuation 链；
- CharacterVoiceIntent、情绪/表达/呈现/时长意图；
- Proposition/Event/Disclosure 和剧情契约 Anchor；
- 内容哈希、规则报告和来源 Release。

它只整理已有事实，不新增剧情决策。Storyboard 与 Audio 必须锁定这个 Snapshot/ScriptRelease，不能各自从自由文本推断不同关系。

### 7.2 Storyboard 编译

Storyboard 结合 DialogueFlowSnapshot、Directing/Staging/Coverage 和目标帧率生成：

- 哪些 Shot 覆盖说话者、听者反应或无词 PerformanceBeat；
- 一句台词跨哪些 Shot，哪些切点保持声音连续；
- Pre-lap/Post-lap、画外延续、静默和 Scratch Cue；
- 每个 DialogueLine/PerformanceBeat 的目标 record frame 区间和可调整范围；
- 未覆盖对白、冲突时长和不可拍反应诊断。

Scratch Timing 可以在正式 VoiceTake 前存在；它是 StoryboardRelease 的规划事实，不是 Audio Take。

### 7.3 Audio 编译

Production Audio 从明确 ScriptRelease、可选 StoryboardRelease、VoiceProfile、PronunciationLexicon 和 DeliveryBrief 编译不可变 `DialoguePerformancePlanVersion`：

- 所有 DialogueLine/PerformanceBeat/Interaction 明确版本引用；
- `timingBasis`：`script_scratch`、`storyboard_locked` 或后续 `post_conform`，以及对应上游 Release；
- 每个发声单元的目标、最小/最大 record frame 与音频 sample 区间；
- overlap/same-start 的精确执行值和采用的舍入策略；
- speaker/VoiceProfile、前后上下文窗口、发音、语言和表演意图；
- 轨道分配、pre/post-roll、room tone、声源距离/位置和混音优先级；
- 生成范围、允许调整、禁止变化、候选槽和 Policy；
- 编译器/规则版本、全部上游 Release 和诊断。

`script_scratch` 计划可生成预演候选，但不能冒充已锁定画面的最终声音计划；首次正式 AudioRelease 默认要求 `storyboard_locked`。剪辑重定时后由 Audio/Post 通过影响评估创建新 `post_conform` 计划或 Conform Proposal，不原地修改旧 AudioRelease。

若精确化无法同时满足剧本意图、镜头时长和交付目标，编译返回 `blocked/review_required` 与 Proposal；不得偷偷缩短台词、删除停顿或取消重叠。

## 8. 生成能力与 ComfyUI 边界

Audio 生成请求使用业务能力而不是节点 ID：

| Capability | 输入/输出语义 | 采用边界 |
|---|---|---|
| `single_dialogue_render` | 一条 DialogueLine + VoiceProfile + Performance Context → 单条音频候选 | 可独立采用；仍需与邻接上下文 QA |
| `context_conditioned_dialogue_render` | 目标 DialogueLine + 前后只读上下文 → 单条音频候选 | 只采用目标行，模型不得输出/改写邻接台词 |
| `multi_speaker_exchange_render` | 一组 DialogueLine/Interaction/Beat + 多 VoiceProfile → ConversationTakeCandidate | 只有输出分配与对齐可靠时才允许逐行采用，否则整体不可分 |
| `voice_conversion` | 授权录音/表演 + VoiceProfile → 转换候选 | 保留源录音、授权和转换 Provenance |
| `dialogue_alignment` | 正式音频 + DialogueLine → 词/音素时间对齐 | 只形成派生 Alignment，不改变文本 |
| `lip_sync` | Shot Asset + 正式 VoiceTake/Alignment → 口型候选 | 口型成功不自动采用音频或镜头 |

ComfyUI、本地 TTS、云 Provider 和真人录音接纳都实现相同的 Execution Port。Workflow/Profile 只接收编译后的逻辑槽；只有 Adapter 解析 SSML 方言、模型字段、节点 ID 和文件格式。

Execution success 仅产生已技术校验的 OperationOutput。它不能：

- 新增/删改 DialogueLine；
- 重新排序、猜测打断或取消停顿；
- 自动选择正式 Take；
- 以合成音频时长反写 ScriptRelease；
- 因某个 Workflow 不支持重叠而静默顺序化对白。

无兼容能力时返回缺失能力、受影响范围和可选人工路径，不改变剧本语义。

## 9. Candidate、采用与局部重生成

### 9.1 候选层次

- `VoiceTakeCandidate`：单 DialogueLine 或非词 PerformanceBeat 的候选；
- `ConversationTakeCandidate`：一个不可安全拆分的多人连续表演候选；
- `DialogueCompositeCandidate`：从多个候选组成的完整交换，保存每段来源、剪接、交叉淡化和 Room Tone 处理；
- `VoiceTakeVersion/ConversationTakeVersion`：Production Audio 显式采用后的正式版本。

整段模型只有在输出 `OutputAllocationManifest`，能把每个声源、DialogueLine、时间区间和 VoiceProfile 可靠映射到独立输出时，才声明 `separable=true`。混合波形或无法寻址的结果必须整体评审、整体采用或整体拒绝。

### 9.2 局部重生成

重生成 Intent 必须声明：

- 目标 DialogueLine/PerformanceBeat/Exchange 范围；
- 锁定的 Script/Storyboard/PerformancePlan/VoiceProfile 版本；
- 保留的邻接正式 Take、房间底噪、重叠和前后把手；
- 允许改变的语速、力度、停顿、发音或模型；
- 禁止改变的文字、说话者、关系、总时间窗口和权利范围。

改变 Prompt、上下文、模型、表演方向或采样参数创建新 GenerationRun；技术失败重试保持同一 Run。旧候选与采用版本不被覆盖。

若目标行参与不可分 ConversationTake，局部替换先形成 DialogueCompositeCandidate 并对完整交换重新检查；不能直接把新波形覆盖进正式版本。

## 10. 连续性与质量检查

### 10.1 剧本级

- 顺序、Interaction 和 continuation 图有效；
- 角色知识/披露、Scene/Beat Contract 和说话者在场规则有效；
- 打断、停顿和反应具有可理解的作者意图；
- 目标时长与场景节奏存在可行区间。

### 10.2 声音级

- 角色身份/音色漂移；
- 发音、语言、漏字、多字和断句；
- 相邻行的情绪、能量、语速、音高和呼吸不连续；
- 不自然的 gap、overlap、截断和 continuation 接缝；
- 音量、底噪、混响、距离和声源位置跳变；
- 多人重叠时可懂度与主次关系；
- 响度、真峰值、削波、静音和技术规格。

### 10.3 画面与后期级

- 说话者/听者 Coverage、反应 Beat 和视线；
- 画内/画外/旁白与镜头事实一致；
- VoiceTake/Alignment 与口型、动作、Cut、Pre/Post-lap 同步；
- 字幕区间、说话人标识和重叠显示策略；
- Room Tone 和环境声跨切点连续。

自动模型只产生带模型/规则版本、置信和证据的 Finding。单句声学相似度不能掩盖错字、错角色或剧情关系错误。

## 11. ChangeSet 与最小影响

| 上游变化 | 默认命中范围 |
|---|---|
| DialogueLine 文本/说话者/语言 | 该行 Take、发音、字幕、Alignment、LipSync、覆盖该行的 Shot/Clip；若参与不可分 Exchange 则要求整段复核 |
| emotional/delivery intent | 该行及声明继承其上下文的相邻 Take；不自动重做无关剧情 |
| continuation | continuation 链、接缝 QA、相关字幕/口型/Shot Coverage |
| DialogueInteraction overlap/same-start | 两端及同一并发组的 Timing、Animatic、Take/Composite、字幕、LipSync、Timeline |
| PerformanceBeat kind/duration | 相邻 Dialogue、Reaction Coverage、Scratch Cue、Room Tone、Timeline；可听 Beat 还命中 Audio |
| speechPresentationIntent | Coverage、声源位置/处理、LipSync 需要性、字幕；不修改文字 |
| Storyboard Shot 时长/切点 | DialoguePerformancePlan、Pre/Post-lap、LipSync、Clip 和 Cue；不修改 ScriptRelease |
| VoiceProfile/Pronunciation | 实际使用该版本的 Take；不修改 DialogueFlow |

ImpactAssessment 由被命中的下游模块拥有并保存规则版本。只因 ScriptRelease ID 变化不得全量 stale；必须根据稳定 ID、字段和关系选择器计算。

## 12. 导入、导出与互操作

### 12.1 剧本格式

- Fountain Character/Dialogue → DialogueLine；Parenthetical → delivery intent 或 PerformanceBeat；Dual Dialogue → `same_start` Interaction；O.S./V.O. → presentation intent；
- BBC/传统格式 `(pause)/(beat)` → PerformanceBeat；动作中断后的新 Character Cue + `(CONT'D)` → 新 DialogueLine + continuation；
- 无法可靠识别的破折号、标点或排版只形成 Import Finding，不猜测正式 interruption；
- FDX、Fountain、PDF/OCR 和其他导入先形成类型化 Draft/Proposal，经预览和人工采用后才创建 StructuredScriptVersion。

导出可以重新生成 `(CONT'D)`、双栏对白和 parenthetical 排版。排版信息不得反向成为关系身份。

### 12.2 配音与时间线格式

- DAPT Adapter 可交换 Character、Script Event、文本、时间、Audio 和 Mixing Instruction，并保存 unsupported/lost-field 报告；
- SSML 是每次执行的 Compiled Artifact，锁定生成器版本和 Provider 支持矩阵；
- OTIO/AAF/XML 使用 Stable ID、Version、source/record range、轨道和 Marker；导入形成 Post/Storyboard/Audio Conform Proposal；
- ITU ADM/BW64 映射属于 Audio/Deliverable 导出，不拥有 Narrative 关系。

任何外部文件导入都不能直接覆盖 released Script、Audio 或 Timeline。

## 13. 工作台交互

剧本工作台沿用 Scene → Beat → 连续 element 流：

- DialogueLine 卡显示说话者、文本、情绪/表达、呈现意图和目标时长；
- 在两行之间插入 PerformanceBeat；
- 通过显式动作“设为打断/重叠/同时说/继续上一句”创建关系，不要求用户编辑图；
- 时间条以轻量可视方式显示重叠和停顿，但剧本阶段不伪装成最终 NLE；
- 关系面板显示来源、版本、硬错误和下游影响；
- 修改已发布剧本先创建新 Draft，发布前显示 Voice/Subtitle/LipSync/Shot/Timeline Impact Preview。

Audio 工作台显示编译后的精确时间和波形，但“修改台词/打断关系”按钮必须路由 Narrative；“调整本次语速/音量/Take”才路由 Audio。

## 14. 未来公共能力

Narrative：

- `saveStructuredScriptVersion` 扩展类型化 PerformanceBeat/Interaction；
- `analyzeStructuredScript` 增加 flow/continuation/timing feasibility 诊断；
- `getDialogueFlowSnapshot(scriptReleaseId, sceneId?)` 只读查询；
- 导入器只提交 `StructuredScriptImportProposal`。

Storyboard：

- 编译/更新 Dialogue Coverage 与 Scratch Timing；
- 对无法覆盖或时长冲突创建 Finding/ScriptChangeProposal；
- 发布时锁定使用的 DialogueFlow refs。

Audio：

- 编译 `DialoguePerformancePlanVersion`；
- 创建 GenerationIntent、登记 Candidate、执行 QA/Adoption；
- 评估 Script/Storyboard/VoiceProfile 变化并发布 AudioRelease。

这些能力必须是具名 Command/Query，不提供通用 CRUD、自由 JSON、跨模块 SQL 或 Provider 节点入口。

## 15. 持久化与兼容策略

本设计不修改当前数据库。未来实现必须：

- 新增递增 migration，不修改已提交 migration；
- 为 PerformanceBeat、Interaction 和 continuation 使用规范化、类型化表/列及复合外键；
- 旧 StructuredScriptVersion 的 Action/Dialogue order 保持不变，Interaction/PerformanceBeat 集合为空；
- `isVoiceOver=true → voice_over`，`false → unspecified`；
- 没有显式 Interaction 的旧 DialogueLine 按现有 order 顺序播放；
- 不从省略号、破折号、括号或自由文本自动伪造 interruption/continuation；可生成非阻断迁移建议；
- 旧 ScriptRelease 保持可读和可复现，不在打开项目时原地补关系；
- 新 ScriptRelease 才能锁定新类型成员，并生成粒度 ChangeSet/ImpactAssessment；
- 迁移前创建项目外一致性备份，日志/Audit/Outbox 不保存原始台词或声音样本。

## 16. 验收场景

实现任务至少覆盖：

1. 普通轮流接话，无显式 Interaction，按 element order 编译；
2. B 在 A 结束前打断，C 继续 A 的未完台词；
3. 两人同起说同一句和两人同起说不同内容；
4. 三人交叉说话，输出可分与不可分 ConversationTake 两种路径；
5. ActionBlock 打断发言，随后同一角色 continuation；
6. 两秒戏剧性沉默连接听者反应 Shot，并保留 Room Tone；
7. 画外对白跨 Shot Cut，字幕和音频不断但不要求错误口型；
8. 单句重新生成保留邻接 Take、重叠时间和声场；
9. 修改 interruption 为普通接话，只命中相关 Timing/Audio/Shot/Subtitle/LipSync；
10. ComfyUI/TTS 不可用时仍可完成剧本、DialogueFlow、手工 Scratch Cue 和真人录音接纳；
11. Fountain/BBC/DAPT/OTIO 往返产生明确有损报告，不覆盖正式版本；
12. 崩溃、重试和并发采用不混淆 Operation success、Candidate、Adoption 与 Release。

## 17. 分阶段实施

### P0：现有剧本细化与单句闭环

- DialogueLine continuation/presentation intent、PerformanceBeat、Interaction；
- Structured Script 保存/分析/发布和 ChangeSet；
- DialogueFlowSnapshot 与 Storyboard Scratch Cue 编译；
- VoiceProfile、单句/上下文条件化 VoiceTake、人工导入、QA/Adoption；
- 最小字幕、LipSync Anchor 和 Timeline 交接。

### P1：连续表演与多人生成

- DialoguePerformancePlan、VoicePerformance continuity QA；
- Multi-speaker ConversationTake、OutputAllocationManifest、CompositeCandidate；
- Room Tone、复杂重叠、对白剪辑和局部重生成；
- DAPT/Fountain/FDX 导入导出与专业配音表。

### P2：专业后期与交换

- ADR/BW64/ADM、多语言配音、复杂混音和外部 NLE/DAW Conform；
- 高级音素/面部动画、协作录音、审片和跨项目 Voice Library；
- 以真实作品和人工听评治理表演规则，不进行无门禁在线自修改。

P0 不提前创建 P1/P2 空表或万能音频对象；具体运行时 Schema、UI 和 Provider Profile 由未来 Task Spec 在本合同下实施。
