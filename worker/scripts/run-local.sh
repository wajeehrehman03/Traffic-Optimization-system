#!/usr/bin/env bash
# Runs the TOS inference worker on a Linux / macOS machine against the deployed API (S6-5, local deployment).
# Same behaviour as run-local.ps1: python -m tos_worker.service (pipeline restarted after errors, status page on
# PORT). The worker token is read from a file outside the repository and never printed.
#
#   WORKER_SOURCE=/media/demo.mp4 YOLOE_MODEL=/models/yoloe-11s-seg_openvino_model worker/scripts/run-local.sh
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"

PYTHON="${TOS_PYTHON:-$here/.venv/bin/python}"
TOKEN_FILE="${TOKEN_FILE:-$HOME/tos-secrets/worker_token.txt}"
export API_BASE_URL="${API_BASE_URL:-https://vci5btcqyvw7idvegkqpuk7jza0kcndy.lambda-url.ap-southeast-2.on.aws/api}"
export WORKER_ID="${WORKER_ID:-linux-1}"
export WORKER_CAMERA_CONFIG="${WORKER_CAMERA_CONFIG:-$here/config/CAM-001-N.json}"
export WORKER_SUMO="${WORKER_SUMO-$here/../sim/junction/junction.sumocfg}"
export YOLOE_DEVICE="${YOLOE_DEVICE:-cpu}" YOLOE_IMGSZ="${YOLOE_IMGSZ:-480}" SAMPLE_FPS="${SAMPLE_FPS:-5}"
export UPLINK_INTERVAL_S="${UPLINK_INTERVAL_S:-5}" SNAPSHOT_INTERVAL_S="${SNAPSHOT_INTERVAL_S:-60}" STATE_HEARTBEAT_S="${STATE_HEARTBEAT_S:-30}"
export PORT="${PORT:-7860}" PYTHONUNBUFFERED=1

fail() { echo "error: $*" >&2; exit 1; }
[ -x "$PYTHON" ] || fail "Python not found: $PYTHON (set TOS_PYTHON)"
[ -f "${WORKER_SOURCE:-}" ] || fail "video source not found: '${WORKER_SOURCE:-}' (set WORKER_SOURCE)"
[ -d "${YOLOE_MODEL:-}" ] || fail "OpenVINO model folder not found: '${YOLOE_MODEL:-}' (set YOLOE_MODEL)"
[ -f "$WORKER_CAMERA_CONFIG" ] || fail "camera config not found: $WORKER_CAMERA_CONFIG"
[ -z "$WORKER_SUMO" ] || [ -f "$WORKER_SUMO" ] || fail "SUMO config not found: $WORKER_SUMO (set WORKER_SUMO= to disable)"
if [ -z "${WORKER_TOKEN:-}" ]; then
  [ -f "$TOKEN_FILE" ] || fail "worker token file not found: $TOKEN_FILE (or set WORKER_TOKEN)"
  WORKER_TOKEN="$(tr -d '\r\n' < "$TOKEN_FILE")"
  export WORKER_TOKEN
fi

echo "TOS worker -> $API_BASE_URL as $WORKER_ID ($YOLOE_DEVICE); status page http://localhost:$PORT/ (token not shown)"
cd "$here"
exec "$PYTHON" -m tos_worker.service
