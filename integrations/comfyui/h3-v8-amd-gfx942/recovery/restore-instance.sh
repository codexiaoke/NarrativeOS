#!/usr/bin/env bash
set -euo pipefail
if [[ $# == 0 ]]; then set -- start; fi
exec python3 /mnt/workspace/comfy-deploy/recovery/recover-instance.py "$@"
