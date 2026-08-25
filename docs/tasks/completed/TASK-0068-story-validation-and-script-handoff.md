# TASK-0068 Story Validation and Script Handoff

状态：Completed

## 1. Goal

完成故事开发工作流最后两个阶段：由 Kernel 对当前 StoryBaseline 与 PlotPlanVersion 运行确定性验证并发布不可变 ValidationReportVersion，再由用户显式创建锁定 Target Canon、Ontology、StoryBaseline 与 PlotPlanVersion 的 ScriptHandoffVersion。工作流完成后，剧本工作台与后续 Script Agent 必须消费明确 Handoff，而不能重新读取模糊的“当前故事”。

## 2. Source requirements

- Accepted ADR：ADR-0008、ADR-0011、ADR-0013、ADR-0019；
- 上游任务：TASK-0032、TASK-0065、TASK-0066、TASK-0067；
- 用户要求：AI 按工作流逐步创作，完整测试从故事设定走到剧本交接；正式内容必须经过候选评审/采用或确定性锁定，不由模型静默写入。

## 3. Upstream design readiness

- [x] ValidationReport、ScriptHandoff、Workflow Completion 与 StructuredScript 正交；
- [x] ValidationReport 只保存 Findings、诊断摘要与明确输入引用，不复制 Story Graph 或 PlotPlan；
- [x] ScriptHandoff 锁定 source/target/current 中的 Target Canon 明确版本，不覆盖 Source Canon；
- [x] 两类产物都有稳定 ID、不可变版本、内容哈希、幂等命令、审计和 Outbox；
- [x] 使用新增 `0029` migration，不修改任何既有 migration；
- [x] 当前输入变化后旧报告/交接保留历史，但工作流门禁与完成记录显式 stale；
- [x] 验证由确定性 Kernel 规则执行；后续 Continuity Auditor 可基于报告提出 Repair Proposal，但不能直接改写事实。

## 4. In scope

- ValidationReportVersion 与 ScriptHandoffVersion contracts；
- `runStoryValidation`、`getStoryFinalizationWorkspace`、`createScriptHandoff` Command/Query；
- Story Graph conflict、PlotPlan 合法性/诊断、场景/节拍覆盖的硬软 Finding；
- Validation/Handoff 的 workflow output、硬门禁、stale 与显式完成；
- `0029` migration、幂等 receipt、Audit、Outbox、历史读取；
- Main/Preload/UI：在对应节点运行验证、显示 Finding、创建交接并显示锁定引用；
- 从创建项目/故事基线到八阶段完成与 Script Handoff 的 Kernel 集成测试；全量 check、package、packaged smoke 与 DeepSeek 配置连通性复验。

## 5. Out of scope

- 自动修复 Finding、自动生成 StructuredScript、自动完成工作流阶段；
- Source Canon 抽取、Classification Proposal、多人协作；
- 将 WorkflowRun 或 React Store 作为故事事实真源。

## 6. Acceptance criteria

- [x] 只能在当前 `validation` 阶段对已确认 scene planning 输入发布验证报告；
- [x] 硬冲突产生 blocked 报告并阻止验证阶段完成，软诊断可由用户带理由确认；
- [x] 交接只能锁定通过验证且仍为当前的 StoryBaseline/PlotPlan/Ontology/Target Canon；
- [x] 重放命令幂等，复用幂等键改变意图返回冲突；
- [x] 上游正式输入变化后旧报告/交接仍可查，但 Validation/Handoff Completion 变 stale；
- [x] UI 明确展示报告、Finding、锁定版本和下一步，不伪装为泛化聊天；
- [x] Agent、手工 UI 和未来插件都只能调用相同 Kernel contracts；
- [x] Contracts、migration、Kernel、desktop、文档与完整全流程测试通过。

## 7. Validation

- Contracts 与 gate 单元测试；
- validation blocked/passing、handoff、幂等、stale、重启恢复集成测试；
- Main/Preload 与 Renderer 测试；
- `pnpm check`、`pnpm package`、`pnpm smoke`；
- 使用已保存 CredentialRef 调用固定 DeepSeek 官方 `/models` 连通性检查，不记录或回显 Key。

## 8. Completion evidence

- 修改摘要：新增 Story Finalization 公共协议、`0029` migration、确定性 ValidationReport、不可变 ScriptHandoff、current/stale 门禁、Main/Preload 具名能力、验证/交接工作台，以及剧本工作台的 Handoff 硬入口；
- 执行验证：全仓 tracked Prettier、ESLint、8 个 workspace typecheck、80 files/317 tests；Electron Forge package；打包应用 smoke（Kernel/Agent Host 启动、重启恢复、协议 v21）；桌面端使用系统安全存储中的 CredentialRef 对 DeepSeek 官方云端执行固定 `/models` 检查并返回“连接正常”；另通过 `deepseek-chat` 完成一次真实 Story Architect 结构化推理，Run 为 `reviewable`、候选为 `pending`，未采用或修改正式故事；
- 全流程证据：Kernel 集成测试从剧情/场景候选采用继续运行 passing validation、ScriptHandoff 和八阶段 `8/8 complete`，同时覆盖幂等重放；
- Commit：`452a17e`、`dcd24f7`、`a8f5792`、`d271d6f`、`e34b2ec`、`84dcb1b`。
