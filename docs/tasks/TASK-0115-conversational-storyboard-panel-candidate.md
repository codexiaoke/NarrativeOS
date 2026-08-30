# TASK-0115 自然对话分镜板候选与生成前检查

状态：Completed

## 1. Goal

正式镜头顺序完成后，普通用户可以直接说“给第一场画一版分镜草图，动作转折多留两张”“这版分镜可以，继续检查连续性”等自然表达。系统启动受限的分镜板子 Agent，为整场镜头生成可阅读、可放弃、可要求重写的 Panel 与 Timing 候选；只有用户明确采用后，Production Kernel 才写入正式分镜板，并能继续完成确定性的连续性检查、预演时间线与可发布制作规格。

## 2. In scope

- Production 持久化 Storyboard Panel Agent Run、Attempt、Candidate、Review 与 Adoption；
- Candidate 锁定正式 Shot Sequence、Shot Plans、Script、Directing、Visual Bible 与 Delivery 上游；
- 子 Agent 接收有界镜头目的、画面/表演、摄影、剪辑、声音、连续性、时长与生成能力合同；
- 模型只输出每个镜头的关键画面位置、画面类型、动作状态、构图意图、字幕和 Timing，不生成 UUID、正式版本或 Artifact 引用；
- Candidate 必须覆盖镜头顺序中的每个 occurrence，并为每个镜头提供至少一个可生成 Panel；
- 单一 Adopt Command 原子创建全部 Storyboard Panel Version 与 Timing Plan Version；
- 项目绑定的 DSH 工具按普通集数与场次启动、读取、采用或放弃候选；
- 右侧“制作 → 待确认”展示分镜板候选，右侧“分镜 → 分镜板”只展示采用后的正式内容；
- 采用后可由 Kernel 运行确定性连续性检查，并为后续图片、视频生成提供锁定版本和问题清单。

## 3. Out of scope

- 直接调用图片、视频、声音、ComfyUI 或外部 Provider；
- 自动采用候选、自动忽略连续性失败或自动发布 Storyboard Release；
- 让模型生成文件路径、Artifact ID、Panel ID、Shot ID 或任意正式命令字段；
- 最终剪辑、口型、音乐和 NLE 时间线。

## 4. Architecture constraints

- Candidate 与正式 Panel/Timing 均由 Production Kernel 拥有，DSH Session、Main、Preload 与 Renderer 不是真源；
- 生成与采用是两个独立状态转换，生成成功不得修改正式分镜板；
- Adopt 必须重新验证 Candidate 状态、锁定上游、当前镜头基线、场景归属和完整 occurrence 覆盖，失败不得部分写入；
- Agent Runtime 只执行不可变输入并返回结构化输出，不访问数据库、项目文件、密钥或正式业务写工具；
- DSH Tool 固定项目，参数只接收普通集数、场次、自然创作要求与明确审阅决定；
- UI 不展示 UUID、原始 rationale、模型上下文、内部状态名或英文 Kernel 错误。

## 5. Acceptance criteria

- [x] “给第一场画一版分镜草图，动作转折多留两张”能启动分镜板子 Agent，并说明完成后进入待确认；
- [x] Run 与 Candidate 可恢复，应用重启后右侧仍能看到运行、失败或待确认状态；
- [x] 候选覆盖正式镜头顺序中的每个 occurrence，Panel 帧位置合法且同一镜头严格递增；
- [x] 每个 Panel 具有画面类型、动作状态、构图/景别、字幕、剧本锚点与生成前用途；
- [x] 模型不能提交 UUID、Artifact、正式 Panel/Timing 版本或命令字段；
- [x] “这版第一场的分镜可以”只采用当前 actionable Candidate，并原子创建正式 Panel 与 Timing；
- [x] “第一场这版分镜不要了”只放弃候选，不改变正式分镜版本；
- [x] 上游或镜头基线变化、无候选、候选过期、并发采用和非法输出返回清楚中文且不部分写入；
- [x] 右侧待确认可读候选并采纳/放弃，正式分镜板只在采用后更新；
- [x] 连续性检查基于采用后的正式 Panel/Timing 和 Shot 版本，不基于聊天或候选；
- [x] 所有用户输入测试使用普通创作者表达，不包含工具名、阶段名、JSON、UUID 或系统指令；
- [x] Contract、真实 SQLite、Agent Adapter、Gateway、Component、全量检查、打包、Smoke 与真实打包 Electron 验收通过。

## 6. Allowed changes

- Production Storyboard Panel Agent 合同、领域、应用、持久化、迁移与测试；
- StoryboardPanelsService 的受控原子 Candidate Adoption；
- Kernel Protocol、Agent Runtime、Main DSH Tool、Preload 具名能力与右侧投影；
- 相关架构/模块文档与本 Task Spec。

## 7. Validation

- Contract：严格 Schema、数量/文本上限、非法自由字段、协议与错误响应；
- Kernel：运行恢复、Candidate 持久化、引用解析、Reject 无副作用、Adopt 原子性/幂等/并发/过期与审计；
- Agent：有界自然镜头上下文、无 UUID 输出、非法输出失败且不创建 Candidate；
- Gateway：普通集数/场次启动与审阅，内部 ID 不外泄；
- Component：候选、运行/失败/过期、采纳/放弃、正式分镜板刷新与连续性状态；
- 全量：`pnpm check`、`pnpm package`、`pnpm smoke` 与真实打包 Electron 自然创作验收。

## 8. Completion evidence

- 已完成分镜板候选的契约、持久化、受限执行、完整镜头覆盖、Panel/Timing 原子采用和连续性检查。
- 自然创作提示贯穿启动、采用、放弃和连续性检查；测试拒绝把工具调用或结构化协议写进用户提示。
- `pnpm check`、`pnpm package`、`pnpm smoke` 通过，并在打包 Electron 中验证“分镜板 / 镜头 / 连续性”切换与重启恢复。
