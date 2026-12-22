#!/usr/bin/env bash
# ช่วง train (LoRA DDP 2 GPU) → eval (val ผ่าน NGINX c3 แล้วชุดลับ baseline → shopsnap) บนเครื่องที่เช่า
# EPOCHS / VAL_GEN_N เลือกจากผลวัดความเร็วใน setup เพื่อให้ช่วง train ไม่เกิน 60 นาที
set -uo pipefail
export NONCE=${NONCE:-efupa7ainn6r} STUDENT_TAG=${STUDENT_TAG:-hw-38b-efupa7} SEED=${SEED:-2822728898}
cd ~/hw/app/ai/train; export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
echo train > ~/hw/PHASE
torchrun --standalone --nproc_per_node 2 train.py train --epochs "${EPOCHS:-4}" --val-gen-n "${VAL_GEN_N:-0}" --eval-batch-size 8 \
  --max-train-minutes "${MAX_MIN:-52}" > ~/train.log 2>&1
echo "TRAIN_EXIT=$?" >> ~/train.log
echo eval > ~/hw/PHASE
cd ~/hw/app/ai
bash serve/cluster.sh c3 > ~/cluster_c3.log 2>&1; echo "C3_EXIT=$?" >> ~/cluster_c3.log
python3 eval/run_eval.py --mode val --model both > ~/eval_val.log 2>&1; echo "EXIT=$?" >> ~/eval_val.log
python3 eval/run_eval.py --mode hidden --model baseline > ~/eval_baseline.log 2>&1; echo "EXIT=$?" >> ~/eval_baseline.log
python3 eval/run_eval.py --mode hidden --model shopsnap > ~/eval_trained.log 2>&1; echo "EXIT=$?" >> ~/eval_trained.log
echo ALL_EVAL_DONE >> ~/eval_trained.log
