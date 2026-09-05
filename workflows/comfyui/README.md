# Z-Image Turbo INT8 参考图工作流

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
