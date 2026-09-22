# WorkBuddy 接入

`connect --client workbuddy` 生成本机 connector 目录：`connector-meta.json`、`mcp.json`、图标、技能和哈希清单。`--output` 必须是新目录。该命令不会修改已有客户端设置，也不会提交到公开市场。

共创和故事技能正文来自顶层 skills；导出时补齐 WorkBuddy 元信息和引用语法，不维护第二份正文。MCP 只启动本机已安装服务的 stdio 桥，密钥留在应用统一配置。

WorkBuddy 5.6.2 实际界面的「连接器 → 自定义连接器 → 添加 MCP」显示配置路径 `~/.workbuddy/mcp.json`。导出的 mcp.json 可合并其 `mcpServers.narrativeos`；保留其他服务。技能安装和真实模型共创仍须分别验收，文件生成不能替代该证据。

格式依据：[连接器规范](https://open.workbuddy.cn/docs/connector)、[技能规范](https://open.workbuddy.cn/docs/skill)。Node 由安装器记录绝对路径，未声明由 WorkBuddy 自动下载运行时；不需要用户另填 Jev 密钥。
