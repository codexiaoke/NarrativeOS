# TASK-0113 自然对话导演与场面调度候选

状态：Completed

## 1. Goal

正式剧本场景完成后，普通用户可以直接说“第一场我想拍得克制一点，先别解释幽灵船”“这版拍法可以，就按这个来”等自然表达。系统启动受限的结构化导演子 Agent，生成可阅读、可放弃、可要求重写的导演与场面调度候选；只有用户明确采用后，Production Kernel 才把候选原子转换为正式 DirectingProfile、SceneDramaticAnalysis、StagingPlan 与 CoveragePlan，为后续 ShotPlan、Storyboard 和图片/视频生成提供稳定上游。

## 2. Context

Kernel 已拥有正式 DirectingProfile、SceneDramaticAnalysis、StagingPlan 与 CoveragePlan，以及 DSH 结构化子 Agent Runtime，但当前导演方案只能由技术表单直接写入正式版本。分镜工作台因此只能提示缺少导演方案，主对话无法替用户完成这一步；如果让 Main 或 Renderer 连续调用四个正式写命令，会绕过 Candidate/Adoption 边界，并可能留下部分写入。

## 3. In scope

- Production 拥有耐久的 Scene Directing Agent Run、Attempt、Candidate、Review 与 Adoption；
- Candidate 锁定正式 ScriptRelease、Script Scene、VisualBibleRelease、DeliveryBriefRelease、Directing Knowledge Binding/Vocabulary/Rule Pack 和采用基线；
- 子 Agent 只接收有界的场景动作、对白、节拍、人物/道具/地点、视觉设定和导演知识摘要；用户/导入文本始终作为不可信数据；
- 子 Agent 输出使用受控索引和枚举，Kernel 将其解析为稳定 Story/Script/Cinematic Concept 引用，不让模型生成 UUID；
- 单一 Adopt Command 在一个 Kernel 事务内创建或推进 DirectingProfile、SceneDramaticAnalysis、StagingPlan 与 CoveragePlan，并记录候选、采用、ChangeSet、Impact、Audit 与 Outbox；
- 项目绑定的 DSH 工具按自然场次启动候选，并在用户明确表达时采用或放弃当前有效候选；
- 右侧“制作 → 待确认”展示拍摄思路、视点、戏剧目标、人物走位、覆盖策略、风险与待决定问题；
- 右侧“分镜 → 镜头”在采用后读取正式导演上游，不把候选误当正式 ShotPlan。

## 4. Out of scope

- 创建 ShotPlan、ShotSequence、Storyboard Panel/Timing；
- 图片、视频、声音或 ComfyUI/Provider 执行；
- 自动采用、无确认写入或自由 JSON 编辑；
- 修改正式剧本、故事事实或 Visual Bible；
- 多场景批量导演候选与局部合并。

## 5. Architecture constraints

- Candidate 和正式 Directing 事实均由 Production Kernel 拥有；DSH Session、Main、Preload 和 Renderer 不是真源；
- 生成与采用是不同 Command 和状态机；生成完成不得改变正式版本或下游新鲜度；
- Adopt 时重新验证候选状态、锁定上游、expected-current 和场景归属，失败不得产生部分正式版本；
- Agent Runtime 只执行不可变输入并返回结构化输出，不访问数据库、项目文件、密钥或通用业务写工具；
- DSH Tool 能力已固定项目，Schema 不接收 Project ID、Scene ID、Candidate ID、Profile ID 或其他 UUID；
- 公共协议、进程边界和持久化输入均严格运行时校验；日志不保存原始场景正文、Prompt 或凭据；
- UI 不展示 UUID、原始 rationale、模型上下文、内部状态名或英文 Kernel 错误。

## 6. Acceptance criteria

- [x] “第一场我想拍得克制一点，先别解释幽灵船”可启动第 1 场导演子 Agent，并立即返回“生成后进入待确认”；
- [x] 子 Agent 输出形成耐久 pending Candidate，应用重启后仍可查看；
- [x] Candidate 包含拍摄思路、视点、节奏/声音原则、场景目标/冲突/价值转变、逐节拍策略、人物位置/移动和覆盖单元；
- [x] 模型不能提交 UUID、Cinematic Concept ID 或任意正式命令字段；Kernel 负责受控解析与稳定引用；
- [x] “这版第一场的拍法可以”只采用当前第 1 场 actionable Candidate，并原子创建四类正式导演版本；
- [x] “这个方向不要了”可放弃候选且不改变任何正式 Directing 版本；
- [x] 上游变化、正在生成、无候选、候选过期、并发采用和非法输出均返回清楚中文且不部分写入；
- [x] 右侧待确认可阅读候选、采用、放弃；正式分镜工作台只在采用后显示导演方案已就绪；
- [x] 测试提示词使用普通创作者表达，不使用“必须调用工具”“返回 JSON/UUID”等指导性提示；
- [x] 契约、真实 SQLite 集成、Gateway、Component、全量检查、打包、Smoke 和真实打包 Electron 验收通过。

## 7. Allowed changes

- Production Directing Agent 合同、领域、应用、持久化、迁移与测试；
- Kernel Command/Query 注册和内部 Agent Runtime 编排；
- Desktop Main 项目工具、Preload 具名能力、右侧 Candidate 投影与测试；
- Protocol version、模块文档和本 Task Spec。

## 8. Forbidden changes

- 不让 Renderer/Main/DSH 直接写 SQLite 或拥有候选；
- 不用四个独立 IPC/Tool 写命令模拟 Adopt；
- 不把生成成功当作采用成功；
- 不自动选择或安装外部 Workflow、模型和节点；
- 不把人物名、数组位置、镜号或模型生成值当作稳定 ID；
- 不通过关闭检查、弱化 Schema 或跳过迁移测试完成任务。

## 9. Validation

- Contract：严格 Schema、非法自由字段、大小上限、协议信封和错误响应；
- Kernel integration：Run/Attempt/Candidate 持久化、重启恢复、上游锁定、Reject 无副作用、Adopt 原子性/幂等/并发/过期与 Audit/Outbox；
- Agent adapter：自然场景上下文、无 UUID 输出、结构化工具调用、非法输出失败且不创建 Candidate；
- Gateway：自然场次解析、启动、采用、放弃、项目能力和内部 ID 隐藏；
- Component：待确认候选、运行状态、失败/过期、操作按钮和正式状态刷新；
- 全量：`pnpm check`；
- 桌面：`pnpm package`、`pnpm smoke` 与真实打包 Electron；真实提示使用普通创作表达。

## 10. Data, security and migration

- 新增 project migration，保存 Scene Directing Agent Run、Attempt、Candidate、Adoption、Command receipt、Audit 与 Outbox；
- Prompt/Context 正文保持有界，候选保存结构化内容和内容哈希，不保存凭据、绝对路径或模型思考；
- 外部 Provider 继续遵守 Project Privacy、明确出境批准和 CredentialRef；
- 回退时旧版本可忽略新增表；已采用的正式 Directing 版本保持可读，不删除或改写。

## 11. Completion evidence

- 已完成导演候选的契约、Kernel 持久化与原子采用、受限子 Agent、自然语言工具、Preload 和右侧待确认/正式投影。
- 自然创作者提示覆盖启动、采用与放弃；测试显式拒绝工具名、JSON、UUID 和验收指令进入用户提示。
- `pnpm check`、`pnpm package`、`pnpm smoke` 通过，并在打包 Electron 中完成项目切换、候选审阅和正式状态恢复检查。
