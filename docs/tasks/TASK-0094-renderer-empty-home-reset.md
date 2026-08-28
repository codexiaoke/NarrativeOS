# TASK-0094 Renderer 空白首页重置

状态：In Progress

## 1. Goal

按用户明确要求移除当前 Renderer 的全部业务页面、工作台、导航与路由，只保留一个能够正常启动和打包的空白首页，为后续 AI 原生 UI 重写建立干净起点。

## 2. Source requirements

- 用户判断当前 UI 仍是传统“点点点”工作流，决定直接重写 UI。
- 用户明确授权删除目前的全部页面，只保留空白首页。
- 删除前必须备份当前分支，确保现有 UI 可以完整恢复。
- 当前数据、Kernel、Agent Host、Electron Main、Preload 和公共契约不属于本次删除范围。

## 3. Architecture decision

- 仅重置 `apps/desktop/src/renderer` 的页面组合层；不删除后端领域实现、数据库、IPC 或 Preload 白名单能力。
- Renderer 入口继续导入正式 UI Tokens 和最小应用样式，继续运行在既有安全 BrowserWindow 中。
- 空白首页不查询项目、不调用 Kernel、不保留旧路由兼容逻辑；所有 Hash 路径都只渲染同一个空白页面。
- 已删除 UI 的恢复来源是 Git 备份分支 `codex/backup-ui-before-rewrite-20260828`，固定提交为 `325a96b`。

## 4. In scope

- 删除 Renderer 的 `features/`、`layout/`、旧页面路由和相应页面测试。
- 将 `App` 收敛为单一空白首页。
- 将 Renderer 样式收敛为覆盖整个窗口的最小空白画布。
- 更新入口和基础样式测试，移除不再使用的 Renderer 页面依赖。
- 执行格式检查、Lint、Typecheck、全量测试、Desktop package 和真实 Electron 空白页冒烟验证。

## 5. Out of scope

- 设计或实现新的 AI 原生首页、会话、项目导航或创作工作流。
- 删除或修改 Kernel、Agent Host、Main、Preload、IPC、领域合同、数据库或用户项目数据。
- 迁移旧页面状态或建立临时兼容页面。
- 推送本次破坏性改动到远端。

## 6. Acceptance criteria

- [ ] 清空前的 `main` 已由独立备份分支固定并可直接恢复。
- [ ] Electron 启动后只显示空白首页，不出现项目、故事、剧本、分镜、素材、生成、版本或设置页面。
- [ ] Renderer 不再包含旧 `features/`、`layout/` 和页面路由源码。
- [ ] 空白首页不调用 Preload/Kernel，不读取或修改任何用户项目数据。
- [ ] Renderer 保持 React 严格模式、安全 Electron 边界和正式 Design Tokens 导入。
- [ ] 格式检查、Lint、Typecheck、全量测试、Desktop package 和真实 Electron 冒烟验证通过。

## 7. Allowed changes

- `apps/desktop/src/renderer/**`
- `apps/desktop/src/styles-foundation.test.ts`
- `apps/desktop/package.json`
- `pnpm-lock.yaml`
- 本 Task Spec。

## 8. Forbidden changes

- 不修改 Main、Preload、Kernel、Agent Host、公共协议或数据库。
- 不删除或提交用户项目文件、凭据、构建缓存、`.codegraph/` 或需求明细。
- 不添加新产品 UI、占位导航、兼容路由或临时假数据。
- 不跳过 Git Hook、测试或构建检查。

## 9. Validation plan

1. 组件测试：`App` 渲染唯一空白首页且不调用 `window.narrativeOS`。
2. 静态边界：Renderer 页面目录、旧路由和页面依赖均不存在。
3. 全仓：Tracked-file Prettier、ESLint、Typecheck、串行 Vitest。
4. Desktop：macOS arm64 package。
5. 真实 Electron：刷新开发窗口，确认只有空白画布且无 Renderer 错误。

## 10. Rollback and data safety

- 直接切换或恢复 `codex/backup-ui-before-rewrite-20260828` 即可取回删除前完整 UI。
- 本次不执行数据库命令，不修改项目包，不调用 Provider，不改变任何正式业务事实。
- 页面删除由单独 Git Commit 记录，可独立 revert。

## 11. Completion evidence

待完成后回填。
