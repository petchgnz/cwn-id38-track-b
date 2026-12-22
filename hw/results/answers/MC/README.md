# คำตอบของ AI · ระยะ M และ C (บนเครื่องที่เช่า)

ผู้ทำ: Claude Code (Opus) ในบทสนทนาหลัก สั่งงานผ่าน ssh ด้วยสคริปต์ใน `app/ai/vast/` · ผลของแต่ละขั้นคือไฟล์ที่ recorder บันทึก sha256 ไว้ใน heartbeat

| ขั้น | ผลลัพธ์ |
|---|---|
| M1 เตรียมข้อมูล | `results/train/split.json` · `DATA-CARD.md` |
| M2 เทรน | `results/train/train-log.csv` · `val-log.csv` · `train-config.json` · `model-card.json` · `curves.png` · timelapse `train.mp4` ใน `evidence-live` |
| M3 วัด validation | `results/train/val_predictions.jsonl` |
| M4 วิเคราะห์ | `results/train/COMPARE.md` |
| C1 ต่อเว็บ | `results/deploy/E2E.md` · `evidence/gif/gpu-e2e.gif` |
| C2 ชุดวัดผลลับ | `results/quality/baseline_predictions.jsonl` · `predictions.jsonl` |
| C3 ความจุ | `results/serving/` (`loadgen_raw` · `nginx_*` · `summary.json`) · `evidence/gif/gpu-load.gif` |
| C4 Failover | `results/serving/failover_timeline.json` · `evidence/gif/gpu-failover.gif` |
| C5 สรุป | `results/serving/SERVING.md` |
| E1 ปิดงาน | `results/cost.md` · `evidence-live`: `vast_instance_end.json` · `instances_empty.txt` · `vast_backcheck.mp4` · `vast_billing.csv` |
