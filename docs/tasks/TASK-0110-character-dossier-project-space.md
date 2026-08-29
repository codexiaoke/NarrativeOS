# TASK-0110 人物档案与装造连续性项目空间

状态：Completed

## 1. Goal

普通用户在右侧“故事 → 人物”中可以直接看懂每个正式人物的功能、目标、弧光、对白风格、稳定外貌、日常装造和剧情状态造型；若制作层已经形成 Visual Bible，则同一人物卡同时显示具体服装、发妆、配饰、色板和跨场连续性绑定。主对话查询人物时也获得同一份有界人物摘要。

## 2. Source requirements

- RPD 章节或需求 ID：人物与装造、对白、AI 原生创作入口、外部图片/视频生成准备；
- Accepted ADR：ADR-0019、ADR-0021、ADR-0022；
- 模块文档：`docs/modules/narrative-foundation.md`、Production/Visual Bible 相关模块文档；
- 关联 Issue/Task：TASK-0107、TASK-0108、TASK-0109。

## 3. Context

World Architect 已要求每个正式人物具有完整 `CharacterNarrativeProfile`，包括语言风格和纯文字装造状态；Production Visual Bible 已拥有版本化 Character Look、Continuity Group 与 Scene Look Binding；Shot Subject 也必须引用明确 Look 版本。但当前右侧人物页只展示一句人物描述，主对话人物列表也忽略装造和对白风格，导致已经存在的正式数据对 C 端用户不可见。

### 3.1 上游设计就绪检查

- [x] Narrative Profile 继续拥有故事身份、驱动力、对白风格和叙事状态装造；
- [x] Visual Bible 继续拥有可生产的具体 Look、服化道和跨场连续性；
- [x] Shot Contract 继续只引用 Visual Look/Binding 版本，不复制自由文本；
- [x] UI 只读组合两个拥有模块的投影，不建立第三份人物或装造状态；
- [x] 无数据库迁移或正式写命令变化；
- [x] 不展示内部 UUID、内容哈希或模型 rationale。

## 4. In scope

- “故事 → 人物”读取正式 World State 与当前 Visual Bible Workspace；
- 人物卡展示故事档案、对白风格、稳定外貌、日常装造和状态造型；
- 已存在的具体 Character Look 展示服装、发型、妆容、配饰、材质和色板；
- 展示每套 Look 的跨场绑定数量和当前视觉版本状态；
- `narrative.list_characters` 返回有界外貌、装造状态数量和对白风格摘要；
- 组件与 MCP 测试使用真实用户可见的中文人物内容。

## 5. Out of scope

- 新建 Visual Bible Agent 或自动生成图片；
- 在 Renderer 编辑人物、装造、UUID 或 Visual Bible Draft；
- 自动发布 Visual Bible Release；
- 修改 Character Profile、Visual Look、Look Binding 或 Shot Contract Schema；
- 把叙事层日常装造直接冒充成制作层已确认 Look。

## 6. Architecture constraints

- Renderer 只通过命名 Bridge 查询 World State 与 Visual Bible；
- Narrative Profile 与 Production Look 必须在 UI 上明确区分；
- 只读取 `currentVersionId` 对应的 Visual Bible Version，不把历史版本当当前；
- 人物列表输出有界，不把完整 Visual Bible 或全部跨场绑定塞回主 Agent 上下文；
- 项目切换和刷新继续复用项目隔离缓存规则。

## 7. Acceptance criteria

- [x] 有完整 Narrative Profile 的人物卡显示故事功能、外在目标、内在需要、弧光和对白风格；
- [x] 人物卡显示稳定外貌、身份标志、日常衣着、发妆和剧情状态造型；
- [x] 有当前 Visual Bible 的人物显示具体服装、发妆、配饰、色板及跨场绑定数量；
- [x] Visual Bible blocked/empty 时仍正常展示叙事人物档案，不伪造制作造型；
- [x] 主对话人物列表摘要包含对白风格、日常装造、发妆、身份标志与状态数量；
- [x] UI 和工具输出不显示领域 UUID、哈希、rationale 或原始 JSON；
- [x] 全量检查、打包、Smoke 和真实打包 Electron 人物页完成。

## 8. Allowed changes

- `apps/desktop/src/main/project-agent-query-service.ts` 及 Narrative Tool Gateway 测试；
- `apps/desktop/src/renderer/features/project-space/` 及其测试；
- Narrative 模块文档和本 Task Spec。

## 9. Forbidden changes

- 不修改 Kernel 领域写逻辑、数据库或公共 Contract；
- 不在 Renderer 合成人物 Look 或写回 Visual Bible；
- 不把旧 Visual Bible 版本标记为当前；
- 不改动用户正式项目数据做人工验收。

## 10. Validation

- MCP：人物列表的有界人物/装造/对白摘要；
- Model/Component：人物页 World + Visual Bible 查询与人物卡组合；
- 全量：`pnpm check`；
- 打包与 Smoke：`pnpm package`、`pnpm smoke`；
- 人工：真实打包 Electron 打开“故事 → 人物”，检查滚动、空状态和正式人物卡。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：沿用项目绑定 Query 和现有项目隐私门禁；
- Migration：None；
- 回退方案：回退只读投影与工具摘要 Commit，不影响 Narrative/Visual Bible 正式数据。

## 12. Open questions

None。

## 13. Completion evidence

- `pnpm check`：通过，107 个测试文件、476 个测试；
- `pnpm package`：通过，生成 macOS arm64 桌面包；
- `pnpm smoke`：通过，`smoke.ready`，Protocol v39；
- 真实打包 Electron：正常退出并重新打开最新 `NarrativeOS.app`，项目与对话持久化保留；
- 真实项目“DeepSeek 推理验收”的“故事 → 人物”：显示 5 位人物、5 份完整档案、0 套确认制作造型；人物功能、目标、弧光、对白风格、日常装造、发妆、身份标志与状态连续性均可读，未定妆提示准确，长列表可以滚动浏览；
- 未发送模型请求、未修改任何正式项目内容或凭据。
