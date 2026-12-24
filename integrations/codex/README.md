# Codex 接入

## 安装最新版

在 macOS 的 Node.js 24 环境中安装本机服务：

```sh
npx --yes @codexiaoke/narrativeos@latest setup
```

导入并安装自定义插件：

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

命令从已安装版本生成插件目录，包含 `.codex-plugin/plugin.json`、`.mcp.json`、28 项技能、业务参数资料和哈希清单。资源0.64.0新增Seedance专用提示入口，按实际2.0系列或2.5写法读取；H3规范仅在选择H3时读取。MCP 使用本机 Node 24 绝对路径及稳定 launcher，不依赖 npx 缓存；凭证仍在服务实例内，不能把插件作为跨电脑的预配置连接分发。

`--install` 使用 Codex 官方 CLI：检测插件能力，复制到个人插件源目录，备份并合并 `~/.agents/plugins/marketplace.json` 中 NarrativeOS 的条目，然后运行 `codex plugin add narrativeos@<个人目录名> --json`。它保留其他插件及目录元信息，核对安装回执和实际安装版本；原目录损坏、符号链接或存在多重同名条目时不覆盖，失败时保留生成包及备份。不会直接编辑缓存、覆盖 `.codex/config.toml` 或提交公开插件市场。

CLI 不在 PATH 时会尝试已安装桌面应用路径；也可以传 `--codex-cli /absolute/path/to/codex`。在 Codex 插件页确认启用，再在新对话中使用。宿主未刷新本地目录时按其提示刷新或重新打开应用；安装成功不等于自然对话质量验收。

只需要手动导入时，省略 `--install`，可用 `--output <不存在的新目录>`。将导出目录作为 `source.path` 加入个人 marketplace，按官方本地插件流程导入。命令只生成时仍返回 `installed: false`。资源与契约由唯一源构建，不直接安装仓库里未经生成的技能目录。

## 更新到最新版

在原安装电脑上依次执行，第一条成功后再执行第二条：

```sh
npx --yes @codexiaoke/narrativeos@latest upgrade
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

第一条更新本地服务并备份数据库，第二条更新 Codex 插件及技能。完成后刷新网页，在 Codex 中新开对话。可运行 `npx --yes @codexiaoke/narrativeos@latest doctor` 查看本机服务版本与运行状态。

使用自定义实例目录时，上述命令都追加相同的 `--root "/path/to/NarrativeOSService"`。导出包在用户自己的电脑生成，使用该电脑的稳定 launcher 和 Node 路径。

官方格式依据：[Package your plugin](https://developers.openai.com/plugins/build/plugins)。资源与契约版本见同目录 `integration.json` 及导出后的 `narrativeos-resources.json`。

删除、回收站及恢复与网页、WorkBuddy 共用业务接口；明确删除范围后先预览关联，恢复只合并被删记录。使用方法由 revision-review 与共享删除恢复指南提供。
