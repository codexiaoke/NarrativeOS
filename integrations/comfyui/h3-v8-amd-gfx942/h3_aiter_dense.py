import logging
import torch
from comfy.ldm.modules.attention import wrap_attn, attention_pytorch
from aiter import flash_attn_func

_seen = set()
# The installed gfx942 ASM kernel does not safely address H3's interleaved
# QKV views once their byte span exceeds 32-bit addressing. Stay below the
# signed limit, including for long multimodal inputs, rather than testing only
# the number of logical elements. Packing preserves the attention values.
_MAX_ADDRESS_BYTES = 2**31 - 1


def _byte_span(tensor):
    return (1 + sum((size - 1) * stride for size, stride in
                    zip(tensor.shape, tensor.stride()))) * tensor.element_size()


def _dense_attention(q, k, v, scale):
    if any(_byte_span(t) > _MAX_ADDRESS_BYTES for t in (q, k, v)):
        q, k, v = (t.contiguous() for t in (q, k, v))
    if all(_byte_span(t) <= _MAX_ADDRESS_BYTES for t in (q, k, v)):
        return flash_attn_func(q, k, v, dropout_p=0.0,
                               softmax_scale=scale, causal=False)
    # Independent heads can be evaluated separately without dropping tokens,
    # changing precision, or approximating full attention. Split batches too
    # so a large aggregate batch stride cannot overflow the same kernel.
    bytes_per_head = max(t.shape[1] * t.shape[3] * t.element_size()
                         for t in (q, k, v))
    chunk_heads = _MAX_ADDRESS_BYTES // bytes_per_head
    if chunk_heads < 1:
        raise ValueError('A single H3 attention head exceeds the safe AITER address span')
    batches = []
    for batch in range(q.shape[0]):
        chunks = []
        for start in range(0, q.shape[2], chunk_heads):
            operands = [t[batch:batch + 1, :, start:start + chunk_heads].contiguous()
                        for t in (q, k, v)]
            chunks.append(flash_attn_func(*operands, dropout_p=0.0,
                                         softmax_scale=scale, causal=False))
        batches.append(torch.cat(chunks, dim=2))
    return torch.cat(batches, dim=0)

@wrap_attn
def attention_aiter(q, k, v, heads, mask=None, attn_precision=None, skip_reshape=False, skip_output_reshape=False, **kwargs):
    dim = q.shape[-1] if skip_reshape else q.shape[-1] // heads
    if mask is not None or heads != 56 or dim != 128 or q.dtype not in (torch.bfloat16, torch.float16) or q.device.type != 'cuda' or kwargs.get('enable_gqa', False):
        return attention_pytorch(q, k, v, heads, mask=mask, attn_precision=attn_precision, skip_reshape=skip_reshape, skip_output_reshape=skip_output_reshape, **kwargs)
    b = q.shape[0]
    if skip_reshape:
        q,k,v = (t.transpose(1,2) for t in (q,k,v))
    else:
        q,k,v = (t.reshape(b,-1,heads,dim) for t in (q,k,v))
    shape = tuple(q.shape)
    if shape not in _seen:
        logging.info('H3 AITER dense attention active: BSHD=%s dtype=%s',shape,q.dtype)
        _seen.add(shape)
    out = _dense_attention(q, k, v, kwargs.get('scale', None))
    return out.transpose(1,2) if skip_output_reshape else out.reshape(b,-1,heads*dim)

class H3AiterDenseAttention:
    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'model': ('MODEL',)}}
    RETURN_TYPES = ('MODEL',)
    FUNCTION = 'patch'
    CATEGORY = 'model/patch'
    def patch(self,model):
        m = model.clone()
        m.set_model_optimized_attention(attention_aiter)
        return (m,)

NODE_CLASS_MAPPINGS = {'H3AiterDenseAttention': H3AiterDenseAttention}
NODE_DISPLAY_NAME_MAPPINGS = {'H3AiterDenseAttention': 'H3 AITER Dense Attention (gfx942 experiment)'}
