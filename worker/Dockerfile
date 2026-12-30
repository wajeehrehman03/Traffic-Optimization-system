# TOS inference worker (S6-5). CPU image: pretrained YOLOE via OpenVINO, ByteTrack, SUMO/TraCI.
# Build from the repository root:  docker build -t tos-worker -f worker/Dockerfile .
# The demo needs models/ (OpenVINO export) and media/demo.mp4 next to the Dockerfile context; see docs/setup.md.
FROM python:3.12-slim

# OpenCV and SUMO runtime libraries
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libxrender1 libxext6 \
    && rm -rf /var/lib/apt/lists/*

# Run as an unprivileged user
RUN useradd -m -u 1000 worker
WORKDIR /home/worker/app

COPY worker/requirements.txt worker/requirements.txt
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r worker/requirements.txt

COPY --chown=worker worker/tos_worker worker/tos_worker
COPY --chown=worker worker/config worker/config
COPY --chown=worker sim sim
COPY --chown=worker models models
COPY --chown=worker media media

USER worker
ENV PYTHONUNBUFFERED=1 \
    HOME=/home/worker \
    YOLOE_MODEL=/home/worker/app/models/yoloe-11s-seg_openvino_model \
    YOLOE_DEVICE=cpu \
    YOLOE_IMGSZ=480 \
    SAMPLE_FPS=5 \
    UPLINK_INTERVAL_S=15 \
    SNAPSHOT_INTERVAL_S=120 \
    STATE_HEARTBEAT_S=120 \
    WORKER_ID=hf-space-1 \
    WORKER_SOURCE=/home/worker/app/media/demo.mp4 \
    WORKER_CAMERA_CONFIG=/home/worker/app/worker/config/CAM-001-N.json \
    WORKER_SUMO=/home/worker/app/sim/junction/junction.sumocfg

WORKDIR /home/worker/app/worker
EXPOSE 7860
CMD ["python", "-m", "tos_worker.service"]
