# V8 在 AMD gfx942 上的部署版本

根据用户 2026-10-23 的明确委托，从全局 `V8 原INT8｜可选参考图（最多7张）｜潜空间续接 guide` v2 导出独立 AMD 兼容图。原工作流不覆盖，应用运行时也不自动转换工作流。原图指纹为 `855265b50e85edf51b2a131c60da242f1efb506527e1396b9318d264c0723fc7`。

`workflow-api.json` 是原生 API 图；`input-mapping.json` 保留最多 7 张独立参考图、可选 AV 潜空间、guide 续接、原声及成套输出的映射。未使用的可选标准 LoadImage 支路由应用现有绑定逻辑排除，不使用原图默认图片凑槽位。

## 保留与适配

原始模型文件名、权重、两个 LoRA 强度（Turbo 0.75、电影质感 0.5）、`er_sde`、10 步 ManualSigmas、随机种子、1376×768、24fps、视频/音频 VAE、H.264 CRF16、AV 续接及输出链均保留。默认请求 10.125 秒，243 帧；单次仍须遵守 15 秒上限。

仅做三项明确的环境适配：

| 原节点 | AMD 图处理 | 原因 |
| --- | --- | --- |
| 748 `ModelAttentionBackend` / comfy kitchen attention | `H3AiterDenseAttention`，AITER BF16 dense attention | comfy-kitchen 0.2.35 的 HIP 验证清单不含 gfx942；没有伪装启用原 INT8 attention |
| 665 `WJILatentPreset` | 665、666 两个原生整数节点，输出原宽高 | 未找到该镜像专用节点的公开源码；原图只消费宽高输出 |
| 3871 `ZealmanH3ApplyUniBlockSwap` | 移除，677 接回 3870 | 未找到公开源码；本机 192 GB 显存先验证无需单层换出 |

改变了 attention 的数值实现，不能据此声称与 NVIDIA 原图逐像素相同。INT8 主模型与文本编码器仍为原来的 INT8 文件；BF16 指此处 attention 的计算精度。`h3_aiter_dense.py` 复用该用户服务器已有的 AITER 节点，只对 H3 的 56 头、128 维 FP16/BF16 路径启用，其他情况回退 PyTorch。

## 模型和节点

`v8-models-manifest.json` 固定 7 个文件的字节数、SHA256 与来源，共 54,864,827,276 字节。包含原主模型、文本编码器、两个 VAE、两个 LoRA 以及预览用 `taeh3`。主模型和 Turbo 同时记录经 SHA256 比对一致的魔搭镜像。电影质感 LoRA 的源文件名含空格，部署别名按原图保留；内容哈希不变。

服务器模型实体放在 `/mnt/workspace/model-store/narrativeos-v8`，ComfyUI 按文件软链接。`/mnt/workspace/comfy-deploy/v8-deployment` 保存恢复脚本、清单、原图和运行证据。日常入口为 `bash /mnt/workspace/comfy-deploy/comfy.sh start`，启动校验环境及文件，不更新依赖。

`node-sources.json` 固定 Easy Use、Comfyroll、KJNodes、VideoHelperSuite、Memory Cleanup 和 ReservedVRAM 的仓库提交。另安装本仓库的 `../narrativeos-h3-continuation` 和 `tests/acceptance/comfyui/output-pack-node`。依赖锁只包含此次增加的节点依赖；底座沿用服务器原来的完整 runtime-lock。

Easy Use 使用 diffusers 0.40.0，以保留原 huggingface-hub 1.28.0。ROCm 7.2、PyTorch 2.12.0+git6bbd260、ComfyUI d0632a6、Triton 和 Kitchen 的包版本均未升级。Kitchen 0.2.35 应用了下述明确记录的源码补丁。

## 验证状态

2026-10-23 已完成 7 个模型的大小及 SHA256 校验，实际 `/object_info` 中本图无缺失节点。AITER 在真实 GPU 上完成 256/1024/4096 token、两种张量布局的 6 项数值检查：输出均有限，相对 FP32 PyTorch SDPA 的 L2 误差约 0.21%–0.23%，实际载入 MI308 内核。

完整图已实际产出 243 帧 / 10.125 秒首段，并使用其真实 AV 归档完成 56 帧 / 2.333 秒原生 guide 续接。两次均通过完整视频解码、音轨/潜空间与文件哈希检查，结果已保存到本机。首段总耗时 1212.620 秒，短续接 341.249 秒。服务进程重启已验证；整台实例重启、NarrativeOS 后台直连、7 张同时输入和最终艺术质量没有因此推定通过。详见 [本次真实运行记录](../../../docs/evaluations/2026-10-23/aliyun-v8-amd/README.md)。

## 长序列 INT8 内核修复

首轮完整测试 `redacted-reference-1` 失败，未产生成片。AITER 已实际处理 82,079 token 的 BF16 attention；错误发生在后续 MLP 的 Kitchen Triton INT8 线性层。其 82,079×28,672 输出有 2,353,369,088 个元素，原内核以 32 位整数乘步长导致越界。

`kitchen-int8-int64-index.patch` 对两个 INT8 矩阵内核的行列偏移提前转 int64，不改变量化、权重、采样或矩阵数学。`ensure-kitchen-index-fix.py` 校验 0.2.35 和补丁前后文件 SHA256；已应用则只验证，未知源码拒绝覆盖，应用前保留备份。服务器启动已加入此校验。

真实 gfx942 GPU 验证包含两种 scale 布局的小矩阵和原失败尺寸：全部输出有限，小矩阵抽样完全一致；大矩阵抽样相对 FP32 累加参考的 L2 误差为 0.00001646。重现脚本位于 `tests/acceptance/comfyui/h3-v8-amd-int8-index-smoke.py`，运行时显式传入证据输出目录；不能在无 AMD GPU 的普通测试中执行。随后按完全相同的首段请求重跑成功；原失败记录保留在本次验收证据中。

## 打开与恢复

在 ComfyUI 工作流列表打开 `V8-AMD-gfx942-2ref-guide-example` 或 `V8-AMD-gfx942-AV-guide-example`。前者是两图独立生成，后者明确使用本次首段 AV 状态。示例输入属于技术测试素材，正式生成须选择所需人物/无人场景原图。

实例重新开启后执行 `bash /mnt/workspace/comfy-deploy/restore-instance.sh`，恢复 EasyTier、AITER 缓存和字体链接，再启动并检查 ComfyUI。EasyTier 程序现直接保存在工作空间，避免 `/opt` 清空后失效；原网络身份、模型和采样参数保留。日常仅启动 ComfyUI 仍可使用 `comfy.sh start`。范围、日志与部署方式见 [实例恢复说明](recovery/README.md)。完整实例重启未实测。

DSW 网关会把 NarrativeOS 后台请求重定向到阿里云登录页；EasyTier 恢复后，本机已通过 `http://192.0.2.20:8188` 实测接口直连。应用中的服务器配置与全局库尚未切换。独立 AMD 文件未覆盖全局原图；以 AI 来源登记时被现有仅接受用户 API 文件的工具约束拒绝，未更改来源绕过。
