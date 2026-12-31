#!/usr/bin/env bash
# Runs the whole loop on the GPU server and writes everything to runs/<time>/.
#   bash cloud/run.sh                       Isaac Sim + simulated ZED 2i + studio + soak (15 min)
#   MODE=standin bash cloud/run.sh          no Isaac Sim: the bridge's stand-in camera (any machine)
#   MODE=isaac-only bash cloud/run.sh       Isaac Sim renders projector and person; stand-in depth
#   MINUTES=30 GL=egl LIVESTREAM=1 bash cloud/run.sh
#   SOAK=0 bash cloud/run.sh                 start everything and wait: drive the studio yourself over an SSH tunnel
set -euo pipefail
cd "$(dirname "$0")/.."
MODE=${MODE:-isaac}; SOAK=${SOAK:-1}; DEPTH=${DEPTH:-640x360}; MINUTES=${MINUTES:-15}; GL=${GL:-egl}; LIVESTREAM=${LIVESTREAM:-1}; PORT=${PORT:-8000}
STAMP=$(date +%Y-%m-%d-%H-%M-%S); OUT="runs/$STAMP"; mkdir -p "$OUT"; chmod 777 "$OUT" 2>/dev/null || true
PY=python3; [ -x .venv/bin/python ] && PY=.venv/bin/python
pids=()
cleanup() {
  echo "Stopping…"
  for c in fl-isaac fl-bridge; do docker logs "$c" >"$OUT/$c.log" 2>&1 || true; docker rm -f "$c" >/dev/null 2>&1 || true; done
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done
}
trap cleanup EXIT

echo "Studio on http://localhost:$PORT"
$PY serve.py "$PORT" --no-open >"$OUT/studio.log" 2>&1 & pids+=($!)

if [ "$MODE" = isaac ]; then
  docker run -d --name fl-bridge --gpus all --network host -v "$PWD":/studio:ro floorlight-bridge --stream 127.0.0.1:30000 --depth-size "$DEPTH" --stats-every 30 >/dev/null
else
  $PY bridge/zed_bridge.py --stand-in --stats-every 30 >"$OUT/fl-bridge.log" 2>&1 & pids+=($!)
fi

if [ "$MODE" != standin ]; then
  H="$HOME/docker/isaac-sim"; zed=(); [ "$MODE" = isaac ] && zed=(--zed-exts /opt/zed-isaac-sim/exts)
  live=(); [ "$LIVESTREAM" = 1 ] && live=(--livestream)
  docker run -d --name fl-isaac --gpus all --network host -e ACCEPT_EULA=Y -e PRIVACY_CONSENT=Y \
    -v "$H/cache/main":/isaac-sim/.cache:rw -v "$H/cache/computecache":/isaac-sim/.nv/ComputeCache:rw \
    -v "$H/logs":/isaac-sim/.nvidia-omniverse/logs:rw -v "$H/config":/isaac-sim/.nvidia-omniverse/config:rw \
    -v "$H/data":/isaac-sim/.local/share/ov/data:rw -v "$H/pkg":/isaac-sim/.local/share/ov/pkg:rw \
    -v "$PWD":/studio:ro -v "$PWD/$OUT":/out:rw \
    floorlight-isaac /studio/isaac/run_projection.py --headless "${live[@]}" "${zed[@]}" --capture /out/isaac-frames --capture-every 30 >/dev/null
  echo "Waiting for Isaac Sim (the first start compiles shaders and can take 10 minutes)…"
  for i in $(seq 1 180); do
    docker logs fl-isaac 2>&1 | grep -q "Connected to the bridge" && break
    docker ps -q -f name=fl-isaac | grep -q . || { docker logs fl-isaac | tail -40; echo "Isaac Sim stopped."; exit 1; }
    sleep 5
  done
  docker logs fl-isaac 2>&1 | tail -5
  if [ "$LIVESTREAM" = 1 ]; then echo "Livestream: connect the Isaac Sim WebRTC Streaming Client to this server's IP (ports 49100/tcp, 47998/udp must be open)."; fi
fi

if [ "$SOAK" = 0 ]; then
  echo "Everything is running. On your own computer:"
  echo "  ssh -L $PORT:localhost:$PORT -L 8765:localhost:8765 <user>@<server>"
  echo "  then open http://localhost:$PORT/?input=zed   (for a slow link, rerun with DEPTH=320x180)"
  echo "Ctrl+C here stops it all."
  while true; do sleep 3600; done
fi
echo "Soak test for $MINUTES minutes → $OUT"
set +e
node tools/soak.mjs --url "http://localhost:$PORT/" --minutes "$MINUTES" --gl "$GL" --out "$OUT"
code=$?
set -e
echo "Report: $OUT/report.json (exit $code)"
exit $code
