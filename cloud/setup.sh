#!/usr/bin/env bash
# One-time setup of a GPU server (Ubuntu 22.04/24.04 with the NVIDIA driver) for Floorlight runs.
#   ZED_SDK_URL=<link> ZED_IMAGE=stereolabs/zed:<tag> bash cloud/setup.sh
# Without ZED_SDK_URL it prepares only the stand-in test (studio, bridge stand-in, soak runner).
set -euo pipefail
cd "$(dirname "$0")/.."
say() { printf '\n== %s\n' "$*"; }

say "GPU"
command -v nvidia-smi >/dev/null || { echo "No nvidia-smi: install the NVIDIA driver, or pick a Nebius image with drivers."; exit 1; }
gpu=$(nvidia-smi --query-gpu=name --format=csv,noheader | head -1); echo "$gpu"
if echo "$gpu" | grep -Eq 'H100|H200|B200|B300|A100|GB200'; then
  echo "WARNING: $gpu has no RT cores. Isaac Sim's RTX renderer does not support it."
  echo "         Use an L40S VM (Nebius presets gpu-l40s-a / gpu-l40s-d). The stand-in test still works here."
fi

say "System packages"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-pip python3-venv curl ca-certificates git
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
python3 -m venv .venv
.venv/bin/pip install --quiet "websockets>=12" numpy opencv-python-headless

say "Studio and soak runner"
npm ci
npx playwright install --with-deps chromium

if [ -z "${ZED_SDK_URL:-}" ]; then
  say "Done (stand-in only). For Isaac Sim, rerun with ZED_SDK_URL and ZED_IMAGE set; see cloud/README.md."
  exit 0
fi

say "Docker with GPU access"
command -v docker >/dev/null || { curl -fsSL https://get.docker.com | sudo sh; sudo usermod -aG docker "$USER"; echo "Log out and in again for docker group access, then rerun."; exit 1; }
if ! docker run --rm --gpus all ubuntu:22.04 nvidia-smi -L >/dev/null 2>&1; then
  echo "Docker cannot reach the GPU. Install the NVIDIA Container Toolkit:"
  echo "  https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html"
  exit 1
fi

say "Isaac Sim image (large download; the first build takes a while)"
docker build -f cloud/Dockerfile.isaac -t floorlight-isaac --build-arg ZED_SDK_URL="$ZED_SDK_URL" ${ISAAC_IMAGE:+--build-arg ISAAC_IMAGE="$ISAAC_IMAGE"} .
say "Bridge image"
docker build -f cloud/Dockerfile.bridge -t floorlight-bridge --build-arg ZED_IMAGE="${ZED_IMAGE:?Set ZED_IMAGE to a stereolabs/zed tag}" .
mkdir -p "$HOME/docker/isaac-sim"/{cache/main,cache/computecache,config,data,logs,pkg} runs
sudo chown -R 1234:1234 "$HOME/docker/isaac-sim"; chmod 777 runs
say "Ready. Next: bash cloud/run.sh"
