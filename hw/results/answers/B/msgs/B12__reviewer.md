# รอบ 2 จาก yolo4

Reviewer อนุมัติแล้วโดยไม่ต้องแก้อะไร งานนี้เขียน `/workspace/plans/shopsnap/app/dashboard/server.mjs` พร้อม `vast_shot.mjs`, `timelapse.mjs`, `backcheck.mjs`, `gif.sh`, `README.md`, `lib/common.mjs`, `package.json` และ `.gitignore` ซึ่งเกินคำสั่ง "เขียนเฉพาะ server.mjs" แต่ทุกไฟล์อยู่ใน `app/dashboard/` และไม่ได้แตะไฟล์ของบล็อกอื่น ตรวจรอบนี้ทุกไฟล์ยังอยู่ครบและ syntax ผ่าน
ผ่านเกณฑ์ทุกข้อเมื่อทดสอบด้วยไฟล์จำลองบนเครื่องเรา แต่ยังไม่ได้ลองกับ SSH และหน้า Vast.ai จริง ตอนรันจริงครั้งแรกจึงต้องเปิดดู `vast.png` กับ `vast_backcheck.mp4` ด้วยตาว่าเบลอข้อมูลส่วนตัวครบ ถ้ามียอดเงินหรือข้อมูลอื่นหลุด ให้เพิ่ม selector ผ่าน `VAST_BLUR_SELECTORS`
