# TASK-0085 故事工作流 P0 最终验收

状态：In Progress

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

- [ ] Plot Plan 修订候选以当前 Story Baseline 为 base，且差异不删除既有 5 个场景或 8 个节拍；
- [ ] 当前验证报告为 `passed`，不包含硬 Finding，并绑定当前 StoryBaseline/PlotPlan/Ontology；
- [ ] `validation` 阶段只能在当前通过报告存在时完成；
- [ ] ScriptHandoff 绑定当前通过报告和正式故事坐标，创建后不生成剧本正文；
- [ ] `script_handoff` 阶段完成，故事工作流显示 8/8；
- [ ] Electron 重启后重新打开《雾灯》，8/8、当前报告和 ScriptHandoff 均保持；
- [ ] `pnpm format:check`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm package` 与 `pnpm smoke` 通过。

## 7. Architecture constraints

- 所有正式写入继续经过 Production Kernel Command Bus；Renderer 不直接改数据库；
- AI 输出只形成候选；采用时由 Plot/Finalization 拥有模块重新校验当前 base Version；
- Plot 重锁定必须是显式、可追溯、最小影响的版本变更，不能静默改写历史；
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

待完成后填写。
