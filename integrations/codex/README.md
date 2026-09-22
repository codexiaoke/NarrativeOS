# Codex 接入

`connect --client codex` 从已安装版本生成本机插件目录，包含 `.codex-plugin/plugin.json`、`.mcp.json`、两项技能及哈希清单。`--output` 必须指向不存在的目录；默认留在实例的 clients 目录。命令只生成，不声称已安装或修改客户端。

MCP 使用安装时记录的 Node 24 绝对路径和实例的稳定 launcher，不依赖 shell 配置或 npx 缓存。凭证仍在实例内；不把应用配置复制进插件。插件要在同一台机器上使用。

本地插件可加入个人 marketplace 后经 Codex 的 `plugin add` 安装；修改已安装插件要更新缓存版本并在新会话验收。公共分发、市场上架和一键自动配置尚未实现。已完成本机个人插件安装及两轮 CLI 共创，详见 docs/research/clients-installed-2026-09-22.md；跨客户端完整验收尚未通过。

格式依据：[Codex MCP](https://learn.chatgpt.com/docs/extend/mcp)、[Skills](https://learn.chatgpt.com/docs/build-skills)。当前本机可用 CLI 位于 ChatGPT.app 的 Resources/codex；PATH 中旧 CLI 损坏不代表应用内 CLI 不可用。
