"""Optional H3 references. Blank inputs produce None, never dummy media."""
import hashlib
import math
from pathlib import Path

import folder_paths
import nodes
import torch
from comfy_api.latest import ComfyExtension, InputImpl, io
from comfy_extras.nodes_audio import load as load_audio

WEB_DIRECTORY = "./web"

SKIP = "(skip)"


def empty(value):
    return value is None or not str(value).strip() or value == SKIP


def choices(kind):
    root = Path(folder_paths.get_input_directory())
    files = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())
    return ["", SKIP, *folder_paths.filter_files_content_types(files, [kind])]


def checked_path(value):
    path = Path(folder_paths.get_annotated_filepath(value)).resolve()
    roots = [Path(folder_paths.get_input_directory()).resolve(),
             Path(folder_paths.get_temp_directory()).resolve(),
             Path(folder_paths.get_output_directory()).resolve()]
    if not any(path.is_relative_to(root) for root in roots):
        raise ValueError("Reference must be inside a ComfyUI media directory")
    if not path.is_file():
        raise ValueError(f"Reference file not found: {value}")
    return path


def validate(value):
    if empty(value):
        return True
    try:
        checked_path(value)
    except ValueError as error:
        return str(error)
    return True


def fingerprint(value):
    if empty(value):
        return "empty"
    with checked_path(value).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


class H3OptionalImage(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="H3OptionalImage", display_name="H3 图片（空则跳过）", category="H3/References",
            inputs=[io.Combo.Input("image", options=choices("image"), default="", optional=True, upload=io.UploadType.image)],
            outputs=[io.Image.Output()])

    @classmethod
    def execute(cls, image=""):
        if empty(image):
            return io.NodeOutput(None)
        checked_path(image)
        return io.NodeOutput(nodes.LoadImage().load_image(image)[0][:1])

    @classmethod
    def validate_inputs(cls, image=""):
        return validate(image)

    @classmethod
    def fingerprint_inputs(cls, image=""):
        return fingerprint(image)


class H3OptionalAudio(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="H3OptionalAudio", display_name="H3 音频（空则跳过）", category="H3/References",
            inputs=[io.Combo.Input("audio", options=choices("audio"), default="", optional=True, upload=io.UploadType.audio)],
            outputs=[io.Audio.Output()])

    @classmethod
    def execute(cls, audio=""):
        if empty(audio):
            return io.NodeOutput(None)
        waveform, sample_rate = load_audio(str(checked_path(audio)))
        return io.NodeOutput({"waveform": waveform.unsqueeze(0), "sample_rate": sample_rate})

    @classmethod
    def validate_inputs(cls, audio=""):
        return validate(audio)

    @classmethod
    def fingerprint_inputs(cls, audio=""):
        return fingerprint(audio)


class H3OptionalVideo(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(node_id="H3OptionalVideo", display_name="H3 视频（空则跳过）", category="H3/References",
            inputs=[io.Combo.Input("file", options=choices("video"), default="", optional=True, upload=io.UploadType.video),
                    io.Boolean.Input("include_audio", default=False, optional=True, tooltip="将该视频自带音轨作为参考；会占用提示中的 Audio 编号")],
            outputs=[io.Image.Output(display_name="frames_24fps"), io.Audio.Output(display_name="paired_audio")])

    @classmethod
    def execute(cls, file="", include_audio=False):
        if empty(file):
            return io.NodeOutput(None, None)
        source = InputImpl.VideoFromFile(str(checked_path(file)))
        duration = float(source.get_duration())
        if not math.isfinite(duration) or duration <= 0 or duration > 15.1:
            raise ValueError("H3 reference video must have valid timestamps and be at most 15 seconds; trim it first")
        components = source.get_components()
        fps = float(components.frame_rate)
        if not math.isfinite(fps) or fps <= 0:
            raise ValueError("Invalid reference video frame rate")
        frames = components.images
        count = min(360, int(round(len(frames) * 24 / fps)))
        if count < 5:
            raise ValueError("H3 reference video needs at least 5 frames at 24 fps")
        indices = (torch.arange(count, device=frames.device) * fps / 24).long().clamp(max=len(frames) - 1)
        return io.NodeOutput(frames[indices], components.audio if include_audio else None)

    @classmethod
    def validate_inputs(cls, file="", include_audio=False):
        return validate(file)

    @classmethod
    def fingerprint_inputs(cls, file="", include_audio=False):
        return fingerprint(file), include_audio


class H3OptionalMediaExtension(ComfyExtension):
    async def get_node_list(self):
        return [H3OptionalImage, H3OptionalVideo, H3OptionalAudio]


async def comfy_entrypoint():
    return H3OptionalMediaExtension()
