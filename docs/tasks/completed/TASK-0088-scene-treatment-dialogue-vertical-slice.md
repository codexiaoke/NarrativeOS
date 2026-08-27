# TASK-0088 场景化剧情稿与多人物对白纵向切片

状态：Completed

## 1. Goal

让普通用户在场景规划工作台生成、阅读、修订并采用基于本地知识图谱的场景化剧情稿，其中包含真实场景、多人物目标、动作和可读对白；锁定关键台词能够约束后续剧本生成。

## 2. Source requirements

- RPD 章节或需求 ID：项目 → 故事 → 剧情 → 剧本 → 导演分镜；AI-first 普通用户创作体验。
- Accepted ADR：ADR-0006、ADR-0008、ADR-0010、ADR-0013、ADR-0018、ADR-0019、ADR-0021。
- 模块文档：`docs/modules/narrative-foundation.md`、`docs/architecture/narrative-design-and-memory.md`、`docs/architecture/narrative-ontology-and-contracts.md`、`docs/architecture/generative-iteration-and-review.md`。
- 关联 Issue/Task：TASK-0067、TASK-0082、TASK-0083、TASK-0085、TASK-0087。

## 3. Context

当前剧情结构拥有主副线、人物弧、义务、高潮、SceneContract 和 BeatContract，但场景工作台只显示合同摘要。用户看不到人物如何在具体环境中行动、冲突和说话；剧本 Agent 因而只能从稀薄的结构锚点直接扩写正式 DialogueLine。需要增加一个可读、可验证、随 PlotPlan 版本化的 SceneTreatment 层，同时保持正式对白仍由 StructuredScript 唯一拥有。

### 3.1 上游设计就绪检查

- [x] 概念已正交拆分：Story Graph 保存事实，PlotPlan 保存结构与场景处理，StructuredScript 保存正式对白，Production 保存媒体实现。
- [x] Bounded Context 与唯一写入明确：Narrative/PlotPlan 拥有 SceneTreatment，正式采用复用 PlotPlan publish；StructuredScript 继续拥有 DialogueLine。
- [x] 稳定身份与版本明确：Treatment/Element 使用稳定 UUID，SceneTreatment 随不可变 PlotPlanVersion 发布；契约语义由 ADR-0021 固定。
- [x] 来源/目标/当前隔离明确：只写 Target Canon 对应 PlotPlan；模型候选不覆盖 Source Canon，也不是 current。
- [x] 迁移与回退明确：新增 `0039_project_scene_treatments`；旧 PlotPlan 读取为空 Treatment；不修改历史 migration。
- [x] Prompt、AI、记忆和下游影响已评估：Scene Planner 锁定 Story Graph/认知/披露；Screenplay Writer 读取 Treatment 和关键台词；正式 Script/Release 不被候选自动修改。
- [x] 已接受 ADR-0021；不落混合枚举或第二剧本真源。

## 4. In scope

- 扩展 PlotPlan 公共契约、哈希、领域校验和 SQLite Repository，保存版本化 SceneTreatment。
- 扩展 Scene Planning Agent 的模型友好 ChangeSet、Prompt、上下文、引用校验与采用合成。
- Treatment 支持多人物参与意图、Action/Dialogue 草案元素、对白行为、潜台词、受话者、事件引用和关键台词保留策略。
- 场景规划主画布默认展示连续可读剧情稿及正式/候选状态。
- Screenplay Agent Context 获取 Treatment；采用正式剧本前验证覆盖场景中的 `preserve_exact` 关键台词。
- 契约、领域、Repository、Agent、Renderer、迁移和真实 Provider 验收。

## 5. Out of scope

- 完整全季一次生成、多人协同编辑、Treatment 的字符级局部合并。
- 自动创建缺失 NPC；需要新人物时 Agent 继续提出创作决策/范围扩展，不静默写 Story Graph。
- 正式音频、TTS、口型、分镜或镜头生产。
- 用户行为数据在线自动改写剧情；留存反馈只作为未来诊断输入。

## 6. Architecture constraints

- SceneTreatment 没有独立 current、发布或第二套对话关系；它只能随 PlotPlanVersion 存在。
- Agent Host 仍只有场景规划 Proposal Tool，不获得通用 CRUD、数据库、文件、Shell 或正式 Command。
- 采用前复验 base PlotPlan/StoryBaseline、Scene/Beat、人物、地点、事件和对话绑定。
- `preserve_exact` 只是后续 Writer 的实现约束，不提前创建 DialogueLine。
- UI 只显示普通中文创作内容，不要求用户填写 UUID、JSON、本体或 Contract 字段。

## 7. Acceptance criteria

- [x] Scene Planner 可从当前正式 PlotPlan 与 Story Graph 生成至少一个包含场景环境、两名以上在场人物、动作和连续对白的 Treatment Candidate。
- [x] 每名 Treatment 参与者引用在场正式人物，并表达表面目标、隐藏目标、策略和离场变化。
- [x] Dialogue 草案引用正式说话者与受话者；虚构/非在场人物、无效事件或重复 Element ID 阻止采用。
- [x] Candidate 生成、拒绝、失败和取消不修改正式 PlotPlan；显式采用后新的 PlotPlanVersion 可完整恢复 Treatment。
- [x] 场景规划主画布按场显示环境、人物博弈、Action、Dialogue、潜台词、转折和 Hook，无需用户理解底层结构。
- [x] Screenplay Agent 收到 Treatment 与关键台词约束，覆盖场景的 `preserve_exact` 台词在候选中逐字存在，否则候选被拒绝。
- [x] 旧 PlotPlan 没有 Treatment 时可正常读取、显示和继续规划。
- [x] 迁移、类型、静态检查、测试、构建和真实 DeepSeek 端到端流程通过，或明确记录环境限制。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Narrative Plot/Agent/Screenplay Kernel 模块、递增 Project migration、Desktop Renderer、相关测试与文档。
- 允许新增：SceneTreatment Schema、迁移、领域校验/编译器、展示组件和测试。

## 9. Forbidden changes

- 不修改任何已提交 migration、Source Canon、旧 PlotPlan/StructuredScript/Release 历史。
- 不在 PlotPlan 中复制正式 DialogueInteraction、PerformanceBeat、音轨、时长或 TTS 参数。
- 不从交付类型暗推题材、时代、视觉形式或 Story Bible 事实。
- 不让模型、Renderer 或 Agent Host 绕过 Kernel Command Bus。

## 10. Validation

- 单元测试：SceneTreatment Contract、ChangeSet 合成、领域引用/多人/关键台词规则、Screenplay 继承校验、UI projection。
- 契约/集成测试：SQLite publish/read/migration；Fake Agent start → candidate → adopt/reject/stale；旧项目读取。
- 类型与静态检查：Prettier、`pnpm typecheck`、`pnpm lint`。
- 构建或冒烟测试：全量测试、Desktop build/package 或说明环境限制。
- 人工验收：使用现有 DeepSeek 配置，在真实项目生成并采用一场多人物剧情，再生成覆盖场景的剧本候选。

## 11. Data, security and migration

- 数据变更：新增 `0039_project_scene_treatments`，只为 PlotPlanVersion 添加 Treatment 与有序 Element 子表；历史版本不回填猜测内容。
- 权限/隐私影响：不新增 Provider 或数据出境能力；剧情正文不记录到日志，继续使用现有 Credential Broker 和项目隐私门禁。
- 回退方案：回退代码后新表保持未使用；历史 PlotPlan 与 Script 不修改，已采用 Treatment 可随其 PlotPlanVersion 回读。

## 12. Open questions

None。首个切片以单轮有界场景为准；跨集层级、留存曲线和剧情公式 Profile 后续独立任务扩展。

## 13. Completion evidence

- 修改摘要：为 PlotPlan 增加随版本不可变保存的 SceneTreatment 契约、哈希、领域引用校验和 `0039_project_scene_treatments` 持久化；Scene Planning Agent 现在生成受 Story Graph 与现有 Scene/Beat 约束的环境、人物目标、交错 Action/Dialogue、潜台词、转折和离场钩子，并通过候选审阅后按场替换采用。场景规划主画布显示连续可读剧情；Screenplay Agent 获取 Treatment，并在候选入库前强制校验 `preserve_exact` 台词的场景、说话者和逐字内容。另补充 DeepSeek 工具 Schema 适配、只记录字段形状的安全诊断、旧候选读取兼容和中断采用恢复。
- 验收映射：Contract/领域测试覆盖 Treatment/Element 唯一性、在场人物、说话者、受话者和事件引用；Repository 集成测试覆盖发布、读取和旧项目空 Treatment；Agent 集成测试覆盖 SceneTreatment Candidate 与显式采用；Renderer 投影与真实 Electron 页面验证普通用户可读展示；Screenplay Grounding 测试覆盖关键台词缺失、说话者错误和正确保留。真实项目 `DeepSeek 推理验收` 的 Scene Planner Run `redacted-reference-2` 生成并采用 1 场 Treatment（2 名人物、12 个元素、8 段对白、1 条锁定台词），形成 PlotPlan v7 `redacted-reference-3`；完成验证和最新 Script Handoff 后，Screenplay Run `redacted-reference-4` 生成 Candidate `redacted-reference-1`，显式采用为 StructuredScript v2 `redacted-reference-5`。数据库确认 8 行正式对白且锁定台词逐字命中 1 次，应用重启后页面完整读回。
- 执行的验证及结果：全部任务文件 Prettier 检查通过；`pnpm typecheck` 通过；`pnpm lint` 通过；最终 `pnpm test` 为 113 files / 435 tests 全通过；`pnpm package` 通过；`pnpm smoke` 曾完整通过并输出 Protocol v36 `smoke.ready`；真实 Electron + DeepSeek 完成 Scene Treatment generate → review → adopt → restart/read，以及 Treatment → Script Handoff → Screenplay generate → review → adopt → restart/read 的全流程。
- 未执行验证和原因：最终两行合并/Prompt 边界修订后的第二次 `pnpm smoke` 在本机 Electron Forge `Finalizing package` 阶段无错误输出地持续挂起，因此有界停止；其前一次完整 package/smoke 已通过，最终增量已由 Workspace typecheck、ESLint、全量 435 tests 和运行中 Electron 读回覆盖。根级 `pnpm format:check` 会读取用户保留的未跟踪 `NarrativeOS_功能需求明细.md`，因此按本任务全部受影响文件执行 Prettier 检查。
- 已知限制：本切片验证一场完整剧情与剧本交接，现有作品其余结构场景仍会明确显示“只有结构约束，尚无可读剧情”，需要后续按场继续生成；暂不做全季一次展开、字符级 Treatment 合并、正式发布、TTS、口型或分镜生产。SceneTreatment 的参与者和有序 Element 作为严格 Schema 校验的 JSON 子结构持久化，尚未提供跨版本逐 Element 查询索引。
- Commit：`46b0728 docs(narrative): define scene treatment layer`；`f3936bc feat(narrative): add readable scene treatments`。
