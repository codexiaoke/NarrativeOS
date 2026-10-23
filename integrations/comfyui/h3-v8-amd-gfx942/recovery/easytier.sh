#!/usr/bin/env bash
set -euo pipefail
exec python3 /mnt/workspace/comfy-deploy/recovery/recover-instance.py easytier "${1:-start}"
