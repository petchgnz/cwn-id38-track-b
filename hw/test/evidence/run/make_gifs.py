#!/usr/bin/env python3
"""สร้าง GIF รายข้อ hw/evidence/gif/TC-*.gif จากวิดีโอของ Playwright (D08)

usage: python3 make_gifs.py <results.json> <out_gif_dir> <gif.sh> <tmp_dir> [label]

- อ่าน results.json (reporter json) → แต่ละ test ที่ชื่อขึ้นต้น TC-xxx-n → วิดีโอที่แนบ (attachment "video" ของ `page` fixture)
- หมายเหตุ: Playwright 1.66 ไม่อัดวิดีโอของ context ที่สคริปต์สร้างเองด้วย browser.newContext() (ตรวจแล้วในรอบ 2:
  ไฟล์ใน .playwright-artifacts-* เป็นสำเนาของวิดีโอ page fixture ทั้งหมด) GIF จึงแสดงเฉพาะ context หลักของแต่ละ TC
- เรียงวิดีโอตามเวลาเริ่ม (mtime − ความยาว) → ต่อกัน (concat) ที่ 960×540 · ติดป้าย "TC-ID · PASS/FAIL"
- ยาวเกิน 18 s ให้เร่งความเร็วด้วย setpts ให้เหลือ 18 s (TEST-PLAN E-6) · ค้างภาพสุดท้าย 1.5 s ให้เห็นผลสุดท้าย
- แปลงเป็น GIF ด้วย hw/app/dashboard/gif.sh <mp4> <gif> 0 20 (10 fps · กว้าง 960 · ≤ 3 MB · ≤ 20 s)
"""
import json, os, re, subprocess, sys

results_path, out_dir, gif_sh, tmp_dir = sys.argv[1:5]
label = sys.argv[5] if len(sys.argv) > 5 else ''
os.makedirs(out_dir, exist_ok=True)
os.makedirs(tmp_dir, exist_ok=True)
FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
TARGET = 18.0
HOLD = 1.5
TC_RE = re.compile(r'^(TC-[A-Z0-9]+-\d+)')


def duration(path):
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'null', '-', '-progress', 'pipe:1'],
                         capture_output=True, text=True).stdout
    v = [l.split('=', 1)[1] for l in out.splitlines() if l.startswith('out_time_us=') or l.startswith('out_time_ms=')]
    try:
        return int(v[-1]) / 1e6 if v else 0.0
    except ValueError:
        return 0.0


def walk(suite):
    for s in suite.get('specs', []):
        yield s
    for child in suite.get('suites', []):
        yield from walk(child)


data = json.load(open(results_path))
only = set(os.environ.get('ONLY', '').split(',')) - {''}
summary = []
for top in data['suites']:
    for spec in walk(top):
        m = TC_RE.match(spec['title'])
        if not m:
            continue
        tc = m.group(1)
        if only and tc not in only:
            continue
        res = spec['tests'][0]['results'][-1]
        status = 'PASS' if res['status'] == 'passed' else 'FAIL'
        vids = [a['path'] for a in res.get('attachments', []) if a.get('name') == 'video' and a.get('path')]
        vids = [v for v in vids if os.path.exists(v)]
        if not vids:
            print(f'{tc}: NO VIDEO', file=sys.stderr)
            summary.append((tc, status, 0, 0, 'NO VIDEO'))
            continue
        info = []
        for v in vids:
            d = duration(v)
            info.append((os.path.getmtime(v) - d, d, v))
        info.sort()
        total = sum(d for _, d, _ in info)
        speed = max(1.0, total / TARGET)
        n = len(info)
        args = ['ffmpeg', '-y', '-v', 'error']
        for _, _, v in info:
            args += ['-i', v]
        parts = ''.join(
            f'[{i}:v]fps=25,scale=960:540:force_original_aspect_ratio=decrease,'
            f'pad=960:540:(ow-iw)/2:(oh-ih)/2:white,setsar=1,format=yuv420p[v{i}];' for i in range(n))
        cat = ''.join(f'[v{i}]' for i in range(n)) + f'concat=n={n}:v=1:a=0[c];'
        txt = f'{tc}  {status}' + (f'  {label}' if label else '') + (f'  x{speed:.1f} speed' if speed > 1.0 else '')
        txt = txt.replace(':', r'\:')
        post = (f'[c]setpts=PTS/{speed:.4f},fps=25,tpad=stop_mode=clone:stop_duration={HOLD},'
                f"drawtext=fontfile={FONT}:text='{txt}':x=w-tw-12:y=10:fontsize=22:fontcolor=white:"
                f'box=1:boxcolor={"0x1b7f3a" if status == "PASS" else "0xb3261e"}@0.9:boxborderw=6[o]')
        mp4 = os.path.join(tmp_dir, f'{tc}.mp4')
        args += ['-filter_complex', parts + cat + post, '-map', '[o]', '-an', '-c:v', 'libx264', '-crf', '18',
                 '-preset', 'veryfast', '-pix_fmt', 'yuv420p', mp4]
        subprocess.run(args, check=True)
        gif = os.path.join(out_dir, f'{tc}.gif')
        r = subprocess.run(['bash', gif_sh, mp4, gif, '0', '20'], capture_output=True, text=True)
        ok = r.returncode == 0
        size = os.path.getsize(gif) if ok else 0
        print(f'{tc}: {status} videos={n} raw={total:.1f}s speed=x{speed:.2f} -> {r.stdout.strip() or r.stderr.strip()}')
        summary.append((tc, status, n, round(total, 1), f'x{speed:.2f}', size))

json.dump(summary, open(os.path.join(tmp_dir, 'gif_summary.json'), 'w'), ensure_ascii=False, indent=1)
