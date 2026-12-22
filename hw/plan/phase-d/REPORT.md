# REPORT · shopsnap-d

**run:** `shopsnap-d-20261222-075224` · `/workspace/.agent-team/shopsnap-d-20261222-075224` · โจทย์: ระยะ D (ทดสอบ) ของการบ้านข้อ 4 ShopSnap: Charter · สำรวจ · Test Plan · ตรวจไขว้ · Playwright + GIF · รายงาน · Bug hunt

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **D01** | 🧠 yolo | yolo3(ทำ) | yolo3(ทำ) | 2.36 | 0.82 | 49,225 | 1 | ok | ✅ hw/test/CHARTERS.md |
| **D02** | ✨ ayolo | ayolo4(ทำ) | ayolo4(ทำ) | 4.36 | 13.32 | 244,099 | 1 | ok | ✅ hw/test/EXPLORATION.md |
| **D03** | 🧠 yolo | yolo4(ทำ) | yolo4(ทำ) | 11.82 | 11.80 | 291,573 | 1 | ok | ✅ hw/test/TEST-PLAN.md |
| **D04** | ✨ ayolo | ayolo5(ทำ) | ayolo5(ทำ) | 1.74 | 6.48 | 222,978 | 1 | ok | ✅ hw/test/PLAN-REVIEW.md |
| **D05** | 🧠 yolo | yolo3(ทำ) | yolo3(ทำ) | 2.36 | 1.67 | 97,322 | 1 | ok | ✅ hw/test/TEST-PLAN.md |
| **D06** | ✨ ayolo | ayolo5(ทำ) | ayolo4(ทำ) | 4.36 | 9.27 | 210,636 | 1 | ok | ✅ hw/test/e2e/ |
| D07 | ✨ ayolo | ayolo4(ทำ) | ayolo5(ทำ) | 4.36 | 13.40 | 259,685 | 1 | ok | ✅ hw/test/e2e/ |
| **D08** | 🧠 yolo | yolo3(ทำ) | yolo4(ทำ) | 11.82 | 17.03 | 227,995 | 1 | ok | ✅ hw/test/TEST-REPORT.md |
| **D09** | ✨ ayolo | ayolo5(ทำ) | ayolo4(ทำ) | 4.36 | 7.78 | 146,272 | 1 | ok | ✅ hw/test/BUG-HUNT.md |

- tokens รวมของบล็อก **1,749,785** = ผลรวมจาก ledger ของ run (9 การเรียก) **1,749,785** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 10 ครั้ง · 56,650 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 43.2 นาที · จริง 186.3 นาที
- บล็อกเสร็จ 9/9

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- D06: แผน ayolo5(ทำ) → จริง ayolo4(ทำ)
- D07: แผน ayolo4(ทำ) → จริง ayolo5(ทำ)
- D08: แผน yolo3(ทำ) → จริง yolo4(ทำ)
- D09: แผน ayolo5(ทำ) → จริง ayolo4(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"yolo": 0.5219, "ayolo": 0.698}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น
