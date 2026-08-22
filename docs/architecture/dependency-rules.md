# 依赖方向与代码所有权

状态：Accepted

## 允许的方向

```text
apps/desktop ──► contracts, kernel-client, diagnostics, ui
apps/kernel  ──► contracts, command-bus, diagnostics
kernel-client ─► contracts
command-bus   ─► （无项目内依赖）
diagnostics   ─► （无项目内依赖）
ui            ─► React
contracts     ─► Zod
```

依赖箭头只能朝右侧或更内层。共享包不得依赖 `apps/`，Kernel 包不得依赖桌面应用，UI 包不得依赖 Kernel。

## 导入规则

- 跨包只从包名公开入口导入，例如 `@narrativeos/contracts`；
- 禁止 `@narrativeos/contracts/src/...` 和跨包相对路径；
- 同一包内部优先相对导入；
- 类型使用 `import type`；
- 公共入口只导出调用者确实需要的 API。

## 新建包门槛

同时满足以下条件才新建包：

1. 有单一可命名职责；
2. 至少有一个真实调用者；
3. 能定义稳定公开入口；
4. 独立测试或权限边界带来明确价值。

否则先留在拥有该职责的应用或包内。
