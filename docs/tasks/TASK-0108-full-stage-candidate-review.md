# TASK-0108 右侧项目空间审阅全部故事候选

状态：Done

## 1. Goal

普通用户在主对话生成的人物世界、故事线、剧情结构、场景规划和逐集剧本候选，都能在右侧“待确认”中看懂、采纳或放弃，而不是只有前两个阶段可操作。

## 2. Source requirements

- RPD 章节或需求 ID：AI 原生创作入口、故事与剧情开发、人物和对白
- Accepted ADR：ADR-0013、ADR-0019、ADR-0021、ADR-0022
- 模块文档：`docs/modules/narrative-foundation.md`
- 关联 Issue/Task：TASK-0107

## 3. Context

Kernel、Preload 和全局 Renderer Bridge 已提供 World/Storyline、Plot/Scene 与 Screenplay 的 Workspace、Adopt 和 Reject 能力。但新右侧项目空间只读取 Creative Brief、Story Core 和 Screenplay Batch，`CandidateKind` 也只支持前两类候选。因此 TASK-0107 路由到后四个专业 Agent 后，普通用户仍看不到候选，也无法显式采纳。

### 3.1 上游设计就绪检查

- [x] 不新增候选概念，复用各领域已有 Candidate 与 Review Readiness；
- [x] Narrative/Plot/StructuredScript 继续拥有正式版本，Renderer 只调用正式 Adopt/Reject Command；
- [x] 沿用稳定 Candidate ID、Stage ID、版本血缘和不可变历史；
- [x] 不改变 Source/Target Canon 或剧情稿/正式对白所有权；
- [x] 无公共 Contract、Schema 或数据库迁移；
- [x] 采纳后由既有 Kernel 服务计算新鲜度和下游影响；
- [x] ADR-0013/0019 已要求所有生成候选显式采用。

## 4. In scope

- “待确认”一次加载 Creative Brief、Story Core、World Building、Storyline、Plot Structure、Scene Planning 和 Screenplay Workspace；
- 为全部候选提供适合 C 端阅读的标题、摘要、内容量、待决定问题与状态；
- 全部 Adopt/Reject 通过既有命名 Bridge 和 Kernel Command；
- 轮询覆盖所有活动 Run，切换项目时不把旧项目响应写入新项目；
- 使用可见按钮文案和自然内容做组件测试。

## 5. Out of scope

- 自动采纳、自动完成或自动切换 Workflow 阶段；
- 在 Renderer 编辑 JSON、UUID 或本体字段；
- Validation、Script Handoff、人物装造、分镜和外部媒体生成；
- 修改 Candidate 或正式领域 Schema。

## 6. Architecture constraints

- Renderer 不拥有候选或正式内容，只消费 Kernel Workspace；
- 采纳/放弃必须携带新幂等键并由 Kernel 复验新鲜度；
- 过期、已采纳或已放弃候选不可再次操作；
- 页面刷新、切换和轮询不得造成隐式写入。

## 7. Acceptance criteria

- [x] 人物世界和故事线候选在右侧显示摘要、变更数量和待决定问题，可采纳/放弃；
- [x] 剧情结构和场景规划候选显示摘要、分集/场景覆盖和待决定问题，可采纳/放弃；
- [x] 分集剧本候选显示集数、标题、场景与对白数量，可采纳/放弃；
- [x] 只有 pending 且 actionable 的候选显示操作按钮；
- [x] 任一活动 Run 会触发有界轮询，Run 完成后无需重开页面即可出现；
- [x] 切换项目或操作失败时不污染其他项目缓存与错误状态；
- [x] 测试以用户看到的中文标签和内容为断言，不要求 UUID/内部 Stage 名。

## 8. Allowed changes

- `apps/desktop/src/renderer/features/project-space/`；
- Renderer 组件测试、模块文档和本 Task Spec。

## 9. Forbidden changes

- 不修改 Preload、Main、Kernel、公共 Contract 或数据库；
- 不加入自动采纳或绕过 Review Readiness；
- 不展示模型 rationale、原始 JSON、绝对路径或凭据。

## 10. Validation

- Component：`ProjectSpacePanel.test.tsx`；
- Model：`project-space-model.test.ts`；
- 全量：`pnpm check`；
- 打包与 Smoke：`pnpm package`、`pnpm smoke`；
- 人工：真实打包 Electron 打开“待确认”，确认各类候选和操作状态。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；页面只读取已有脱敏 Workspace；
- 回退方案：回退 Renderer Commit 即恢复旧候选投影，不影响候选或正式数据。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：右侧“待确认”并行读取全部七类 Agent Workspace，按候选类型投影人物/事件/分集/场景/对白规模，统一接入已有 Adopt/Reject Command，并覆盖全部活动 Run 与分集批次轮询；已采纳内容不再占用待确认列表，Creative Brief 与 Story Core 不再重复展示超长正文或 rationale。
- 验收映射：组件测试使用“人物、地点与世界规则”“事件因果与人物推进”“扩展作品分集”“场景、节拍与对白意图”“第 1 集 · 雨夜重逢”等用户可见内容验证五类后续候选、操作路由、rationale 隐藏、活动 Run 刷新和 adopted 隐藏；既有测试继续验证故事核心显式采纳与项目切换隔离。
- 执行的验证及结果：`pnpm check` 通过（107 个测试文件、470 个测试）；`pnpm package` 通过；本任务前一轮 `pnpm smoke` 通过并达到 Protocol v39 `smoke.ready`；真实打开 07:01 生成的打包 Electron，按“项目 → 制作 → 待确认”操作，确认只展示真实 pending 候选、操作按钮和 Run 错误状态，已采纳故事核心已从待确认移除，页面可滚动。
- 未执行验证和原因：最终 UI 精简后的两次 `pnpm smoke` 重放均在 Electron Forge `Preparing native dependencies` 阶段连接 `20.205.243.166:443` 超时；全量测试、最终打包和真实打包应用操作均已完成，未通过跳过检查规避问题。
- 已知限制：当前用户工作区没有最新状态为 pending 的 Plot/Scene/Screenplay 候选，因此这些卡片的真实数据视觉由严格契约组件测试覆盖；本轮未调用外部模型，也未修改任何用户候选状态。
- Commit：本 Task 以单一目的 Conventional Commit 提交。
