# TASK-0043 Workflow Catalog、Capability 与安全注册

状态：Done

## 1. Goal

建立一个可从项目 Artifact 安全导入、静态/运行时验证、人工审批依赖、不可变发布/撤销并按镜头能力要求解释匹配结果的 Execution Workflow Catalog，且任何导入、验证或发布动作都不会安装依赖或执行未知工作流。

## 2. Source requirements

- RPD 章节或需求 ID：图片/视频生成、ComfyUI 多工作流、分镜生产与安全执行；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0009、ADR-0012、ADR-0013、ADR-0017；
- 模块文档：`storyboard-shot-continuity-and-workflows.md`、`media-production-and-delivery.md`、`process-model.md`、`data-and-truth-model.md`、`domain-map.md`；
- 关联 Issue/Task：TASK-0029、TASK-0040～TASK-0042；后续由 TASK-0044～TASK-0046 消费。

## 3. Context

M2 已把 ShotPlan、CapabilityRequirement、Storyboard Panel/Timing、连续性和 StoryboardRelease 建成不依赖生成 Provider 的正式事实。当前尚无 Execution 拥有的 WorkflowProfile/Capability，也没有安全导入、依赖审批、运行时验证、撤销或可解释能力匹配。因此不能在不泄漏 ComfyUI 节点语义到 Production 的前提下启动生成 Operation。

本切片只建立 Execution 注册和选择边界。Workflow 作者图/API 图必须先进入项目 Artifact Store；目录记录结构化 Manifest、槽位、依赖、权限、验证报告和不可变 Profile Version。真实 ComfyUI 连接、耐久 Operation、Candidate 和 Adoption 分别留给 TASK-0044～TASK-0046。

### 3.1 上游设计就绪检查

- [x] 概念已正交拆分为 Production CapabilityRequirement、Execution Capability/Profile、Library 目录和项目 Binding，不使用 Workflow/Provider 混合枚举；
- [x] Execution 拥有 Capability、Workflow Import Candidate、Profile Version 和验证事实；Production 仍拥有 ShotPlan/Binding，Library 只拥有未来跨项目发布目录；
- [x] Workflow 使用稳定 profileId + 不可变 profileVersionId/version；输入输出槽和 Manifest 使用独立 schemaVersion；
- [x] source / target / current 不适用于工作流图；作者图与 API 执行图必须隔离，Profile 发布状态与 Runtime 健康状态必须隔离；
- [x] 新增迁移且不修改历史迁移；Profile 撤销只阻止新选择，不删除历史版本；Artifact 内容保持不可变；
- [x] Prompt、AI、记忆和 Story Bible 不被注册结果修改；后续 Operation 只能消费锁定 Profile/Capability/Artifact/Policy Snapshot；
- [x] ADR-0017 已固定事实所有权、安全注册、槽位、匹配和执行边界，无需新增 ADR。

## 4. In scope

- 扩展 Artifact Store 接纳经过 UTF-8 校验的 `.json` 文本 Artifact，并提供仅 Kernel 内部使用、按大小与哈希复验的受控 JSON 读取能力；
- 定义 `WorkflowImportCandidate`、`WorkflowValidationReport`、`WorkflowDependencyReview`、`ProviderCapabilitySnapshot` 和不可变 `WorkflowProfileVersion` 公共契约；
- 导入候选时解析并限制作者/API JSON 的大小、深度、节点数和基础形状，枚举节点类并验证逻辑槽路径，不执行图、不读取任意路径；
- 通过可信 `WorkflowRuntimeInspector` Port 校验 Runtime/节点/模型/版本/dry-run 证据；默认离线实现只返回阻断 Finding；
- 依赖逐项人工批准或拒绝；未锁定版本/哈希、未声明高风险权限、未通过 Runtime/dry-run 或存在未批准依赖时禁止发布；
- Profile 发布、撤销、查询 Catalog，以及将现有 Shot CapabilityRequirement 与已发布/健康 Profile 做硬过滤并返回稳定 reason code；
- 项目 SQLite migration、Command/Query、Audit/Outbox、幂等、Kernel protocol 和集成/契约/迁移测试；
- 更新模块文档和路线状态；不投入当前 Renderer 视觉重做。

## 5. Out of scope

- ComfyUI Endpoint、`/object_info`、`/prompt`、WebSocket/History、Credential Broker 或自动安装节点/模型；
- Durable Operation、Attempt、Lease、取消、对账、CompiledPrompt 或 ExecutableWorkflowSnapshot；
- ShotWorkflowBinding、GenerationIntent、Candidate、QA、Adoption、ShotAsset 或 StoryboardRelease 变更；
- 跨项目 Library Release、在线 Registry 下载、远端 Provider、多工作流软排序学习；
- 当前 Renderer UI 的重设计；本任务以公开契约和自动测试提供可验证后端能力。

## 6. Architecture constraints

- Workflow JSON、节点 ID、模型路径和 Provider 参数不能进入 ShotPlan 或 Narrative；
- Renderer/Main 不直接读取 Workflow Artifact、访问 SQLite/ComfyUI 或提交通用 IPC；
- 导入是 Candidate，验证不等于发布，发布不等于执行，执行成功也不等于 Candidate/Adoption；
- 自定义节点是代码依赖，默认拒绝；禁止自动安装、升级或执行；
- Artifact 读取必须限定项目、媒体类型、大小、受控相对路径与保存哈希；
- 参数槽只允许声明式路径、类型、范围和枚举映射，不执行脚本、模板、SQL、Shell、网络或文件路径表达式。

## 7. Acceptance criteria

- [x] 给定两个 active JSON Artifact，导入得到不可变 Candidate 和静态 Validation Finding；超大、过深、非法 JSON、非对象图、危险槽映射或未声明节点被稳定拒绝；
- [x] 导入和静态验证不会执行图、安装依赖、访问外部网络或把 JSON/绝对路径返回 Renderer；
- [x] 未锁定版本/哈希、未审批依赖、未声明高风险权限、Runtime 不兼容或 dry-run 未通过时，发布返回稳定依赖错误；
- [x] 可信 RuntimeInspector 通过且依赖全部批准后，可发布不可变 ProfileVersion；重复幂等键重放，同键不同意图冲突；
- [x] 撤销 Profile 后历史版本仍可查询，但新的 Capability Match 排除它并返回 `PROFILE_REVOKED`；
- [x] Capability Match 对 privacy、target media、控制项、尺寸、参考数和取消能力逐项硬过滤，并返回所有候选的 reason codes；无可用项返回 `WORKFLOW_CAPABILITY_UNAVAILABLE`；
- [x] 写操作在同一短事务持久化业务记录、Audit 和 Outbox；Profile、Artifact、项目归属由外键/运行时校验保护；
- [x] Contracts、Kernel 集成、SQLite migration、类型检查、lint、受影响构建与全仓测试通过。

## 8. Allowed changes

- 允许修改：`apps/kernel` 的 artifact/execution/组合根/迁移，`packages/contracts`，必要的 Desktop 具名桥接契约测试，相关 docs；
- 允许新增：Execution domain/application/ports/infrastructure、增量 migration、契约/单元/集成测试和模块文档。

## 9. Forbidden changes

- 不允许修改已提交 migration、旧 ScriptRelease/StoryboardRelease、Narrative/Visual/Shot 正式事实语义；
- 不允许引入 ComfyUI SDK、网络调用、运行时代码安装、通用 JSON IPC、通用 SQL/文件 API、新 npm 依赖；
- 不允许提交 `.codegraph/`、`NarrativeOS_功能需求明细.md`、开发缓存或生成 Artifact。

## 10. Validation

- 单元测试：Manifest/图限制、槽位解析、依赖/权限发布门禁、Capability Match；
- 契约/集成测试：Zod contract、真实 SQLite、Artifact JSON 导入/复验、Command/Query、Audit/Outbox、幂等与撤销；
- 类型与静态检查：`pnpm typecheck`、`pnpm lint`、`pnpm format:check`；
- 构建或冒烟测试：受影响包 build、全仓 test；
- 人工验收：通过 Kernel 公共请求创建/验证/发布/查询 Profile，不直接写数据库。

## 11. Data, security and migration

- 数据变更：`.json` 沿用既有 `text/plain` 存储枚举并在拥有模块做 JSON Schema/对象根校验；新增项目 Execution Workflow Catalog migration，历史表/版本不覆盖；
- 权限/隐私影响：JSON/备注均视为不可信数据；不回传原图，不记录密钥/路径/原始私密内容；远端/网络/任意文件/自定义 Endpoint 权限默认阻断且必须显式声明；
- 回退方案：旧代码可忽略新增表；已发布 Profile 可显式 revoke；Artifact 不因 Profile 撤销删除；数据库由既有迁移前备份机制保护。

## 12. Open questions

None。P0 首期 Profile 与其 Artifact 采用项目 Scope；跨项目 Library Catalog Release 和 Workspace Artifact Store 在后续独立 Task 评审，不在本任务建立跨库引用。

## 13. Completion evidence

- 修改摘要：Protocol v19 新增 7 个 Execution Workflow Command/Query 和严格 DTO；新增 Artifact JSON 受控读取、Workflow Candidate/Validation/Dependency Review/Profile/Capability Match 领域与服务、默认安全阻断 RuntimeInspector、项目 migration `0022_project_workflow_catalog`、幂等回执/Audit/Outbox、模块文档与迁移降级测试支持；Catalog Query 具有 limit、稳定排序和截断保护；
- 验收映射：契约/领域测试覆盖原始图与路径字段拒绝、深度/节点/槽/依赖门禁和全部 hard-filter reason；真实文件系统/SQLite 测试覆盖 JSON Artifact、幂等冲突、可信/不可用 Runtime、审批前发布失败、发布/撤销/历史查询、Kernel 具名边界、v21 迁移备份、Audit/Outbox/foreign key；
- 执行的验证及结果：本次变更范围 Prettier 通过；`pnpm lint` 通过；全工作区 `pnpm typecheck` 通过；`pnpm test` 通过（57 files / 224 tests）；`pnpm package` 通过；`pnpm smoke` 通过（Electron arm64 package、Protocol 19、Kernel 重启与既有 M1/M2 packaged flow）；`git diff --check` 通过；
- 未执行验证和原因：根命令 `pnpm check` 的 Prettier 阶段会扫描用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 并因其既有格式失败；已对 `apps/desktop`、`apps/kernel`、`packages/contracts` 和本次文档执行等价格式检查，其余 check 子项全部通过；
- 已知限制：默认 RuntimeInspector 有意返回 `unavailable`，真实 ComfyUI RuntimeInspector、Durable Operation、ShotWorkflowBinding、Candidate/Adoption 与跨项目 Library Release 分别属于 TASK-0044～TASK-0046/后续任务；当前 Renderer UI 未扩展；
- Commit：`e057361`、`47c899d`。
