# 新系统设计文档

版本：2026-11-02。01–12 描述目标契约与实现建议；首轮历史以13为准，既有完整功能和验收边界以14为准，长期 IP 与连续剧能力见15，软件补充与最新数据重置见16，小说改编与剧情研发见17，分赛道创作质量方法见18，H3提示词指导见19，声画审看与素材检索见20，渐进共创见21，审读返修与声画预演见22，近期专业制作、网页恢复及潜空间导演台完善见24–27，全局视频工作流见28，公开 npm 发行与 Codex 插件安装见29，内测推荐应用与配套资源交付见30，分段生成与潜空间执行修复见31，中文人物与对白技能见32，本体与图谱支撑写作见33，WebUI 工作区改造见34，人物与场景基准图默认规范见35，场景、对白与分镜工作样例见36，中文生活与题材示例修订见37。

2026-10-30 补齐的内容删除、回收站、恢复及 WorkBuddy 主操作端验收见[41 内容删除与恢复](41-content-recycle-bin.md)。

同日完成的 WorkBuddy 单一入口、自动接续专业指导、固定常用工具集合及五项真实对话验收，以及后续普通新聊天自动接入配置，见[42 WorkBuddy 统一入口](42-workbuddy-guided-entry.md)。

大作品轻量概览、回包减少99%以上及普通新聊天16秒样本见[43 WorkBuddy 轻量作品概览](43-workbuddy-project-overview.md)。

2026-11-02 新增外部视频 API 与 AutoDL Seedance 四版本接入，范围、恢复规则和真实验收边界见[45 外部视频 API](45-external-video-api.md)。

同日新增Seedance专用提示技能，整理共用导演、分镜与声音指导，按实际模型分流，范围与验收见[46 Seedance技能与模型分流](46-seedance-skills-and-model-routing.md)。

用户认可通过MCP让外部AI客户端操作共享画布的方向；职责、按选区读取、现有接口复用与待实现范围见[47 画布MCP方向](47-canvas-mcp-direction.md)，当前为设计记录。

## 阅读顺序

| 文档 | 要解决的问题 |
| --- | --- |
| [设计决策](decisions.md) | 哪些方向已确定，哪些仍需实现验证 |
| [01 产品与共创体验](01-product.md) | 用户如何逐步形成作品，谁负责什么 |
| [02 系统架构](02-architecture.md) | 服务、协议、数据、网页与执行器如何协作 |
| [03 本体与图谱](03-ontology-and-graph.md) | 如何关联事实、文本、素材、时间、分支和版本 |
| [04 MCP 与客户端](04-mcp-and-clients.md) | 外部 AI 能调用哪些业务能力，如何保证兼容 |
| [05 媒体与任务](05-media-and-jobs.md) | 如何导入图片、执行用户工作流、恢复后台任务 |
| [06 客户端、网页与技能](06-web-and-skills.md) | 各入口的功能职责、共享数据和共创方法；网页布局实施见34 |
| [07 配置与内容判断](07-configuration-and-jev.md) | 统一配置、外部客户端 LLM 的内容判断职责与历史数据兼容 |
| [08 实施与验收](08-delivery-and-acceptance.md) | 如何分阶段建立证据，何时算完成 |
| [09 工程子目录规范](09-directory-structure.md) | 各包的子目录、文件命名、公开入口、依赖检查、版本资源与测试归属 |
| [10 安装与运行](10-installation-and-runtime.md) | npx 如何完成持久安装、启动、接入、升级与恢复 |
| [11 创作与影像制作业务版图](11-business-capabilities.md) | 故事、剧情、人物、资产、图片 / 视频提示词、导演等完整职责和关联 |
| [12 MCP 工具规模与入参](12-mcp-tools-and-parameters.md) | 大量工具如何发现和暴露，参数从哪里来，如何校验与安全重试 |
| [13 首轮实施记录](13-first-delivery-implementation.md) | 双客户端文字共创的已确认范围、实施批次、进度与真实证据 |
| [14 剩余功能实施目标](14-full-delivery-implementation.md) | 分集、连续性、素材复用、声音、队列/服务器、成片及工程导出的实现与分别验收证据 |
| [15 长期 IP 与连续剧](15-series-creation.md) | 系列设定、分季、人物阶段状态、伏笔兑现、共享上下文与实现证据 |
| [16 软件功能补充](16-product-completion.md) | 完整备份迁移、连续剧总览、新题材技能、当前格式约束及旧数据清理 |
| [17 小说改编与剧情研发](17-adaptation-and-development.md) | 原文导入、改编对应、研发候选、题材技能与验收边界 |
| [18 分赛道创作质量](18-creative-quality-lanes.md) | 情感、家庭、文艺与玄幻的方法、专业依据、独立参考及验证边界 |
| [19 H3 视频提示词](19-h3-video-prompting.md) | 官方模式与格式、动作与声音、参考用途、不同赛道示例及验证边界 |
| [20 声画质量与素材检索](20-media-quality-and-retrieval.md) | 实际声画提取、返修复查关联、外部语义索引、美术与声音技能及验证边界 |
| [21 与用户渐进共创](21-progressive-co-creation.md) | 大纲与重要选择讨论、具体选项、授权范围和决定记录的技能提示约定 |
| [22 故事、剧本与分镜质量研发](22-creative-quality-development.md) | 准确版本审读返修、临时分镜与真实音频预演、分赛道技能及验证边界 |
| [23 AutoDL 算力接入与费用控制](23-autodl-compute-control.md) | 网页 Token、实例绑定、按需开机与安全空闲关机；真实 API 待验收 |
| [24 现有功能与专业制作完善](24-professional-production-quality.md) | 导演、摄影、剪辑、剧本审读与声音分工，素材适用性、现有功能回归及最终发行证据 |
| [25 网页返回格式误报与刷新恢复](25-web-response-format-repair.md) | 旧页面与服务版本识别、导航恢复、正式读取与隔离浏览器验证 |
| [26 素材操作、执行参考与审片完善](26-production-operations-and-review.md) | 回执核对恢复、准确参考预览、问题时间定位、比较原声及运行证据 |
| [27 潜空间续接与导演台完善](27-latent-continuation-and-director-workbench.md) | 准确源归档、三策略、来源复核、运行报告、失败素材诊断与分别验收证据 |
| [28 全局视频工作流](28-global-video-workflows.md) | 全局库、默认选图、作品共享、原图不变、版本冻结与验收边界 |
| [29 npm 发行与 Codex 插件安装](29-public-npm-and-codex-plugin.md) | 公开包、正式版本升级、自定义插件导入、代理下载与分别验收证据 |
| [30 AutoDL 推荐应用与预置工作流](30-autodl-recommended-application.md) | 推荐资源选择与下载、固定版本创建、应用核对及讨论预览；实际创建API与软件检查分开验收 |
| [31 分段生成与潜空间执行修复](31-segment-generation-and-continuation-repair.md) | 明确生成方式、真实源绑定、持久执行顺序、旧队列检查、用户委托V8图修复与分别验收边界 |
| [32 中文人物与对白技能](32-chinese-character-and-dialogue.md) | 中文创作依据、具体性格与相处、案例、技能接入、真实试写缺陷与交付边界 |
| [33 基于本体与图谱写剧本](33-graph-grounded-script-writing.md) | 写作前读取事件、人物及场景关系，区分事实与认知，正文/图谱一致保存及实际验收边界 |
| [34 WebUI 导航与内容工作区](34-webui-workspaces.md) | 无头像侧栏、按内容组织的阅读/素材/制作页面、响应式与本机交付证据 |
| [35 人物与场景基准图默认布局](35-visual-reference-defaults.md) | 人物左侧脸部特写＋右侧全身三视图、无人空间四宫格、视频禁止关键帧图片输入及客户端验证边界 |
| [36 场景、对白与分镜工作样例](36-scene-dialogue-storyboard-craft.md) | 公开技能调研取舍、场景与对白返修、同段剧本的拍法比较、提示交接与资源验证边界 |
| [37 中文生活与题材示例修订](37-chinese-life-and-genre-examples.md) | 人物对白、八类题材的具体生活示例、重复指导删减与实际交付范围 |
| [41 内容删除、回收站与恢复](41-content-recycle-bin.md) | 统一删除预览、关联事务、回收站恢复、网页与 WorkBuddy 实际操作及本机升级证据 |
| [42 WorkBuddy 统一入口与专业指导接续](42-workbuddy-guided-entry.md) | 普通新聊天自动接入、单一预加载入口、同源指导读取、固定67工具、五项自然对话与本机更新 |
| [43 WorkBuddy 轻量作品概览](43-workbuddy-project-overview.md) | 当前状态独立读取、按需展开、大作品性能与普通新聊天实测；当次常用68/完整114工具 |
| [45 外部视频 API 与 Seedance](45-external-video-api.md) | AutoDL四版本、显式模型参数、共用任务恢复与候选、Token隔离及真实验收边界 |
| [46 Seedance技能与模型分流](46-seedance-skills-and-model-routing.md) | Seedance专用入口、2.0/2.5写法、通用导演分镜去除H3语法、双客户端同源指导及验证边界 |
| [47 画布MCP方向](47-canvas-mcp-direction.md) | 外部AI与用户共用画布、明确选区上下文、局部修改与生成分离、复用现有任务及待实现边界；设计记录 |
| [44 云端取消未确认时结束本地跟踪](44-offline-job-closure.md) | 云机离线后的显式本地终态、任务版本、关联回收及网页/WorkBuddy入口；当前常用69/完整115工具 |
| [H3潜空间续接与搅拌手导演台](research/h3-latent-continuation-and-aimixer-director-2026-10-09.md) | 引导/重绘/mask区别、固定源码、本机AV归档、接入缺口与逐段验证提案 |
| [客户端调研依据](research/mcp-client-evidence.md) | 官方能力与实际待测项的边界 |
| [TypeTale 功能对标调研](research/typetale-capability-gap-study-2026-09-24.md) | 官方功能依据、当前制作缺口与 Agent 交互下的补齐建议；尚非实施承诺 |
| [中国微短剧创作质量调研](research/china-microdrama-quality-research-2026-10-05.md) | 市场背景、编导访谈与专业教学资料、题材适用范围及技能深化建议；尚非创作质量验收 |
| [故事剧本与分镜的专业研发调研](research/story-script-storyboard-quality-research-2026-10-06.md) | 故事研发、场次审读、调度与分镜、声音预演及按问题返修的方法与实施建议 |
| [社区与个人创作者经验](research/community-creator-quality-research-2026-10-06.md) | 中文创作手记、编剧与分镜社区讨论、实际修改自述及适用边界 |
| [中文剧本与小说的语言及文化语境](research/chinese-story-language-and-cultural-context-2026-10-15.md) | 中文原文细读、作者与主创自述、厨房戏具体诊断及外部技能取舍；研究不等于改稿已通过 |
| [RH 剧场风格库对照调研](research/rh-style-library-2026-10-22.md) | 已登录页面的画面与导演风格库观察、现有能力缺口、中国语境候选及实施建议；尚未实施 |
| [导演、分镜与 ComfyUI 导演台审查](research/comfyui-director-storyboard-audit-2026-10-22.md) | 四类社区实现、专业覆盖方法、示例作品分段设计、比较漏报复现与 MCP/网页共同改进提案；未开机或修改正式作品 |
| [Seedance 导演、分镜与提示词技能调研](research/seedance-director-storyboard-skills-2026-11-02.md) | 官方2.0/2.5写法差异、GitHub与社区技能取舍、现有技能修改范围及原创成文对照；尚未修改技能或实片验收 |
| [导演台与完整还包实施](evaluations/2026-10-22/director-implementation/README.md) | 完整分镜与准确提示输入、共享 MCP 比较、请求/上下文/新增时长、技能前后对照及正式 F2/G2 草稿；未开机生成 |

[镜头拍法、生活素材与完整示例](39-craft-library.md)：12 项拍法、6 张原创生活素材、完整前期示例及 MCP/网页共用入口。

[小说改编与拍法技能整合](40-adaptation-and-camera-skill-integration.md)：筛选外部提示词包的方法，补充原创改编对照、4 项可选拍法与完整文字示例，以及网页原文和取舍展示。

## 文档之间的关系

产品约束决定业务边界；本体与版本定义正式数据；领域服务执行这些规则；MCP 和网页共享领域服务；技能指导外部 AI 使用它们。生成后端的限制由工作流适配承接，不反向定义人物、故事或镜头的含义。

同一概念的权威定义只维护一处：技术边界见 02，对象与修订见 03，工具基础契约见 04，生成状态见 05，配置与内容判断职责见 07，源码归属见 09，发行目录与安装生命周期见 10，业务职责和提示词分层见 11，工具规模与入参细则见 12。跨文档引用这些定义，避免自行增加第二套状态。

旧版备份、忽略目录和恢复方式见 [LEGACY.md](../LEGACY.md)。旧测试记录不能作为新系统验收结果。

2026-10-04 用户决定移除 Jev：内容和语义由外部客户端 LLM 判断，软件只执行技术校验与正式数据操作。文档01–13中原有 Jev 集成、确认词规则、概率门槛与语义放行描述均已撤销；历史验收记录仅支持当时版本。当前契约以07、源码及14最新实施记录为准。
