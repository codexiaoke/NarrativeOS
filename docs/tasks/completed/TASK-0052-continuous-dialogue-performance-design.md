# TASK-0052 连续对白与表演编译架构设计

状态：Done

## 1. Goal

在现有 StructuredScript、ScriptRelease、StoryboardRelease 与 AudioRelease 边界内，建立可结构化表达接话、打断、重叠、继续、停顿和表演连续性的剧本模型，并定义到配音、口型和时间线的确定性编译链，不让 ComfyUI、TTS 或 Production Audio 重新设计剧情。

## 2. Source requirements

- RPD 需求：剧本创作、人物连续对白、配音与音频、分镜和最终剪辑；
- Accepted ADR：ADR-0006、0010、0012、0013、0017；
- 架构文档：`narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`modular-content-production-system.md`、`media-production-and-delivery.md`、`storyboard-shot-continuity-and-workflows.md`、`domain-map.md`、`data-and-truth-model.md`；
- 模块文档：`docs/modules/narrative-foundation.md`、`docs/modules/production-storyboard-release.md`；
- 关联 Task：TASK-0034、0035、0040～0042、未来 TASK-0047；用户要求在行业调研后细化现有剧本连续对白设计。

## 3. Context

当前运行时 `DialogueLine` 已保存说话者、文本、语言、情绪/表达意图、画外音和目标时长；ScriptRelease、ShotPlan、Panel 和 Animatic Scratch Cue 已能以稳定 DialogueLine ID 交接。但是现有模型只把一条 DialogueLine 当作独立元素，不能无歧义表达两句之间的打断、重叠、同时说话、被动作打断后继续、具有叙事意义的停顿/呼吸，以及这些变化的最小影响范围。若让 TTS 或 ComfyUI 从自由文本自行推断，将导致外部工作流成为隐藏的对白真源；若在 Audio 再建一套创意对白，又会与 ScriptRelease 冲突。

### 3.1 上游设计就绪检查

- [x] DialogueLine、DialogueInteraction、PerformanceBeat、VoiceTake、AudioCue 和 TimelineClip 是正交对象；
- [x] Narrative 拥有对白文字与戏剧/表演语义，Storyboard 拥有镜头覆盖和 Scratch Timing，Audio 拥有精确声音执行计划与采用，Execution 只执行；
- [x] 连续对白细化作为 StructuredScriptVersion 的类型化子结构，不新增第二个 Script Aggregate 或独立当前指针；
- [x] Source/Target Canon 与 Narrative Realization 隔离不变，导入格式只产生受验证的 Draft/Proposal；
- [x] 当前运行时 Schema 不在本设计任务中修改；未来迁移只新增表/列并把旧 DialogueLine 映射为默认顺序对白；
- [x] 已评估 Prompt 上下文、Animatic、VoiceTake、字幕、口型、Timeline、局部重生成和 ComfyUI 能力路由影响；
- [x] 需要新增 ADR 固化“剧本拥有语义、Production 确定性编译、Execution 不创作”的边界。

## 4. In scope

- 调研剧本同时对白、停顿/继续标记、语音合成控制、配音交换和时间线标准；
- 明确现有 DialogueLine 是一次不可被其他对白打断的连续发声单元，打断后继续使用新的 DialogueLine 并保留 continuation 关系；
- 定义 DialogueInteraction、ScriptPerformanceBeat、DialogueFlowProjection 及其稳定身份、版本和校验；
- 定义 ScriptRelease 到 DialoguePerformancePlan、Storyboard Scratch Cue、VoiceTake/ConversationTake、LipSync 与 Timeline 的确定性编译；
- 定义单句、上下文条件化单句、整段多人对白三类生成能力、候选/采用和不可分割输出边界；
- 定义变更影响、局部重生成、连续性 QA、导入导出映射、迁移兼容和实施阶段；
- 同步 ADR、索引、领域所有权、模块生产、媒体、分镜、数据真源、Narrative 当前实现说明和 P0 路线。

## 5. Out of scope

- 修改 TypeScript Contract、数据库、Command、IPC、UI、测试或迁移；
- 实现 Production Audio、TTS、ComfyUI、口型模型、混音器、字幕或 Timeline；
- 规定某个 Provider 的 SSML 方言、节点 ID、模型参数或固定情绪枚举；
- 让分镜、Audio、Execution 或导入文件直接修改已发布剧本；
- 构建通用事件图、自由 DSL、字符偏移 Anchor 或万能音频对象。

## 6. Architecture constraints

- ScriptRelease 是对白文字、顺序、并发关系和有叙事意义表演节拍的唯一正式输入；
- DialogueFlow 是 StructuredScriptVersion 内可验证子结构，不拥有独立 current 指针；
- 默认顺序由现有 element order 表达，只为非默认并发/互动和 continuation 保存显式关系；
- 剧本保存意图时间，Production 使用 rational frame rate/整数 frame/sample 编译精确执行时间；
- 任何生成只产生 Candidate，采用和 Release 由事实拥有模块完成；
- SSML、DAPT、Fountain、FDX/Final Draft 和 OTIO 是编译/交换格式，不成为内部真源；
- ComfyUI/TTS 能力不可用时保留同一领域合同并返回可操作能力缺口。

## 7. Acceptance criteria

- [x] 文档明确已有设计、真实缺口和非目标，不把未实现能力描述为已落地；
- [x] 连续对白能够表达普通接话、打断、部分重叠、同起对白、继续、停顿、呼吸、迟疑、无词反应、画内/画外/旁白意图；
- [x] DialogueLine、Interaction、PerformanceBeat、DialoguePerformancePlan、VoiceTake、LipSync 和 Timeline 的身份/所有权不冲突；
- [x] 默认顺序、显式并发关系、继续链、引用范围、循环、时间约束和 ScriptRelease 门禁具有确定性校验；
- [x] 单句与整段生成都保留上下文、输出分配、候选、采用和局部重生成语义；
- [x] Script/Storyboard/Audio/Execution/Post 的编译与反馈路径清晰，ComfyUI 不决定剧情；
- [x] 文档包含权威来源，并区分写作格式、合成控制、交换标准和 NarrativeOS 决策；
- [x] 索引、路线和相邻架构不存在事实所有权或 Release 冲突。

## 8. Allowed changes

- 允许修改：`docs/architecture/`、`docs/adr/`、`docs/tasks/`、`docs/modules/narrative-foundation.md`、`docs/INDEX.md`；
- 允许新增：一个连续对白架构文档、一个 ADR 和本 Task Spec。

## 9. Forbidden changes

- 不允许修改：运行时代码、公共 Contract、migration、已完成 Task、`.codegraph/`、用户未跟踪需求文档；
- 不允许引入：依赖、外部写入、Provider 特定领域字段、自动采用、自动改写剧本或第二对白真源。

## 10. Validation

- 单元测试：不适用，纯设计任务；
- 契约/集成测试：不适用，未修改运行时 Contract；
- 类型与静态检查：不适用；执行文档格式、链接、关键词和 `git diff --check`；
- 构建或冒烟测试：不适用，未修改代码；
- 人工验收：用普通接话、打断后继续、双人同时说、三人重叠、动作打断、画外延续和局部重生成场景走查。

## 11. Data, security and migration

- 数据变更：None；只定义未来增量 Schema 与旧 DialogueLine 默认映射；
- 权限/隐私影响：声音样本、真人声音、云执行和导入原稿仍受锁定 Policy；研究与示例不包含真实私密内容；
- 回退方案：文档提交可整体回退；未来实现必须保留旧 StructuredScriptVersion/ScriptRelease 历史并通过新 migration 扩展。

## 12. Open questions

None。具体 UI 视觉、首批 TTS/ComfyUI Profile、情绪词汇和数据库表拆分留给 TASK-0047 实现，但不得改变本设计的事实边界。

## 13. Completion evidence

- 修改摘要：新增 Accepted 连续对白/表演编译架构与 ADR-0018；细化 DialogueLine、DialogueInteraction、continuation、ScriptPerformanceBeat、DialogueFlow、DialoguePerformancePlan、单句/多人候选、局部重生成、QA、交换和迁移；同步索引、Narrative、Production、Storyboard、数据真源、当前实现说明与 P0 路线；
- 验收映射：架构第 1～6 节覆盖现状、研究、所有权、身份、StructuredScript 和校验；第 7～12 节覆盖两阶段编译、能力路由、Candidate/Adoption、连续性 QA、影响与交换；第 13～17 节覆盖工作台、公开能力、兼容、验收场景和实施阶段；
- 执行的验证及结果：打开并核对 Fountain、Final Draft、BBC、W3C SSML/EmotionML/DAPT、OpenTimelineIO、ITU ADM 与 ScreenSkills 权威来源；`git diff --check` 通过；本任务全部 Markdown 的 Prettier check 通过；本地架构引用存在，关键词/所有权/实现状态走查通过；最终暂存清单只含本任务文档，未纳入 `.codegraph/` 或用户未跟踪需求文档；
- 未执行验证和原因：未运行单元测试、typecheck、build 或 packaged smoke，因为本任务只修改 Markdown 架构和任务文档，没有改变运行时代码、Contract、Schema 或迁移；
- 已知限制：当前运行时仍只有基础 DialogueLine 与单句 Animatic Scratch Cue；DialogueInteraction、PerformanceBeat、DialogueFlow、DialoguePerformancePlan、VoiceTake、口型和音频工作台由未来 TASK-0047 及后续切片实现；行业标准证明分层与交换可行，不证明任一模型已达到自然多人表演质量；
- Commit：`1c2af42 docs(dialogue): define continuous performance model`。
