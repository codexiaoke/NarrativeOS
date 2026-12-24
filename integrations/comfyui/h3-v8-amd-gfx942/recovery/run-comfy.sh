#!/usr/bin/env bash
set -euo pipefail
DEPLOY=/mnt/workspace/comfy-deploy
PY=/mnt/workspace/comfy-env/bin/python
source "$DEPLOY/recovery/runtime-env.sh"
"$PY" "$DEPLOY/check-environment.py"
python3 "$DEPLOY/recovery/recover-instance.py" prepare
"$PY" "$DEPLOY/v8-deployment/ensure-kitchen-index-fix.py"
python3 "$DEPLOY/v8-deployment/download-v8-models.py"
cd /mnt/workspace/ComfyUI
RUNTIME_ARGS=()
if [[ "${H3_ENABLE_TRITON:-1}" == "1" ]]; then RUNTIME_ARGS+=(--enable-triton-backend); fi
exec "$PY" -u main.py --listen 127.0.0.1 --port 8188 --disable-auto-launch "${RUNTIME_ARGS[@]}" "$@"
