"""Experimental output-only node. Does not alter models, conditioning or samples."""
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import struct
import uuid


def write_float_wav(path, interleaved_bytes, sample_rate, channels):
    """IEEE float32 WAV: retain decoded samples rather than quantizing to PCM16."""
    frame_bytes = channels * 4
    if sample_rate <= 0 or channels <= 0 or len(interleaved_bytes) % frame_bytes:
        raise ValueError('Invalid audio layout')
    frames = len(interleaved_bytes) // frame_bytes
    fmt = struct.pack('<HHIIHH', 3, channels, sample_rate,
                      sample_rate * frame_bytes, frame_bytes, 32)
    payload = (b'fmt ' + struct.pack('<I', len(fmt)) + fmt
               + b'fact' + struct.pack('<II', 4, frames)
               + b'data' + struct.pack('<I', len(interleaved_bytes)) + interleaved_bytes)
    path.write_bytes(b'RIFF' + struct.pack('<I', 4 + len(payload)) + b'WAVE' + payload)


def describe_file(path):
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return {'file': path.name, 'sizeBytes': path.stat().st_size, 'sha256': digest.hexdigest()}


def freeze_latent(value, tensors, key='latent'):
    """Safe tensor payload plus a typed tree, never pickle executable objects."""
    import torch
    if torch.is_tensor(value) and not getattr(value, 'is_nested', False):
        tensor = value.detach().cpu().contiguous().clone()
        tensors[key] = tensor
        return {'kind': 'tensor', 'key': key, 'dtype': str(tensor.dtype), 'shape': list(tensor.shape)}
    # H3 uses ComfyUI's NestedTensor for the separate video/audio streams.
    if callable(getattr(value, 'unbind', None)):
        return {'kind': 'nested', 'items': [freeze_latent(v, tensors, f'{key}.{i}')
                                          for i, v in enumerate(value.unbind())]}
    if isinstance(value, dict):
        if not all(isinstance(k, str) for k in value):
            raise ValueError('Latent metadata keys must be strings')
        return {'kind': 'dict', 'items': {k: freeze_latent(v, tensors, f'{key}.{i}')
                                        for i, (k, v) in enumerate(value.items())}}
    if isinstance(value, (list, tuple)):
        return {'kind': 'tuple' if isinstance(value, tuple) else 'list',
                'items': [freeze_latent(v, tensors, f'{key}.{i}') for i, v in enumerate(value)]}
    if value is None or isinstance(value, (str, bool, int)):
        return {'kind': 'value', 'value': value}
    if isinstance(value, float) and math.isfinite(value):
        return {'kind': 'value', 'value': value}
    raise TypeError(f'Unsupported latent metadata: {type(value).__name__}; refusing incomplete archive')


class NarrativeOSOutputPack:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'images': ('IMAGE',), 'audio': ('AUDIO',), 'samples': ('LATENT',),
                             'fps': ('FLOAT', {'default': 24.0, 'min': 1.0, 'max': 120.0}),
                             'save_latent': ('BOOLEAN', {'default': True})},
                'hidden': {'prompt': 'PROMPT', 'unique_id': 'UNIQUE_ID'}}

    RETURN_TYPES = ('IMAGE', 'AUDIO', 'STRING')
    RETURN_NAMES = ('images', 'audio', 'video_filename_prefix')
    FUNCTION = 'save'
    CATEGORY = 'NarrativeOS/testing'
    OUTPUT_NODE = True

    def save(self, images, audio, samples, fps=24.0, save_latent=True, prompt=None, unique_id=None):
        import folder_paths
        import numpy as np
        from PIL import Image
        from safetensors.torch import save_file

        if images.ndim != 4 or images.shape[0] < 1 or images.shape[-1] not in (3, 4):
            raise ValueError('Expected nonempty decoded IMAGE batch')
        waveform = audio['waveform']
        if waveform.ndim != 3 or waveform.shape[0] != 1 or waveform.shape[-1] < 1:
            raise ValueError('Expected one nonempty AUDIO batch; refusing to silently discard batches')
        if not math.isfinite(float(fps)) or fps <= 0:
            raise ValueError('Invalid frame rate')
        pack_id = uuid.uuid4().hex
        root = Path(folder_paths.get_output_directory()) / 'narrativeos_packs'
        root.mkdir(exist_ok=True)
        temporary = root / ('.pending-' + pack_id)
        destination = root / pack_id
        temporary.mkdir()
        try:
            count = int(images.shape[0])
            # These are candidate samples, not automatically approved continuity frames.
            indices = sorted({0, count - 1, max(0, count - 1 - round(fps / 2))})
            frames = []
            for index in indices:
                pixels = images[index].detach().cpu().float().numpy()
                if not np.isfinite(pixels).all():
                    raise ValueError('Decoded frame contains non-finite pixels')
                path = temporary / f'frame-{index:06d}.png'
                Image.fromarray(np.rint(np.clip(pixels, 0, 1) * 255).astype(np.uint8)).save(path)
                frames.append({'file': path.name, 'frameIndex': index, 'atSeconds': index / fps})
            sound = waveform[0].detach().cpu().float().transpose(0, 1).contiguous().numpy()
            if not np.isfinite(sound).all():
                raise ValueError('Decoded audio contains non-finite samples')
            rate = int(audio['sample_rate'])
            write_float_wav(temporary / 'native-audio.wav', sound.astype('<f4').tobytes(), rate, int(sound.shape[1]))
            latent_tree = None
            if save_latent:
                tensors = {}
                latent_tree = freeze_latent(samples, tensors)
                if not tensors:
                    raise ValueError('No latent tensors supplied')
                save_file(tensors, str(temporary / 'latent.safetensors'))
            (temporary / 'executed-api.json').write_text(json.dumps(prompt, ensure_ascii=False, indent=2), encoding='utf8')
            manifest = {'schemaVersion': 1, 'packId': pack_id, 'nodeId': str(unique_id),
                        'status': 'auxiliary_files_saved', 'videoStatus': 'written_by_downstream_node',
                        'fps': fps, 'frameCount': count, 'durationSeconds': count / fps,
                        'width': int(images.shape[2]), 'height': int(images.shape[1]),
                        'frames': frames, 'audio': {'sampleRate': rate, 'channels': int(sound.shape[1]),
                                                   'samples': int(sound.shape[0]), 'encoding': 'float32'},
                        'latentTree': latent_tree, 'latentReuseValidated': False,
                        'files': [describe_file(p) for p in sorted(temporary.iterdir())]}
            (temporary / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf8')
            os.replace(temporary, destination)
        except Exception:
            shutil.rmtree(temporary)
            raise
        prefix = f'narrativeos_packs/{pack_id}/video'
        info = {'filename': 'manifest.json', 'subfolder': f'narrativeos_packs/{pack_id}', 'type': 'output'}
        # Pass through the exact original tensors/audio; no resampling or model changes.
        return {'ui': {'text': [json.dumps(info)]}, 'result': (images, audio, prefix)}


NODE_CLASS_MAPPINGS = {'NarrativeOSOutputPack': NarrativeOSOutputPack}
NODE_DISPLAY_NAME_MAPPINGS = {'NarrativeOSOutputPack': 'NarrativeOS · 输出归档测试'}
