# Codex 接入

先安装本机服务：

```sh
npx --yes @codexiaoke/narrativeos@latest setup
```

导入并安装自定义插件：

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

命令从已安装版本生成插件目录，包含 `.codex-plugin/plugin.json`、`.mcp.json`、26 项技能、业务参数资料和哈希清单。MCP 使用本机 Node 24 绝对路径及稳定 launcher，不依赖 npx 缓存；凭证仍在服务实例内，不能把插件作为跨电脑的预配置连接分发。

`--install` 使用 Codex 官方 CLI：检测插件能力，复制到个人插件源目录，备份并合并 `~/.agents/plugins/marketplace.json` 中 NarrativeOS 的条目，然后运行 `codex plugin add narrativeos@<个人目录名> --json`。它保留其他插件及目录元信息，核对安装回执和实际安装版本；原目录损坏、符号链接或存在多重同名条目时不覆盖，失败时保留生成包及备份。不会直接编辑缓存、覆盖 `.codex/config.toml` 或提交公开插件市场。

CLI 不在 PATH 时会尝试已安装桌面应用路径；也可以传 `--codex-cli /absolute/path/to/codex`。在 Codex 插件页确认启用，再在新对话中使用。宿主未刷新本地目录时按其提示刷新或重新打开应用；安装成功不等于自然对话质量验收。

只需要手动导入时，省略 `--install`，可用 `--output <不存在的新目录>`。将导出目录作为 `source.path` 加入个人 marketplace，按官方本地插件流程导入。命令只生成时仍返回 `installed: false`。资源与契约由唯一源构建，不直接安装仓库里未经生成的技能目录。

## 旧导入用户更新

此前从本地 `.tgz` 安装本机服务的用户，先运行 `npx --yes @codexiaoke/narrativeos@latest upgrade`；自定义实例沿用原 `--root`。再运行 `connect --client codex` 生成当前已安装版本的新插件目录，继续按原方式手动导入；也可以用 `connect --client codex --install` 更新个人插件源及缓存。

服务升级不会自动替换已经导入 Codex 的技能文件和参数资料。导出包应在用户自己的电脑生成，继续使用该电脑的稳定 launcher 和 Node 路径，不分发他人电脑的预配置连接。

官方格式依据：[Package your plugin](https://developers.openai.com/plugins/build/plugins)。资源与契约版本见同目录 `integration.json` 及导出后的 `narrativeos-resources.json`。
