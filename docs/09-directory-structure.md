# 09 工程目录与模块归属

本文件定义源码子目录、文件命名、公开入口、依赖和测试归属，作为后续建工程的规范。当前尚未创建运行工程。采用 pnpm workspace 开发，所有工作区包先设为私有；发行脚本组合出一个公开 npm 包。目录按实际用例逐步建立，树中的规划项不要求一次建成空目录。

采用「包之间按职责分层，包内按业务组织」：apps 负责入口与运行，contracts 负责可交换的数据，core 负责业务规则和用例，adapters 负责外部系统。故事、剧情、人物、资产、导演、图片与视频提示词保持明确业务名称。

## 顶层目录

```text
NarrativeOS/
├── apps/
│   ├── server/                 # 后台服务；唯一业务运行实例
│   ├── web/                    # 网页入口；构建成静态资源
│   └── cli/                    # 安装、管理与本机 stdio 桥
├── packages/
│   ├── contracts/              # 业务契约、事件、错误与共享类型
│   ├── core/                   # 领域规则、应用用例与外部接口
│   └── adapters/               # 数据存储、文件和外部服务实现
├── ontologies/
│   ├── core/                   # 通用对象、修订与关系的声明
│   └── filmmaking/             # 人物、装造、场次、镜头等影视定义
├── skills/
│   ├── _shared/                # 公共方法单一源；导出到各技能内部，不单独安装
│   ├── co-creation/            # 方向讨论、决定与未定问题
│   ├── storycraft/             # 故事、剧情、人物与剧本方法
│   ├── creative-research/      # 现实资料、来源核对与创作影响
│   ├── revision-review/        # 修改影响、版本比较与恢复
│   ├── visual-design/          # 美术、人物造型、地点与道具设计
│   ├── character-assets/       # 人物与参考素材方法
│   ├── image-prompts/          # 按图片任务与能力编写提示词
│   ├── directing/              # 场次到镜头的方法
│   ├── video-prompts/          # 动作、表演、运镜与参考组织
│   ├── production/             # 工作流执行与任务接续
│   └── review/                 # 审查、比较和局部返修
├── integrations/
│   ├── codex/                  # 客户端清单与配置模板
│   ├── workbuddy/
│   └── compatibility/          # 各客户端的版本化能力与验收记录
├── packaging/
│   └── npm/                    # 唯一公开发行包的 manifest 模板
├── scripts/                    # 构建发行包、契约生成与依赖边界检查
├── tests/
│   ├── contract/               # MCP / HTTP 的相同业务语义
│   ├── integration/            # 事务、图谱、任务、权限与恢复
│   ├── acceptance/             # 真实客户端、媒体及安装验收
│   └── fixtures/               # 小型、脱敏、可分发的测试材料
├── docs/                       # 当前设计与实施证据
├── package.json                # 私有 workspace 根与开发命令
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.base.json
└── .legacy/                    # 已存在的本机旧工程归档，Git 忽略
```

`dist/`、依赖和开发实例的数据不入 Git。已存在的旧归档不是 workspace，不参与索引、构建、测试扫描或 npm 发布。

已落地的技能入口为 `co-creation`、`storycraft`、`creative-research`、`revision-review`、`visual-assets`、`shot-planning`、`video-prompting`；资源 0.9.0 增加 `serial-creation` 长期 IP 与连续剧入口；资源 0.8.0 另建立 `fantasy-drama`、`revenge-drama`、`family-drama`、`period-power-drama` 四个独立题材目录；资源 0.10.0 补充 `romance-drama`、`suspense-drama`、`comedy-drama`。上图其他技能目录仍是职责规划，不要求提前建空目录。共用的题材选择和场面审读资料放在 `_shared`，导出时按各入口的引用复制，专用技能之间不依赖彼此的安装路径。

## apps/server：组装、协议和后台驱动

```text
apps/server/
├── src/
│   ├── main.ts                 # 正常服务进程入口
│   ├── bootstrap.ts            # 唯一组装点：注入核心、存储及供应商适配
│   ├── maintenance.ts          # 独占维护入口：迁移、备份、恢复
│   ├── config/
│   │   ├── load-config.ts      # 读取实例配置和环境覆盖
│   │   └── runtime-config.ts   # 监听、目录、连接等运行配置；不存凭证值
│   ├── lifecycle/
│   │   ├── start.ts            # 实例锁、资源就绪与启动
│   │   └── shutdown.ts         # 停止领取、释放租约和资源
│   ├── auth/                  # 协议凭证解析、会话、Host / Origin 校验
│   ├── http/
│   │   ├── register-routes.ts  # 汇总路由
│   │   ├── routes/             # projects.routes.ts、assets.routes.ts 等
│   │   ├── media/              # 上传、流式读取与范围访问
│   │   ├── events/             # SSE 连接与持久游标补读
│   │   ├── static/             # 发布网页产物托管
│   │   └── errors.ts           # 业务结果到 HTTP 状态的映射
│   ├── mcp/
│   │   ├── transport.ts        # MCP 协议与版本适配
│   │   ├── registry.ts         # 稳定注册与应用用例绑定
│   │   ├── profiles.ts         # 固定接入集合、授权过滤、稳定排序
│   │   ├── tools/              # 按业务分文件，例 characters.tools.ts
│   │   ├── resources/          # 按需资源适配，能力增强项
│   │   ├── prompts/            # MCP Prompts 协议模板，能力增强项
│   │   └── results.ts          # 业务输出到 MCP 结果 / 错误的映射
│   ├── worker/
│   │   ├── runner.ts           # 定时唤起、并发槽、调用核心任务用例
│   │   └── outbox-pump.ts      # 驱动已提交事件的分发
│   └── observability/          # 日志、追踪 ID、健康与就绪状态
├── package.json
└── tsconfig.json
```

路由与工具只做认证信息转换、契约校验、调用应用服务和结果适配。`bootstrap.ts` 是接触具体 SQLite、ComfyUI、Jev 实现的集中位置；路由和工具不直接导入这些适配器。

`worker/` 负责让后台工作持续运行。任务领取条件、状态转换、重试 / 对账规则和结果关联属于 `core/application/jobs/` 与 `core/domain/production/`；SQL 租约实现属于 adapters。网页、MCP 连接和 worker 不各自维护一套任务真相。MCP `prompts/` 是协议功能，项目图片 / 视频提示词仍属于核心业务对象。

服务启动和可用性分开：数据库与服务可正常启动时，Jev 未配置只使相应能力未就绪，配置网页仍可修复。`maintenance.ts` 在取得实例维护锁后复用同一适配器，不能与正常实例并发迁移。

## apps/web：按功能组织，不预设布局

```text
apps/web/
├── src/
│   ├── main.tsx
│   ├── app/                    # 应用装配、路由、Provider 和错误边界
│   ├── features/
│   │   ├── projects/           # 项目、分支、版本及待定项
│   │   ├── story/              # 故事方向和备选方案
│   │   ├── plot/               # 故事线、事件与因果
│   │   ├── characters/         # 人物设定和关联读取
│   │   ├── world/              # 世界、地点与道具
│   │   ├── script/             # 剧本和场次
│   │   ├── art/                # 美术、造型、地点与道具设计
│   │   ├── assets/             # 素材需求、候选比较和采用
│   │   ├── directing/          # 导演与镜头方案
│   │   ├── storyboards/        # 分镜关联
│   │   ├── prompts/           # image/、video/ 提示词读取与修改
│   │   ├── production/        # 工作流、执行方案与任务进度
│   │   ├── review/            # 反馈与复核
│   │   ├── sequences/         # 有序片段与预览
│   │   └── settings/          # 客户端、生成连接器与存储配置
│   ├── components/
│   │   ├── ui/                # shadcn/ui 基础组件
│   │   └── media/             # 可复用图片 / 视频查看器
│   ├── lib/
│   │   ├── api-client.ts      # 认证、请求和统一错误转换
│   │   └── event-client.ts    # 事件接收、游标、断线与补读
│   └── styles/                # 基础样式；视觉规范后续设计
├── public/                    # 小型静态资源，不放用户媒体
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

一个实际需要拆分的 feature 采用 `api.ts`、`queries.ts`、`components/` 和 `index.ts`：api 定义该业务请求，queries 协调查询缓存与失效，components 使用它们。仅有一个小组件时不强制建立四层目录，不据此提前指定状态库。

同级 feature 不深层导入彼此实现；跨功能页面由 `app/` 组合，通用媒体交互进入 `components/media/`。UI 只缓存服务端数据和本地选择 / 未提交输入，正式事实、采用状态和任务状态以服务为准。缓存按项目、分支及必要修订隔离；断线补读不能把另一项目的数据合并进来。

这里的 feature 是代码归属，不代表必须有对应页面、菜单或固定创作顺序。页面布局、视觉和动效仍按 [06](06-web-and-skills.md) 暂缓。开发可用 Vite，发行时由 server 托管静态产物。

## apps/cli：生命周期与客户端接入

```text
apps/cli/
├── src/
│   ├── main.ts                # 命令解析、退出码和交互入口
│   ├── launcher.ts            # 构建为持久 launcher，定位 active 版本
│   ├── commands/
│   │   ├── setup.ts
│   │   ├── start.ts
│   │   ├── stop.ts
│   │   ├── status.ts
│   │   ├── open.ts
│   │   ├── doctor.ts
│   │   ├── upgrade.ts
│   │   ├── backup.ts
│   │   ├── restore.ts
│   │   ├── uninstall.ts
│   │   └── mcp.ts
│   ├── runtime/
│   │   ├── paths.ts           # 程序 / 数据位置及稳定入口
│   │   ├── releases.ts        # 精确版本安装与 active 切换
│   │   ├── instance.ts        # 实例发现、锁协调和带身份探测
│   │   └── platforms/         # macos.ts、windows.ts、linux.ts 生命周期
│   ├── clients/
│   │   ├── registry.ts        # 客户端适配登记
│   │   ├── codex.ts           # 读取 / 合并 / 撤销本产品接入项
│   │   ├── workbuddy.ts
│   │   └── config-files.ts    # 备份、原子写入、来源和变更记录
│   ├── mcp/stdio-bridge.ts    # 协议转发，不创建另一数据库或 worker
│   ├── api/admin-client.ts    # 带身份调用服务管理接口
│   └── output/                # 人类说明、机器结果、诊断输出
├── package.json
└── tsconfig.json
```

CLI 不导入 core 或存储适配器来执行创作业务。停机维护通过受控子进程调用已安装服务的 `maintenance` 入口，由它执行数据库操作；不复制迁移器或恢复逻辑。正常停止与远端任务取消分开。

`clients/` 放实际执行配置合并的代码；根目录 `integrations/` 放安装描述、模板与能力声明。二者不复制完整技能内容。stdio 桥 stdout 只输出协议，诊断进入 stderr；安装询问不能混入协议通道。命令的实际行为以 [10](10-installation-and-runtime.md) 为准。

## packages/contracts：唯一可交换数据契约

```text
packages/contracts/
├── src/
│   ├── common/                # scope、引用、修订、分页、错误与操作结果
│   ├── ontology/              # 本体包格式及受限声明的元 Schema
│   ├── projects/              # 项目、分支、决定与版本接口
│   ├── knowledge/             # 断言、来源与有界图查询
│   ├── context/               # 上下文与影响查询
│   ├── story/                 # 下列均按业务维护数据与输入 / 输出
│   ├── plot/
│   ├── characters/
│   ├── world/
│   ├── script/
│   ├── art/
│   ├── assets/
│   ├── directing/
│   ├── storyboards/
│   ├── prompts/               # image/、video/
│   ├── production/            # workflows/、plans/、jobs/、grants/
│   ├── review/
│   ├── sequences/
│   ├── decisions/             # 历史判断解码；不提供推理入口
│   ├── capabilities/          # 应用能力目录与检索结果
│   ├── configuration/         # 管理接口、脱敏配置与就绪状态
│   └── events/                # 可订阅事件封装、游标和已注册事件载荷
├── package.json               # 按业务声明公开子路径
└── tsconfig.json
```

以人物契约为例：`character.schema.ts` 定义对外数据；`create-character.command.ts`、`update-character.command.ts` 各定义该动作的输入 / 输出；`read-character.query.ts` 定义查询；`index.ts` 显式导出公开内容。TypeScript 类型由 Schema 派生，不能再手工维护字段相似的第二份 DTO。大型业务的 commands / queries 文件变多后才分子目录。

此包能用于浏览器，不导入 Node 内置模块、HTTP / MCP SDK、数据库驱动或环境变量。不存数据库行模型、供应商报文或业务校验实现；Schema 负责形状与局部字段限制，跨对象不变量由 core 执行。事件引用同一对象 Schema，不能在每个事件里重复抄字段。

本体的元 Schema 定义「允许怎样声明类型和约束」；根目录 ontologies 定义「本产品有哪些类型和关系」。两者不是重复定义，外部本体也不能动态生成任意 MCP / HTTP 接口。工具粒度和入参以 [12](12-mcp-tools-and-parameters.md) 为准。

## packages/core：领域、用例与外部接口

以下按 [11 业务版图](11-business-capabilities.md) 显式组织领域。人物、故事和导演有独立职责；人物资产、场景资产和道具资产作为 assets 内的业务子模块，共用媒体底座。目录不代表新增部署单元或内置 Agent。

```text
packages/core/src/
├── domain/
│   ├── shared/                 # 少量通用值语义；不容纳业务杂项
│   ├── access/                 # 范围、权限与授权规则
│   ├── decisions/              # 判断记录、场景规则及有效性
│   ├── configuration/          # 配置继承、生效和版本规则
│   ├── ontology/               # 类型注册、约束与本体版本
│   ├── knowledge/              # 断言、来源、范围、关系和依赖
│   ├── projects/               # 项目、分支、修订和共创决定
│   ├── story/                  # 故事方向、核心冲突与梗概
│   ├── plot/                   # 故事线、事件、因果、揭示与弧线
│   ├── characters/             # 人物身份、动机、经历与关系
│   ├── world/                  # 世界规则、地点与道具身份
│   ├── script/                 # 分集、场次、行动与对白
│   ├── art/                    # 美术方向、Look、地点和道具视觉设计
│   ├── assets/                 # 通用媒体、需求、资产集与采用规则
│   │   ├── characters/         # 人物 / 造型的素材用途与完整性
│   │   ├── locations/          # 场景空间和状态的参考需求
│   │   └── props/              # 道具细节和状态的参考需求
│   ├── directing/              # 导演意图、表演、调度与 Shot 设计
│   ├── storyboards/            # 分镜画面与正式镜头的版本关联
│   ├── prompts/
│   │   ├── image/              # 图片任务提示词与来源依赖
│   │   └── video/              # 视频任务提示词与来源依赖
│   ├── production/             # 工作流、执行方案、参考集、委托与任务
│   ├── review/                 # 问题、反馈、证据与返修关联
│   └── sequences/              # 正式镜头顺序、片段采用与声音意图关联
├── application/
│   ├── create-application.ts   # 装配用例，对入口暴露业务 API
│   ├── execution-context.ts    # 可信调用者、范围、追踪和截止时间
│   ├── access/                 # 加载并校验当前权限
│   ├── ontology/               # 本体安装、升级预览与版本采用
│   ├── knowledge/              # 断言、来源及关系操作
│   ├── projects/               # 打开项目、读取决定和待定项
│   ├── story/                  # 故事方案读取与保存
│   ├── plot/                   # 剧情编排与相关修改
│   ├── characters/             # 人物读写和关系变更
│   ├── world/                  # 世界、地点和道具读写
│   ├── script/                 # 剧本与场次读写
│   ├── art/                    # 视觉方案与造型读写
│   ├── directing/              # 导演和镜头方案读写
│   ├── storyboards/            # 分镜画面关联与读取
│   ├── prompts/                # 图片 / 视频提示词保存、读取与差异
│   ├── changes/                # 跨对象变更集的校验与提交
│   ├── context/                # 上下文、图谱查询和修改影响
│   ├── capabilities/           # 固定业务能力注册
│   ├── assets/                 # 素材需求、导入、关联、采用与缺项
│   ├── workflows/              # 检查与登记实际工作流映射
│   ├── generation-plans/       # 组合提示词、参考、工作流与执行参数
│   ├── jobs/                   # 提交、领取、恢复、对账、取消与收集
│   ├── events/                 # outbox 领取 / 确认、事件游标与补读
│   ├── review/                 # 记录反馈、解决问题与局部返修
│   ├── sequences/              # 镜头序列、片段采用和预览数据
│   ├── decisions/              # 历史判断只读访问
│   └── configuration/          # 配置生效范围、版本和权限
└── ports/
    ├── persistence.ts          # 工作单元及同一事务的仓储集合
    ├── repositories/           # 按业务定义读写接口，不提供任意 SQL
    ├── media-store.ts          # 暂存、内容寻址与媒体读取接口
    ├── production-provider.ts  # 工作流能力、提交、查询、取消与结果
    ├── decision-provider.ts    # 有限问题的判断 / 分流接口
    ├── configuration-store.ts  # 配置及受控凭证引用
    ├── media-processor.ts      # 检测、缩略图、裁切等确定性处理
    └── system.ts               # 时钟、ID 和诊断接口
```

同级领域可以通过明确的公开类型和纯函数协作，禁止循环依赖或调用应用服务。跨领域写入、权限和事务由 application 编排；domain 不访问网络、文件、环境变量或数据库，也不依赖 application / adapters。

一个人物模块实际需要的文件可以是：

```text
packages/core/src/domain/characters/
├── character.ts               # 内部实体与值语义
├── character-rules.ts         # 人物与关系的不变量
└── index.ts                   # 明确公开的纯类型 / 函数
packages/core/src/application/characters/
├── create-character.ts
├── update-character.ts
├── read-character.ts
└── index.ts                   # 对应用装配公开用例
packages/core/src/ports/repositories/
└── characters.repository.ts
```

单文件足够时不强行拆 model / service / factory / manager。函数和类型优先，只有确实需要封装状态时才引入类；不为每个实体建立一层同名空 Service。

业务用例接收共享契约和 `ExecutionContext`，其中身份由受信任入口解析，不能由模型参数覆盖。用例通过 ports 读取当前状态，调用领域规则，在短事务内保存并返回结果。外部 I/O 和 Jev 判断在写事务之外，采用结果前重新检查版本。

`application/changes/` 承担共享提交协调：权限、修订、幂等、同一事务的仓储、outbox。专门业务用例和跨对象变更复用此机制及领域操作；协调器不反向调用公开业务用例，也不以嵌套调用多个写工具模拟原子事务。

`ports/persistence.ts` 暴露工作单元，事务内仓储绑定同一连接；适配器不能让每个 repository 隐式另开事务。端口只表达核心所需能力，不暴露 Fastify Request、SQL connection、ComfyUI 节点类或 Jev SDK 类型。端口返回必要的核心数据类型，不能让供应商报文直接进入正式领域。

对象唯一归属：Character 在 characters，Look 在 art，Asset 在 assets，Shot 在 directing，StoryboardFrame 在 storyboards，图片 / 视频提示词在 prompts，执行方案及任务规则在 production。版本 / 分支属于 projects，断言与来源属于 knowledge。其他模块引用这些对象，不各自重建一份。

### 历史判断记录的位置

`application/decisions/` 仅提供历史判断的只读访问，输出明确标记为历史。供应商适配器、判断规则、概率门槛和推理端口已删除；数据库解码契约保留以读取旧数据。内容语义由外部客户端 LLM 处理，当前设计按 [07](07-configuration-and-jev.md)。

### 能力目录与工具注册的位置

`application/capabilities/` 管理应用级能力目录、过滤和有限推荐，不反向导入 MCP SDK。`apps/server/src/mcp/` 把能力绑定为工具，增加工具说明及协议注解；HTTP 绑定相同应用能力。输入 / 输出始终来自 contracts，不能在目录、路由和工具定义里维护三份 Schema。

## packages/adapters：具体存储和供应商实现

```text
packages/adapters/
├── src/
│   ├── sqlite/
│   │   ├── connection.ts       # 驱动、连接和本地数据库配置
│   │   ├── unit-of-work.ts     # 短事务及同连接仓储
│   │   ├── migrations/        # 唯一 SQL 迁移源
│   │   ├── repositories/     # 按业务实现 ports 中的仓储接口
│   │   ├── queries/           # 复杂上下文、图查询、任务领取等 SQL
│   │   ├── mapping/           # 行数据与核心数据的确定性转换
│   │   └── index.ts
│   ├── files/
│   │   ├── media-store.ts      # 暂存、哈希存储和原子移入
│   │   ├── path-policy.ts      # 路径与符号链接处理
│   │   ├── configuration.ts    # 配置存取、原子更新及凭证保护
│   │   └── index.ts
│   ├── media/
│   │   ├── inspect.ts          # 文件类型、尺寸与时长检测
│   │   ├── derivatives.ts      # 缩略图、裁切、抽帧等确定性派生
│   │   └── process-runner.ts   # 受控子进程和资源上限
│   ├── comfyui/
│   │   ├── client.ts           # HTTP / 事件协议与连接认证
│   │   ├── workflow-parser.ts  # 原始图、节点能力与映射解析
│   │   ├── input-bindings.ts   # 提示词、参数及参考的实际绑定
│   │   ├── uploads.ts
│   │   ├── jobs.ts             # 供应商提交、查询、对账和取消
│   │   ├── outputs.ts          # 供应商结果与下载
│   │   ├── protocol.ts         # 供应商专属报文类型
│   │   └── index.ts
│   ├── jev/
│   │   ├── client.ts           # HTTP、认证、有限重试和超时
│   │   ├── question-mapper.ts  # 核心有限问题到 Jev 问题类型
│   │   ├── answer-mapper.ts    # 类型化答案、概率、用量与实际版本
│   │   ├── protocol.ts         # Jev 专属报文类型
│   │   └── index.ts
│   └── system/                # 时钟、ID、受控系统能力
├── package.json
└── tsconfig.json
```

适配器分别实现核心端口，不相互导入来编排流程。例如 ComfyUI 下载经核心用例关联媒体存储，不能由 ComfyUI 适配器直接写 SQLite 或决定正式采用。Jev 适配器不内置业务判分政策；更换供应商不会改变人物、剧情或授权含义。

SQL 迁移使用 UTC 时间前缀 `YYYYMMDDHHmmss-short-description.sql`，登记顺序和内容哈希；已应用迁移不修改，修正追加新文件。数据库表结构以迁移源为准，不同时手工维护第二份建表 SQL。复杂查询归相应业务，禁止开放任意 SQL 的公共接口。

`media/` 只处理确定性媒体操作。实际需要的外部程序、支持平台和发行方式须另行实测，目录存在不表示已选择或支持某个转码工具；生成式修复继续走制作端口及持久任务。

## ontologies：不可变版本的声明包

```text
ontologies/
├── core/
│   ├── README.md
│   └── versions/<version>/
│       ├── manifest.json       # 命名空间、版本、文件及依赖清单
│       ├── entities/           # 核心对象声明
│       ├── relations/          # 来源、依赖、替代等关系声明
│       ├── constraints/        # 受限的基数、类型及范围约束
│       └── migrations/         # 可选，受限的声明式版本映射
└── filmmaking/
    ├── README.md
    └── versions/<version>/
        ├── manifest.json       # 明确依赖兼容的 core 本体版本
        ├── entities/           # 人物、造型、场、镜头等领域对象
        ├── relations/          # 出场、穿着、描绘、使用等语义
        ├── constraints/
        └── migrations/
```

版本是包级语义版本；具体首版号在首次发布时确定。发布后的同版本声明不可修改，清单记录内容哈希；项目固定精确版本。发行与实例安装保留仍被项目、修订或任务引用的版本，不因升级删除旧语义。

这里不保存项目实例数据、不运行 JavaScript，也不放人物生成提示词。解析器和规则执行器在 `core/domain/ontology/`，加载文件通过适配器。声明式迁移由核心预览和受控执行，不接收任意脚本；它与 SQLite 表结构迁移是两条版本线。

用户安装的扩展进入 [10](10-installation-and-runtime.md) 的实例数据目录，不写回源码树或覆盖发行包。目录版本化只定义布局，具体声明格式继续由 contracts 和本体设计共同约束。

## skills：外部 AI 的方法源

当前提供渐进共创、故事与场次、创作调研、版本与修改评估四项技能，按用户任务选择或组合，不作为固定四步流程。美术、资产、提示词、导演与制作技能按实际能力后续增加，不预建空目录。每个技能按需要采用以下结构：

```text
skills/<skill-name>/
├── SKILL.md                    # 触发条件、工作方法、工具契约及完成标准
├── references/                # 按需方法资料、评估尺度和契约说明
└── scripts/                   # 确实需要时才提供确定性辅助脚本
```

方法内容在这里维护一次，`integrations/` 选择并包装，发行脚本复制精确版本及内容清单。技能版本和最低业务契约要求记录在分发清单中，不强迫所有客户端接受一种非标准 SKILL 元数据格式。

`skills/_shared/` 维护项目读取、决定、图谱、资料核查与提交恢复约定。源码中的 SKILL.md 直接链接需要的共享文件；客户端导出时将它们复制到该技能的 `references/` 并重写链接，另从 contracts 生成字段参考。每项发行技能可单独安装或启用，不依赖其他技能、仓库或 `_shared/` 目录。用户安装导出的技能，不能直接把源码目录当作发行包。WorkBuddy 所需元信息与引用语法也在导出时转换。

实际失败案例与自然对话回归样本放在 `tests/acceptance/skills/`，不全部塞回技能正文；结构校验与真实客户端行为验收分别记录。

辅助脚本不另存数据库、不持有供应商长期凭证，也不绕过 MCP / API 执行业务；技能没有独立后台执行权。不建立内置故事或导演 Agent。技能指导撰写图片 / 视频提示词，但项目提示词实例保存在正式数据里，实际执行文本保存在任务快照里。

## integrations：客户端的声明和配置模板

```text
integrations/
├── codex/
│   ├── integration.json       # 本产品的客户端包装清单，不冒充客户端协议
│   ├── templates/             # MCP / 插件配置模板，不含本机绝对路径或凭证
│   └── README.md              # 安装条件、版本与已知能力
├── workbuddy/
│   ├── integration.json
│   ├── templates/
│   └── README.md
└── compatibility/
    ├── codex.json             # 使用面、版本、验证能力与证据引用
    └── workbuddy.json
```

`integration.json` 是我们的打包输入，记录选择哪些技能、连接方式和资源版本；具体客户端所需格式在 templates 中按其规范维护。不要因为两个客户端都有 MCP 就共用同一客户端清单。

运行时探测、配置合并、备份、恢复和撤销由 `apps/cli/src/clients/` 实现；兼容性文件只声明有证据的能力，不保存执行代码。测试通过后更新事实记录，`unknown` 与 `unsupported` 分开。副本由构建生成，不能手工维护第二份完整技能。

## packaging 与 scripts：发行输入和构建过程

```text
packaging/
└── npm/
    ├── package.template.json  # 唯一公开 npm 包的 manifest 源
    ├── README.template.md     # 随发行包提供的安装说明
    └── resources.json         # 发行资源白名单及装配规则
scripts/
├── build-package.ts           # 构建并装配 dist/package
├── verify-package.ts          # 发布内容、依赖、资源与入口检查
├── check-boundaries.ts        # 导入、公开子路径和依赖方向检查
├── check-contracts.ts         # Schema、派生类型与工具注册一致性
└── check-resources.ts         # 本体、技能、客户端清单与引用检查
```

根目录 `scripts/` 只放开发和构建自动化；必须随安装运行的逻辑放 CLI / server，不能让已安装软件依赖源码仓库里的脚本。上述是待实现入口，不表示已有可执行检查命令。

发行产物只进入忽略的 `dist/package/`，其布局以 [10](10-installation-and-runtime.md) 为准。迁移源来自 adapters，网页来自 web 构建，资源来自 ontologies / skills / integrations；`packaging/` 不再保留这些内容的可编辑副本。程序目录、实例数据和 npx 缓存各有独立生命周期。

## tests：就近单测、集中跨边界验收

纯规则、参数转换和局部组件需要测试时，在源文件旁放 `*.test.ts` / `*.test.tsx`；只为值得验证的行为编写测试，不为了文件覆盖率测试空包装函数。跨包和真实环境验收集中放在根目录：

```text
tests/
├── contract/
│   ├── mcp/                   # 注册定义、入参、结果与错误
│   ├── http/                  # API 输入输出和权限映射
│   └── parity/                # 同一用例经 MCP / HTTP 结果一致
├── integration/
│   ├── persistence/           # 事务、修订、图谱一致性与迁移
│   ├── changes/               # 跨对象修改、冲突与幂等
│   ├── jobs/                  # 提交不确定、租约、取消、恢复、旧结果
│   ├── decisions/             # 判断有效性、缓存、故障与版本变化
│   └── media/                 # 导入、损坏、派生与关联
├── acceptance/
│   ├── clients/               # Codex / WorkBuddy 的普通用户对话
│   ├── web/                   # 配置、候选采用、预览与跨入口接续
│   ├── installation/          # 本地包安装、重启、升级与卸载
│   ├── jev/                   # 真实中文场景、误判和时延记录
│   └── comfyui/               # 真实工作流、上传绑定、取回及返修
├── fixtures/
│   ├── projects/              # 小型虚构项目与不同版本状态
│   ├── decisions/             # 脱敏中文判断案例、预期类别与依据
│   ├── workflows/             # 小型或脱敏的工作流样本
│   └── media/                 # 自有 / 可分发的小型测试媒体
└── support/                   # 临时实例、客户端驱动和测试辅助
```

测试夹具、mock 与测试驱动不进入生产源码导入链，不随 npm 正式包发布。普通测试使用隔离临时目录，不操作真实作品；外部服务验收单独运行，不能在普通测试中隐式触发付费生成。

真实测试记录指向准确客户端、模型、规则、工作流和项目版本。生成成功、结果采用和画面质量分别记录；不能把模拟用例通过算成 Jev 判断质量或视频质量验收。完整场景以 [08](08-delivery-and-acceptance.md) 为准。

## docs：设计与证据分开

保留当前 `01`–`12` 主题文档及 `decisions.md`，不为了新目录方案移动已有入口。详细技术子题确有必要时再拆分，由索引指向唯一权威文档。

```text
docs/
├── README.md                  # 设计与实施入口
├── decisions.md               # 用户决定与技术建议，分开记录
├── 01-product.md ...          # 现有主题设计，包括本文件
├── research/                  # 外部资料、日期和证据边界
├── evaluations/<date>/<case>/ # 脱敏的真实验收说明和结果摘要
└── runbooks/                  # 工程建立后的安装、备份与故障操作
```

可提交证据不含凭证或私有大媒体；原始运行日志和用户素材留在受控实例 / 测试输出目录，文档只放必要脱敏摘要与可追溯引用。设计计划、已实现能力、测试通过和待测范围明确区分。

## 文件与公开入口规范

| 项目 | 规则 |
| --- | --- |
| 目录、源码文件 | 使用 kebab-case，例如 `update-character.ts`、`image-viewer.tsx` |
| 类型 / React 组件 | PascalCase；函数和变量 camelCase；工具名按 12 使用 snake_case |
| 契约文件 | `*.schema.ts` 表达数据；`*.command.ts` / `*.query.ts` 表达明确动作的输入输出 |
| 用例文件 | 动词开头，如 `adopt-asset.ts`、`reconcile-job.ts`；不使用 `manager2` / `new-service` |
| 公开入口 | 模块 `index.ts` 只显式导出受支持类型和函数，不做注册或启动副作用 |
| 包公开面 | package exports 按业务 / 适配器子路径暴露；不使用跨包 `../../src/` 导入 |
| 共享代码 | 留在具体业务；确有多个使用方才抽到边界清楚的位置，禁止巨型 utils / common 杂物目录 |
| 生成文件 | 从唯一源生成到 dist 或临时构建目录；不手改，不在源码维护另一份 |
| 配置 | `.env.example` 只有变量名与非敏感示例；生产配置与用户媒体不进仓库 |

同一实体跨层有不同表示时允许显式映射：对外 Schema、内部领域状态、数据库行分别服务不同边界。只有确有差异时新增类型和 mapper，不能机械地为每个字段复制三份类型。

业务目录的例外有明确理由：核心 `production` 对应 application 中 `workflows`、`generation-plans`、`jobs` 三类用例；web `settings` 对应核心 configuration。新模块先确定对象归属和用例，再补所需层，不复制一套全栈空模板。

## 依赖方向与检查

```text
contracts  → 无内部包依赖
core/domain       → contracts + 无环的领域公开类型 / 纯函数
core/ports        → contracts + 必要的领域类型
core/application  → contracts + domain + ports
adapters          → core/ports + contracts
server            → core/application + adapters + contracts
web               → contracts
cli               → contracts
```

包名以上只是逻辑名称。运行时框架等外部依赖各归使用它的包；contracts 保持浏览器可用，core 不引入框架或供应商 SDK。`server/bootstrap.ts` 组装具体实现，普通入口只依赖应用接口；CLI 通过服务 API 或受控维护进程完成操作，不导入后台实现。

同级业务依赖必须无环；跨 feature UI 由 app 组合；adapters 不彼此编排。允许跨包的公开子路径由 package exports 定义，文件名或 TypeScript 路径别名不能绕过边界。

工程建立时实现 `check-boundaries`，同时检查包依赖、静态导入、再导出及可解析的动态导入；业务源码禁止以动态计算路径规避规则。`check-contracts` 检查注册名唯一、Schema 来源一致、输入输出与用例对应；`check-resources` 检查资源版本、哈希和引用。检查属于实现交付，当前仅定义验收要求。

## 一个改动如何落到目录

以「修改人物图片提示词，暂不生成」为例：

1. `contracts/prompts/image/` 定义修改输入与输出，包含范围、提示词引用、预期修订、幂等键及增量正文。
2. `core/application/prompts/` 执行用例，`domain/prompts/image/` 维护规则，调用 changes 提交协调；需要语义检查时使用 decisions，保留可保存的不完整草稿。
3. SQLite 仓储保存提示词修订、依赖和 outbox；Jev 适配仅在必要时执行有限判断。
4. MCP 的 `tools/prompts.tools.ts` 和 HTTP 的 `routes/prompts.routes.ts` 绑定同一用例；网页 `features/prompts/` 读取同一结果。
5. 就近验证修改语义，跨入口契约检查结果一致；不创建 Job，不让保存动作顺便调用 ComfyUI。

这条路径没有内置创作 Agent，文字来自外部 AI / 用户。新增能力沿同一方向扩展，不通过另起服务绕过正式数据和判断规则。

## 工程建立顺序

先建立最小 contracts、core、SQLite 适配、server 和 CLI，使「安装 → 启动 → 两个客户端读取同一项目 → 重启仍存在」可验证。同步建立一期 Jev 配置、自检和真实有限判断。

随后按一个可验收业务用例贯通契约、核心、存储与两个入口，再扩展本体 / 图谱事务、媒体导入、持久任务与用户工作流。目录树是完整归属规划，首批不创建所有空业务模块。

网页先接相同接口和服务状态，UI 另行设计。`pnpm dev`、构建与上述检查脚本随工程建立后实现；当前文件与目录规划不表示已有可运行软件。

2026-10-04：本文件中未修订的 Jev 供应商目录与调用建议仅为旧设计，不是当前实现要求；当前源码已删除 `adapters/jev`、`domain/decisions` 和 `ports/decision-provider`。

### 风格库资源

`styles/catalog.json` 是内置画面／创作风格及固定版本的唯一源；`styles/previews/` 按 SHA256 保存原创展示封面，`styles/asset-provenance.json` 记录实际生成提示和审看范围。发行复制到 `resources/styles/`，客户端技能通过业务接口按需读取，不各复制一份可修改目录。个人库及历史版本进入 SQLite，已选快照进入正式 `DevelopmentProposal`，与 Source、显式结果引用一起形成图谱关联。
