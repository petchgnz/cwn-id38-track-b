#!/usr/bin/env bash
# ช่วง setup บนเครื่องที่เช่า (แทร็ก B · ShopSnap): ติดตั้ง vLLM/peft ดึงโมเดลฐาน เตรียมข้อมูล (split.json · labels.json · prompt.md)
# แล้ววัดความเร็วการเทรนด้วยชุดเล็ก (เขียนลง ~/bench ไม่ใช่ ~/hw/results) เพื่อเลือกจำนวน epoch ให้ช่วง train ไม่เกิน 60 นาที
set -euo pipefail
export NONCE=${NONCE:-efupa7ainn6r} STUDENT_TAG=${STUDENT_TAG:-hw-38b-efupa7} SEED=${SEED:-2822728898}
export DEBIAN_FRONTEND=noninteractive PIP_BREAK_SYSTEM_PACKAGES=1 PIP_ROOT_USER_ACTION=ignore
apt-get update -qq && apt-get install -y -qq nginx ffmpeg git rsync procps >/dev/null
systemctl disable --now nginx >/dev/null 2>&1 || true; pkill -x nginx || true
pip install -q --ignore-installed PyJWT blinker 2>&1 | tail -2
pip install -q vllm 2>&1 | tail -2
pip install -q peft datasets accelerate qwen-vl-utils pillow matplotlib requests httpx 2>&1 | tail -2
python3 -c "import torch,vllm,transformers,peft;print('cuda',torch.cuda.is_available(),torch.cuda.device_count(),'torch',torch.__version__,'vllm',vllm.__version__,'tf',transformers.__version__,'peft',peft.__version__)"
python3 -c "from huggingface_hub import snapshot_download;print(snapshot_download('Qwen/Qwen3-VL-2B-Instruct'))"
cd ~/hw/app/ai/train
python3 train.py prepare
ls -la ~/hw/results/train/
echo SETUP_PREPARE_DONE
# วัดความเร็ว: 320 ภาพ train 1 epoch + val 64 (ผลไม่เก็บใน results)
mkdir -p ~/bench/results && cp ~/hw/results/train/*.json ~/hw/results/train/prompt.md ~/bench/results/ && RESULTS_DIR=~/bench/results WORK_DIR=~/bench/work torchrun --standalone --nproc_per_node 2 train.py train \
  --limit-train 320 --limit-val 64 --epochs 1 --fresh --max-train-minutes 0 > ~/bench/bench.log 2>&1 || echo "BENCH_FAILED"
tail -15 ~/bench/bench.log
echo SETUP_DONE
