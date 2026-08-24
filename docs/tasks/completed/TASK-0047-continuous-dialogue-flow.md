# TASK-0047 连续对白语义与 DialogueFlow

状态：Completed

## 1. Goal

在现有 StructuredScriptVersion 和 ScriptRelease 内实现可发布、可恢复的连续对白语义：稳定表达打断、重叠、同起、继续、停顿、呼吸和反应，并通过只读 DialogueFlowSnapshot 为后续 Storyboard 与 Audio 提供唯一、确定的剧本输入，而不建立第二套对白真源。

## 2. Source requirements

- RPD 需求：剧本创作、人物连续对白、配音与音频、分镜和最终剪辑；
- Accepted ADR：ADR-0003、0004、0005、0006、0010、0011、0012、0013、0018；
- 架构文档：`continuous-dialogue-and-performance.md`、`narrative-design-and-memory.md`、`data-and-truth-model.md`、`modular-content-production-system.md`；
- 模块文档：`docs/modules/narrative-foundation.md`、`docs/modules/production-storyboard-release.md`；
- 关联 Task：TASK-0034、TASK-0035、TASK-0052；后续 TASK-0053～TASK-0055 消费本切片。

## 3. Context

当前 Protocol v17 的 StructuredScriptVersion 只有 ActionBlock 与基础 DialogueLine。DialogueLine 保存 speaker/text/language/emotionalIntent/deliveryIntent/isVoiceOver/targetDurationMilliseconds；Action 与 Dialogue 在 Beat 内共享 element order。ScriptRelease schema v1 锁定 scene/beat/action/dialogue 四类成员。当前实现不能表达非默认并发关系、被打断后继续或有叙事意义的 PerformanceBeat，也没有锁定 ScriptRelease 的 DialogueFlow 查询。

本任务只细化 Narrative 写作语义及正式发布。Storyboard 的 Coverage/Scratch Timing 编译属于 TASK-0053，DialoguePerformancePlan/VoiceProfile 属于 TASK-0054，VoiceTake 与执行/采用属于 TASK-0055。

### 3.1 上游设计就绪检查

- [x] DialogueLine、DialogueInteraction、ScriptPerformanceBeat、DialogueFlowSnapshot、Storyboard Scratch Cue 与 VoiceTake 是正交对象；默认顺序不建立冗余 `follows` 关系；
- [x] Narrative 是 DialogueLine/Interaction/PerformanceBeat 的唯一写入者；DialogueFlow 是只读可重建投影；Storyboard/Audio 只能锁定并消费；
- [x] DialogueLine、Interaction 和 PerformanceBeat 使用稳定 ID，并作为不可变 StructuredScriptVersion 的类型化成员继承父版本；ScriptRelease v2 锁定明确成员与 Flow hash/rule version；
- [x] 本任务仍只写 Target Canon 的 screenplay realization；Source/Target、Draft/Release/current 隔离不变；DialogueFlow 不拥有独立 current；
- [x] 使用递增 `0021_project_continuous_dialogue` 扩展表；旧 `isVoiceOver=true` 投影为 `voice_over`，false 投影为 `unspecified`；旧 Interaction/PerformanceBeat 为空，不从标点猜测关系，不修改旧 Release 或哈希；
- [x] 已评估 Prompt/Context、ScriptRelease ChangeSet、Directing/Coverage、Shot/Panel、Animatic、Audio、Subtitle、LipSync 和 Timeline 的最小影响；本任务不写下游事实；
- [x] ADR-0018 已接受所有权、身份、编译和兼容边界，无需新增 ADR。

## 4. In scope

- 精确定义 DialogueLine 为一名说话者的一次连续发声单元；增加可空 `continuationOfDialogueLineId` 与受控 `speechPresentationIntent`；保留 `isVoiceOver` 作为兼容投影并强制与 presentation intent 一致；
- 增加 DialogueInteractionVersion：稳定 ID、anchor/entrant DialogueLine、`overlap/same_start`、`neutral_overlap/interruption/chorus`、有界 overlap intent 与理由；
- 增加 ScriptPerformanceBeatVersion：稳定 ID、父 Beat、共享 element order、`pause/silence/breath/hesitation/nonverbal_vocalization/reaction`、Character/Action refs、audibility、DurationIntent 与作者说明；
- 保存前确定性校验跨三类 element 的连续顺序、同 Scene 引用、默认话语顺序、same-start/interruption 组合、重复关系、continuation 说话者/语言/顺序/无环、Beat/Action/Character 引用和时长范围；
- 扩展 analyzeStructuredScript，返回标点疑似打断但缺少关系、continuation 缺少可解释中断、长 silence/reaction 缺少 Action 等非阻断诊断；
- 提供只读 `narrative.getDialogueFlowSnapshot` Query，只接受明确 ScriptRelease ID 和可选 Scene ID，从锁定 StructuredScriptVersion 重建 ordered elements、DialogueLine、PerformanceBeat、Interaction、continuation chain、content hash 和 rule version；
- ScriptRelease schema v2 锁定 PerformanceBeat/Interaction 明确版本与 DialogueFlow hash/rule version；v1 历史保持原 payload、manifest hash 和读取语义；
- ScriptRelease ChangeSet 对 continuation/presentation/Interaction/PerformanceBeat 生成稳定 member/field selector 和 semantic/audio/timing/structural 最小影响，不默认命中无关 Scene；
- 新增 `0021_project_continuous_dialogue`、Protocol v18、Kernel/Main/Preload 具名边界、最小连续对白编辑与 Flow 预览、契约/领域/SQLite/UI/打包态测试和模块文档。

## 5. Out of scope

- 修改 Directing/Coverage、ShotPlan、Panel、Animatic Cue 或 StoryboardRelease；
- DialoguePerformancePlan、VoiceProfile、PronunciationLexicon、Voice/ConversationTake、AudioRelease、Subtitle、LipSync 或 Timeline；
- ComfyUI/TTS/真人录音执行、SSML、DAPT、Fountain/FDX 导入导出和 Candidate/Adoption；
- 独立 Conversation Script/DialogueFlow Aggregate、独立 current、字符偏移 Anchor、冗余 follows/responds_to 图或通用语义关系；
- 从破折号、省略号、括号或旧文本自动创建 interruption/continuation；软诊断不会自动改写剧本。

## 6. Architecture constraints

- DialogueFlow 必须能从一个明确 ScriptRelease 的 StructuredScriptVersion 完整重建；无写 Command、Repository root 或 current binding；
- 普通接话只由 Scene 内 Beat order + element order决定；Interaction 只保存非默认关系；
- continuation 只能指向同一 Scene 内更早、说话者和语言兼容的 DialogueLine，链不得成环；多人接句不得冒充 continuation；
- Interaction 两端属于同一 Scene，entrant 在默认话语顺序中不得早于 anchor；`interruption` 必须搭配 `overlap`；
- PerformanceBeat 与 Action/Dialogue 共用连续 element order；其 Character/Action 引用必须属于同一 Scene，Action ref 还必须属于同一 Beat；
- v1 StructuredScript/ScriptRelease 的内容哈希和 manifest 永不重算；兼容投影不写回历史行，不把旧 cue/标点解释为正式关系；
- 新 v2 ScriptRelease 只锁定已经通过硬校验的完整成员，并保持旧 current/supersede/revoke 语义；
- 正式写入只经 Kernel Command Bus；DialogueFlow Query 不修改访问时间或缓存；Main/Preload 双向严格校验，Renderer 不拥有领域规则。

## 7. Acceptance criteria

- [x] Given 普通轮流接话，When 保存并发布，Then 不需要 Interaction，DialogueFlow 按 Beat/element order 稳定重建；
- [x] Given B overlap/interruption A 且 C continuation A，When 保存，Then引用、顺序、speaker/language 与无环校验通过；反向、跨 Scene、跨版本、重复或成环关系在事务写入前失败；
- [x] Given same-start/chorus、partial overlap 和 Action 打断，When 保存，Then只保存非默认关系，并能从明确 ScriptRelease 查询相同 Flow；
- [x] Given pause/silence/breath/hesitation/nonverbal/reaction，When 保存，Then与 Action/Dialogue 共享连续 element order，Duration/Character/Action 引用合法，历史版本保持不变；
- [x] Given `isVoiceOver` 兼容值，When 升级旧项目，Then true/false 分别只投影为 voice_over/unspecified；新 on_screen/off_screen 不伪造旧历史且不产生矛盾字段；
- [x] Given v2 ScriptRelease，When 发布，Then manifest 锁定 PerformanceBeat/Interaction refs、DialogueFlow hash/rule version，并产生粒度 ChangeSet/Audit/Outbox；v1 Release 重启后保持原 manifest；
- [x] Given标点疑似打断、过长 continuation 或无动作反应，When analyze，Then返回稳定非阻断诊断和 evidence owner；诊断不创建关系或改写文本；
- [x] Given Renderer，When编辑多行对白、插入 PerformanceBeat、设置打断/重叠/同起/继续并保存/发布，Then只通过具名能力完成并可查看 Flow/错误/历史；
- [x] Given `0020 -> 0021` 升级，When 应用迁移，Then创建项目外备份、保留全部 Script/Release/Storyboard 历史、foreign key 与内容哈希，失败无半迁移；
- [x] Given packaged Electron smoke，When创建连续对白 Script v2、发布 ScriptRelease v2、查询 DialogueFlow、重启再查询，Then exact order/interaction/continuation/beat/manifest 可恢复且测试不直接写数据库。

## 8. Allowed changes

- 允许修改：`packages/contracts/`、`apps/kernel/` Narrative 与 Workspace migration/backup、`apps/desktop/` 具名桥接和剧本/发布工作台、`docs/`；
- 允许新增：连续对白契约/领域测试、`0021` migration、DialogueFlow Query、真实 SQLite/迁移/UI/packaged smoke 测试和模块文档。

## 9. Forbidden changes

- 不允许修改：任何已提交 migration、TASK-0001～TASK-0042/TASK-0052 历史文件、Production Storyboard/Audio 数据所有权、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、第二 Script Aggregate、自由 JSON 关系入口、通用 IPC/CRUD、自动推断/采用、Provider 字段、绝对路径或原始剧本文本日志。

## 10. Validation

- 单元测试：严格 Schema、默认顺序、Interaction 组合、continuation 顺序/同人同语言/无环、三类 element order、Duration、Flow hash、v1/v2 Release ChangeSet；
- 契约/集成测试：真实 SQLite 首版/修订/历史/幂等/原子失败、旧值映射、发布/撤销/重启、DialogueFlow 明确 Release/Scene 查询、Audit/Outbox/foreign key、`0020 -> 0021` 备份；
- 类型与静态检查：受影响文件 Prettier、全仓 lint/typecheck、`git diff --check`；
- 构建或冒烟测试：全仓测试、Electron package、packaged smoke；
- 人工验收：检查 DialogueFlow 无独立写入口/current、旧 hash 未变化、默认接话无冗余边、UI 不暴露图编辑或下游执行参数。

## 11. Data, security and migration

- 数据变更：追加 Project `0021_project_continuous_dialogue`；以扩展表映射旧 DialogueLine presentation，规范化保存 PerformanceBeat、Interaction 和 v2 ScriptRelease Flow members/snapshot metadata；迁移前生成项目外一致性备份；
- 权限/隐私影响：继续保存用户输入的剧本与表演说明；Audit/Outbox/日志只记录 ID、版本、计数、hash 和规则版本，不记录台词、说明或声音数据；
- 回退方案：代码按单一目的 Commit 回退；Schema 回退从 `before-0021_project_continuous_dialogue` 项目外备份恢复副本；旧应用不得写入含 0021 的项目。

## 12. Open questions

None。DialogueFlow v1 只实现线性 ScriptRelease 的确定性投影；Storyboard 精确帧编译、Audio sample 计划和多人生成采用均由后续独立 Task 处理。

## 13. Completion evidence

- 修改摘要：Protocol v18 新增连续对白契约、硬校验/软诊断、只读 DialogueFlow；追加 0021 规范化持久化与旧值回填；ScriptRelease v2 锁定 Flow；Kernel/Main/Preload/UI 与 packaged smoke 贯通。
- 验收映射：领域单元测试覆盖默认顺序、interaction/continuation/共享 order 与诊断；真实 SQLite 集成覆盖保存/历史/发布/Flow/回填/备份/重启；桌面桥接和 packaged smoke 覆盖具名边界与重启恢复。
- 执行的验证及结果：Git 跟踪文件 Prettier 通过；`pnpm lint` 通过；全工作区 typecheck 通过；Vitest 54 files / 214 tests 通过；`pnpm package` 通过；`pnpm smoke` 通过。
- 未执行验证和原因：根命令 `pnpm check` 的 Prettier 阶段会扫描用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 并因其既有格式失败；已改用全部 Git 跟踪的受支持文件执行等价格式检查，其余 check 子项全部通过。
- 已知限制：本任务不编译 Storyboard Coverage/Scratch Timing，不实现 DialoguePerformancePlan、VoiceProfile、VoiceTake、TTS/ComfyUI 或采用流程；这些保持 TASK-0053～0055 范围。
- Commit：`c315eaa`、`2b35078`、`11b36f9`、`fb9a117`、`de06a5b`、`bc3274d`。
- 归档：TASK-0047 完成后停止；后续 TASK-0053 未自动启动。
