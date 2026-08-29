# TASK-0107 主对话覆盖完整故事创作候选阶段

状态：Done

## 1. Goal

普通用户在主对话中用自然语言继续创作时，系统能够把人物与世界、故事线、剧情结构和场景规划请求路由到现有专业子 Agent，并继续遵守候选待确认边界。

## 2. Source requirements

- RPD 章节或需求 ID：AI 原生创作入口、故事与剧情开发、人物和对白
- Accepted ADR：ADR-0019、ADR-0021、ADR-0022、ADR-0023
- 模块文档：`docs/modules/narrative-foundation.md`
- 关联 Issue/Task：TASK-0105、TASK-0106

## 3. Context

Production Kernel 已经实现 `StoryStageAgentService` 和 `StoryPlotStageAgentService`，分别拥有 `world_building`、`storyline`、`plot_structure` 与 `scene_planning` 的受限候选工作区。主对话的 `workflow.start_current_stage` 目前只支持 `creative_brief` 和 `story_core`，导致用户自然地说“继续完善人物”或“把这一集拆成场景”时在第三阶段以后失败。

### 3.1 上游设计就绪检查

- [x] 沿用 ADR-0019 已拆分的阶段与候选类型，不新增混合枚举；
- [x] Narrative 继续拥有正式故事事实，Workflow 只路由，Agent 只生成候选；
- [x] 沿用既有稳定 Stage ID、候选版本和 Adoption Command；
- [x] 不改变 Source/Target Canon、原创/改编或正式版本语义；
- [x] 无 Schema、公共 Contract 或数据库迁移；旧调用行为保持兼容；
- [x] Context、Prompt、候选评审与下游剧本影响由既有专业 Agent 负责；
- [x] ADR-0019 已明确主对话映射到受控专业 Agent。

## 4. In scope

- 主对话当前阶段路由增加 `world_building`、`storyline`、`plot_structure` 与 `scene_planning`；
- 复用当前模型、隐私策略、幂等键和现有候选工作区；
- 测试使用普通创作者会说的中文请求；
- 候选仍需在右侧项目空间显式采纳。

## 5. Out of scope

- 验证报告、剧本交接和逐集剧本生成的对话编排；
- 人物装造领域模型与视觉开发 Agent；
- 分镜 Agent 和外部图片/视频 Provider；
- 自动采纳或自动完成工作流阶段。

## 6. Architecture constraints

- 主对话只选择当前 Kernel 阶段，不复制阶段门禁或领域规则；
- 所有正式写入继续通过既有 Adoption Command；
- DSH、Electron Main 和 Renderer 不直接写项目事实；
- 云 Provider 继续由 Kernel 执行项目隐私门禁。

## 7. Acceptance criteria

- [x] 当当前阶段为“人物与世界”且用户说“帮我把人物和世界补完整”时，启动 `StoryStageAgentService` 的 `world_building` Run；
- [x] 当当前阶段为“故事线”且用户说“把主线整理顺”时，启动 `storyline` Run；
- [x] 当当前阶段为“剧情结构”且用户要求第一集更抓人时，启动 `plot_structure` Run；
- [x] 当当前阶段为“场景规划”且用户要求把第一集拆成可写剧本的场景时，启动 `scene_planning` Run；
- [x] Run 结果仍明确为待用户确认，生成成功不修改正式故事；
- [x] `validation` 和 `script_handoff` 在专用对话编排完成前继续失败关闭；
- [x] local-only 项目调用远端 Provider 仍在 Kernel 拒绝。

## 8. Allowed changes

- 允许修改：`apps/kernel/src/modules/narrative/workflow/`、`apps/kernel/src/kernel-service.ts`、Narrative 模块文档与本 Task Spec；
- 允许新增：单元测试用例和任务文档。

## 9. Forbidden changes

- 不修改公共 IPC Contract、数据库 Schema 或现有 Adoption 语义；
- 不引入万能写工具、自动采纳或 Renderer 直写；
- 不接回 Pi Agent Runtime。

## 10. Validation

- 单元测试：`current-story-stage-agent-service.test.ts`；
- 契约/集成测试：现有 Narrative Kernel 测试；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`、`pnpm smoke`；
- 人工验收：真实 Electron 中选择已进入相应阶段的项目，以普通中文表达继续创作并观察待确认候选。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：沿用现有 Project privacy 和锁定 Provider；
- 回退方案：回退本任务 Commit 即恢复原两阶段路由，不影响既有项目数据。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：`CurrentStoryStageAgentService` 复用四个既有专业 Stage Agent 路由，并由 Kernel 组合根显式注入；
- 验收映射：自然用户语言参数化测试覆盖人物世界、故事线、剧情结构、场景规划，另覆盖两个非生成阶段和 local-only 拒绝；
- 执行的验证及结果：定向测试 10/10；`pnpm check` 107 个文件、466 项测试通过；`pnpm package` 通过；`pnpm smoke` 通过并输出 Protocol v39 `smoke.ready`；真实打包 Electron 启动并打开处于 `plot_structure` 的“DeepSeek 推理验收”项目；
- 未执行验证和原因：真实 Provider Run 在发送自然请求时被正确引导至模型设置，因为本机当前 DeepSeek Profile 没有凭据；未读取、写入或伪造用户 API Key。完整带 Provider 的真实用户验收将在隔离的 loopback 测试 Provider 就绪后执行；
- 已知限制：验证、剧本交接与后续 Production 阶段由后续垂直切片接入；
- Commit：提交后回填。
