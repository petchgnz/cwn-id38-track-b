# เปรียบเทียบโมเดลและวิเคราะห์ข้อผิดพลาด · ShopSnap (M4 · `hw-38b-efupa7`)

- **โมเดล:** baseline = `Qwen/Qwen3-VL-2B-Instruct` ไม่มี adapter · trained = + LoRA `shopsnap` (epoch ที่ val acc_mean สูงสุด) · prompt / ขนาดภาพ / `temperature 0` / `max_tokens 160` เหมือนกัน

## 1. ตัวชี้วัดบน validation (N = 1,000 · ผ่าน NGINX แบบที่ 3 · `val_predictions.jsonl`)

| ตัวชี้วัด | Baseline | Trained | ส่วนต่าง |
|---|---:|---:|---:|
| **acc_mean** (ตัวชี้วัดหลัก) | 73.8 | 88.1 | +14.3 จุด |
| acc_category | 73.9 | 99.5 | +25.6 จุด |
| acc_gender | 88.7 | 92.7 | +4.0 จุด |
| acc_colour | 58.7 | 72.1 | +13.4 จุด |

- ที่มา: คำนวณซ้ำจาก `val_predictions.jsonl` (ช่อง `answer` เทียบ `truth`, 1,000 รายการต่อโมเดล) · ตอบถูก category/gender/colour: baseline 739/887/587 → trained 995/927/721
- ค่า acc_mean **88.4** ใน `val-log.csv` และ `model-card.json` เป็นค่าตอนเทรน (PyTorch `generate` บน 2 GPU) ส่วน **88.1** ข้างบนวัดผ่าน vLLM หลัง NGINX ด้วย prompt เดียวกัน ต่างกันเล็กน้อยจากการถอดรหัสคนละ engine จึงไม่ใช่ความขัดแย้งของข้อมูล

## 2. รายการของชุดวัดผลลับที่โมเดลที่เทรนตอบผิด (ดูด้วยตา · ไม่เกิน 10 รายการ)

> **ยังไม่เสร็จ — พนักงานต้องเปิดภาพดูเอง** ภาพของชุดวัดผลลับห้ามส่งออกนอกเครื่อง จึงไม่ได้ให้ AI ดูภาพ ตารางด้านล่างคือรายการผู้สมัคร 10 รายการที่คัดอัตโนมัติจากไฟล์ผล (คำตอบของ 2 โมเดลไม่ตรงกัน และความมั่นใจต่ำสุด) ให้เปิดภาพ `hidden_eval/<id>.jpg` บนเครื่องตัวเอง ติ๊กว่าผิดจริงหรือไม่ แล้วจัดกลุ่มสาเหตุ (เช่น ภาพเล็ก/มืด · วัตถุบัง · คลาสใกล้กัน · ป้ายเฉลยกำกวม) และลบหมายเหตุนี้

| # | id | baseline (หมวด / เพศ / สี) | trained (หมวด / เพศ / สี) | logprob ต่ำสุด | ผิดจริง? | กลุ่มสาเหตุ (เติมหลังดูภาพ) |
|---|---|---|---|---|---|---|
| 1 | `29f2c58f` | Apparel / Women / Orange | Accessories / Women / Orange | -0.31 | ☐ | |
| 2 | `25106fae` | Footwear / Men / Black | Accessories / Men / Black | -0.08 | ☐ | |
| 3 | `42cf5328` | Footwear / Men / White | Accessories / Men / White | -0.04 | ☐ | |
| 4 | `5555ebf7` | Footwear / Men / Silver | Accessories / Men / Black | -0.04 | ☐ | |
| 5 | `294fef49` | Apparel / Women / Silver | Accessories / Men / Steel | -0.03 | ☐ | |
| 6 | `da6fef4a` | Apparel / Children / Blue | Accessories / Unisex / Blue | -0.03 | ☐ | |
| 7 | `6feafef3` | Footwear / Men / Black | Accessories / Men / Black | -0.03 | ☐ | |
| 8 | `d962f7bc` | Apparel / Women / Gold | Accessories / Women / White | -0.03 | ☐ | |
| 9 | `3ff3531b` | Footwear / Men / Red | Accessories / Men / Red | -0.02 | ☐ | |
| 10 | `56c85600` | Footwear / Men / Green | Accessories / Men / Black | -0.02 | ☐ | |

**สรุปกลุ่มสาเหตุ:** _(เติมหลังดูภาพ)_

## 3. Overfitting (อ้างอิง `train-log.csv` และ `val-log.csv`)

| epoch | train_loss เฉลี่ยใน epoch | val_loss | val_metric |
|---:|---:|---:|---:|
| 1 | 0.5642 | 0.4528 | 86.6 |
| 2 | 0.3746 | 0.3957 | 87.8 |
| 3 | 0.2753 | 0.3881 | 88.2 |
| 4 | 0.1937 | 0.4071 | 88.4 |

- val_loss ต่ำสุดที่ epoch 3 (0.3881) · val_metric สูงสุดที่ epoch 4 (88.4) · epoch สุดท้าย 4: val_loss 0.4071
- จาก epoch 3 ถึง 4: train_loss เฉลี่ยเปลี่ยน 0.2753 → 0.1937 (-29.6%) · val_loss เปลี่ยน 0.3881 → 0.4071 (+4.9%)
- **ข้อสรุป: พบ Overfitting เล็กน้อยหลัง epoch 3** train_loss ยังลดแต่ val_loss เริ่มขึ้น ขณะที่ val_metric ยังดีขึ้น checkpoint ที่เลือกใช้เกณฑ์ val_metric บน validation
