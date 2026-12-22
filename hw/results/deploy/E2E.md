# E2E · ขั้น C1 (โหมด GPU) · `hw-38b-efupa7`

- **เวลา:** 2026-12-21 23:48:58 UTC · phase `serve` · Vast.ai instance `67210075` (2× RTX 4090)
- **เส้นทาง:** เว็บบนเครื่องเรา (`AI_MODE=gpu`, `AI_BASE_URL=http://host.docker.internal:18081`) → SSH tunnel → NGINX `:8080` (แบบที่ 3: vLLM 2 replica `:8001` GPU 0 · `:8002` GPU 1 พร้อม LoRA adapter `shopsnap`)
- **รายการที่ส่ง:** 10 รายการแรกของ `ORDER` (ไอดีของชุดวัดผลลับเรียงตาม `sha256("efupa7ainn6r:<id>")`) ส่งเป็นชุดปกติ 1 ชุดโดย `staff1` ร้าน U1
- **ภาพ:** [`evidence/gif/gpu-e2e.gif`](../../../evidence/gif/gpu-e2e.gif) · หน้า `/results` จนทุกรายการได้สถานะ แล้ว `admin1` เปิด `/telemetry` เห็น upstream `127.0.0.1:8001` และ `127.0.0.1:8002` เป็น `up` · `build-stamp` ติดขอบล่างจอ (ป้ายเครื่อง · `AI_MODE=gpu` · commit · `vast:67210075` · เวลา UTC)
- **ตรวจกับล็อก:** `request_id` ทั้ง 10 รายการพบใน `results/serving/nginx_access.log` รายการละ 1 บรรทัด (`grep -c <request_id>` = 1 ทุกตัว)

| ลำดับ ORDER | ไฟล์ | สถานะ | upstream | request_id |
|---|---|---|---|---|
| 1 | `a92ac89f.jpg` | `OK` | `127.0.0.1:8002` | `0aed72469eb1f16af6512511e137d04c` |
| 2 | `42cf5328.jpg` | `OK` | `127.0.0.1:8001` | `08de04b969336f1f67fb83833d997bf8` |
| 3 | `ccba1670.jpg` | `OK` | `127.0.0.1:8001` | `4303155d94b69058f51187cb7bbe2a62` |
| 4 | `f5562ad9.jpg` | `OK` | `127.0.0.1:8001` | `281b9381df72ab4376e175d9ca286095` |
| 5 | `dac32422.jpg` | `OK` | `127.0.0.1:8002` | `5418e3cbdb5ee588806f06d42447353c` |
| 6 | `5c800592.jpg` | `OK` | `127.0.0.1:8002` | `435875ea77556a12e90a7576460b4f79` |
| 7 | `3d6a87ec.jpg` | `OK` | `127.0.0.1:8002` | `0d2db34241eeec93def72e724235cfc1` |
| 8 | `9373829c.jpg` | `OK` | `127.0.0.1:8001` | `b968c2ddcd1f7c7979cee1dce6e18c4c` |
| 9 | `a5f2cb05.jpg` | `OK` | `127.0.0.1:8002` | `6dc1686b1e9ab8130426b5135049ce5f` |
| 10 | `a853d253.jpg` | `WARN` | `127.0.0.1:8001` | `aedecbaec89d81ff64deefb836e19ed0` |

ผล: ทุกรายการได้สถานะสุดท้ายภายใน ~4 วินาทีหลังส่ง (`OK` 9 · `WARN` 1) และแบ่งไป GPU 0 / GPU 1 อย่างละ 5 รายการ
