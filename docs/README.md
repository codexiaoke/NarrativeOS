# NarrativeOS 设计与开发文档

以下文档描述产品设计、接口约定与功能边界。安装和本地验证步骤见[仓库首页](../README.md)。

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
| [长期 IP 与连续剧创作](15-series-creation.md) | 系列与分集的图谱和读取接口 |
| [与用户渐进共创](21-progressive-co-creation.md) | 创作中的提案、讨论和确认 |
| [AutoDL 推荐应用与预置工作流](30-autodl-recommended-application.md) | 推荐应用与自定义工作流 |
| [分段生成与潜空间执行修复](31-segment-generation-and-continuation-repair.md) | 分段执行、来源和恢复 |
| [34 WebUI 导航与内容工作区](34-webui-workspaces.md) | 创作页面的组织方式 |
| [42 WorkBuddy 统一入口与专业指导接续](42-workbuddy-guided-entry.md) | 客户端工具与指导入口 |
| [43 WorkBuddy 轻量作品概览](43-workbuddy-project-overview.md) | 作品概览的读取路径 |
| [45 外部视频 API 与 AutoDL Seedance](45-external-video-api.md) | 外部视频服务接入和恢复 |
| [46 Seedance 技能与按模型读取指导](46-seedance-skills-and-model-routing.md) | 按模型选择提示规范 |
| [47 通过 MCP 让外部 AI 操作共享画布](47-canvas-mcp-direction.md) | 共享画布的设计草案 |
