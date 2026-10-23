import logging
import torch
from comfy.ldm.modules.attention import wrap_attn, attention_pytorch
from aiter import flash_attn_func

_seen = set()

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
    out = flash_attn_func(q,k,v,dropout_p=0.0,softmax_scale=kwargs.get('scale',None),causal=False)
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
