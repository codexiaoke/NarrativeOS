# TASK-0085 故事工作流 P0 最终验收

状态：Completed

## 1. Goal

在真实《雾灯》项目中完成故事工作流最后两阶段：使当前 Story Baseline 与 Plot Plan 通过确定性验证、确认验证锁定、创建只读 Script Handoff 并达到 8/8；随后重启桌面端验证持久化，运行全仓测试、构建、打包与 Smoke。不得进入剧本正文生成。

## 2. Source requirements

- RPD：ST-001～ST-007；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019；
- 架构：`generative-iteration-and-review.md`、`narrative-design-and-memory.md`、`process-model.md`；
- 模块：`narrative-foundation.md`；
- 关联任务：TASK-0068、TASK-0079～TASK-0084。

## 3. Upstream design readiness

- [x] ValidationReport、ScriptHandoff、WorkflowStage 与剧本正文是正交对象，不合并为单一状态；
- [x] Finalization Aggregate 拥有 ValidationReport 与 ScriptHandoff，Story Graph 与 Plot Aggregate 继续拥有正式事实；
- [x] StoryBaseline、PlotPlan、ValidationReport、ScriptHandoff 均有稳定身份和不可变版本坐标；
- [x] 当前/历史报告与当前/历史交接明确隔离；Source Canon 不受影响；
- [x] 不修改旧 migration；如暴露实现缺陷，只做增量兼容修复；
- [x] ScriptHandoff 只交付已验证的正式故事坐标，不生成剧本事实、提示词结果或媒体资产；
- [x] 既有 ADR 已定义阶段确认、验证门禁和显式交接，无需新增 ADR。

## 4. In scope

- 修复成熟 Plot Plan 在 Story Baseline 变化后无法以最小影响方式重锁定的问题；
- 在《雾灯》中使用真实 DeepSeek 形成并采用受控修订候选，保留现有剧情语义、场景与节拍；
- 发布当前且通过的 ValidationReport，确认 `validation` 阶段；
- 创建 ScriptHandoff，确认 `script_handoff` 阶段并达到 8/8；
- 重启 Electron，重新选择项目，验证 Story Baseline、Plot Plan、ValidationReport、ScriptHandoff 与 8/8 状态持久化；
- 运行格式、Lint、类型、全量测试、构建、打包与 Smoke；记录验收证据。

## 5. Out of scope

- 生成 StructuredScript、对白、分镜、声音、图像或视频；
- 自动采用 AI 候选、自动完成创作阶段；
- 重写《雾灯》已经确认的主题、人物关系、剧情方向或场景设计；
- 修改历史 migration 或正式历史版本。

## 6. Acceptance criteria

- [x] Plot Plan 修订候选以当前 Story Baseline 为 base，且差异不删除既有 5 个场景或 8 个节拍；
- [x] 当前验证报告为 `passing`，不包含硬 Finding，并绑定当前 StoryBaseline/PlotPlan/Ontology；
- [x] `validation` 阶段只能在当前通过报告存在时完成；
- [x] ScriptHandoff 绑定当前通过报告和正式故事坐标，创建后不生成剧本正文；
- [x] `script_handoff` 阶段完成，故事工作流显示 8/8；
- [x] Electron 重启后重新打开《雾灯》，8/8、当前报告和 ScriptHandoff 均保持；
- [x] 受版本控制文件的 Prettier 检查、`pnpm lint`、`pnpm typecheck`、`pnpm test`、生产 Vite build、`pnpm package` 与 `pnpm smoke` 通过。

## 7. Architecture constraints

- 所有正式写入继续经过 Production Kernel Command Bus；Renderer 不直接改数据库；
- AI 输出只形成候选；采用时由 Plot/Finalization 拥有模块重新校验当前 base Version；
- Plot 重锁定必须是显式、可追溯、最小影响的版本变更，不能静默改写历史；
- StoryBaseline 变化但当前 Scene/Beat 仍有效时，通过场景规划 Agent 产生有界的稳定 ID upsert ChangeSet；不得要求模型复制整份 PlotPlan 或用首版骨架覆盖成熟计划；
- ScriptHandoff 是只读交接快照，不等同 ScriptRelease，也不触发剧本 Agent；
- 真实 Provider 调用遵守全局 DeepSeek 设置和项目隐私，不记录 API Key。

## 8. Allowed changes

- Plot Stage Agent 的有界修订契约、上下文、采用逻辑、Renderer 投影与测试；
- Story Finalization/Workflow 的缺陷修复、测试和文档；
- 本 Task Spec 与相关模块文档。

## 9. Forbidden changes

- 不提交项目数据库、凭据、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`；
- 不跳过 Git hooks，不使用 `--no-verify`；
- 不进入剧本正文生成。

## 10. Completion evidence

- 真实 DeepSeek 修订将《雾灯》发布为 Story Baseline v38、Plot Plan v6；当前计划仍包含 5 个 Scene Contract 与 8 个 Beat Contract。
- ValidationReport v5 状态为 `passing`，Finding 数量为 0；随后 `validation` 与 `script_handoff` 均由用户显式确认，工作流完成阶段为 8/8。
- ScriptHandoff v1 状态为 `ready`，绑定当前 ValidationReport、Story Baseline、Plot Plan 与 Ontology Release；`narrative_structured_script_versions` 数量保持为 0。
- Electron 完整停止并重启后重新打开《雾灯》，UI 仍显示 8/8、当前 ValidationReport 与 ScriptHandoff，待确认计数为无。
- 0037 Plot Stage Conversation migration 已纳入自动备份发现链；v36 升级回归测试验证外部备份保留到 0036 的来源迁移清单。
- 验证：受版本控制文件 `prettier --check` 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（109 files，421 tests）；`pnpm package` 通过并完成生产 Vite build；`pnpm smoke` 通过，协议版本 35、状态 `ready`。
- 根级 `pnpm format:check` 还会扫描用户明确要求保留且不提交的未跟踪文件 `NarrativeOS_功能需求明细.md`，因此采用等价的受版本控制文件 Prettier 检查；本次变更文件全部通过且未修改该用户文件。
