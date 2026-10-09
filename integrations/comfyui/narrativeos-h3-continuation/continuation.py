"""Explicit native H3 AV continuation. No model, sampler, sigma or VAE rewriting."""
import inspect
import math


def frame_count(temporal):
    if temporal < 2 or (temporal - 2) % 5:
        raise ValueError('H3 video token count must have the native 5k+2 layout')
    return 5 + (temporal - 2) // 5 * 17


def video_tokens(frames):
    if type(frames) is not int or frames < 5 or (frames - 5) % 17:
        raise ValueError('This native H3 node requires an exact 17k+5 frame boundary; it does not silently round')
    return 2 + (frames - 5) // 17 * 5


def streams(latent):
    import torch
    from comfy.nested_tensor import NestedTensor
    samples = latent.get('samples') if isinstance(latent, dict) else None
    if not isinstance(samples, NestedTensor) or len(samples.tensors) != 2:
        raise ValueError('Expected native Comfy H3 AV NestedTensor')
    video, audio = samples.tensors
    if not torch.is_tensor(video) or not torch.is_tensor(audio) or video.ndim != 5 or audio.ndim != 4:
        raise ValueError('Expected H3 video/audio tensor ranks')
    if tuple(video.shape[:2]) != (1, 24) or tuple(audio.shape[:3]) != (1, 32, 2):
        raise ValueError('Unsupported H3 AV channels or batches')
    frames = frame_count(video.shape[2])
    if video.shape[3] < 1 or video.shape[4] < 1 or audio.shape[-1] != round(frames * 40 / 24):
        raise ValueError('Invalid H3 spatial shape or AV clocks')
    if video.dtype not in (torch.float32, torch.float16, torch.bfloat16) or audio.dtype not in (torch.float32, torch.float16, torch.bfloat16):
        raise ValueError('Unsupported H3 tensor dtype')
    if not bool(torch.isfinite(video).all()) or not bool(torch.isfinite(audio).all()):
        raise ValueError('Non-finite H3 latent values')
    return video, audio, frames


def require_native_support(model, masked):
    from comfy.ldm.minimax.model import PackedLayout
    parameters = inspect.signature(PackedLayout.__init__).parameters
    if 'keyframes' not in parameters or 'frame_count' in parameters:
        raise RuntimeError('This ComfyUI H3 runtime lacks native arbitrary AV guides; update it explicitly before use')
    if masked:
        base_model = getattr(model, 'model', None)
        diffusion = getattr(base_model, 'diffusion_model', None)
        signature = inspect.signature(diffusion.forward).parameters if diffusion is not None else {}
        if 'denoise_mask' not in signature or 'audio_denoise_mask' not in signature:
            raise RuntimeError('The selected model lacks native video and audio denoise-mask support')
        if not callable(getattr(base_model, '_denoise_mask_conds', None)):
            raise RuntimeError('This ComfyUI model base cannot transport native AV denoise masks')


def prepare_continuation(positive, source_latent, target_latent, source_end_frames, context_frames,
                         strategy='guide', redraw_strength=0.0, model=None):
    import torch
    from comfy.nested_tensor import NestedTensor
    import node_helpers
    if strategy not in ('guide', 'masked', 'guide_redraw'):
        raise ValueError('Unknown continuation strategy')
    if not math.isfinite(float(redraw_strength)) or redraw_strength < 0 or redraw_strength > 1:
        raise ValueError('Invalid redraw strength')
    if strategy == 'guide_redraw' and redraw_strength <= 0:
        raise ValueError('guide_redraw requires an explicit positive redraw strength')
    if strategy != 'guide_redraw' and redraw_strength != 0:
        raise ValueError('A redraw strength is only applicable to guide_redraw')
    require_native_support(model, strategy != 'guide')
    source_video, source_audio, source_frames = streams(source_latent)
    target_video, target_audio, target_frames = streams(target_latent)
    if set(target_latent) != {'samples'} or bool(torch.count_nonzero(target_video)) or bool(torch.count_nonzero(target_audio)):
        raise ValueError('Continuation requires a fresh empty AV target; existing samples/masks are not silently replaced')
    end_tokens, context_tokens = video_tokens(source_end_frames), video_tokens(context_frames)
    if source_end_frames > source_frames or context_frames > source_end_frames or context_frames >= target_frames:
        raise ValueError('Selected source/context exceeds the available source or target window')
    if source_video.shape[3:] != target_video.shape[3:]:
        raise ValueError('Latent continuation requires the same canvas; no hidden VAE round trip is performed')
    if not isinstance(positive, list) or not positive:
        raise ValueError('Expected nonempty Comfy CONDITIONING')
    existing_guides = []
    for entry in positive:
        if not isinstance(entry, (list, tuple)) or len(entry) != 2 or not isinstance(entry[1], dict):
            raise ValueError('Invalid CONDITIONING entry')
        guides = entry[1].get('minimax_keyframes', [])
        if not isinstance(guides, (list, tuple)):
            raise ValueError('Invalid existing H3 guide list')
        existing = list(guides)
        for guide in existing:
            position = guide.get('resolved_frame_index') if isinstance(guide, dict) else None
            if type(position) not in (int, float) or not math.isfinite(position):
                raise ValueError('Invalid existing H3 guide')
            if 0 <= position < context_frames:
                raise ValueError('An existing opening guide conflicts with the selected latent context')
        existing_guides.append(existing)
    start_frame = source_end_frames - context_frames
    audio_start, audio_end = round(start_frame * 40 / 24), round(source_end_frames * 40 / 24)
    video_tail = source_video[:, :, end_tokens - context_tokens:end_tokens].to(target_video).clone()
    audio_tail = source_audio[..., audio_start:audio_end].to(target_audio).clone()
    if audio_tail.shape[-1] >= target_audio.shape[-1]:
        raise ValueError('Audio context leaves no new target content')
    # All existing references/metadata survive. Only the explicit native guide is appended.
    guided = []
    for entry, existing in zip(positive, existing_guides):
        existing.append({'resolved_frame_index': 0, 'latent': video_tail, 'audio_latent': audio_tail})
        guided.extend(node_helpers.conditioning_set_values([entry], {'minimax_keyframes': existing}))
    video, audio = torch.zeros_like(target_video), torch.zeros_like(target_audio)
    target = {'samples': NestedTensor((video, audio))}
    if strategy != 'guide':
        video[:, :, :context_tokens] = video_tail
        audio[..., :audio_tail.shape[-1]] = audio_tail
        value = 0.0 if strategy == 'masked' else float(redraw_strength)
        video_mask = torch.ones((1, 1, video.shape[2], video.shape[3], video.shape[4]), device=video.device, dtype=video.dtype)
        audio_mask = torch.ones((1, 1, 1, audio.shape[-1]), device=audio.device, dtype=audio.dtype)
        video_mask[:, :, :context_tokens] = value
        audio_mask[..., :audio_tail.shape[-1]] = value
        target['noise_mask'] = NestedTensor((video_mask, audio_mask))
    report = {'schemaVersion': 1, 'strategy': strategy, 'implementation': 'native-guide' if strategy == 'guide' else 'native-guide-with-static-av-noise-mask',
              'sourceEndFrames': source_end_frames, 'sourceStartFrames': start_frame,
              'contextFrames': context_frames, 'contextVideoTokens': context_tokens,
              'sourceAudioStart': audio_start, 'sourceAudioEnd': audio_end,
              'contextAudioTokens': audio_tail.shape[-1], 'targetFrameCount': target_frames,
              'newContentStartSeconds': context_frames / 24,
              'newContentDurationSeconds': (target_frames - context_frames) / 24,
              'redrawStrength': 0.0 if strategy != 'guide_redraw' else float(redraw_strength),
              'modelModified': False, 'samplerModified': False, 'pixelFallbackUsed': False,
              'qualityAccepted': False}
    return guided, target, report
