# WorkBuddy 接入

`connect --client workbuddy` 生成本机 connector 目录：`connector-meta.json`、`mcp.json`、图标、技能和哈希清单。`--output` 必须是新目录。该命令不会修改已有客户端设置，也不会提交到公开市场。

项目与制作技能、长期 IP 与连续剧技能，以及玄幻系统、都市复仇逆袭、家庭现实亲情、古代权谋四项专用短剧技能正文来自顶层 skills；导出时补齐 WorkBuddy 元信息和引用语法，不维护第二份正文。题材方法按当前场面选择，不默认全部加载。每个技能均带自己需要的共享参考和生成的契约字段，可单独启用，使用时不依赖仓库或其他技能。请安装导出目录，不直接安装技能源码。MCP 只启动本机已安装服务的 stdio 桥，密钥留在应用统一配置。

当前资源 0.13.0 共18项技能，包含恋爱婚姻、家庭、文艺等不同方法，以及独立喜剧、悬疑、小说改编与剧情研发。情感、家庭、文艺和玄幻附场面设计与返修参考，video-prompting 包含 MiniMax H3 官方模式应用、动作与声音返修，以及完整和分赛道原创示例。专业资料按适用范围使用。技能选择与创意判断由客户端完成；没有服务端内容路由、创意评分或固定剧情节拍。接入包导出完整不等于 WorkBuddy 已安装或模型行为已经验收。

WorkBuddy 5.6.2 实际界面的「连接器 → 自定义连接器 → 添加 MCP」显示配置路径 `~/.workbuddy/mcp.json`。导出的 mcp.json 可合并其 `mcpServers.narrativeos`；保留其他服务。2026-09-22 的两项技能曾通过本机界面导入，MCP 当时显示 9/9 工具启用；该记录不等于当前技能的模型行为验收。详见 docs/research/clients-installed-2026-09-22.md。

格式依据：[连接器规范](https://open.workbuddy.cn/docs/connector)、[技能规范](https://open.workbuddy.cn/docs/skill)。Node 由安装器记录绝对路径，未声明由 WorkBuddy 自动下载运行时；内容判断使用用户当前客户端的 LLM，软件不另配置判断模型。
