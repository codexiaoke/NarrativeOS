# 进程模型与故障边界

状态：Accepted

## 启动顺序

1. Electron `app.ready`；
2. Main 注册权限、导航和 IPC 默认拒绝策略；
3. Main 启动 Kernel Utility Process 并建立 `KernelClient`；
4. 普通模式创建 BrowserWindow；冒烟模式直接执行 health 查询；
5. Renderer 通过 Preload 查询 Kernel 状态。

## 请求生命周期

1. Preload 只接受无参数的 `system.getHealth()`；
2. Main 创建带协议版本和 request ID 的请求；
3. KernelClient 先校验请求，再发送到子进程并启动超时；
4. Kernel 校验消息，通过 QueryBus 执行 handler；
5. Kernel 构造并校验响应；
6. KernelClient 按 request ID 关联、清理计时器并返回；
7. Main 和 Preload 分别再次校验信任边界输出。

## 故障策略

- 非法消息：拒绝当前请求，记录不含 payload 的安全日志；
- Kernel 超时：返回 `KERNEL_TIMEOUT`，删除挂起请求；
- Kernel 退出：所有挂起请求返回 `KERNEL_UNAVAILABLE`；
- 协议不匹配：返回 `PROTOCOL_MISMATCH`，不尝试猜测兼容；
- 应用退出：先停止接受请求，再终止 Kernel。

当前基础不自动重启 Kernel。待出现长任务和恢复需求时，结合幂等性、崩溃频率和恢复语义单独设计。
