"""Isolated SOL candidate benchmark; never installs a ComfyUI node.

Usage: python h3-v8-amd-sol-bench.py UPSTREAM_SOURCE OUTPUT_JSON
Source: Yasei-no-otoko/ComfyUI-SolAttn_triton commit
28599432cd0ec478c434b09c8d5035e03a2abcee (kijai PR 2).
Real H3 sequence shape, artificial input. This is NOT a video-quality test.
"""
import hashlib
import importlib
import json
from pathlib import Path
import statistics
import sys
import time
import types
import urllib.request

source, output = map(Path, sys.argv[1:3])

def idle():
    with urllib.request.urlopen("http://127.0.0.1:8188/queue", timeout=10) as response:
        queue = json.load(response)
    assert not (queue["queue_running"] or queue["queue_pending"]), "ComfyUI is busy"

idle()
import torch
import triton
from torch.nn.attention import sdpa_kernel, SDPBackend
from aiter import flash_attn_func

# Import only kernels. Do not run the extension initializer or register nodes.
package = types.ModuleType("isolated_sol")
package.__path__ = [str(source)]
sys.modules[package.__name__] = package
bf16 = importlib.import_module("isolated_sol._tri_fwd")
# The full-length autotune sweep can spend minutes compiling configurations.
# Use a single bounded launch for reproducible candidate measurements.
bf16._forward_ptr.configs = [
    triton.Config({"BV": 128, "GROUP_SIZE": 64}, num_warps=4, num_stages=1)
]
int8 = importlib.import_module("isolated_sol._int8_fwd")
# The upstream mixed BF16/INT8 autotune sweep includes a launch that this
# installed AMD LLVM cannot lower. Measure one explicit configuration.
int8._forward_int8_ptr.configs = [
    triton.Config({"BV": 128, "GROUP_SIZE": 64}, num_warps=4, num_stages=1)
]
importlib.import_module("isolated_sol._autotune_log").set_verbose(True)
torch.set_grad_enabled(False)
torch.manual_seed(20261023)
report = {"started": time.time(), "sourceSha256": {
    p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in source.glob("*.py")
}, "gpu": str(torch.cuda.get_device_properties(0)), "tests": [], "timings": []}

def save(row, section):
    report[section].append(row)
    output.write_text(json.dumps(report, indent=2))
    print(json.dumps(row), flush=True)

def reference(q, k, v, rows):
    with sdpa_kernel(SDPBackend.MATH):
        return torch.nn.functional.scaled_dot_product_attention(
            q[:, rows].transpose(1, 2).float(), k.transpose(1, 2).float(),
            v.transpose(1, 2).float(), scale=0.075).transpose(1, 2)

# Constant V tests approximation normalization, tail blocks, and batching.
for length, batch in ((257, 2), (4117, 1)):
    packed = torch.randn((batch, length, 3, 56, 128), dtype=torch.bfloat16, device="cuda")
    q, k, v = packed.unbind(2)
    v.fill_(1)
    for mode, fn in (("bf16", bf16.sol_attn), ("int8", int8.sol_attn_int8)):
        out = fn(q, k, v, tau=1.3, scale=0.075)
        torch.cuda.synchronize()
        row = {"test": "constant_v", "mode": mode, "length": length,
               "batch": batch, "finite": bool(torch.isfinite(out).all()),
               "maxAbs": float((out - 1).abs().max())}
        save(row, "tests")
        assert row["finite"] and row["maxAbs"] < 0.04, row
    # Force exact attention with sink rows, covering true random V.
    v.normal_()
    rows = torch.tensor([0, 1, length // 2, length - 1], device="cuda")
    expected = reference(q, k, v, rows)
    out = bf16.sol_attn(q, k, v, tau=1.3, scale=0.075,
                        sink_q=(0, (length + 63) // 64))
    error = float((out[:, rows].float() - expected).norm() / expected.norm())
    row = {"test": "exact_sink", "length": length, "batch": batch,
           "relativeL2": error, "finite": bool(torch.isfinite(out).all())}
    save(row, "tests")
    assert row["finite"] and error < 0.01, row
    del packed, q, k, v, out, expected, rows
    torch.cuda.empty_cache()

for length in (32768, 133588):
    idle()
    packed = torch.randn((1, length, 3, 56, 128), dtype=torch.bfloat16, device="cuda")
    q, k, v = packed.unbind(2)
    rows = torch.tensor([0, 63, length // 2, length - 1], device="cuda")
    expected = reference(q, k, v, rows)
    conditioning = (28324 * length // 133588 + 63) // 64
    sink = (0, conditioning)
    methods = {
        "aiter_dense_contiguous": lambda: flash_attn_func(
            *(t.contiguous() for t in (q, k, v)), softmax_scale=0.075),
        "sol_bf16_tau1.3_exact_kv_and_rows": lambda: bf16.sol_attn(
            q, k, v, tau=1.3, scale=0.075, sink_blocks=sink, sink_q=sink),
        "sol_int8_tau1.3_exact_kv_and_rows": lambda: int8.sol_attn_int8(
            q, k, v, tau=1.3, scale=0.075, sink_blocks=sink, sink_q=sink),
        "sol_bf16_tau1.3_exact_kv": lambda: bf16.sol_attn(
            q, k, v, tau=1.3, scale=0.075, sink_blocks=sink),
    }
    for name, fn in methods.items():
        idle()
        print(json.dumps({"event": "start", "name": name, "length": length}), flush=True)
        out = fn()
        torch.cuda.synchronize()
        row = {"name": name, "length": length, "shape": list(q.shape),
               "stride": list(q.stride()), "conditioningBlocks": conditioning,
               "sampleRelativeL2": float((out[:, rows].float() - expected).norm() / expected.norm()),
               "finite": bool(torch.isfinite(out).all())}
        del out
        times = []
        for _ in range(3):
            begin, end = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)
            begin.record()
            out = fn()
            end.record()
            end.synchronize()
            times.append(begin.elapsed_time(end))
            del out
        row.update(timesMs=times, medianMs=statistics.median(times))
        save(row, "timings")
    del packed, q, k, v, expected, rows
    torch.cuda.empty_cache()
report["finished"] = time.time()
output.write_text(json.dumps(report, indent=2))
print("SOL_BENCH_DONE", flush=True)
