# ความเห็นรอบ 2 จาก ayolo3

APPROVED

ตรวจโค้ดและทดสอบรันจริงแบบจำลองครบทุกเครื่องมือใน `app/dashboard/` ผ่านเกณฑ์ทั้งหมด:

- [server.mjs](file:///workspace/plans/shopsnap/app/dashboard/server.mjs) (ใช้คู่กับ [common.mjs](file:///workspace/plans/shopsnap/app/dashboard/lib/common.mjs)): หน้า 1280×720 ครบ 4 ช่อง (ภาพล่าสุด `vast.png`, `nvidia-smi` GPU 0/1 ผ่าน SSH ทุก ≤ 5 วินาที พร้อมกราฟ util ย้อนหลัง 5 นาที, กราฟ `train_loss`/`val_loss`/`val_metric` จาก `train-log.csv` และ `val-log.csv` แบบ incremental tail ผ่าน SSH, และ eval progress นับบรรทัด/error/ต่อ upstream ของ `baseline_predictions.jsonl` และ `predictions.jsonl` เทียบ `manifest.csv`) พร้อมมุมจอนาฬิกา UTC ระดับวินาที `nonce` `sha` สั้นของ `~/evidence` และ `phase`
- [vast_shot.mjs](file:///workspace/plans/shopsnap/app/dashboard/vast_shot.mjs): บังคับใช้ `VAST_STATE` นอก repo/git tree (ทดสอบแล้วปฏิเสธเมื่ออยู่ใน repo), ฉีด CSS/JS เบลออีเมล ยอดเงิน/credit และ API key ทุกภาพ และทิ้งภาพหากตรวจพบข้อมูลหลุดเบลอ
- [timelapse.mjs](file:///workspace/plans/shopsnap/app/dashboard/timelapse.mjs): จับภาพทุก 20 วินาที JPEG q70 ขนาด 1280×720 ≤ 150 KB (ทดสอบได้ 78.2 KB) ตั้งชื่อ `<phase>_0001.jpg` และ `scp` + ตรวจ sha256 + `mv` แบบ atomic ไปยัง `~/evidence/evidence/live/timelapse/frames/` ทันที
- [backcheck.mjs](file:///workspace/plans/shopsnap/app/dashboard/backcheck.mjs): อัดต่อเนื่อง ≤ 60 วินาที หน้า Billing → Instances ว่าง พร้อม overlay นาฬิกา UTC + `nonce` และฟิลเตอร์เบลอข้อมูลส่วนตัว แปลงเป็น MP4 H.264 1280×720 ≤ 10 MB และตรวจด้วย `ffprobe`
- [gif.sh](file:///workspace/plans/shopsnap/app/dashboard/gif.sh): แปลง webm/mp4 → GIF ที่ 10 fps กว้าง 960 px ≤ 20 วินาที ≤ 3 MB (ทดสอบได้ 960 px, 10 fps, 57 KB)
- [README.md](file:///workspace/plans/shopsnap/app/dashboard/README.md) และ [.gitignore](file:///workspace/plans/shopsnap/app/dashboard/.gitignore): วิธีใช้งานและตัวแปร env ครบถ้วน กัน commit storage state / `.env` / `.out/` และไม่แตะไฟล์ของบล็อกอื่น (รวมถึง [docker-compose.yml](file:///workspace/plans/shopsnap/app/docker-compose.yml))

ข้อควรระวังเมื่อรันจริงครั้งแรกบน Vast.ai: ควรตรวจ `vast.png` และ `vast_backcheck.mp4` ด้วยตาเพื่อยืนยันว่าเบลออีเมล/ยอดเงิน/API key ครบ และเพิ่ม selector ผ่าน `VAST_BLUR_SELECTORS` หากพบจุดที่ DOM ของ Vast.ai เปลี่ยนไป
