# TASK-0114 自然对话镜头设计候选

状态：Completed

## 1. Goal

正式剧本与场面导演方案完成后，普通用户可以直接说“第一集第一场别切太碎，先用一个长镜头跟着他进档案室”“这版镜头顺序可以”等自然表达。系统启动受限的镜头设计子 Agent，生成一整场可阅读、可放弃、可要求重写的镜头拆解候选；只有用户明确采用后，Production Kernel 才原子创建正式 ShotPlanVersion 与 ShotSequenceVersion，为分镜面板、连续性、图片和视频生成提供稳定输入。

## 2. In scope

- Production 持久化 Scene Shot Agent Run、Attempt、Candidate、Review 与 Adoption；
- Candidate 锁定正式 Script、Directing、Visual Bible、Delivery 与 Directing Knowledge 上游以及当前镜头基线；
- 子 Agent 接收有界的场景动作、对白、节拍、戏剧分析、走位、覆盖单元、视觉设定、交付规格和导演知识摘要；
- 模型输出使用受控数组索引与枚举，Kernel 解析为正式 Beat、Action、Dialogue、Coverage、Entity、Look、Anchor 与 Cinematic Concept 引用，不让模型生成 UUID；
- Candidate 包含有序镜头、叙事目的、情绪目标、表演、机位与运动、时长、声音、连续性、生成媒介/控制能力以及锁定/变化/降级策略；
- 单一 Adopt Command 在一个 Kernel 事务内创建全部 ShotPlanVersion 和 ShotSequenceVersion，并记录 Candidate、Adoption、ChangeSet、Impact、Audit 与 Outbox；
- 项目绑定的 DSH 工具按普通集数与场次启动、读取、采用或放弃镜头候选；
- 右侧“制作 → 待确认”展示镜头候选，右侧“分镜 → 镜头”只展示采用后的正式镜头顺序。

## 3. Out of scope

- 创建 Storyboard Panel、Timing、Animatic 或 StoryboardRelease；
- 调用图片、视频、声音、ComfyUI 或外部 Provider；
- 自动采用、自由 JSON 编辑、让 Main/Renderer 连续调用正式 Shot 命令；
- 拆分/合并已有单镜头和跨场批量生成。

## 4. Architecture constraints

- Candidate 和正式镜头事实均由 Production Kernel 拥有，DSH Session、Main、Preload 和 Renderer 不是真源；
- 生成与采用必须是不同状态转换，生成完成不得改变正式 ShotPlan 或 ShotSequence；
- Adopt 时重新验证 Candidate 状态、锁定上游、当前镜头基线、场景归属和完整 Coverage，失败不得留下部分镜头；
- Agent Runtime 只执行不可变输入并返回结构化输出，不访问数据库、项目文件、密钥或正式写工具；
- DSH Tool 固定项目，参数只接收普通集数、场次、用户创作要求和明确审阅决定，不接收 Project/Scene/Candidate/Shot ID；
- UI 不展示 UUID、原始 rationale、模型上下文、内部状态名或英文 Kernel 错误。

## 5. Acceptance criteria

- [x] “第一集第一场别切太碎，先用一个长镜头跟着他进档案室”能启动镜头设计子 Agent，并立即说明生成后进入待确认；
- [x] Run 与 Candidate 可恢复，应用重启后右侧仍能看到运行、失败或待确认状态；
- [x] 候选完整覆盖必拍 Coverage Unit 和正式剧本锚点，且每个镜头具有画面、表演、声音、时间、连续性与生成规格；
- [x] 模型不能提交 UUID、Shot ID、Sequence ID、Look ID、Concept ID 或正式命令字段；
- [x] “这版第一场的镜头可以”只采用当前 actionable Candidate，并原子创建全部正式 ShotPlan 与一个 ShotSequence；
- [x] “第一场这个镜头方向不要了”只放弃候选，不改变正式镜头版本；
- [x] 上游或镜头基线变化、正在生成、无候选、候选过期、并发采用和非法输出均返回清楚中文且不部分写入；
- [x] 右侧待确认可读候选并采纳/放弃，正式镜头工作台只在采用后更新；
- [x] 所有用户输入测试使用普通创作者表达，不包含工具名、阶段名、JSON、UUID 或系统指令；
- [x] Contract、真实 SQLite、Agent Adapter、Gateway、Component、全量检查、打包、Smoke 和真实打包 Electron 验收通过。

## 6. Allowed changes

- Production Shot Agent 合同、领域、应用、持久化、迁移与测试；
- ShotContractsService 的受控原子 Candidate Adoption；
- Kernel Protocol、Agent Runtime 编排、Main DSH Tool、Preload 具名能力和右侧投影；
- 相关架构/模块文档与本 Task Spec。

## 7. Validation

- Contract：严格 Schema、数量/文本上限、非法自由字段、协议和错误响应；
- Kernel：运行恢复、Candidate 持久化、Coverage/引用解析、Reject 无副作用、Adopt 原子性/幂等/并发/过期与审计；
- Agent：有界自然场景上下文、无 UUID 输出、非法输出失败且不创建 Candidate；
- Gateway：普通集数/场次启动与审阅，内部 ID 不外泄；
- Component：候选、运行/失败/过期、采纳/放弃和正式镜头刷新；
- 全量：`pnpm check`、`pnpm package`、`pnpm smoke` 与真实打包 Electron 自然创作验收。

## 8. Completion evidence

- 已完成镜头设计候选的契约、持久化、受限执行、完整 Coverage 校验、原子采用与审阅投影。
- Gateway 只接收集数、场次和自然创作要求；用户提示测试显式排除工具名、JSON、UUID 和系统指令。
- `pnpm check`、`pnpm package`、`pnpm smoke` 通过，并在打包 Electron 中验证正式场景与镜头工作台恢复。
