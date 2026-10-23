# DSW 实例恢复

本目录是该 AMD gfx942 部署的恢复脚本源。服务器运行副本位于 `/mnt/workspace/comfy-deploy/recovery`；程序、缓存、私有网络配置和生成结果均依赖保留的 `/mnt/workspace`。继续使用原 ModelScope AMD ROCm 7.2 镜像；这不是迁移到任意镜像的安装器。

## 实例重新开启后

在 Jupyter 的空闲终端执行一次：

```bash
bash /mnt/workspace/comfy-deploy/restore-instance.sh
```

脚本检查并恢复 AITER 扩展缓存与字体链接，启动 EasyTier，再启动 ComfyUI；ComfyUI 启动时检查 Python/ROCm 版本、Kitchen 补丁、7 个模型的 SHA256 和节点。恢复入口等到接口及 V8 节点可用才返回成功，结果写入 `/mnt/workspace/comfy-deploy/logs/last-instance-recovery.json`。重复执行复用已运行的服务，不取消生成或重启服务。

状态与日志：

```bash
bash /mnt/workspace/comfy-deploy/restore-instance.sh status
bash /mnt/workspace/comfy-deploy/comfy.sh logs
bash /mnt/workspace/easyTier/easytier.sh status
```

EasyTier 继续支持 `start`、`stop`、`restart`、`status`、`log`。默认地址为 `http://192.0.2.20:8188`；恢复脚本的本机接口检查不能代替连接电脑的组网检查。没有安装依赖根盘的 systemd 服务或登录钩子，也没有配置平台自动执行：实例开启后仍需运行上面的命令。

## 持久化与恢复范围

| 内容 | 持久化位置及恢复行为 |
| --- | --- |
| EasyTier 2.6.4 | `/mnt/workspace/easyTier/bin` 直接运行。固定版本 ZIP 保存在同目录的 `cache`，校验官方发布的 SHA256；二进制缺失时从 ZIP 恢复，不依赖 `/opt`。仅 ZIP 也缺失时才下载固定版本，下载仍必须通过哈希检查。 |
| 网络身份、地址和密钥 | 原 `/mnt/workspace/easyTier/easytier.toml` 原样保留；不打印、提交或生成默认配置。 |
| AITER 扩展 | 116 个实际安装的 `.so`，共 2,272,596,600 字节，保存在 `/mnt/workspace/.cache/comfy/aiter-jit`。`aiter-jit-manifest.json` 固定大小和 SHA256；缺失时仅从相同镜像的匹配源恢复。 |
| 编译及模型缓存 | `runtime-env.sh` 将 AITER、Torch extensions、Inductor、Triton、HF、Torch、MIOpen 缓存全部指向工作空间。 |
| 字体 | 字体实体已经在持久 venv 的 matplotlib 中；重新创建 `/usr/share/fonts/truetype/DejaVuSans.ttf` 链接。 |
| Python 新增依赖和 Kitchen 补丁 | `/mnt/workspace/comfy-env`；启动时验证原版本和补丁，不重新安装或升级。 |
| 模型、节点、工作流、输入和输出 | 原工作空间目录继续使用。7 个模型实体在 `/mnt/workspace/model-store/narrativeos-v8`，恢复文件链接并校验内容；模型权重及采样参数不改动。 |
| 锁和 PID | 临时锁在 `/tmp` 重新创建；EasyTier 必须核对实际程序路径、配置参数和进程启动时间，旧 PID 不会导致误杀其他程序。 |

系统 Python、ROCm、Torch、Triton 和 AITER 的源代码/内核来自原基础镜像。版本锁、GPU 检查及 AITER 源文件哈希用于发现镜像变化；不把已有 `.so` 强行加载到不匹配的底座，也不自动用新版包替代。工作空间整体被删除或换镜像不在本恢复范围内。

发现现有文件与固定哈希不同会报错并保留文件；不会静默覆盖用户修改。完整启动日志在 `comfy-deploy/logs/comfyui.log`，网络私有日志在 `easyTier/easytier.log`。之前脚本和根盘程序备份在 `comfy-deploy/backups/20261023-instance-recovery`。

## 部署对应关系

| 本目录源文件 | 实例路径 |
| --- | --- |
| `recover-instance.py`、`runtime-env.sh`、`aiter-jit-manifest.json` | `/mnt/workspace/comfy-deploy/recovery/` |
| `restore-instance.sh`、`run-comfy.sh` | `/mnt/workspace/comfy-deploy/` |
| `easytier.sh` | `/mnt/workspace/comfy-deploy/recovery/easytier.sh`；`/mnt/workspace/easyTier/easytier.sh` 链接到该受版本管理的文件。 |

验收脚本在 `tests/acceptance/comfyui/instance-recovery-test.py` 和 `instance-recovery-gpu-smoke.py`。前者使用隔离临时目录，后者必须在真实 AMD GPU 上、加载 `runtime-env.sh` 后运行，并显式传入结果文件路径。

2026-10-23 已通过根盘文件缺失的实际演练：移走 `/opt/easytier`、删除所建字体链接，禁用下载后从工作空间恢复；模型校验、节点接口、6 项真实 GPU 数值检查及本机 EasyTier 直连均通过。重复执行后两个服务的 PID 保持不变。没有重启整台云实例，也没有因此新增视频画质结论。详见 [恢复验收记录](../../../../docs/evaluations/2026-10-23/aliyun-v8-recovery/README.md)。
