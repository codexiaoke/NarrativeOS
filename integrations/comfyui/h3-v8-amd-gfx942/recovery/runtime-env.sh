#!/usr/bin/env bash
# Source this before Python imports GPU libraries. These caches survive DSW resets.
export PYTHONNOUSERSITE=1
export XDG_CACHE_HOME=/mnt/workspace/.cache/comfy
export HF_HOME="$XDG_CACHE_HOME/huggingface"
export TORCH_HOME="$XDG_CACHE_HOME/torch"
export TORCHINDUCTOR_CACHE_DIR="$XDG_CACHE_HOME/torchinductor"
export TORCH_EXTENSIONS_DIR="$XDG_CACHE_HOME/torch-extensions"
export TRITON_CACHE_DIR="$XDG_CACHE_HOME/triton"
export AITER_JIT_DIR="$XDG_CACHE_HOME/aiter-jit"
export MIOPEN_USER_DB_PATH="$XDG_CACHE_HOME/miopen-db"
export MIOPEN_CUSTOM_CACHE_DIR="$XDG_CACHE_HOME/miopen"
mkdir -p "$HF_HOME" "$TORCH_HOME" "$TORCHINDUCTOR_CACHE_DIR" \
  "$TORCH_EXTENSIONS_DIR" "$TRITON_CACHE_DIR" "$AITER_JIT_DIR" \
  "$MIOPEN_USER_DB_PATH" "$MIOPEN_CUSTOM_CACHE_DIR"
