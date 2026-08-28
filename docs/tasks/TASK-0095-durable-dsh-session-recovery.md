# TASK-0095 DSH 会话持久恢复

状态：Completed

## Goal

让 AI 创作会话以 DSH 官方 JSONL 持久记录为唯一运行时会话来源，在 NarrativeOS 重启后恢复会话目录、消息、思考、工具和工作流展示，并能够继续原会话。

## Scope

- 在 `runtime-dsh` 中读取 `DSH_SESSION_ROOT` 下的官方会话记录，过滤子 Agent 会话。
- 增加经过运行时校验的会话目录与历史 Query IPC。
- Renderer 启动时恢复最近会话，按需加载其他会话，空白临时会话不形成第二真源。
- 保持 Renderer 无 Node/文件系统能力，存储路径不跨 IPC 暴露。

## Acceptance criteria

- [x] 已产生内容的会话在完整退出并重新启动 Electron 后仍出现在侧栏。
- [x] 打开历史会话能恢复用户消息、回答、思考、工具和工作流状态。
- [x] 恢复后的会话可以继续发送新消息。
- [x] 子 Agent 会话不出现在主会话目录。
- [x] 损坏或不完整的单行记录不会导致整个目录不可用。
- [x] Runtime、Main、Preload、Renderer 的定向测试、类型检查与 Lint 通过；生产 Vite bundle 构建通过，Forge 最终封装因访问 GitHub 地址超时而中断。

## Non-goals

- 不把 DSH Session 提升为项目正式领域事实。
- 不复制会话到 `localStorage`、React Store、workspace SQLite 或 project SQLite。
- 不新增删除、重命名、导出和跨设备同步会话能力。

## Validation

1. 使用临时目录构造 DSH JSONL，验证列表、排序、历史投影和子 Agent 过滤。
2. 验证 Main IPC 与 Preload 的请求/响应 Schema。
3. 验证 Renderer 启动恢复和按需切换。
4. 使用真实 DSH 数据完整重启 Electron 两次，均恢复 8 个主会话；切换历史工作流会话后核对了用户消息、Think、工具、工作流与最终回答。
5. 在恢复会话中输入“继续完善这个场景”，确认发送按钮启用后清空输入，未发起付费模型请求。

## Evidence

- `pnpm exec vitest run packages/runtime-dsh/tests/session-catalog.test.ts packages/runtime-dsh/tests/runtime.test.ts apps/desktop/src/main/dsh-ipc.test.ts apps/desktop/src/preload/preload.test.ts apps/desktop/src/renderer/app.test.tsx`：24 tests passed。
- `pnpm test`：99 files / 374 tests passed。
- `runtime-contracts`、`runtime-dsh`、`desktop` TypeScript typecheck：通过。
- 受影响 TypeScript/TSX 文件 ESLint：通过。
- `pnpm --filter @narrativeos/desktop package`：Main、Preload、Kernel 与 Renderer 生产构建通过；Forge 复制文件阶段访问 `20.205.243.166:443` 超时，未完成最终 `.app` 封装。
