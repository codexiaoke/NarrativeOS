# TASK-0079 Unified story workbench shell

状态：Completed

## 1. Goal

把当前按八个后端阶段切碎的故事页面重组为一个持续可理解的故事工作台：用户从固定内容目录进入作品设定、故事核心、人物、世界、故事线、剧情结构和场景，右侧 AI 始终围绕当前内容协作；Kernel 仍持有真实阶段、门禁、候选采用、版本和影响追踪。

## 2. Source requirements

- 用户确认的产品流程：项目 → 故事 → 剧情 → 剧本 → 导演分镜；故事模块是同一作品的持续创作空间，不是八个彼此割裂的表单或应用；
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019、ADR-0020；
- 工程规范：`frontend.md`、`ui-design-tokens.md`、`typescript.md`、`electron-security.md`、`ipc-contracts.md`；
- 关联 Task：TASK-0065～TASK-0068、TASK-0069～TASK-0078。

## 3. Context

现有 Renderer 把 ADR-0019 的八个 Kernel Workflow Stage 直接呈现为顶部主导航，并随 Stage 整体替换左侧目录、中间画布和右侧 Agent。用户因此必须先理解内部工作流才能找到作品内容；人物、世界、关系、待确认和版本分散在不同阶段的二级入口，故事线等页面还保留传统生成表单。该结构证明了工作流闭环，却没有形成面向创作者的统一工作台。

### 3.1 上游设计就绪检查

- [x] 内容目录与工作流阶段正交：目录回答“我要查看/创作什么”，Workflow 回答“当前产物能否确认并进入下游”；
- [x] Renderer 只拥有当前目录、视图和筛选等 UI 导航状态；正式内容、候选、门禁、版本和影响仍归 Kernel/Narrative；
- [x] 本任务不新增业务实体、词汇或公共模型身份，不建立第二 Story Bible；
- [x] Source/Target/Current、正式版本与 Candidate 继续沿用现有隔离，不因页面重组改变；
- [x] URL 表达故事目录位置；旧 `/projects/:id/story` 稳定落到故事总览，无数据库迁移；
- [x] Prompt、Agent、知识图谱和下游资产不改变写入规则；右侧 Agent 根据所选内容映射到既有受控阶段上下文；
- [x] ADR-0019 已定义 Kernel Workflow 与三栏工作台边界，本任务是 UI 信息架构收敛，无需新增 ADR。

## 4. In scope

- 删除顶部八阶段大型主导航，替换为紧凑的作品状态栏：作品标题、基线、总体进度、当前建议、待确认数量和当前阶段确认操作；
- 建立跨阶段稳定的左侧故事目录：故事总览、作品设定、故事核心、人物、世界、关系与规则、故事线、剧情结构、场景、待确认、诊断与影响、版本历史；
- 为目录增加可刷新/可分享的 URL 子路由；切换项目时保留同类故事目录，非法目录安全回退；
- 中间画布按内容目录组合已有正式投影、候选评审、图谱、时间线和剧情板；只在相关内容显示相关视图；
- 新增故事总览，汇总正式基线、内容数量、流程进度、当前建议、待确认和门禁状态；
- 集中提供待确认、诊断与影响、版本历史入口，复用现有 Candidate/Decision/Workflow 数据，不复制正式事实；
- 右侧保持连续 AI 协作区域，并根据当前内容选择对应的现有受控 Agent/阶段工具；
- 更新 Renderer 路由、布局、样式、测试和模块文档，并完成桌面回归。

## 5. Out of scope

- 改写八阶段 Kernel Definition、Gate Policy、Completion 或 Stage Candidate 契约；
- 补全 Storyline 的 StateDelta/Causal ChangeSet、把旧阶段表单全面改造成持久聊天；该领域能力另立后续 Task；
- 新增数据库 migration、公共 IPC 或万能 Agent CRUD；
- 自动采用候选、自动完成阶段或静默修改 Story Bible；
- 重做故事各内容画布的全部视觉细节。

## 6. Architecture constraints

- 内容目录是 Renderer 导航投影，不保存为项目事实；Workflow Stage 仍由 Kernel Query/Command 唯一拥有；
- 目录切换不得隐式 activate/complete Stage，不得因浏览内容触发正式写操作；
- 用户从某目录发起 AI 协作时，只能进入该内容映射的既有专业 Agent/Tool Policy；尚无专用聊天能力时明确展示限制；
- Candidate、Decision、Finding、版本和正式内容必须继续可区分；聚合页面只做只读引用；
- 使用 `@narrativeos/ui` Token 和系统字体，不新增平行 Token 或硬编码色值；
- 不提交密钥、项目数据、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 7. Acceptance criteria

- [x] 故事工作台顶部不再展示八个可点击的大阶段 Tab；用户无需理解内部阶段即可浏览全部故事内容；
- [x] 左侧永久目录包含 12 个已确认入口，并显示正式数量、待确认数或状态；切换入口不会重置整套工作台；
- [x] `/projects/:id/story/:section` 可刷新恢复，旧 story URL 打开故事总览，未知 section 被拒绝或安全回退；
- [x] 故事总览可看到标题/梗概、基线、实体/人物/地点/关系/事件/剧情/场景数量、流程进度、当前建议与门禁；
- [x] 人物、世界、关系与规则分别打开对应文字内容；故事线默认时间线，剧情结构默认剧情内容，场景显示场景规划；
- [x] 待确认集中展示当前 Creative Brief、Story Core、World Candidate/Decision 和各阶段 readiness，不把已采用/已拒绝项算作待确认；
- [x] 诊断与影响集中展示 Workflow Gate/Stale/Blocked 状态及安全说明；版本历史集中链接已有三类历史投影和当前基线；
- [x] 右侧 AI 区域保持同一位置，并按当前目录选择作品设定、故事核心、人物世界、故事线/剧情/场景或验证交接的现有受控能力；
- [x] 浏览目录不会调用 Activate/Complete/Adopt Command；只有明确确认或候选操作才写入正式状态；
- [x] Renderer 定向测试、路由测试、typecheck、lint、package 和桌面基本交互回归通过。

## 8. Allowed changes

- 允许修改 Desktop Renderer、Renderer 路由/测试、相关 UI 样式和模块文档；
- 允许新增纯 Renderer 组件/模型和 Markdown；不新增第三方依赖。

## 9. Forbidden changes

- 不修改旧 migration、Kernel Workflow Definition、领域命令或公共 Contract；
- 不让 Renderer 读取 SQLite、文件系统、密钥或外部 Provider；
- 不把 Workflow Run、聊天记录或前端 Store 当作故事事实真源；
- 不在浏览目录时静默推进阶段。

## 10. Validation

- 路由：旧 URL、12 个 section URL、非法 section、项目切换；
- Renderer：统一目录、总览聚合、内容画布映射、待确认/诊断/版本聚合、AI 能力映射与无隐式写入；
- 质量门禁：变更文件 Prettier、`pnpm test`、`pnpm typecheck`、`pnpm lint`、`pnpm package`；
- 桌面验收：使用当前《雾灯》项目逐项打开目录、刷新恢复、调用已有 AI 对话并确认正式数据不被浏览行为修改。

## 11. Data, security and migration

- 无数据库和公共 IPC 变化；URL section 仅是 Renderer 状态；
- 不扩大云出站、凭据和 Agent Tool 权限；右侧继续使用现有安全边界；
- 回退只需恢复旧 Renderer 布局，Kernel 数据与历史不受影响。

## 12. Open questions

- Storyline 的因果关系、状态变化与连续对话式 Agent 需要后续领域 Task 完成，本任务只把已有能力放回统一工作台。

## 13. Completion evidence

- 12 个目录 section 已进入 Renderer Router；旧 story URL、非法 section、项目切换和刷新恢复均有测试；
- 当前《雾灯》项目完成真实桌面回归：故事总览、人物文字档案、知识图谱、待确认、诊断与影响、版本历史均可打开，人物深链接刷新后保持；
- `pnpm test`：99 个 Test Files、387 个 Tests 全部通过；
- `pnpm typecheck`、`pnpm lint`、`pnpm package`、`pnpm smoke` 全部通过；
- 无数据库 migration、公共 IPC、Kernel Workflow Definition 或 Agent Tool 权限变化。
