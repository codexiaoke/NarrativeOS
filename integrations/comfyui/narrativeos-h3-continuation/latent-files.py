"""The exact, non-executable AV safetensors format written by NarrativeOSOutputPack."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import struct

FORMAT = 'narrativeos-h3-av-v1'
MAX_BYTES = 512 * 1024 * 1024
HASH = re.compile(r'^[a-f0-9]{64}$')


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate safetensors header key')
        result[key] = value
    return result


def tensor_descriptor(value, rank, payload_bytes):
    if not isinstance(value, dict) or set(value) != {'dtype', 'shape', 'data_offsets'}:
        raise ValueError('Invalid tensor descriptor')
    dtype, shape, offsets = value['dtype'], value['shape'], value['data_offsets']
    if dtype not in ('F32', 'F16', 'BF16') or not isinstance(shape, list) or len(shape) != rank:
        raise ValueError('Unsupported H3 tensor dtype or rank')
    if any(type(size) is not int or size < 1 or size > 32768 for size in shape):
        raise ValueError('Invalid tensor shape')
    if not isinstance(offsets, list) or len(offsets) != 2 or any(type(value) is not int or value < 0 for value in offsets):
        raise ValueError('Invalid tensor offsets')
    byte_count = 4 if dtype == 'F32' else 2
    for size in shape:
        byte_count *= size
    start, end = offsets
    if end <= start or end > payload_bytes or end - start != byte_count:
        raise ValueError('Tensor shape does not match payload')
    return value


def inspect_file(path, expected_sha256=None):
    """Read bounded safe metadata, all IEEE exponents, and recompute the content hash."""
    if expected_sha256 is not None and not HASH.fullmatch(expected_sha256):
        raise ValueError('Invalid SHA256')
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'rb') as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size < 10 or info.st_size > MAX_BYTES:
            raise ValueError('Invalid latent file size')
        digest = hashlib.sha256()
        for block in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(block)
        sha256 = digest.hexdigest()
        if expected_sha256 is not None and sha256 != expected_sha256:
            raise ValueError('Latent checksum mismatch')
        handle.seek(0)
        header_size = struct.unpack('<Q', handle.read(8))[0]
        if header_size < 2 or header_size > 1024 * 1024 or header_size + 8 >= info.st_size:
            raise ValueError('Invalid safetensors header size')
        header = json.loads(handle.read(header_size).decode('utf8'), object_pairs_hook=unique_object)
        if not isinstance(header, dict) or set(header) - {'latent.0.0', 'latent.0.1', 'latent.1.0', 'latent.1.1', '__metadata__'}:
            raise ValueError('Unsupported H3 archive keys')
        metadata = header.get('__metadata__', {})
        if not isinstance(metadata, dict) or any(not isinstance(value, str) for value in metadata.values()):
            raise ValueError('Invalid safetensors metadata')
        payload_start = 8 + header_size
        video = tensor_descriptor(header.get('latent.0.0'), 5, info.st_size - payload_start)
        audio = tensor_descriptor(header.get('latent.0.1'), 4, info.st_size - payload_start)
        masks = []
        if 'latent.1.0' in header or 'latent.1.1' in header:
            video_mask = tensor_descriptor(header.get('latent.1.0'), 5, info.st_size - payload_start)
            audio_mask = tensor_descriptor(header.get('latent.1.1'), 4, info.st_size - payload_start)
            if video_mask['shape'] != [1, 1, *video['shape'][2:]] or audio_mask['shape'] != [1, 1, 1, audio['shape'][3]]:
                raise ValueError('Invalid archived AV mask shapes')
            masks = [video_mask, audio_mask]
        ordered = sorted((video, audio, *masks), key=lambda item: item['data_offsets'][0])
        if ordered[0]['data_offsets'][0] != 0 or any(ordered[i - 1]['data_offsets'][1] != item['data_offsets'][0] for i, item in enumerate(ordered) if i) or ordered[-1]['data_offsets'][1] != info.st_size - payload_start:
            raise ValueError('Latent payload has gaps, overlaps or trailing bytes')
        batch, channels, temporal, height, width = video['shape']
        audio_batch, audio_channels, stereo, audio_frames = audio['shape']
        if batch != 1 or channels != 24 or temporal < 2 or (temporal - 2) % 5 or height % 2 or width % 2 or audio_batch != 1 or audio_channels != 32 or stereo != 2:
            raise ValueError('Unsupported native H3 AV shape')
        frames = 5 + (temporal - 2) // 5 * 17
        if audio_frames != round(frames * 40 / 24):
            raise ValueError('Video/audio latent clocks differ')
        for tensor in (video, audio, *masks):
            is_mask = any(tensor is descriptor for descriptor in masks)
            start, end = tensor['data_offsets']
            unit = 4 if tensor['dtype'] == 'F32' else 2
            mask = 0x7f800000 if unit == 4 else (0x7c00 if tensor['dtype'] == 'F16' else 0x7f80)
            handle.seek(payload_start + start)
            remaining = end - start
            while remaining:
                chunk = handle.read(min(1024 * 1024, remaining))
                if not chunk or len(chunk) % unit:
                    raise ValueError('Truncated latent data')
                for (bits,) in struct.iter_unpack('<I' if unit == 4 else '<H', chunk):
                    if bits & mask == mask:
                        raise ValueError('Latent contains non-finite values')
                    if is_mask:
                        sign, absolute, one = (0x80000000, 0x7fffffff, 0x3f800000) if unit == 4 else (0x8000, 0x7fff, 0x3c00 if tensor['dtype'] == 'F16' else 0x3f80)
                        if bits & sign and bits & absolute or bits & absolute > one:
                            raise ValueError('Invalid archived AV mask values')
                remaining -= len(chunk)
    return {'format': FORMAT, 'sha256': sha256, 'sizeBytes': info.st_size,
            'video': {'dtype': video['dtype'], 'shape': video['shape'], 'frameCount': frames,
                      'frameRate': 24, 'durationSeconds': frames / 24, 'width': width * 16, 'height': height * 16},
            'audio': {'dtype': audio['dtype'], 'shape': audio['shape'], 'latentFrames': audio_frames,
                      'latentFrameRate': 40, 'durationSeconds': audio_frames / 40}}


def resolve_input_file(input_directory, filename, sha256):
    if not HASH.fullmatch(sha256) or filename != f'narrativeos_latents/{sha256}.safetensors':
        raise ValueError('Loader accepts only a verified content-addressed upload')
    root = Path(input_directory).resolve()
    parent = root / 'narrativeos_latents'
    if parent.is_symlink() or parent.resolve() != parent:
        raise ValueError('Refusing a linked latent upload directory')
    return parent / f'{sha256}.safetensors'


def load_latent(path, sha256):
    # The header/body/hash pass precedes the tensor library. No torch.load / pickle.
    metadata = inspect_file(path, sha256)
    from safetensors.torch import load
    from comfy.nested_tensor import NestedTensor
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'rb') as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size != metadata['sizeBytes']:
            raise ValueError('Latent changed while loading')
        data = handle.read(MAX_BYTES + 1)
    if len(data) != metadata['sizeBytes'] or hashlib.sha256(data).hexdigest() != sha256:
        raise ValueError('Latent changed while loading')
    # Load the immutable verified bytes rather than reopening/mmaping a mutable path.
    tensors = load(data)
    video, audio = tensors['latent.0.0'], tensors['latent.0.1']
    return {'samples': NestedTensor((video, audio))}, metadata
