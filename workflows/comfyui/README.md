# Z-Image Turbo INT8 参考图工作流

当前人物派生图优先使用 `z-image-int8-character-img2img.api.json`：复用原有 Z-Image、编码器和 VAE，默认 denoise 0.30；原图必须绑定正式素材，保持输入构图。[接入状态与剩余工作](../../docs/evaluations/2026-09-08/character-img2img-integration.md)。六宫格表情表使用 `z-image-int8-character-expression-sheet.api.json`：宿主先从正式三视图裁取正面方形头肩参考，再由六个独立表情分支生成并拼成 3×2，不能退回通用低强度重绘。

备选保留：[Qwen Image Edit 2511 人物参考编辑安装包与接入说明](qwen-character-reference-README.md)。当前不要求下载新模型；该方案尚未安装或通过人物一致性实测。

提示词库新增实测：[单幅关键帧 + 纪实／复古／黑白／动画的两轮结果](library-template-test-results.md)。
已保存参考图重绘和文生图两个英文四风格工作流，共实际生成8张；黑白和动画风格在本次文生图测试中更明确。

## 英文测试套件（2026-09-05）

新建的七套工作流已保存到本次 ComfyUI 的工作流列表，名称以 `NarrativeOS-` 开头、以 `-EN` 结尾。
全部沿用本机 INT8 主模型；所有送入生成模型的文字使用英文。中文仅用于标题、说明。
`.json` 是浏览器可导入的节点图，`.api.json` 是 API 格式。图内说明节点记录实际测试状态。

| 工作流文件前缀                           | 用途及当前结果                                                                                           | 本机耗时 |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------- |
| `z-image-int8-strength-grid`             | 原图、0.35、0.55、0.75 四宫格；同英文提示词、同种子，三路依次执行。已实跑。                              | 66.3秒   |
| `z-image-int8-upscale-refine`            | Lanczos放大后轻度重绘，1024→1536，分块解码。已实跑，五官及纹理可能变化。                                 | 64.5秒   |
| `z-image-int8-local-edit`                | 原图+同尺寸白改黑留遮罩；第二轮产生红包，但形状和边缘有瑕疵。遮罩外逐像素差值为0。实验版。               | 24.0秒   |
| `z-image-int8-outpaint`                  | 768方图左右各扩192，输出1152×768；仍有可见接缝和几何不连续。实验版。                                     | 23.2秒   |
| `z-image-int8-multireference-experiment` | VAE参考输入敏感性A/B实验：只将第二参考图反色，结果明显不同，但存在画质瑕疵。不能视为人物身份一致性验证。 | 30.8秒   |
| `z-image-int8-pose-control`              | 参考照片→SDPose→姿态图→Union控制→生成。缺SDPose和Union权重，未实跑。                                     | —        |
| `z-image-int8-depth-control`             | 参考照片→MoGe→灰度深度图→Union控制→生成。缺MoGe和Union权重，未实跑。                                     | —        |

以上为单张示例和固定种子的探索结果，不代表通用质量评估；耗时包含缓存命中的情况。
三档对照排列为：左上原图、右上0.35、左下0.55、右下0.75。0.35较接近原图，较高强度明显改动衣服花纹及行李细节。
实验版的采样成功与效果合格是两件事；局部修改、扩图、多参考均保留已发现的缺陷说明。

测试输入：`narrativeos_reference_dock.png`；局部修改还需要 `narrativeos_bag_mask.png`，已上传到本次服务器。
替换图片时请同时替换同尺寸遮罩；图像的宽高建议为16的倍数。白色区域修改、黑色区域保留。
`demo-mask.json` 是此次示例遮罩的生成图，可重新生成白色矩形羽化遮罩。

测试产物及输入副本保存在本机 `/Users/example/Downloads/NarrativeOS-workflow-suite/`。
每个子目录中的 `12-0.png` 为主结果，`14-0.png` 为对照图；多参考实验另有 `21-0.png`。
服务器原始输出文件名、任务ID和耗时记录在 `test-results.json`，便于从 ComfyUI 历史记录追溯。

### 安装姿态和深度控制缺失的权重

将 `download-suite-models.ps1` 复制到运行 ComfyUI 的 Windows 电脑，在 PowerShell 执行：

```powershell
.\download-suite-models.ps1 -ComfyRoot 'D:\ComfyUI_windows_portable_intel\ComfyUI_windows_portable\ComfyUI'
```

脚本从官方模型库下载三个文件，核对发布的文件大小和 SHA256 后安装；已有文件保留。此脚本尚未在该 Windows 主机执行。
本次连接只能调用 ComfyUI API，未获得该 Windows 主机的文件系统或命令执行通道，因此没有把“脚本已准备”记作“权重已安装”。

- Union Lite → `models/model_patches/`，用于Canny、Pose、Depth：[Alibaba PAI 模型说明](https://huggingface.co/alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union-2.1)。
- `sdpose_wholebody_fp16.safetensors` → `models/checkpoints/`：[Comfy-Org SDPose](https://huggingface.co/Comfy-Org/SDPose)。
- `moge_1_vitl_fp16.safetensors` → `models/geometry_estimation/`：[Comfy-Org MoGe](https://huggingface.co/Comfy-Org/MoGe)。

安装后刷新节点定义或重启，检查加载器下拉框中出现对应文件再运行。姿态/深度控制不能保证人脸身份一致。
多参考实验使用当前存在的 `TextEncodeZImageOmni` 的VAE路径，没有加载视觉编码器；不能从“节点存在”推断当前Turbo权重训练过完整的多图语义编辑。

### 维护与重新运行

```sh
python3 workflows/comfyui/build_suite.py --endpoint http://192.168.1.100:8288
python3 workflows/comfyui/workflow_tools.py --endpoint http://192.168.1.100:8288 register workflows/comfyui/z-image-int8-strength-grid.json NarrativeOS-批量强度对照-EN
python3 workflows/comfyui/workflow_tools.py --endpoint http://192.168.1.100:8288 run workflows/comfyui/z-image-int8-strength-grid.api.json /tmp/strength-test
```

生成器使用服务器实时节点schema检查连线类型，并拒绝提示词中的中文字符；重建会保留 `test-results.json` 的历史测试记录。
改变参数后需重新实测并更新记录，旧记录不自动代表新参数已经通过验证。

## 已运行：参考图重绘

导入 `z-image-int8-reference-img2img.json`。`.api.json` 为 API 执行格式。

1. 在「04 · 参考图」加载自己的图片。
2. 在「06 · 描述希望生成的画面」修改英文提示词。
3. 在 KSampler 调整 `denoise`：默认 0.55；0.35 更接近原图，0.65 变化更大。数值是试用起点，不保证人物身份不变。
4. 点击运行。两处保存节点分别输出生成图、左原图右结果的对照图。

保持原图比例，缩放到约一百万像素，宽高对齐到 16。使用本机已有的
`z_image_turbo_int8_convrot.safetensors`、`qwen_3_4b_fp8_mixed.safetensors`、`ae.safetensors`。

2026-09-05 在 Intel Arc B580 的 ComfyUI 0.33.1 实际运行成功：12 steps、CFG 1、
res_multistep/simple、denoise 0.55、seed 20260905，耗时 24.155 秒（模型命中缓存）。
该版本通过参考图潜变量进行重绘，不是 ControlNet，也不保证角色身份一致。
示例输入名是 `narrativeos_reference_dock.png`，已上传到此次使用的 ComfyUI input 目录；
在其他 ComfyUI 实例导入时必须重新选择参考图。

## 待安装控制权重：Canny 参考图控制

导入 `z-image-int8-reference-canny.json`。使用同一个 INT8 主模型。

参考图 → 缩放 → Canny → ZImageFunControlnet → 8 步采样 → 生成图及对照图。
画幅跟随缩放后的参考图；Canny 阈值 0.3 / 0.4，控制强度 0.75。
调节控制程度使用 ZImageFunControlnet 的 `strength`，采样器 `denoise` 保持 1.0。

需要把下面的额外文件安装到运行 ComfyUI 的电脑的 `ComfyUI/models/model_patches/`：

`Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite-2602-8steps.safetensors`

- [官方模型说明](https://huggingface.co/alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union-2.1)
- [模型下载](https://huggingface.co/alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union-2.1/resolve/main/Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite-2602-8steps.safetensors)
- [ComfyUI 官方 Canny 蓝图](https://github.com/Comfy-Org/ComfyUI/blob/master/blueprints/Canny%20to%20Image%20%28Z-Image-Turbo%29.json)

可在 Windows PowerShell 执行下载脚本，传入实际的 ComfyUI 目录：

```powershell
.\download-controlnet.ps1 -ComfyRoot 'D:\ComfyUI_windows_portable_intel\ComfyUI_windows_portable\ComfyUI'
```

完成后刷新 ComfyUI 的节点定义或重启服务，在模型补丁加载器选择该文件。
此工作流目前仅完成节点类型、连线和参数检查；缺少控制权重，尚未实测 INT8 + Intel XPU 的 ControlNet 兼容性与生成质量。

两套 JSON 均保存了完整独立节点，便于检查和调整。生成器没有修改项目应用代码。

测试约定：所有送入生成模型的提示词均使用英文；中文只用于节点标题和使用说明。
