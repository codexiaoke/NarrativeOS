# 人物参考图约束安装包

当前方案已于 2026-09-08 按用户决定改为复用旧模型图生图。以下 Qwen 安装包仅保留为备选，不是当前必需步骤；不继续要求用户下载这些模型。

2026-09-08，接续原任务最后的要求：“需要采用图片来约束”，并按用户已选择的“准备服务器安装脚本”交付。

## Windows 上使用

将整个安装包解压到同一目录，在此目录打开 PowerShell。`ComfyRoot` 应指向含 `main.py` 的 ComfyUI 文件夹；下面沿用先前记录的路径，如安装位置不同请替换。

先查看下载计划（只读取官方模型元数据，不下载权重、不写文件）：

```powershell
.\install-qwen-character-reference.ps1 -ComfyRoot 'D:\ComfyUI_windows_portable_intel\ComfyUI_windows_portable\ComfyUI' -Profile quality-bf16 -PlanOnly
```

确认该电脑有足够空间和内存后，执行同一命令并去掉 `-PlanOnly`，即可下载和安装。下载中断时重跑原命令，继续相同模型版本的下载。如果 Windows 因下载文件标记而阻止脚本，请先查看脚本，再在文件属性中解除阻止；无需全局更改执行策略。

| 配置                       | 模型文件                                                                 | 用途与限制                                                                              |
| -------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `quality-bf16`（默认）     | Qwen Image Edit 2511 BF16 + 完整 Qwen 2.5 VL 7B + Qwen VAE               | 未量化对照基线，约 58 GB 下载量；不是已验收的成片质量预设                               |
| `preview-int8`（显式选择） | Qwen Image Edit 2511 INT8 ConvRot + FP8 scaled Qwen 2.5 VL 7B + 同一 VAE | 约 30 GB 下载量，用于低内存方案对照；Intel XPU 上尚未试跑，不能保证运行或与 BF16 同质量 |

文件大小以 `-PlanOnly` 实时读取的发布信息为准，脚本显示 GiB。运行时还需要额外 RAM／VRAM，磁盘能装下不代表能运行。先前记录的 Intel Arc B580 无法将完整模型一次全部装入显存，需要 ComfyUI 的内存卸载；本次没有验证其速度、内存峰值或算子兼容性。两套配置的编码器均设为 CPU，以降低显存压力，也可能更慢。脚本不会更换现有 Python、PyTorch、ComfyUI 或显卡驱动。

安装后可重复校验全部模型（离线，不重新下载）：

```powershell
.\install-qwen-character-reference.ps1 -ComfyRoot 'D:\ComfyUI_windows_portable_intel\ComfyUI_windows_portable\ComfyUI' -Profile quality-bf16 -VerifyOnly
```

安装脚本会：

1. 从 Comfy-Org 官方模型库读取发布的文件大小、LFS SHA256 和仓库 commit，将选定版本写入 `ComfyUI/NarrativeOS-installations/qwen2511/<配置>/models.lock.json`。续传固定该版本，避免下载期间 `main` 变化导致混装。
2. 校验已有文件；不匹配则报错并保留，匹配则复用。新文件先下载到带哈希的临时文件，校验后才安装。失败时不覆盖旧模型。
3. 将普通节点图复制到 `ComfyUI/user/default/workflows/NarrativeOS/`，API 图复制到安装记录目录。若已有同名工作流内容不同，保留并报错。

等待当前任务完成后自行刷新节点列表或重启 ComfyUI。脚本不重启服务、不提交 `/prompt`、不生成图片，也不发布 NarrativeOS 生产工作流。安装机器必须能访问 Hugging Face；网络错误时保留断点，不改用来源不明的镜像。

## 工作流与 Agent 接入

两套工作流都使用原生节点：`LoadImage → FluxKontextImageScale → TextEncodeQwenImageEditPlus.image1`。同一图片进入正向和负向条件节点；Qwen 节点实际编码图像语义及参考潜变量。采样使用 40 步、CFG 4、Euler/simple、shift 3.1，无 Lightning LoRA。

输出使用独立的 `EmptySD3LatentImage`，默认 1536×1024、batch 1，方便从三视图改成脸部近景、表情表或姿态表；参考图分辨率由缩放节点处理。这是依据官方原生示例调整的单图工作流，尚未证明修改后的采样输出质量。

NarrativeOS 内置工作流目录已新增“人物参考编辑 · Qwen 2511 BF16”和“人物参考编辑 · Qwen 2511 INT8 预览”。安装后可直接对 Agent 说：

> 参考图模型已经装好，检查并接入人物参考编辑工作流。先以小林这张图为基准验证一张脸部近景，检查一致性后给我看，不自动采用。

这会明确授权一次后续连接／生成验收；本安装包的交付本身没有执行它。Agent 可使用内置导入入口取得真实候选，完成依赖审核、绑定图片的真实验证和发布，再建立预设。系统不会让未验证工作流直接进入生产任务。

系统按正式人物视觉与装造版本校验选定候选，自动从项目素材读取图片并上传，保存端口、素材哈希及上传标识。默认仅使用已采用且唯一的主三视图；也可在用户委托范围内指定已检查的同人物当前版本候选作为参考，不自动采用。没有任何图片时，只有首次三视图设计允许明确的 `initial_design`。纯文生图、原图重绘、姿势／深度控制不能替代人物参考编辑。

开发对照端口：人物参考 `4.image`；正向 `6.prompt`；负向 `7.prompt`；画幅 `10.width/height`；采样 `11.seed/steps/cfg`；输出 `13`。示例图片名 `CHOOSE_CHARACTER_REFERENCE.png` 是必须替换的占位符。NarrativeOS 不允许沿用占位符或模板中旧图片。

## 证据边界与来源

本次完成了应用类型检查、参考图契约与工具入口回归、真实项目数据库上的任务创建／重试拦截，以及工作流的离线结构和端口检查。Windows PowerShell 脚本经过代码检查，尚未在 Windows 上执行；模型权重未下载，服务器未安装，未新增 GPU 任务，未完成本轮真实 Agent 生成对话或人物一致性验收。

参考图约束接通后仍需审查小林与梅姨的脸、年龄、发型、体型、服装口袋、袖套、鞋款、工具袋和软尺。三视图角度、表情格数与动作差异也应单独验收，保留候选和失败原因。

官方资料（核对日期 2026-09-08）：

- [ComfyUI Qwen Image Edit 2511 教程](https://docs.comfy.org/tutorials/image/qwen/qwen-image-edit-2511)：原生工作流及一致性能力说明，不能替代本项目实测。
- [官方工作流模板](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_qwen_image_edit_2511.json)：普通与 Lightning 分支、参考条件连线、40步与 CFG 4 配置依据。
- [ComfyUI Qwen 原生节点源码](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_qwen.py)：`TextEncodeQwenImageEditPlus` 的图像编码和参考潜变量实现。
- [官方 Qwen Image Edit 模型](https://huggingface.co/Comfy-Org/Qwen-Image-Edit_ComfyUI/tree/main/split_files/diffusion_models)及[编码器文件](https://huggingface.co/Comfy-Org/Qwen-Image_ComfyUI/tree/main/split_files/text_encoders)：确认 BF16／INT8 与编码器文件名称。具体 revision、大小与 SHA256 由脚本在安装时固定并记录。
