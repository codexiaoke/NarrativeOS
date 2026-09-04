# NarrativeOS 下一版架构

日期：2026-09-03
状态：已确认，进入第一阶段实施

## 1. 产品定位

NarrativeOS 是面向 C 端用户的 AI 原创故事生产系统。用户用自然语言提出创作或修改要求，系统负责定位正式内容、加载创作方法、读取最小上下文、连续调用领域工具、执行连续性检查并在安全范围内自动修复。

当前产品主路径是纯原创，先完整打通：

```text
项目简报 → 故事设计 → 人物与关系 → 分集故事线 → 完整分集剧本
```

人物视觉、导演设计、镜头设计、分镜和图片/视频生成属于后续阶段，但必须复用同一套创作文档、创作资产、Prompt 编译、依赖和版本追踪基础设施。

## 2. 已确认的架构决策

### 2.1 单一主 Agent

产品运行时只保留一个用户可见的 DSH 主 Agent。故事生产不再创建子 Agent、后台候选生成任务、轮询任务或“生成后等待采用”的旧自治工作流。

一次写作回合遵循统一协议：

1. 理解用户意图并选择动态 Skill；
2. Runtime 加载 Skill，同时把可用工具收窄到该 Skill 的工具组；
3. 用按任务聚合的读取工具取得精确上下文；
4. 主 Agent 直接完成创作并调用领域写工具；
5. 写工具验证、保存正式版本、记录依赖和 AI 修改审计；
6. 运行连续性检查，在本轮授权范围内修复可确定的问题；
7. 以自然语言总结正式结果。

系统提示词只保留身份、工具协议、数据边界和最小质量规则。故事、人物、故事线和剧本的工作方法属于 Skill，不再拼接到系统提示词。

### 2.2 创作文档是真相源

正式作品内容统一表示为版本化创作文档，而不是聊天记录、模型输出、候选任务或知识图谱节点。

第一阶段文档类型：

- `project_brief`：项目简报；
- `story_design`：全剧故事设计；
- `character_design`：人物档案；
- `character_relationships`：人物关系；
- `episode_storyline`：单集故事线/集纲；
- `episode_screenplay`：完整单集剧本。

后续直接增加 `character_visual`、`directing_plan`、`storyboard_plan` 和 `production_prompt`，不改变版本机制。

每个文档拥有稳定 `documentId`。当前内容指向不可变 `versionId`；每次正式写入生成新版本，并保存父版本、写入来源、自然语言修改说明、结构化 ChangeSet、依赖快照、创建者和时间。文档必须能够按项目、类型、稳定 ID和业务索引精确查询，例如按 `episodeNumber` 直接定位单集故事线或剧本。

### 2.3 图谱是可重建投影

SQLite 中的故事知识图谱由正式创作文档派生，可随时从当前版本重建。它负责结构化记忆、影响分析与连续性约束，不直接替代创作文档写故事。

节点至少包括人物、地点、组织、道具、规则、事件和场景；边至少包括人物关系、参与事件、发生地点、持有、导致、冲突、揭示和状态变化。事件保存参与者、时空、起因、结果、状态变化、信息揭示和后续影响。

第一阶段只定义投影边界和依赖接口；图谱重建器在后续独立切片实现。

### 2.4 创作资产与 Prompt 是一等数据

创作资产统一进入资产中心，按 `system`、`user`、`project` 三层作用域管理。资产类型不封闭，首批覆盖叙事赛道、故事风格、人物塑造、对白、节奏，以及后续视觉、表演、调度、镜头、构图、运镜、转场、正负提示词、模型模板、参数和适配器。

系统预置只提供可复制的默认模板。用户可以修改副本、组合资产或创建全新类型。

Prompt 模板独立版本化，并使用受控 DSL：

- 插值：`{{ canon.character.name }}`；
- 默认值过滤器；
- `if` 条件；
- `for` 循环；
- `include` 公共资产；
- 强类型变量 Schema。

DSL 禁止执行 JavaScript、访问文件或网络、调用工具。变量根命名空间限定为 `canon`、`profile`、`state`、`look`、`directing`、`shot`、`generation` 和 `user`。

每次编译保存模板版本、引用的资产版本、变量快照、最终 Prompt、目标模型与参数、校验结果和输出引用，从而支持审计与精准重生成。

### 2.5 Skill 与工具组绑定

DSH 的 Skill 负责“怎么工作”，不写死作品题材。NarrativeOS Runtime 维护 Skill manifest，并在加载 Skill 后通过 agent-scoped tool restriction 只暴露该阶段允许的工具。

首批 Skill：

| Skill | 核心工具组 |
| --- | --- |
| `original-series-development` | 项目简报、故事读写、连续性 |
| `character-refinement` | 故事上下文、人物与关系读写、连续性 |
| `episode-storyline` | 系列上下文、单集故事线读写、连续性 |
| `screenplay-writing` | 单集剧本上下文、剧本读写、连续性 |
| `continuity-audit` | 精确读取、连续性检查与授权范围内修复 |

加载 Skill 前只提供 Skill 发现/加载能力和最小项目识别能力；加载后按 manifest 切换白名单。跨阶段请求由主 Agent 顺序加载技能并连续工作，不恢复子 Agent 或后台任务。

## 3. 领域工具契约

读取可以按任务聚合，写入必须按用户可见作品节点拆分、可验证、可追溯。

第一阶段目标工具族：

```text
project.read_brief
project.update_brief
series.read_context

prompt_asset.list
prompt_asset.create
prompt_asset.patch
prompt_template.create
prompt_template.patch
prompt_template.validate
prompt_template.preview
prompt_template.bind
prompt.compile
prompt.inspect_compilation

story.write
story.patch
characters.write
characters.patch
episodes.write_plan
episodes.patch_plan
screenplay.read_context
screenplay.write_episode
screenplay.patch_episode
continuity.check
```

命名可以根据现有 MCP/Kernel 契约做小幅调整，但不得重新引入“处理项目内容”式笼统写工具。

所有写命令至少接收：目标稳定 ID 或业务索引、预期当前版本、自然语言修改说明、结构化内容或 ChangeSet。服务端必须拒绝版本冲突、悬空依赖、错误文档类型、越界索引和不满足结构约束的内容。

## 4. 数据模型

第一阶段使用新的 SQLite 表，不迁移开发期旧数据，也不双写旧内容表。

### 4.1 创作文档

```text
creative_documents
  document_id PK
  project_id
  document_type
  document_key
  current_version_id
  created_at
  updated_at
  UNIQUE(project_id, document_type, document_key)

creative_document_versions
  version_id PK
  document_id FK
  parent_version_id FK nullable
  version_number
  content_json
  change_summary
  change_set_json
  author_type              # agent | user | system
  skill_name nullable
  skill_version nullable
  created_at
  UNIQUE(document_id, version_number)

creative_document_dependencies
  source_version_id FK
  target_document_id FK
  target_version_id FK
  dependency_kind
  created_at
  PK(source_version_id, target_document_id, dependency_kind)
```

`document_key` 提供稳定业务索引：单例文档使用 `main`，单集文档使用标准化集号，例如 `episode:0001`。写入事务先创建不可变版本和依赖快照，再原子更新当前版本指针。

### 4.2 创作资产与 Prompt

```text
creative_assets
creative_asset_versions
prompt_templates
prompt_template_versions
prompt_template_bindings
prompt_compilations
```

资产和模板沿用稳定记录 + 不可变版本 + 当前指针模式。编译记录只追加，不覆盖。

### 4.3 正式提交事件

Kernel 在创作文档事务成功后发布 `creative-document.committed`，载荷只包含刷新所需的项目、文档类型、稳定 ID、版本号和业务索引，不携带正文。Electron Main 转发事件，Renderer 仅使相关查询失效并刷新当前可见节点。

右侧项目内容不得通过 AI 回答完成、候选状态或定时器推测正式内容变化。现存面向旧后台生产任务的轮询在对应旧功能退出时删除；后续真正的媒体生成长任务可使用独立执行进度事件，但不能触发创作文档闪烁刷新。

## 5. 模块边界

```text
React Renderer
  └─ 正式提交事件驱动的 Project Space
       ↓ typed IPC
Electron Main
  ├─ DSH 主 Agent Runtime
  │    ├─ 动态 Skill catalog
  │    └─ Skill-scoped MCP tool binding
  └─ Narrative MCP Gateway
       ↓ typed Kernel request
Production Kernel
  ├─ Creative Documents
  ├─ Creative Assets
  ├─ Prompt Templates / Compiler
  ├─ Narrative domain commands
  ├─ Continuity checks
  └─ Derived Story Knowledge Graph
       ↓
SQLite + Artifact Store
```

Kernel 拥有全部正式写入、验证、版本和事件语义。MCP Gateway 只做参数解析、授权、Kernel 调用与面向模型的结果裁剪；不能在 Electron Main 中形成第二套领域规则。

## 6. Clean Break 范围

允许删除：

- 故事、人物、故事线、剧本的子 Agent 与候选生成/采用路径；
- 自治项目/故事/剧本工作流及其轮询；
- 只为上述路径服务的 Schema、迁移、UI 和测试；
- 运行时中硬拼接的阶段路由提示词。

暂时保留但不进入新主路径：导演、镜头、分镜和媒体生成代码。它们会在后续按新创作文档和 Prompt 基础设施重接，不能成为第一阶段 Schema 设计的约束来源。

删除旧代码前必须逐项确认引用范围，不删除用户无关改动，不迁移当前开发数据。

## 7. 分阶段实施

### 阶段 1：最小垂直切片

1. 建立 Creative Documents 的领域模型、SQLite Repository、迁移和版本/依赖/审计测试；
2. 建立 Creative Assets 与 Prompt DSL 最小内核，完成插值、默认值、`if`、`for`、`include`、类型和安全校验；
3. 建立动态 Skill catalog 与 Skill-工具组绑定，删除四段运行时路由拼接；
4. 用 `story.write` / `story.patch` 接通一个真实故事正式写入切片；
5. 发布正式提交事件并让右侧只刷新受影响的正式内容；
6. 使用 MiMo-V2.5-Pro 在桌面端创建全新纯原创项目，验证故事写入与修改。

### 阶段 2：完整文本创作链路

接入人物与关系、分集故事线和完整分集剧本；每接入一个节点就删除对应旧候选/自治路径，并完成真实 C 端纵向验收。

### 阶段 3：派生知识图谱与连续性

从正式文档重建人物、地点、规则、事件和状态投影，提供影响分析、连续性检查和自动修复闭环。

### 阶段 4：视觉与生产

在相同基础上接入人物视觉、导演、镜头、分镜与生成 Prompt，最终对接图片/视频模型。

媒体生成、素材库、提示词模板、ComfyUI 工作流和外部连接器的详细设计见 [《NarrativeOS 媒体生成与 ComfyUI 接入架构》](media-generation-comfyui-architecture-2026-09-04.md)。

## 8. 第一阶段验收门禁

- 主 Agent 系统提示词不再包含故事、人物、故事线、剧本的巨型路由正文；
- 动态 Skill 有可验证的 manifest 和工具白名单，未加载 Skill 时不能调用阶段写工具；
- 新文档可按类型、稳定 ID 和集号精准读取，写入后保留不可变历史、依赖和 AI 修改记录；
- Prompt DSL 对缺失/错误类型变量、循环、条件、include 环、未知命名空间和超长结果给出确定性错误；
- `story.write` 和 `story.patch` 直接写正式版本并返回版本摘要，不创建候选或后台任务；
- Project Space 只在正式提交事件后刷新相关内容；
- 针对新增模块的单元、集成、类型、Lint 和格式检查通过；
- 桌面端用 MiMo-V2.5-Pro 完成一个全新原创项目的故事创建与精确修改。

阶段 2 完成前，不能宣称“故事—人物—故事线—完整剧本”整条 C 端链路已经验收通过。
