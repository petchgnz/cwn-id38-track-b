#!/usr/bin/env python3
"""ส่งงานผ่านเว็บ (โหมด GPU) ต่อเนื่อง ระหว่างช่วง load / failover เพื่อให้หน้า /telemetry มีตัวนับของทั้ง 2 กลุ่ม GPU เพิ่มขึ้น

    python3 web_feeder.py <seconds> <batch> <gap_s> <img_dir>
staff1 ส่งชุดปกติ <batch> ไฟล์ทุก <gap_s> วินาที (วนภาพใน <img_dir>) · โหลดเล็กมากเทียบกับ loadgen
"""
import pathlib
import sys
import time

import requests

BASE = "http://127.0.0.1:3430"
secs, batch, gap, d = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), pathlib.Path(sys.argv[4])
imgs = sorted(p for p in d.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png"))
s = requests.Session()
s.post(f"{BASE}/api/auth/login", json={"username": "staff1", "password": "Hw-test-pass"}, timeout=30).raise_for_status()
t_end, i, sent = time.time() + secs, 0, 0
while time.time() < t_end:
    parts = []
    for _ in range(batch):
        p = imgs[i % len(imgs)]
        i += 1
        parts.append(("files", (p.name, p.read_bytes(), "image/jpeg")))
    r = s.post(f"{BASE}/api/submit", files=parts, data={"urgent": "false"}, timeout=60)
    sent += batch if r.status_code == 201 else 0
    time.sleep(gap)
print(f"[feeder] sent {sent} items in {secs}s")
