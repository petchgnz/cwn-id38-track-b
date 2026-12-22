#!/usr/bin/env bash
# ช่วง load: c1 → c2 → c3 (เปิด cluster ตามแบบ แล้วยิง loadgen แบบ stream) แล้วสรุป summary.json
set -uo pipefail
export NONCE=${NONCE:-efupa7ainn6r} STUDENT_TAG=${STUDENT_TAG:-hw-38b-efupa7}
cd ~/hw/app/ai
for c in c1 c2 c3; do
  bash serve/cluster.sh "$c" >> ~/cluster_load.log 2>&1 || echo "CLUSTER_${c}_FAIL" >> ~/loadgen.log
  echo "== $c start $(date -u +%T)" >> ~/loadgen.log
  python3 loadgen/loadgen.py --config "$c" >> ~/loadgen.log 2>&1; echo "LOAD_${c}_EXIT=$?" >> ~/loadgen.log
done
python3 loadgen/summarize.py >> ~/loadgen.log 2>&1; echo "SUMMARY_EXIT=$?" >> ~/loadgen.log
