# รอบ 1 จาก ayolo4

ตรวจและเติมไฟล์ของบล็อก B10 ครบตามเกณฑ์เสร็จแล้ว:

- [cluster.sh](file:///workspace/plans/shopsnap/app/ai/serve/cluster.sh): รองรับ `c1|c2|c3|stop|stop-gpu1|start-gpu1|status` เปิด vLLM `Qwen/Qwen3-VL-2B-Instruct` (`--enable-lora --lora-modules shopsnap=<adapter> --max-logprobs 20 --gpu-memory-utilization 0.90`, GPU 0 `:8001` / GPU 1 `:8002`, `c1` `--max-num-seqs 1`, `c2`/`c3` `256`) รอ `/health` + `/v1/models` และตรวจ/ล้าง `VLLM::EngineCore` ค้างก่อนเปิด · แก้ `wait_gpus_free` ไม่ให้ global `pkill` ไปฆ่า GPU 0 ตอนเรียก `start-gpu1`
- [nginx.conf](file:///workspace/plans/shopsnap/app/ai/serve/nginx.conf), [nginx_c1.conf](file:///workspace/plans/shopsnap/app/ai/serve/nginx_c1.conf), [nginx_c2.conf](file:///workspace/plans/shopsnap/app/ai/serve/nginx_c2.conf), [nginx_c3.conf](file:///workspace/plans/shopsnap/app/ai/serve/nginx_c3.conf) (สร้างเพิ่มให้ครบ): `least_conn`, `proxy_buffering off`, `proxy_next_upstream error timeout non_idempotent`, `max_fails=1 fail_timeout=30s`, `log_format hw` tag `hw-38b-efupa7` ลง `/root/hw/results/serving/nginx_{access,error}.log`, แนบ `X-Request-Id` / `X-Upstream` และอ่าน API key จาก `/root/hw/runtime/apikey.map` (ไม่ commit)
- [run_eval.py](file:///workspace/plans/shopsnap/app/ai/eval/run_eval.py): ยิงผ่าน `127.0.0.1:8080` ตาม `ORDER` พร้อมกัน 4 คำขอ รองรับ `baseline`/`shopsnap`/`both` (val) ใช้ `prompt.json`/`prompt.md` เดียวกัน `temperature=0`, `max_tokens=160`, `logprobs=true`, `top_logprobs=1` แยก `raw.logprobs` ของ token ค่า `category` + `raw.completion_tokens` อ่าน `X-Request-Id`/`X-Upstream` จาก header และบันทึก `answer: null` เมื่อผิดพลาด

การตรวจ:
- `bash -n ai/serve/cluster.sh` ผ่าน · `python3 -m py_compile ai/eval/run_eval.py` ผ่าน
- Unit test ฝั่ง Python (`ORDER`, `prompt.md`, resize ภาพ, `parse_completion_payload` + `logprobs` + error `answer=null`, ตรวจ directive และไม่มี key รั่วในไฟล์ nginx ทั้ง 4) ผ่านครบ
- ข้าม `nginx -t` (ไม่มี `nginx` บน host) และข้ามยิง `run_eval.py` กับ `mock-ai` (container `app-nginx-1` ที่รันอยู่เป็น `detect_servers` ของอีกโจทย์ ไม่ใช่ ShopSnap)
