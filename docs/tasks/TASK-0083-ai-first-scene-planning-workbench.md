# TASK-0083 AI-first 场景规划工作台

状态：Completed

## 1. Goal

把场景规划阶段从只读剧情板升级为可持续对话、分批生成 Scene/Beat ChangeSet、逐批评审并受控合并到正式 PlotPlanVersion 的 AI-first 工作台。

## 2. Source requirements

- RPD：ST-002、ST-005、ST-007；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019；
- 架构：`generative-iteration-and-review.md`、`narrative-design-and-memory.md`、`process-model.md`；
- 模块：`narrative-foundation.md`；
- 关联任务：TASK-0033、TASK-0067、TASK-0081、TASK-0082。

## 3. Context

当前 Scene Planner 与 Plot Planner 共用完整 `PlotPlanDraft` 输出。每轮场景细化都必须重复主题、故事线、义务、人物弧、高潮和全部场景，既浪费上下文与输出预算，也无法支撑长篇作品的分批规划。Renderer 的场景规划主区域仍是正式 SceneContract 的只读卡片列表，没有候选 Diff、节拍顺序、披露与状态变化、创作决策或采用闭环。

### 3.1 上游设计就绪检查

- [x] 剧情结构、场景契约、节拍契约和候选 ChangeSet 是正交概念；Scene Planner 不重新生成已锁定剧情结构；
- [x] Plot Aggregate 仍拥有正式 PlotPlanVersion；Plot Stage Agent Aggregate 只拥有 Run、Message、Candidate 和 Review；
- [x] Scene/Beat 使用既有稳定 ID，ChangeSet 绑定 base PlotPlanVersion；每次采用发布新的不可变 PlotPlanVersion；
- [x] 当前正式场景、待采用 ChangeSet 与历史候选明确隔离；本任务只操作 Target Canon；
- [x] 复用既有 JSON Candidate 持久化与递增 Protocol，不修改历史 migration；旧正式 PlotPlan 无需迁移；
- [x] Prompt 获得有界正式结构、Story Graph、本体、最近候选和对话；采用后通过既有 Plot 新鲜度影响下游，不能写 Story Bible；
- [x] ADR-0013 已允许稳定 BoundaryContract 下的局部 Candidate，ADR-0019 已定义 Scene/Beat Candidate 和三栏工作台，不需要新增 ADR。

## 4. In scope

- 为 `scene_planning` 定义有界 Scene/Beat ChangeSet Proposal，支持按稳定 ID 新增、修改和受控撤回；
- Kernel 在采用时把 ChangeSet 合成完整 PlotPlanDraft，复验 base Version、锁定剧情结构、引用完整性和领域约束，再发布新 PlotPlanVersion；
- 每轮最多生成少量 Scene/Beat，可连续对话和多批采用，避免整部作品一次性输出；
- 场景规划主画布显示正式场景序列、场景目标/阻力/转折/出口、Beat 顺序、人物/地点、披露、义务和状态变化；
- 待采用候选清楚显示新增、修改、撤回、覆盖范围、完成状态、决策、开放问题和版本历史；
- 右侧继续只保留连续 Q/A、固定输入、发送和停止；
- 公共 Contract、Protocol、Kernel、Renderer、测试和模块文档同步更新。

## 5. Out of scope

- 修改 PlotThread、Arc、Obligation、Climax 等已确认剧情结构语义；
- 自动采用、自动完成阶段或一次生成整部长篇全部场景；
- Validation Finding 修复闭环（TASK-0084）；
- 剧本正文、对白、导演分镜和媒体生成；
- 视觉妆造、镜头语言或生产实现细节。

## 6. Architecture constraints

- Scene ChangeSet 是 Candidate，不是正式 SceneContract 第二真源；
- ChangeSet 必须绑定当前 PlotPlan base Version，过期候选不可采用；
- 删除只表示下一正式快照不再包含该 Scene/Beat，历史 Version 不物理删除；被锁定结构引用或仍被 Beat 引用的 Scene 不得撤回；
- Kernel 合成后必须运行完整 PlotPlan 领域校验，Renderer 不负责引用完整性；
- 单轮输出有严格数组和文本预算；长篇通过连续批次扩展，不通过放宽模型最大输出；
- Agent 不能创建不存在的 StoryEntity、StoryEvent、Assertion 或 Proposition 引用。

## 7. Acceptance criteria

- [x] Given 当前正式 PlotPlan，When Scene Planner 生成一批场景，Then 输出只包含 Scene/Beat ChangeSet 与评审信息，不重复锁定剧情结构；
- [x] Given 多轮场景规划，When 采用第二批，Then Kernel 在上一正式版本上按稳定 ID 合并并发布新 PlotPlanVersion，已有未修改内容保持不变；
- [x] Given ChangeSet 撤回被剧情结构或保留 Beat 引用的 Scene，Then 采用返回稳定校验错误且不产生新版本；
- [x] Given base PlotPlan 已变化，Then 旧 Candidate 显示 stale 且不可采用；
- [x] Given Agent 提出高影响场景决策，Then 中间画布显示互斥选项，选择后形成下一轮 Revision 指令；
- [x] Given 正式与 Candidate 同时存在，Then 用户可查看场景/节拍级新增、修改、撤回和合成预览，并显式 Adopt 或 Reject；
- [x] Given 用户连续完成多个批次，Then 可把场景规划标记为完整并显式完成第 6 阶段；
- [x] Contract、Protocol、类型、Lint、定向测试和桌面真实 DeepSeek 验证通过。

## 8. Allowed changes

- `packages/contracts` 的 Plot Stage Agent 公共契约与 Protocol；
- Kernel Narrative Plot Stage Agent、合成/校验逻辑及测试；
- Desktop Main/Preload 类型同步、Renderer 场景规划工作台和样式；
- Narrative 模块文档、本 Task Spec。

## 9. Forbidden changes

- 不修改旧 migration、正式 PlotPlan 历史或 Story Graph 正式事实；
- 不向 Renderer 暴露数据库、密钥、通用 IPC、Shell 或文件系统；
- 不让 Agent 自动 Adopt、Complete Stage 或进入剧本正文生成；
- 不提交项目数据库、凭据、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：ChangeSet Schema、输出预算、合成新增/修改/撤回、Scene/Beat Diff ViewModel；
- 契约/集成测试：连续批次、stale、非法引用、Adopt/Reject/Cancel、Workflow Gate；
- 类型与静态检查：受影响文件 Prettier、`pnpm lint`、`pnpm typecheck`；
- 人工验收：在《雾灯》使用真实 DeepSeek 生成、修订并采用完整场景规划，确认进入验证阶段；
- 完整测试、Desktop package 和重启后 8/8 验收在 TASK-0085 统一收口。

## 11. Data, security and migration

- 数据变更：无新表；Candidate `content_json` 保存新的判别联合 Proposal，正式数据仍由 PlotPlanVersion 持有；
- 权限/隐私影响：继续遵守项目隐私与全局 Provider 设置；不记录 API Key；
- 回退方案：回退应用代码不影响已发布 PlotPlanVersion；未采用的新型 Candidate 可保留为不可读历史 JSON，不修改正式事实。

## 12. Open questions

None。

## 13. Completion evidence

- Protocol v34 把 Plot Stage Proposal 拆为完整剧情结构候选与有界 Scene/Beat ChangeSet；Kernel 采用时合成完整草案并复用 Plot Aggregate 全量校验。
- 场景上下文使用完整结构、较早场景索引、最近三场完整窗口和去生产外观/溯源的 Story Graph 投影，避免长篇上下文随场景与失败对话无限增长；失败 Run 的孤立用户消息不再进入后续模型上下文。
- Renderer 新增 AI-first 场景规划画布，支持正式/候选合成预览、场景与节拍详情、ChangeSet 统计、覆盖状态、创作决策、Adopt/Reject 和历史。
- Pi Agent 失败分类保留较早工具参数拒绝，不再被后续 length 停止原因覆盖，便于给用户准确重试建议。
- 《雾灯》真实 DeepSeek 验收：连续生成、决策修订并采用 4 批场景候选；正式 Plot Plan 从 v1 升至 v5，共 5 场、8 个节拍。收束候选首次因推进/关闭义务重叠被领域校验拒绝，模型按错误修正后采用成功；随后显式确认场景规划，故事工作流由 5/8 进入 6/8。
- 验证命令与结果记录在本任务完成提交前的终端输出；完整仓库测试、Desktop package 与重启后 8/8 验收由 TASK-0085 收口。
