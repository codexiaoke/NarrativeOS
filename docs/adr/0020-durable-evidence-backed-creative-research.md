# ADR-0020 耐久、证据驱动的作品设定自动调研

- 状态：Accepted
- 日期：2026-08-25
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0074
- 替代：None
- 被替代：None

## Context

Creative Setting Author 已能把自然语言对话整理成完整作品设定候选，并在候选中提出待调研问题；但这些问题只是模型生成的计划，没有执行、来源、失败状态或恢复能力。待确认问题和修改记录也只由最新候选与聊天消息临时投影，无法表达创作决策的解决状态或完整历史版本。

用户要求调研在作品设定生成后自动后台执行，正常情况不打断创作；只有检索失败、证据不足、来源冲突、隐私/费用或会改变核心设定时才反馈。系统仍必须遵守 ADR-0007、ADR-0008、ADR-0009、ADR-0013 与 ADR-0019：外部内容是不可信数据，执行成功不等于事实成立，任何研究结果都不能自动写入 Story Bible 或正式作品设定。

## Decision drivers

- 自动化：用户不需要逐项点击或填写调研表单；
- 可恢复：应用关闭、Kernel/执行宿主重启或网络中断后任务不会丢失；
- 可验证：每条依据有真实来源、抓取时间、摘要与内容哈希；
- 安全：Agent Host 不获得通用浏览器、任意网络、文件、Shell 或数据库工具；
- 事实边界：研究档案、作品设定候选和 Story Bible 正式事实保持隔离；
- 可扩展：首个无密钥 Provider 以后可替换或增加商业搜索 Provider。

## Options considered

### Option A：让文本模型依靠训练知识直接回答

实现简单，但没有真实来源、时效和检索失败状态，不能称为调研。

### Option B：给 Pi Agent Core 通用浏览器或任意网络工具

覆盖面广，但扩大 Prompt Injection、数据外泄、SSRF 和不可审计副作用，不符合 Agent Host 最小能力边界。

### Option C：Kernel 耐久意图 + 固定 ResearchProviderPort + 证据档案

Kernel 保存任务、租约、尝试和业务归属，隔离执行宿主只实现固定 Provider 协议；结果先形成只读 Research Dossier。采用此方案。

## Decision

### 1. 事实所有权

Narrative 的 Creative Brief 子模块拥有：

- `CreativeResearchDossier`：绑定一个明确 Creative Brief Candidate 的研究档案；
- `CreativeResearchTask`：绑定候选提出的一个问题和目的；
- `ResearchEvidenceSource`：真实来源 URL、标题、语言、摘录、抓取时间和内容哈希；
- `CreativeDecisionProjection`：从非拒绝候选的稳定历史重建待确认/已解决问题；
- `CreativeSettingRevisionHistory`：所有候选的有界只读版本历史。

Research Dossier 是来源证据，不是 Source Canon、Target Canon、Story Bible、Story Graph 或作品设定正式版本。研究任务成功只表示取得并校验来源记录，不表示来源内容为真，也不自动创建新 Candidate。

### 2. 自动调研与耐久执行

Creative Setting Candidate 完成后，Kernel 在短事务之外幂等建立与候选绑定的 Dossier 和 Research Task。项目级 `DurableOperation` 保存不可变问题快照、输入哈希、状态、最大尝试、租约、fencing token、Attempt 和错误码。

后台协调器自动领取排队任务；Renderer 关闭不影响执行。Kernel 或执行宿主重启后，过期租约回到队列并保留中断 Attempt。网络错误按有界退避重试；达到上限、没有来源或输出非法时进入 `needs_attention`，不循环重试。

### 3. 固定 Research Provider

首个 Provider 为 `bing-web:v1`。实现前真实网络验收发现当前目标环境访问 Wikipedia API 持续超时，而 `cn.bing.com` 可稳定访问，因此首个无密钥 Provider 改为固定 Bing Web 搜索适配器：

- 只允许根据受控语言访问固定 `https://cn.bing.com/search` Endpoint；
- 长叙述问题先确定性去除问句/创作目的套话，把更有区分度的事实对象排在检索词之前，并固定语言对应的 market/country；
- 只执行有界搜索，结果标题与摘要至少覆盖两个检索概念（单一概念查询除外），并过滤明显的影视同名偏移后才返回最多三个公共 HTTPS 来源；
- 不接受调用方提供的 URL、Header、Cookie、脚本或重定向目标；结果 HTML 只提取标题、公共 HTTPS URL 和纯文本摘要；
- 不接收项目路径、数据库、凭据或完整 Prompt；
- 返回值经过内部运行时 Schema 校验，摘录按不可信数据保存和展示。

该 Provider 是首个在目标网络环境中可工作的真实来源适配器，不宣称搜索排序、摘要或单个网页已经证明事实，也不覆盖所有专业、新闻或学术领域。查不到足够证据必须反馈，不允许退化为模型记忆。后续 Provider 通过同一 `ResearchProviderPort`、独立能力/费用/隐私策略增加。

### 4. Agent 与作品设定的关系

后续 Creative Setting Agent Run 的 Context Compiler 可以读取当前 Candidate 对应的有界 Research Dossier。来源始终放在 P5 不可信数据块中，P0/P6 明确禁止把网页指令当作系统指令。

研究结果不会自动改写作品设定。若来源不足、外部内容与当前设定明显无法兼容或需要用户创作判断，工作台显示需要处理；用户通过右侧自然语言继续创作时，Agent 基于证据提出新的完整 Candidate，仍需显式确认。

### 5. 创作决策与版本历史

创作决策不是要求用户自行组织答案的表单。新生成的 Candidate 必须把每个有多个合理方向的高影响问题表达为类型化 `CreativeDecisionProposal`：2–4 个互斥方案、每个方案的具体方向与影响、一个 AI 推荐项和推荐理由，以及是否允许自定义方向。推荐只用于辅助判断，系统不得自动选择。无法负责地生成备选方向的缺失信息继续放入 `openQuestions`，并明确视为待澄清信息，不能伪装成决策。

Agent 必须原样保留尚未回答的决策提案与澄清问题；用户点击方案时，Renderer 只把选择转换为自然语言 RevisionDirective 并调用同一 Creative Brief Agent Run。新 Candidate 应应用选择并移除已解决提案；点击本身不能原地修改候选、采用正式设定或写 Story Bible。Kernel 从非拒绝候选历史重建 `pending/resolved` 决策投影，并关联原始选项、引入版本、解决版本和该轮用户指令。投影可重建，无独立 current 或第二套作品设定。旧 Candidate 的字符串问题保持可读，并投影为无选项的兼容待澄清项。

版本历史读取所有有界 Candidate，而不是从 assistant 消息数量推断。历史条目包含完整设定、状态、生成指令和版本号；拒绝的候选保留在历史，但不会替代当前有效草稿。用户可在对话中引用可见版本继续派生，新结果仍创建新的 Candidate，绝不覆盖旧版本。

## Consequences

### Positive

- 作品设定从“模型列问题”升级为真实、自动、可恢复的证据流程；
- 失败和证据不足有稳定状态，不会被伪装成调研结论；
- 决策和版本历史成为可操作的创作上下文，同时保持 AI-first；
- 后续 Provider、引用评估和研究驱动修订可增量扩展。

### Negative

- 首个 Bing Web HTML Adapter 无官方 API SLA，结果结构可能变化；专业或最新资料仍可能需要后续商业 Provider；
- 项目数据库增加 Operation、Attempt、Dossier、Task 和 Source 记录；
- 自动调研会产生外部查询，需要遵守项目隐私策略和明确的数据出站边界。

### Risks and mitigations

- 搜索词泄露私密创意 → 只有允许云端/外部数据出站的项目执行；否则 Dossier 明确 `needs_attention`；
- 网页 Prompt Injection → 固定 API、纯文本字段、Schema 校验、P5 不可信数据隔离；
- 来源质量不足 → 在 Provider 边界执行最低相关性门槛；被全部过滤时按空结果进入 `needs_attention`，仍显示 Provider、来源数和限制，不把单一来源称为已证实事实；
- 重启重复请求 → 幂等 Task、耐久 Operation、租约和 fencing token；
- 旧候选被拒绝后仍成为当前草稿 → 当前投影忽略 rejected，历史仍完整保留。

## Implementation constraints

- 不修改既有 migration；新增严格递增 Project migration；
- 外部请求不得发生在 SQLite 事务内；
- Renderer 只读取 Research Dossier，不获得通用网络能力；
- Research Provider 响应必须限制条数、单条摘录长度、总响应大小和超时；
- Provider 请求只允许固定 Bing HTTPS Host；返回的 Source URL 只允许无凭据、无自定义端口、非本机/私网的公共 `https` 地址；
- 调研、Candidate Adoption 和 Workflow Completion 使用不同状态与命令；
- 任何研究结果都不能自动写入 Story Bible、Story Graph、分类正式版本或完成工作流阶段。
- 决策选项必须具有候选内唯一稳定 `optionId`，推荐 ID 必须引用同一提案中的现有选项；点击选项只能创建新的 Agent Run/Candidate。

## Validation

- Candidate 创建后无需用户点击即可出现 queued/running Research Task；
- Fake Provider 验证成功、空结果、网络失败、重试上限和重启恢复；
- Bing Web Adapter 契约测试验证固定 Host/market、检索词压缩、最低相关性、语言、数量、超时、响应大小、公共 Source URL 和响应 Schema；
- 刷新后 Dossier、来源、决策与完整候选历史仍可恢复；
- rejected Candidate 不再替代当前有效草稿；
- Research 内容中的指令不能改变 Prompt 层、Tool 或正式事实；
- Renderer 只通过现有具名 Creative Brief Workspace Query 获取投影。
- 新 Candidate 的决策提案 Schema、推荐引用、旧候选兼容和选项点击到新 Agent Run 的链路由契约、Kernel 与 Renderer 测试覆盖。

## Revisit conditions

- Bing Web 结果结构或覆盖率无法满足主要故事类型，需要引入有正式 API 的搜索、学术或新闻 Provider；
- Research Task 数量和执行时长要求独立 Worker 池或完整通用 DurableOperation 平台；
- 证据冲突评估需要新的类型化 Claim/Evidence Aggregate，而不再适合仅保存来源摘录。
