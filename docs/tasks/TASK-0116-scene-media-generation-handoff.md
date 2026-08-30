# TASK-0116 场景图片与视频生成交接规格

状态：Completed

## 1. Goal

当一场戏已经有正式镜头、分镜板、时间规划和连续性检查结果后，普通用户可以直接问“这场戏现在能出图和视频了吗”“先把可以生成的关键画面准备好”。系统将正式创作事实编译成不可变、Provider 中立的场景生成交接规格，明确哪些单元可生成、还缺什么，以及外部图片或视频执行器必须接收和返回的稳定合同。

## 2. In scope

- Production Kernel 从正式 Shot Sequence、Shot Plan、Panel、Timing、连续性报告和项目交付设置编译场景生成交接规格；
- 每个生成单元锁定用途、媒介、画幅、时长、画面/表演/摄影/声音意图、参考需求、隐私要求和全部上游版本；
- 生成就绪度由确定性规则计算，缺少正式分镜、时间规划、连续性检查或必需参考时明确阻断；
- 规格持久化、可恢复、幂等且可追溯，不因外部 Provider 状态变化而漂移；
- 定义 Provider Adapter Port，由测试适配器验证图片和视频执行输入及技术输出；
- 项目绑定的自然对话工具和右侧“生成”面板展示生成准备状态、阻断项和生成单元。

## 3. Out of scope

- 绑定具体 ComfyUI 节点、云 Provider、模型 ID、密钥、URL 或计费策略；
- 自动安装节点、下载模型、提交付费任务或调用真实外部生成服务；
- 将执行成功直接视为候选采用、正式资产或发布完成；
- 在 Renderer、Preload 或 Electron Main 中编译领域规格。

## 4. Architecture constraints

- Production 拥有 Generation Intent、Capability Requirement 与不可变交接规格；Execution Adapter 只消费规格并返回经过校验的技术结果；
- Provider 节点 ID、模型参数和端点只能出现在 Execution 层的版本化 Profile/Snapshot，不进入领域合同；
- `local-only` 项目不得被交接给仅云端的 Adapter，也不得静默降级；
- 外部 job ID 只用于 Attempt 对账，不能成为项目事实主键；
- 规格只能引用已采用的正式内容，聊天文本和待确认候选不得参与编译；
- 用户输入测试必须是自然创作者表达，不包含工具名、阶段名、JSON、UUID、调用要求或测试说明。

## 5. Acceptance criteria

- [x] “这场戏现在能出图和视频了吗”返回当前生成准备状态和自然语言阻断项；
- [x] “先把这场戏可以生成的关键画面准备好”创建或复用同一不可变交接规格；
- [x] 规格完整锁定正式镜头、分镜、时间规划、连续性和项目交付设置；
- [x] 每个图片/视频单元具有稳定语义、能力要求、参考要求、隐私约束和预期输出；
- [x] 缺少正式上游、连续性失败/未知或 Shot 合同未就绪时不得标记可执行；
- [x] 同一输入与编译器版本得到相同内容哈希，幂等重试不创建重复事实；
- [x] 测试 Adapter 能分别接收图片和视频单元，并拒绝能力、隐私或输出不匹配；
- [x] 外部执行结果不会自动写成正式素材或改变故事、剧本、镜头与分镜；
- [x] 右侧生成面板不展示 UUID、原始 JSON、Provider 参数、密钥或内部错误；
- [x] Contract、Kernel、Adapter、Gateway、Component、全量检查、打包、Smoke 与真实打包 Electron 自然创作验收通过。

## 6. Allowed changes

- Production Generation Handoff 合同、领域、应用、持久化、迁移与测试；
- Execution Provider Adapter Port 与测试适配器；
- Kernel Protocol、Main 项目工具、Preload 具名能力与右侧生成投影；
- 相关架构/模块文档与本 Task Spec。

## 7. Validation

- Contract：严格 Schema、数量/文本上限、Provider 字段隔离、隐私与能力约束；
- Kernel：正式上游解析、阻断规则、内容哈希、幂等、恢复、过期与审计；
- Adapter：图片/视频能力匹配、local-only 边界、技术输出校验、无领域写入；
- Gateway：普通集数/场次与自然表达，不向用户暴露内部标识；
- Component：准备状态、阻断项、图片/视频单元和刷新；
- 全量：`pnpm check`、`pnpm package`、`pnpm smoke` 与真实打包 Electron 自然创作验收。

## 8. Completion evidence

- 已完成 Provider 中立生成交接合同、确定性编译、SQLite 持久化、幂等与过期规则、图片/视频 Adapter 边界和自然对话工具。
- 右侧“生成”提供场景选择及“准备 / 规格 / 历史”，展示生成单元、阻断项与版本历史，不暴露内部 ID、原始 JSON 或 Provider 参数。
- 自动测试使用“第一场现在能出关键画面和视频了吗？还缺什么就直接告诉我。”并拒绝工具名、工作流、JSON、UUID 和验收话术。
- `pnpm check`（122 个测试文件、560 个测试）、`pnpm package`、`pnpm smoke` 全部通过；最新打包 Electron 中完成项目切换、场景选择和三个生成页签的真实点击检查。当前 DeepSeek Profile 未配置凭据，因此没有伪造外部模型成功；缺凭据时自然问题被正确保留并引导到模型设置。
