# TASK-0074 Automatic creative research, decisions and revision history

状态：Done

## 1. Goal

让作品设定候选自动在后台形成可恢复、有真实来源的调研档案，并把待确认问题与修改记录升级为可追踪的创作决策和完整候选历史。

## 2. Source requirements

- RPD 章节或需求 ID：用户确认的 AI-first 作品设定工作流与自动后台调研
- Accepted ADR：ADR-0007、ADR-0008、ADR-0009、ADR-0013、ADR-0019、ADR-0020
- 模块文档：`docs/modules/narrative-foundation.md`
- 关联 Issue/Task：TASK-0069、TASK-0070、TASK-0073

## 3. Context

TASK-0073 的作品设定稿已经由自然语言驱动，但 `researchQuestions`、`openQuestions` 与历史视图只是最新候选/消息的只读投影。当前没有外部检索、来源证据、任务状态、自动重试、重启恢复、已解决决策或完整历史候选查询。

本任务保持右侧 Q/A 为唯一日常输入；调研自动执行，创作决策由自然语言回答，版本历史用于查看和为后续对话提供上下文。研究结果仍是证据，不自动改写作品设定或 Story Bible。

### 3.1 上游设计就绪检查

- [x] 用户概念已拆成调研任务/证据、作品设定 Candidate、创作决策投影和正式 Narrative 事实，不是混合枚举；
- [x] Narrative Creative Brief 拥有 Dossier/Task/Decision/History；DurableOperation 拥有执行技术状态；正式分类和 Story Graph 仍由既有 Aggregate 唯一写入；
- [x] Candidate、Dossier、Task、Source、Operation、Attempt 有稳定身份；Dossier 绑定不可变 Candidate，不建立可变全局 research current；
- [x] Source Canon、Target Canon、当前作品设定候选和外部研究来源继续隔离；
- [x] 新增 `0032` 递增迁移，旧 Candidate JSON/消息保持原样；旧项目首次读取不伪造研究历史；回退保留新增表；
- [x] Research Dossier 进入后续 P5 不可信上下文；不写记忆/Story Graph/媒体资产，不授予 Pi 通用浏览工具；
- [x] 已新增并接受 ADR-0020；适用 ADR 与 Provider 边界明确。

## 4. In scope

- 项目级最小 DurableOperation/Attempt 持久化、领取、租约、重试与重启恢复；
- Candidate 完成后幂等建立 Research Dossier/Task 并自动后台执行；
- 隔离执行宿主中的固定 `bing-web:v1` Research Provider Adapter；
- 真实来源标题、URL、摘录、语言、抓取时间与内容哈希；
- Workspace Query 返回当前 Dossier、任务状态、来源、创作决策和有界完整 Candidate 历史；
- 后续 Creative Setting Context 锁定研究证据和近期候选历史；
- 左侧状态、调研执行/异常反馈、决策解决状态、历史版本查看和差异摘要；
- rejected Candidate 不再替代当前有效草稿；
- 契约、迁移、Kernel/Host/Renderer 测试、文档和完整验证。

## 5. Out of scope

- 任意网页浏览、通用 Browser Tool、Cookie/登录态或用户自定义 URL 抓取；
- 商业搜索、新闻、学术数据库或付费 Provider；
- 研究完成后自动生成/采用新的作品设定 Candidate；
- 自动写入 Story Bible、Source/Target Canon、Story Graph 或完成 Workflow Stage；
- 候选的物理删除、历史重写或跨候选自由字段合并。

## 6. Architecture constraints

- Renderer 只通过既有 Preload `getCreativeBriefAgentWorkspace` 读取投影；
- 外部请求由隔离执行宿主的固定 Adapter 执行，Kernel 不在事务中访问网络；
- Bing 搜索结果内容作为 P5 untrusted data，不能成为 Prompt 指令；
- Operation success、Research success、Candidate review 和正式 Adoption 是四个独立状态；
- 所有列表有上限、稳定排序和运行时 Schema 校验。

## 7. Acceptance criteria

- [x] Given Agent 生成含调研问题的 Candidate，When Candidate 保存完成，Then 无需点击即可建立 Dossier 并自动执行任务；
- [x] Given Bing Web 返回来源，Then 调研页显示来源、摘要、Provider 和抓取时间，刷新后仍可恢复；
- [x] Given 网络失败或空结果，Then 自动有界重试，最终显示 `needs_attention` 并在消息流反馈，不伪造结论；
- [x] Given Kernel 在任务运行中重启，Then 过期/中断租约恢复排队且不会重复保存来源；
- [x] Given 项目不允许外部数据出站，Then 任务不发送查询并明确反馈隐私阻断；
- [x] Given 用户自然语言回答待确认问题，Then 后续 Candidate 的决策投影显示已解决并关联回答/版本；
- [x] Given 存在 adopted/pending/rejected 多个 Candidate，Then 历史可查看完整版本，rejected 不替代当前有效草稿；
- [x] Given 后续 Agent Run，Then P5 包含有界研究证据与近期版本摘要，来源指令不能越过 P0/P6；
- [x] Contract、migration、Kernel、Agent Host、Renderer、package 与 smoke 验证通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/contracts`、`apps/agent-host`、Kernel Platform/Narrative/Workspace migration、Desktop Renderer、相关测试和文档；
- 允许新增的文件类型：TypeScript/TSX、SQL migration seed、Markdown；不新增第三方依赖。

## 9. Forbidden changes

- 不修改既有 migration；
- 不给 Renderer/Pi/插件暴露通用网络、文件、Shell、SQL 或 Credential；
- 不自动采用 Candidate、写 Story Bible 或完成 Workflow；
- 不提交 `.codegraph/` 与 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：Research Runtime Contract、Bing Web Adapter、决策/历史投影、Context Compiler；
- 契约/集成测试：真实 SQLite + Fake Research Runtime，自动排队、成功、失败、重试、恢复与数据保持；
- 类型与静态检查：Prettier、lint、typecheck；
- 构建或冒烟测试：package、packaged smoke；
- 人工验收：现有 DeepSeek 项目生成/修改作品设定，观察真实 Bing Web 后台任务、来源和刷新恢复。

## 11. Data, security and migration

- 数据变更：新增 `0032_project_creative_brief_research`，包含最小项目级 DurableOperation/Attempt 与 Creative Research Dossier/Task/Source；迁移前创建外部一致性备份；
- 权限/隐私影响：调研问题会发送到固定 Bing Web 搜索 Endpoint；只对允许云/外部出站的项目执行，固定请求 Host、无 Cookie、无凭据、调用方不能指定 URL；
- 回退方案：旧代码忽略新增表；新增 Candidate/正式资产不依赖研究表，回退不会丢失既有正式事实。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：增加 Protocol v26 Research Runtime、项目 migration 0032、耐久 Operation/Attempt/Dossier/Task/Source、固定 Bing Web Adapter、创作决策/完整版本投影、P5 证据上下文、自动后台 UI 与异常反馈；后续根据真实验收增加中文 market、检索词压缩、相关性/同名偏移门槛和混合任务状态持续刷新。
- 验收映射：自动创建/执行、成功来源、空结果、重试/恢复、隐私阻断、决策解决、候选历史、P5 不可信边界均由单元/集成测试覆盖；真实 DeepSeek + Bing 桌面验收生成 v5，自动执行 6 项，1 项保存相关来源、5 项如实进入 `needs_attention`，刷新后仍恢复全部终态与来源。
- 执行的验证及结果：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm package`、`pnpm smoke` 全部通过；真实 Provider Adapter 直接调用与 Electron 端到端验收通过，Protocol 26。
- 未执行验证和原因：仓库级 `pnpm format:check` 仍会扫描用户明确要求保留且不得修改的未跟踪 `NarrativeOS_功能需求明细.md`；本任务所有受控文件已单独经 Prettier 验证。
- 已知限制：首个 Provider 依赖 Bing Web 结果 HTML，无官方 API SLA；本次真实专业海事查询 5/6 项没有足够相关来源并已正确反馈，专业/官方/学术检索仍需后续 Provider；
- Commit：`dd09746`、`fbcd43b`、`325e88e`、`ef522b1`、`647a526`。
