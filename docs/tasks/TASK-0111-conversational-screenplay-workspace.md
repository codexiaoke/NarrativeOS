# TASK-0111 自然对话分集剧本与连续对白工作台

状态：Completed

## 1. Goal

故事交接完成后，普通用户可以直接说“先把第一集写出来”“继续写剩余分集”“这版第一集可以采用”等自然表达，主 Agent 负责调用受限 Screenplay Agent 或显式评审命令；正式剧本仍只在用户采纳候选后写入。右侧“剧本”模块直接展示每集状态、正式场景、动作、对白、表演节拍与对白互动，而不是只展示剧情契约或版本计数。

## 2. Context

Kernel 已拥有耐久 Screenplay Agent、逐集 Candidate、Generation Batch、显式 Adopt/Reject、StructuredScriptVersion 与连续对白/表演语义；Preload 也已暴露具名能力。当前缺口是主 DSH 只有剧本只读工具，无法用自然对话启动或评审逐集剧本；新项目空间的“剧本 → 场景”仍误用 Plot Scene Contract，用户看不到正式动作和对白。

## 3. In scope

- 项目绑定的 DSH 工具按自然集数启动单集 Screenplay Agent；
- 项目绑定的 DSH 工具启动剩余已规划分集的耐久批次；
- 用户明确表达采用或放弃时，DSH 工具解析当前分集待确认 Candidate 并调用正式 Adopt/Reject；
- 工具不接收 Project ID、Episode Contract ID、Candidate ID 或 Script ID；
- “剧本 → 分集”组合 Plot 与 Screenplay Episode 状态；
- “剧本 → 场景”读取当前正式 Structured Script，并顺序展示动作、对白、表演节拍和互动提示；
- 正式人物名由同一 StoryBaseline 的 World State 投影，不把角色 ID 暴露给用户；
- 候选继续集中显示在“制作 → 待确认”。

## 4. Out of scope

- 修改 Structured Script、Screenplay Agent 或连续对白公共 Schema；
- 自动采纳候选或自动完成故事阶段；
- Renderer 直接保存剧本；
- 配音、口型、镜头或媒体生成；
- 自由文本局部合并。

## 5. Architecture constraints

- DSH 只获得项目绑定的具名 Tool，Kernel 继续负责上游交接、隐私、并发、候选和采用门禁；
- Main 只把用户集数解析为 Kernel 查询得到的 Episode Contract，不保存剧本业务状态；
- 模型 Profile 解析与故事阶段子 Agent 使用同一 Workspace 配置链；
- 查询结果有界，场景/元素数量超过展示预算时明确截断；
- 所有模型输出仍为 Candidate，用户自然语言中的明确采用意图才可触发 Adopt Command。

## 6. Acceptance criteria

- [x] “先把第一集写出来，动作和对白克制一点”可以启动第 1 集 Screenplay Agent；
- [x] “把剩下已经规划好的分集继续写完”可以启动剩余分集批次；
- [x] “这版第一集可以采用”只采用当前第 1 集的有效待确认 Candidate；
- [x] 没有交接、集数不存在、正在生成、无待确认候选或候选过期时返回清楚中文错误且不写入；
- [x] 工具输入 Schema 不含项目、分集合同、候选或版本 UUID；
- [x] 分集页显示每集 planned/generating/reviewable/draft/failed 的用户文案；
- [x] 场景页显示正式剧本的动作、人物对白、情绪/表达、停顿/反应和打断/重叠；
- [x] UI、工具结果不显示 UUID、rationale、原始 JSON 或完整模型上下文；
- [x] 测试提示词使用普通创作者表达，不使用“必须调用某工具”的指导性文案；
- [x] 全量检查、打包、Smoke 和真实打包 Electron 完成。

## 7. Allowed changes

- Desktop Main 项目工具 Gateway 与新 Screenplay Tool Service；
- Desktop 项目空间 Model/Renderer 与测试；
- Narrative 模块文档与本 Task Spec。

## 8. Forbidden changes

- 不修改 Kernel 领域规则、数据库或正式剧本 Schema；
- 不新增 Main/Renderer 第二套 Candidate 或剧本存储；
- 不在没有用户明确采用意图时调用 Adopt；
- 不以技术 ID 作为用户交互入口。

## 9. Validation

- Gateway：自然用户指令、集数解析、批次、采用/放弃、无效状态和 ID 隐藏；
- Component：分集状态、动作/对白/表演/互动、空状态、滚动；
- 全量：`pnpm check`；
- 桌面：`pnpm package`、`pnpm smoke` 和真实打包 Electron；
- 若真实 Provider 未配置，只验证真实用户提示的门禁与设置引导，不伪造模型成功。

## 10. Data, security and migration

- 数据变更：None；
- 权限/隐私：沿用项目 Capability、Project privacy 与 Workspace Provider Profile；
- Migration：None；
- 回退：移除 Main 工具编排和只读 UI 投影，不影响已存在的 Screenplay Run/Candidate/Script 数据。

## 11. Completion evidence

- 实现提交：`9634cd8 feat(desktop): orchestrate screenplay drafts through chat`、`b38eedb feat(desktop): present formal screenplay workspace`；
- Gateway 回归：22 项通过，覆盖自然集数解析、单集/剩余分集启动、采用/放弃、无效状态、过期候选与内部 ID 隐藏；
- 项目空间 Model/Component：25 项通过，覆盖全部分集状态、正式动作/对白/表演节拍/互动、空状态与有界展示；
- 全量检查：`pnpm check` 通过，共 107 个测试文件、485 项测试；
- 桌面验证：`pnpm package`、`pnpm smoke` 通过，Smoke Protocol v39；
- 真实打包 Electron 验收：重启后项目和会话仍在；在“DeepSeek 推理验收”项目中切换“剧本 → 分集/场景”，确认正式草稿、待规划状态、动作、对白、情绪、表达、停顿与制作提示可读且长内容可滚动；
- 真实用户提示验收：输入“先把第一集写出来，动作和对白都克制一点，别急着解释幽灵船。”；当前 Workspace 未配置 DeepSeek 凭据，应用立即打开完整 Provider 设置，而非静默失败；关闭设置后原始输入仍被保留，可在补齐凭据后直接继续。
