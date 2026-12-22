# D08 progress
- [start] อ่าน e2e ของ D06/D07 · gif.sh · TEST-PLAN Exit Criteria
- รอบ 1: `npx playwright test --reporter=list,json --output=test-results/run1` (JSON → test-results/run1-results.json · log → test-results/run1.log)
- Vitest UT-01..11 ผ่าน 11/11
- สคริปต์ GIF: hw/test/evidence/run/make_gifs.py (concat วิดีโอทุก context → เร่งให้ ≤18 s + ค้าง 1.5 s → gif.sh)
- TC-SYS-2 ไม่ผ่าน: GIT_COMMIT ใน container = dev (compose default) → เว็บผิด (ตั้งค่า build) P2
- [เสร็จ] รอบ 1 + รอบ 2 ผล 60/61 ตรงกัน (TC-SYS-2 ไม่ผ่าน → เว็บผิด) · GIF 61/61 ใน hw/evidence/gif · ผลดิบ hw/test/evidence/run/ · รายงาน hw/test/TEST-REPORT.md
