#!/usr/bin/env bash
# รันบนเครื่องที่เช่าเป็นงานแรก: clone evidence-live แล้วเปิด recorder (ขั้นที่ 2 ของระบบหลักฐาน)
# ต้องมี env: GH_EVIDENCE_TOKEN (ส่งมากับคำสั่ง ssh เท่านั้น ไม่เขียนลงไฟล์) · NONCE · EXAMINEE · REPO_SLUG
set -euo pipefail
: "${GH_EVIDENCE_TOKEN:?}" "${NONCE:?}" "${EXAMINEE:?}" "${REPO_SLUG:?}"
cd ~
[ -d ~/evidence/.git ] || git clone -q --branch evidence-live --single-branch \
  "https://x-access-token:${GH_EVIDENCE_TOKEN}@github.com/${REPO_SLUG}.git" ~/evidence
mkdir -p ~/hw/results/train ~/hw/results/quality ~/hw/results/serving ~/evidence/evidence/live/timelapse/frames
[ -s ~/hw/PHASE ] || echo setup > ~/hw/PHASE
if ! pgrep -f "recorder.py --nonce" >/dev/null; then
  nohup python3 ~/recorder.py --nonce "$NONCE" --examinee "$EXAMINEE" ${INSTANCE_ID:+--instance-id "$INSTANCE_ID"} \
    --repo ~/evidence --watch ~/hw/results --phase-file ~/hw/PHASE > ~/recorder.log 2>&1 &
  echo "recorder pid $!"
fi
sleep 8; head -3 ~/recorder.log
