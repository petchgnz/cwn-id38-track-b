# ความเห็นรอบ 1 จาก ayolo2

APPROVED

ตรวจ [index.ts](file:///workspace/plans/shopsnap/app/web/dispatcher/index.ts) เทียบกับ [DESIGN.md](file:///workspace/plans/shopsnap/ref/docs/DESIGN.md), [schema.sql](file:///workspace/plans/shopsnap/app/web/db/schema.sql), [rules.ts](file:///workspace/plans/shopsnap/app/web/lib/rules.ts) และ [nginx.conf](file:///workspace/plans/shopsnap/app/nginx/nginx.conf) แล้วผ่านเกณฑ์ครบทุกข้อ และผ่าน `npm run typecheck` (`tsc --noEmit`):

- **G4 & concurrency 8:** ล็อก `dispatcher_state WHERE id = 1 FOR UPDATE` แล้วหยิบงานด้วย `FOR UPDATE SKIP LOCKED` และ `wantUrgent` จาก `rules.ts` ตั้ง `seq` เฉพาะครั้งแรก (`COALESCE`) พร้อมรองรับหยุด/เปิดผ่าน `dispatcher_state.paused` และกู้รายการค้าง `PROCESSING` ตอนเริ่ม process
- **การอ่านภาพและเรียกโมเดล:** อ่านขนาดภาพจริง (`image-size`) คิด `S = min(w, h)` ก่อนขยายด้วย `sharp` แล้วส่ง `POST /v1/chat/completions` ผ่าน `AI_BASE_URL` พร้อม `Authorization: Bearer`, `X-Attempt`, system prompt จาก `prompt.md`/`prompt.json` (พร้อม fallback), `model: shopsnap`, `temperature: 0`, `max_tokens: 160`, `logprobs: true`, `top_logprobs: 1`, `stream: false` และ timeout 60 s (`AbortController`)
- **G5, การแปลงผล และ telemetry:** แปลงด้วย `parseModelOutputDetailed` (`null` = ล้มเหลว) คิดสถานะด้วย `classify` จาก `rules.ts` ลองซ้ำสูงสุด 3 ครั้งแล้ว `ERROR` บันทึก `attempts`, `X-Request-Id`, `X-Upstream`, `raw` (`text`, `logprobs`, `completion_tokens`) และแยก `X-Upstream` ที่มีจุลภาคเพื่ออัปเดต `upstream_stats` ได้ถูกต้อง
- **ขอบเขตงาน:** เขียนเฉพาะ [index.ts](file:///workspace/plans/shopsnap/app/web/dispatcher/index.ts) ตามข้อกำหนด และ export `startDispatcher()` พร้อมสำหรับให้บล็อกถัดไปผูกใน `web/instrumentation.ts` (หมายเหตุเล็กน้อยสำหรับบล็อกถัดไป: `buildRequestBody` เช็ก `process.env.AI_MODE === 'mock'` ตรงตัว ซึ่งตรงกับ `docker-compose.yml` ที่ตั้ง `AI_MODE` เสมอ)
