#!/usr/bin/env python3
"""ShopSnap mock-mode smoke test · V1–V17 (DESIGN.md §4 ส่วนที่ 5 · TEST-DATA.md · BUGS-SECRET.md).

Run from anywhere after `cp .env.example .env && docker compose up -d --build`:

    python3 test/smoke.py                 # V1–V16 then V17 (BUG_MODE=1 → recreate web → restore)
    python3 test/smoke.py --only V9 V10   # selected sections
    python3 test/smoke.py --skip V16 V17  # skip sections that stop containers / restart web

Needs: python3 + requests + Pillow, docker compose (for psql check, stop mock-ai-1, BUG_MODE toggle).
Writes test/smoke-results.json. Exit code 0 only when every check passes.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from typing import Callable

import requests

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures"))
import make_fixtures as fx  # noqa: E402

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get("SHOPSNAP_BASE", "http://127.0.0.1:3430")
TEST_KEY = os.environ.get("TEST_KEY", "hw-test-key")
PASSWORD = "Hw-test-pass"
NGINX_LOG = os.path.join(APP_DIR, "logs", "nginx_access.log")
TAG = "hw-38b-efupa7"
FINAL = {"OK", "WARN", "ALERT", "INVALID", "ERROR"}

RESULTS: list[dict] = []
CURRENT = {"section": "-"}


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def check(name: str, ok: bool, detail: object = "") -> bool:
    RESULTS.append({"section": CURRENT["section"], "check": name, "ok": bool(ok), "detail": str(detail)[:400]})
    mark = "PASS" if ok else "FAIL"
    suffix = f"  — {detail}" if detail != "" and not ok else (f"  ({detail})" if detail != "" else "")
    print(f"  [{mark}] {name}{suffix}", flush=True)
    return bool(ok)


def compose(*args: str, check_rc: bool = True, timeout: int = 300) -> str:
    r = subprocess.run(["docker", "compose", *args], cwd=APP_DIR, capture_output=True, text=True, timeout=timeout)
    if check_rc and r.returncode != 0:
        raise RuntimeError(f"docker compose {' '.join(args)} failed: {r.stderr[-800:]}")
    return r.stdout


def psql(sql: str) -> str:
    return compose(
        "exec", "-T", "db", "psql", "-U", "shopsnap", "-d", "shopsnap",
        "-v", "ON_ERROR_STOP=1", "-At", "-c", sql,
    ).strip()


def reset() -> None:
    r = requests.post(f"{BASE}/api/test/reset", headers={"X-Test-Key": TEST_KEY}, timeout=30)
    assert r.status_code == 200 and r.json().get("ok") is True, f"reset failed {r.status_code} {r.text}"


def pause(paused: bool) -> dict:
    r = requests.post(
        f"{BASE}/api/test/dispatcher",
        headers={"X-Test-Key": TEST_KEY},
        json={"paused": paused},
        timeout=30,
    )
    assert r.status_code == 200, f"dispatcher pause={paused} failed: {r.status_code} {r.text}"
    return r.json()


def login(user: str, password: str = PASSWORD) -> requests.Session:
    s = requests.Session()
    r = s.post(f"{BASE}/api/auth/login", json={"username": user, "password": password}, timeout=30)
    assert r.status_code == 200, f"login {user}: {r.status_code} {r.text}"
    return s


def submit(
    sess: requests.Session,
    files: list[tuple[str, bytes]],
    urgent: bool = False,
    endpoint: str = "/api/batches",
) -> requests.Response:
    parts = []
    for name, data in files:
        if name.endswith(".png"):
            mime = "image/png"
        elif name.endswith(".pdf"):
            mime = "application/pdf"
        else:
            mime = "image/jpeg"
        parts.append(("files", (name, data, mime)))
    flag = "true" if urgent else "false"
    if not parts:
        return sess.post(f"{BASE}{endpoint}", files={"urgent": (None, flag)}, timeout=120)
    return sess.post(f"{BASE}{endpoint}", files=parts, data={"urgent": flag}, timeout=120)


def submit_chunked(
    sess: requests.Session,
    files: list[tuple[str, bytes]],
    chunk_size: int = 30,
    urgent: bool = False,
) -> list[int]:
    codes: list[int] = []
    for i in range(0, len(files), chunk_size):
        r = submit(sess, files[i : i + chunk_size], urgent=urgent)
        codes.append(r.status_code)
    return codes


def items(sess: requests.Session) -> list[dict]:
    r = sess.get(f"{BASE}/api/results", timeout=30)
    assert r.status_code == 200, f"GET /api/results failed: {r.status_code} {r.text}"
    return r.json()["items"]


def n_items() -> int:
    return int(psql("SELECT count(*) FROM items"))


def wait_final(sess: requests.Session, expected_count: int, timeout: float = 60) -> tuple[list[dict], float]:
    t0 = time.time()
    while True:
        its = items(sess)
        if len(its) >= expected_count and all(i["status"] in FINAL for i in its):
            return its, time.time() - t0
        if time.time() - t0 > timeout:
            return its, time.time() - t0
        time.sleep(0.25)


def wait_all_db_final(expected_count: int, timeout: float = 90) -> float:
    t0 = time.time()
    while time.time() - t0 < timeout:
        row = psql(
            "SELECT count(*) || ',' || count(*) FILTER (WHERE status NOT IN ('OK','WARN','ALERT','INVALID','ERROR')) FROM items"
        )
        tot_s, pend_s = row.split(",")
        if int(tot_s) >= expected_count and int(pend_s) == 0:
            return time.time() - t0
        time.sleep(0.3)
    return -1.0


def by_name(its: list[dict]) -> dict[str, dict]:
    return {i["filename"]: i for i in its}


def jpgs(names: list[str], w: int = 60, h: int = 80) -> list[tuple[str, bytes]]:
    data = fx.jpeg(w, h)
    return [(n, data) for n in names]


def get_page(sess: requests.Session | None, path: str) -> requests.Response:
    return (sess or requests).get(f"{BASE}{path}", allow_redirects=False, timeout=30)


def denied(r: requests.Response) -> bool:
    loc = r.headers.get("location", "")
    return r.status_code == 403 or (r.status_code in (302, 303, 307, 308) and loc.rstrip("/").endswith("/login"))


def log_size() -> int:
    try:
        return os.path.getsize(NGINX_LOG)
    except OSError:
        return 0


def log_lines_since(offset: int) -> list[str]:
    try:
        with open(NGINX_LOG, "rb") as f:
            f.seek(offset)
            return f.read().decode("utf-8", "replace").splitlines()
    except OSError:
        return []


def report(sess: requests.Session) -> dict[str, dict]:
    r = sess.get(f"{BASE}/api/report", timeout=30)
    assert r.status_code == 200, f"GET /api/report failed: {r.status_code} {r.text}"
    return {row["unit"]: row for row in r.json()["rows"]}


def report_page_rows(sess: requests.Session) -> dict[str, dict]:
    html = get_page(sess, "/report").text
    out: dict[str, dict] = {}
    for m in re.finditer(r'<tr[^>]*data-testid="report-row"[^>]*>', html):
        attrs = dict(re.findall(r'(data-[\w-]+)="([^"]*)"', m.group(0)))
        out[attrs.get("data-unit", "?")] = attrs
    return out


def wait_health(timeout: float = 600) -> float:
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            r = requests.get(f"{BASE}/api/health", timeout=5)
            if r.status_code == 200 and r.json().get("status") == "ok":
                return time.time() - t0
        except requests.RequestException:
            pass
        time.sleep(1)
    return -1.0


# ---------------------------------------------------------------------------
# sections V1–V17
# ---------------------------------------------------------------------------

def v1() -> None:
    reset()
    r = requests.get(f"{BASE}/api/health", timeout=10)
    check("GET /api/health → 200 {status: ok}", r.status_code == 200 and r.json() == {"status": "ok"}, r.text)

    expected_redirects = {
        "staff1": ("staff", "/submit"),
        "staff2": ("staff", "/submit"),
        "reviewer1": ("reviewer", "/results"),
        "admin1": ("admin", "/telemetry"),
    }
    for u, (role, redir) in expected_redirects.items():
        rr = requests.post(f"{BASE}/api/auth/login", json={"username": u, "password": PASSWORD}, timeout=10)
        cookie = rr.headers.get("set-cookie", "")
        body = rr.json() if rr.status_code == 200 else {}
        ok = (
            rr.status_code == 200
            and body.get("user", {}).get("role") == role
            and body.get("redirect") == redir
            and "httponly" in cookie.lower()
            and "samesite=lax" in cookie.lower()
        )
        check(f"login {u} → 200 role={role} redirect={redir} (HttpOnly·SameSite=Lax)", ok, f"{rr.status_code} {body}")

    for u, p in (("staff1", "Wrong-Pass"), ("nobody", PASSWORD)):
        rr = requests.post(f"{BASE}/api/auth/login", json={"username": u, "password": p}, timeout=10)
        check(f"login {u}/{p} → 401", rr.status_code == 401, rr.status_code)

    html = get_page(None, "/login").text
    check(
        "/login has login-username/password/submit + build-stamp",
        all(f'data-testid="{t}"' in html for t in ("login-username", "login-password", "login-submit", "build-stamp"))
        and TAG in html
        and "mock" in html
        and "UTC" in html,
    )

    pages = {
        "staff1": ["/submit", "/results"],
        "reviewer1": ["/results", "/report"],
        "admin1": ["/telemetry"],
    }
    need = {
        "/submit": ["submit-files", "submit-urgent", "submit-send"],
        "/results": ["results-table"],
        "/report": ["report-date", "report-row", "report-export-csv"],
        "/telemetry": ["telemetry-pending"],
    }
    for u, ps in pages.items():
        s = login(u)
        for p in ps:
            h = get_page(s, p)
            ok = (
                h.status_code == 200
                and 'data-testid="build-stamp"' in h.text
                and TAG in h.text
                and "UTC" in h.text
                and all(f'data-testid="{t}"' in h.text for t in need[p])
            )
            check(f"{u} {p} → 200 with testids + build-stamp", ok, h.status_code)

    s = login("staff1")
    h_sub = get_page(s, "/submit").text
    inp = re.search(r'<input[^>]*data-testid="submit-files"[^>]*>', h_sub)
    check(
        'submit-files is <input type=file multiple accept="image/jpeg,image/png...">',
        inp is not None and "multiple" in inp.group(0) and "image/jpeg" in inp.group(0) and "image/png" in inp.group(0),
    )

    r = submit(s, jpgs(["kA_f90_d100.jpg"]))
    check("submit kA_f90_d100.jpg → 201", r.status_code == 201, r.text[:200])
    its, dt = wait_final(s, 1, 30)
    it = by_name(its).get("kA_f90_d100.jpg", {})
    ans = it.get("answer") or {}
    check(
        "kA_f90_d100.jpg (60x80) → OK (Apparel, conf=90, desc=100, S=60)",
        it.get("status") == "OK"
        and it.get("original_status") == "OK"
        and it.get("short_side_px") == 60
        and ans.get("category") == "Apparel"
        and ans.get("conf_pct") == 90
        and ans.get("desc_len") == 100,
        f"{it.get('status')} S={it.get('short_side_px')} ans={ans}",
    )
    check(
        "request_id 32 hex · upstream saved",
        bool(re.fullmatch(r"[0-9a-f]{32}", it.get("request_id") or "")) and bool(it.get("upstream")),
        f"rid={it.get('request_id')} up={it.get('upstream')}",
    )
    h_res = get_page(s, "/results").text
    check(
        "/results renders result-row with data-item/status/upstream/request-id",
        'data-testid="result-row"' in h_res
        and 'data-item="kA_f90_d100.jpg"' in h_res
        and 'data-status="OK"' in h_res
        and f'data-request-id="{it.get("request_id")}"' in h_res,
    )


def v2() -> None:
    reset()
    s = login("staff1")
    r = submit(s, jpgs([n for n, _, _ in fx.R1_CASES]))
    check(f"submit {len(fx.R1_CASES)} R1 files → 201", r.status_code == 201, r.status_code)
    its, _ = wait_final(s, len(fx.R1_CASES), 60)
    m = by_name(its)
    for name, exp_st, exp_conf in fx.R1_CASES:
        got = m.get(name, {})
        ans = got.get("answer") or {}
        check(
            f"R1 {name} → {exp_st} (conf={exp_conf})",
            got.get("status") == exp_st
            and got.get("original_status") == exp_st
            and ans.get("conf_pct") == exp_conf,
            f"got status={got.get('status')} conf={ans.get('conf_pct')}",
        )


def v3() -> None:
    reset()
    s = login("staff1")
    r = submit(s, jpgs([n for n, _, _ in fx.R2_CASES]))
    check(f"submit {len(fx.R2_CASES)} R2 files → 201", r.status_code == 201, r.status_code)
    its, _ = wait_final(s, len(fx.R2_CASES), 60)
    m = by_name(its)
    for name, exp_st, exp_len in fx.R2_CASES:
        got = m.get(name, {})
        ans = got.get("answer") or {}
        check(
            f"R2 {name} → {exp_st} (desc_len={exp_len})",
            got.get("status") == exp_st
            and got.get("original_status") == exp_st
            and ans.get("desc_len") == exp_len,
            f"got status={got.get('status')} desc_len={ans.get('desc_len')}",
        )


def v4() -> None:
    reset()
    s = login("staff1")
    r = submit(s, jpgs([n for n, _, _ in fx.R3_CASES]))
    check(f"submit {len(fx.R3_CASES)} R3 files → 201", r.status_code == 201, r.status_code)
    its, _ = wait_final(s, len(fx.R3_CASES), 60)
    m = by_name(its)
    for name, exp_st, exp_cat in fx.R3_CASES:
        got = m.get(name, {})
        ans = got.get("answer") or {}
        check(
            f"R3 {name} ({exp_cat}) → {exp_st}",
            got.get("status") == exp_st
            and got.get("original_status") == exp_st
            and ans.get("category") == exp_cat,
            f"got status={got.get('status')} cat={ans.get('category')}",
        )


def v5() -> None:
    reset()
    s = login("staff1")
    files = [(name, fx.jpeg(w, h)) for name, w, h, _, _ in fx.R4_CASES]
    r = submit(s, files)
    check("submit 3 R4 real-dimension JPEGs (49/50/51 x 80) → 201", r.status_code == 201, r.status_code)
    its, _ = wait_final(s, len(fx.R4_CASES), 60)
    by_s = {i["short_side_px"]: i for i in its}
    for name, w, h, exp_s, exp_st in fx.R4_CASES:
        got = by_s.get(exp_s, {})
        check(
            f"R4 {name} ({w}x{h}, S={exp_s}) → {exp_st}",
            got.get("filename") == name
            and got.get("short_side_px") == exp_s
            and got.get("status") == exp_st
            and got.get("original_status") == exp_st,
            f"got status={got.get('status')} S={got.get('short_side_px')}",
        )


def v6() -> None:
    reset()
    s = login("staff1")
    files = [
        (name, fx.png(w, h) if fmt == "png" else fx.jpeg(w, h))
        for name, w, h, fmt, _, _, _ in fx.G7_MOCK_CASES
    ]
    r = submit(s, files)
    check(f"submit {len(fx.G7_MOCK_CASES)} G7/Mock files → 201", r.status_code == 201, r.status_code)
    its, _ = wait_final(s, len(fx.G7_MOCK_CASES), 60)
    m = by_name(its)
    for name, w, h, fmt, exp_st, exp_cat, exp_conf in fx.G7_MOCK_CASES:
        got = m.get(name, {})
        ans = got.get("answer") or {}
        check(
            f"G7/Mock {name} ({w}x{h} {fmt}) → {exp_st}",
            got.get("status") == exp_st
            and got.get("original_status") == exp_st
            and ans.get("category") == exp_cat
            and ans.get("conf_pct") == exp_conf,
            f"got status={got.get('status')} S={got.get('short_side_px')} ans={ans}",
        )


def v7() -> None:
    reset()
    s = login("staff1")
    # G1: 0, 1, 29, 30, 31
    for n in (0, 1, 29, 30, 31):
        before = n_items()
        t0 = time.time()
        r = submit(s, jpgs([f"kA_f90_d100_g1_{n}_{i:02d}.jpg" for i in range(1, n + 1)]))
        added = n_items() - before
        if n in (0, 31):
            check(
                f"G1 batch {n} → 422 + 0 rows",
                r.status_code == 422 and added == 0 and bool(r.json().get("error")),
                f"{r.status_code} added={added}",
            )
        else:
            check(
                f"G1 batch {n} → 201 + {n} rows",
                r.status_code == 201 and added == n,
                f"{r.status_code} added={added}",
            )
            if n == 30:
                _, dt = wait_final(s, before + n, 60)
                check(f"G1 30-item batch finishes ≤ 60 s", dt <= 60, f"{time.time() - t0:.2f}s")

    # G2: exact 5 MB PNG boundaries + fake.jpg + doc.pdf paired with valid JPG (atomic reject)
    good = ("kA_f90_d100.jpg", fx.jpeg())
    cases = [
        ("5,242,879 B PNG + valid JPG", [("size_under.png", fx.sized_png(fx.MB5 - 1)), good], True),
        ("5,242,880 B PNG + valid JPG", [("size_exact.png", fx.sized_png(fx.MB5)), good], True),
        ("5,242,881 B PNG + valid JPG", [("size_over.png", fx.sized_png(fx.MB5 + 1)), good], False),
        ("fake.jpg (text) + valid JPG", [("fake.jpg", fx.FAKE_JPG), good], False),
        ("doc.pdf + valid JPG", [("doc.pdf", fx.PDF_BYTES), good], False),
    ]
    for label, files, accept in cases:
        before = n_items()
        r = submit(s, files)
        added = n_items() - before
        if accept:
            check(f"G2 {label} → 201 + {len(files)} rows", r.status_code == 201 and added == len(files), f"{r.status_code} added={added}")
        else:
            check(
                f"G2 {label} → 422 atomic reject (0 rows)",
                r.status_code == 422 and added == 0 and bool(r.json().get("error")),
                f"{r.status_code} added={added}",
            )

    its, _ = wait_final(s, n_items(), 60)
    check(
        "all accepted G1/G2 items reach OK",
        len(its) == 64 and all(i["status"] == "OK" for i in its),
        f"count={len(its)} non_ok={[i['filename'] for i in its if i['status'] != 'OK'][:5]}",
    )


def v8() -> None:
    reset()
    s = login("staff1")
    for n in (4, 5, 6):
        before = n_items()
        r = submit(s, jpgs([f"kA_f90_d100_u{n}_{i}.jpg" for i in range(1, n + 1)]), urgent=True)
        added = n_items() - before
        if n <= 5:
            urg = [i["urgent"] for i in items(s)[:n]]
            check(
                f"G3 urgent {n} → 201 + {n} rows urgent=true",
                r.status_code == 201 and added == n and all(urg),
                f"{r.status_code} added={added}",
            )
        else:
            check(
                "G3 urgent 6 → 422 + 0 rows",
                r.status_code == 422 and added == 0 and bool(r.json().get("error")),
                f"{r.status_code} added={added}",
            )

    before = n_items()
    r = submit(s, jpgs([f"kA_f90_d100_norm_{i}.jpg" for i in range(1, 7)]), urgent=False)
    urg = [i["urgent"] for i in items(s)[:6]]
    check(
        "normal 6 (urgent=false) → 201 urgent=false",
        r.status_code == 201 and (n_items() - before) == 6 and not any(urg),
        r.status_code,
    )
    html = get_page(s, "/results").text
    n_true = html.count('data-urgent="true"')
    n_false = html.count('data-urgent="false"')
    check("/results renders data-urgent true (9) & false (6)", n_true == 9 and n_false == 6, f"true={n_true} false={n_false}")


def v9() -> None:
    reset()
    s = login("staff1")
    check("pause → paused=true", pause(True).get("paused") is True)
    r1 = submit(s, jpgs([f"kA_f90_d100_n{i:02d}.jpg" for i in range(1, 11)]), urgent=False)
    r2 = submit(s, jpgs([f"kA_f90_d100_u{i:02d}.jpg" for i in range(1, 6)]), urgent=True)
    r3 = submit(s, jpgs([f"kA_f90_d100_u{i:02d}.jpg" for i in range(6, 11)]), urgent=True)
    time.sleep(0.5)
    its = items(s)
    check(
        "while paused all 20 stay QUEUED with seq=None",
        len(its) == 20
        and [r1.status_code, r2.status_code, r3.status_code] == [201, 201, 201]
        and all(i["status"] == "QUEUED" and i["seq"] is None for i in its),
        [r1.status_code, r2.status_code, r3.status_code],
    )
    check("resume → paused=false", pause(False).get("paused") is False)
    its, dt = wait_final(s, 20, 60)
    ordered = sorted(its, key=lambda x: x["seq"] if x["seq"] is not None else 999)
    names = [i["filename"].replace("kA_f90_d100_", "").replace(".jpg", "") for i in ordered]
    pattern = "".join("U" if i["urgent"] else "N" for i in ordered)
    expected_names = (
        ["u01", "u02", "u03", "u04", "n01", "u05", "u06", "u07", "u08", "n02", "u09", "u10"]
        + [f"n{i:02d}" for i in range(3, 11)]
    )
    check("G4 data-seq contiguous 1..20", [i["seq"] for i in ordered] == list(range(1, 21)), [i["seq"] for i in ordered])
    check("G4 pattern = UUUUNUUUUNUUNNNNNNNN", pattern == "UUUUNUUUUNUUNNNNNNNN", pattern)
    check("G4 FIFO within urgent & normal groups", names == expected_names, " ".join(names))
    html = get_page(s, "/results").text
    check("/results renders data-seq=1..20", all(f'data-seq="{k}"' in html for k in range(1, 21)))

    # No normal waiting → unlimited consecutive urgent
    reset()
    pause(True)
    submit(s, jpgs([f"kA_f90_d100_x{i}.jpg" for i in range(1, 6)]), urgent=True)
    submit(s, jpgs(["kA_f90_d100_y1.jpg"]), urgent=True)
    pause(False)
    its, _ = wait_final(s, 6, 30)
    ordered = sorted(its, key=lambda x: x["seq"] or 999)
    check(
        "G4 no normal waiting: urgent 5 + 1 picked as seq 1..6 FIFO",
        [i["seq"] for i in ordered] == list(range(1, 7))
        and all(i["urgent"] for i in ordered)
        and [i["filename"] for i in ordered] == [f"kA_f90_d100_x{i}.jpg" for i in range(1, 6)] + ["kA_f90_d100_y1.jpg"],
    )


def v10() -> None:
    reset()
    s = login("staff1")
    off = log_size()
    r = submit(s, jpgs(["kA_f90_d100_good.jpg", "kA_f90_d100_fail2.jpg", "kA_f90_d100_poison.jpg"]))
    check("submit good + fail2 + poison → 201", r.status_code == 201, r.status_code)
    its, _ = wait_final(s, 3, 60)
    m = by_name(its)
    good = m.get("kA_f90_d100_good.jpg", {})
    fail2 = m.get("kA_f90_d100_fail2.jpg", {})
    poison = m.get("kA_f90_d100_poison.jpg", {})
    check("G5 good → OK attempts=1", good.get("status") == "OK" and good.get("attempts") == 1, f"{good.get('status')} att={good.get('attempts')}")
    check("G5 fail2 → OK attempts=3", fail2.get("status") == "OK" and fail2.get("attempts") == 3, f"{fail2.get('status')} att={fail2.get('attempts')}")
    check(
        "G5 poison → ERROR attempts=3",
        poison.get("status") == "ERROR" and poison.get("original_status") == "ERROR" and poison.get("attempts") == 3,
        f"{poison.get('status')} att={poison.get('attempts')}",
    )

    time.sleep(2.0)  # confirm no 4th attempt is scheduled
    poison_after = by_name(items(s)).get("kA_f90_d100_poison.jpg", {})
    check("G5 no 4th attempt on poison after 2s wait", poison_after.get("attempts") == 3, poison_after.get("attempts"))

    rows = psql(
        f"SELECT attempt_no, http_status, request_id FROM attempts WHERE item_id = {int(poison['id'])} ORDER BY attempt_no"
    ).splitlines()
    check(
        "attempts table has exactly 3 rows for poison (1,2,3 · HTTP 500)",
        [row.split("|")[:2] for row in rows] == [["1", "500"], ["2", "500"], ["3", "500"]],
        rows,
    )

    lines = [l for l in log_lines_since(off) if "|/v1/chat/completions|" in l]
    rids = {row.split("|")[2] for row in rows}
    poison_lines = [l for l in lines if l.split("|")[0] in rids]
    check(
        "nginx_access.log delta = 7 calls (1+3+3), poison has 3 × 500 ending with tag",
        len(lines) == 7 and len(poison_lines) == 3 and all(l.split("|")[5] == "500" and l.endswith(TAG) for l in poison_lines),
        f"total_lines={len(lines)} poison_lines={len(poison_lines)}",
    )

    r_re = submit(s, jpgs(["kA_f90_d100_poison.jpg"]))
    its2, _ = wait_final(s, 4, 60)
    check(
        "G5 poison can be resubmitted as a new item",
        r_re.status_code == 201 and sum(1 for i in its2 if i["filename"] == "kA_f90_d100_poison.jpg") == 2,
        r_re.status_code,
    )


def v11() -> None:
    reset()
    s1, s2, adm = login("staff1"), login("staff2"), login("admin1")
    pause(True)
    codes = [
        submit(sess, jpgs([f"kA_f90_d100_q{idx}_{i:02d}.jpg" for i in range(30)])).status_code
        for idx, sess in enumerate((s1, s1, s1, s2, s2, s2))
    ]
    check("6 × 30 normal (= 180) → 201", codes == [201] * 6, codes)
    r199 = submit(s1, jpgs([f"kA_f90_d100_q199_{i:02d}.jpg" for i in range(19)]))
    check("G6 P+n = 199 → 201", r199.status_code == 201, r199.status_code)
    r200 = submit(s2, jpgs(["kA_f90_d100_q200.jpg"]))
    check("G6 P+n = 200 → 201", r200.status_code == 201, r200.status_code)

    for n, ra in ((1, 60), (8, 60), (9, 120), (16, 120), (17, 180)):
        before = n_items()
        r = submit(s1, jpgs([f"kA_f90_d100_ov_{n}_{i:02d}.jpg" for i in range(n)]))
        check(
            f"G6 P+n = {200 + n} → 429 Retry-After={ra} + 0 rows",
            r.status_code == 429
            and r.headers.get("Retry-After") == str(ra)
            and n_items() == before
            and bool(r.json().get("error")),
            f"{r.status_code} RA={r.headers.get('Retry-After')} added={n_items() - before}",
        )

    t = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
    html = get_page(adm, "/telemetry").text
    mm = re.search(r'data-testid="telemetry-pending"[^>]*>\s*(\d+)\s*<', html)
    check(
        "telemetry-pending = 200 (API and /telemetry page)",
        t.get("pending") == 200 and mm is not None and mm.group(1) == "200",
        f"api={t.get('pending')} page={mm and mm.group(1)}",
    )

    r_urg = submit(s1, jpgs([f"kA_f90_d100_uq{i}.jpg" for i in range(5)]), urgent=True)
    t2 = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
    check(
        "G6 urgent 5 while P = 200 → 201 and pending stays 200",
        r_urg.status_code == 201 and t2.get("pending") == 200,
        f"{r_urg.status_code} pending={t2.get('pending')}",
    )

    pause(False)
    dt = wait_all_db_final(205, timeout=90)
    summary = psql("SELECT count(*) FILTER (WHERE status='OK') || '/' || count(*) FROM items")
    check("205 queued items drain to 205/205 OK after resume", dt >= 0 and summary == "205/205", f"{summary} in {dt:.1f}s")


def v12() -> None:
    reset()
    s1, rv, adm = login("staff1"), login("reviewer1"), login("admin1")
    submit(s1, jpgs(["kA_f79_d100.jpg", "kA_f79_d100_b.jpg"]))
    its, _ = wait_final(s1, 2, 30)
    m = by_name(its)
    a, b = m["kA_f79_d100.jpg"], m["kA_f79_d100_b.jpg"]
    check("setup: both items WARN", a["status"] == "WARN" and b["status"] == "WARN")

    def ov(sess: requests.Session, item: dict, reason: str, status: str = "OK") -> requests.Response:
        return sess.post(f"{BASE}/api/items/{item['id']}/override", json={"status": status, "reason": reason}, timeout=10)

    r9 = ov(rv, a, " 123456789 ")
    cur_a = by_name(items(rv))["kA_f79_d100.jpg"]
    check(
        'G8 reason " 123456789 " (9) → 422, stays WARN',
        r9.status_code == 422 and cur_a["status"] == "WARN" and bool(r9.json().get("error")),
        f"{r9.status_code} st={cur_a['status']}",
    )

    r10 = ov(rv, a, " 1234567890 ", "OK")
    cur_a = by_name(items(rv))["kA_f79_d100.jpg"]
    check(
        'G8 reason " 1234567890 " (10) → 200 status=OK original=WARN',
        r10.status_code == 200
        and cur_a["status"] == "OK"
        and cur_a["original_status"] == "WARN"
        and cur_a.get("override_by") == "reviewer1"
        and bool(cur_a.get("override_at")),
        f"{r10.status_code} st={cur_a['status']} orig={cur_a['original_status']}",
    )

    r11 = ov(rv, b, " 12345678901 ", "OK")
    r_th = ov(rv, b, "ตรวจสอบแล้วครับ", "ALERT")
    cur_b = by_name(items(rv))["kA_f79_d100_b.jpg"]
    check(
        'G8 reason 11 chars & Thai "ตรวจสอบแล้วครับ" → 200, original stays WARN',
        r11.status_code == 200
        and r_th.status_code == 200
        and cur_b["status"] == "ALERT"
        and cur_b["original_status"] == "WARN",
        f"r11={r11.status_code} r_th={r_th.status_code} st={cur_b['status']} orig={cur_b['original_status']}",
    )

    ov_rows = psql(
        "SELECT o.old_status || '>' || o.new_status || '|' || u.username || '|' || (o.at IS NOT NULL) "
        "FROM overrides o JOIN users u ON u.id = o.by_user ORDER BY o.id"
    ).splitlines()
    check(
        "overrides table records history with reviewer1 & timestamp",
        ov_rows == ["WARN>OK|reviewer1|true", "WARN>OK|reviewer1|true", "OK>ALERT|reviewer1|true"],
        ov_rows,
    )

    for uname, sess in (("staff1", s1), ("admin1", adm)):
        rr = ov(sess, a, "1234567890 valid reason")
        check(f"G8 {uname} override API → 403", rr.status_code == 403, rr.status_code)

    check("staff1 /results hides override-open", 'data-testid="override-open"' not in get_page(s1, "/results").text)
    h_rv = get_page(rv, "/results").text
    check(
        "reviewer1 /results shows override-open & data-override-by",
        'data-testid="override-open"' in h_rv
        and 'data-status="OK"' in h_rv
        and 'data-original-status="WARN"' in h_rv
        and 'data-override-by="reviewer1"' in h_rv,
    )
    h_dlg = get_page(rv, f"/results?override={a['id']}&err=test").text
    check(
        "override dialog has override-status/reason/submit/error",
        all(f'data-testid="{t}"' in h_dlg for t in ("override-status", "override-reason", "override-submit", "override-error")),
    )


def v13() -> None:
    s1, s2, rv = login("staff1"), login("staff2"), login("reviewer1")

    # Part A: INVALID + ERROR → NA, +OK → 100.0, +WARN → 50.0 red
    reset()
    submit(s1, [("kA_f90_d100.jpg", fx.jpeg(49, 80)), ("kA_f90_d100_poison.jpg", fx.jpeg())])
    wait_final(s1, 2, 60)
    r_na = report(rv)["U1"]
    check(
        "G9 INVALID+ERROR → ok_rate=NA red=none total=2",
        r_na["ok_rate"] == "NA" and r_na["red"] == "none" and r_na["total"] == 2 and r_na["invalid"] == 1 and r_na["error"] == 1,
        r_na,
    )
    submit(s1, jpgs(["kA_f90_d100_ok1.jpg"]))
    wait_final(s1, 3, 60)
    r_100 = report(rv)["U1"]
    check("G9 +1 OK → ok_rate=100.0 red=none total=3", r_100["ok_rate"] == "100.0" and r_100["red"] == "none" and r_100["total"] == 3, r_100)
    submit(s1, jpgs(["kA_f79_d100_w1.jpg"]))
    wait_final(s1, 4, 60)
    r_50 = report(rv)["U1"]
    check("G9/G10 +1 WARN → ok_rate=50.0 red=red total=4", r_50["ok_rate"] == "50.0" and r_50["red"] == "red" and r_50["total"] == 4, r_50)

    # Part B: Boundary 74.9 / red (146 OK, 49 WARN) and 75.1 / none (148 OK, 49 WARN) via real batches <= 30
    for ok_n, warn_n, exp_rate, exp_red in ((146, 49, "74.9", "red"), (148, 49, "75.1", "none")):
        reset()
        files = (
            [(f"kA_f90_d100_ok_{i:03d}.jpg", fx.jpeg()) for i in range(1, ok_n + 1)]
            + [(f"kA_f79_d100_w_{i:03d}.jpg", fx.jpeg()) for i in range(1, warn_n + 1)]
        )
        codes = submit_chunked(s1, files, chunk_size=30)
        assert all(c == 201 for c in codes), f"chunk submit failed: {codes}"
        dt = wait_all_db_final(ok_n + warn_n, timeout=90)
        row = report(rv)["U1"]
        prow = report_page_rows(rv).get("U1", {})
        check(
            f"G9/G10 ({ok_n} OK, {warn_n} WARN) → {exp_rate} / {exp_red} (API + report-row)",
            dt >= 0
            and row["ok_rate"] == exp_rate
            and row["red"] == exp_red
            and prow.get("data-ok-rate") == exp_rate
            and prow.get("data-alert") == exp_red,
            f"api={row['ok_rate']}/{row['red']} page={prow.get('data-ok-rate')}/{prow.get('data-alert')}",
        )

    # Part C: Boundary 75.0 / none (3 OK, 1 WARN) + override 1 OK → WARN (50.0 / red) + U2 + G11 CSV
    reset()
    submit(s1, jpgs(["kA_f90_d100_1.jpg", "kA_f90_d100_2.jpg", "kA_f90_d100_3.jpg", "kA_f79_d100_1.jpg"]))
    submit(s2, jpgs(["kA_f90_d100_u2_1.jpg", "kA_f90_d100_u2_2.jpg", "kA_f49_d100_u2_3.jpg"]))
    wait_final(rv, 7, 60)
    u1 = report(rv)["U1"]
    pu1 = report_page_rows(rv).get("U1", {})
    check(
        "G9/G10 (3 OK, 1 WARN) → 75.0 / none (API + report-row)",
        u1["ok_rate"] == "75.0" and u1["red"] == "none" and u1["total"] == 4
        and pu1.get("data-ok-rate") == "75.0" and pu1.get("data-alert") == "none",
        u1,
    )

    target = by_name(items(rv))["kA_f90_d100_1.jpg"]
    rov = rv.post(
        f"{BASE}/api/items/{target['id']}/override",
        json={"status": "WARN", "reason": "ตรวจสอบแล้วต้องตรวจซ้ำ"},
        timeout=10,
    )
    u1_after = report(rv)["U1"]
    prows = report_page_rows(rv)
    pu1_after = prows.get("U1", {})
    check(
        "G9/G10 after override 1 OK→WARN: 50.0 / red, total stays 4",
        rov.status_code == 200
        and u1_after["ok_rate"] == "50.0"
        and u1_after["red"] == "red"
        and u1_after["total"] == 4
        and pu1_after.get("data-ok-rate") == "50.0"
        and pu1_after.get("data-alert") == "red",
        u1_after,
    )

    csv_resp = rv.get(f"{BASE}/api/report/csv", timeout=10)
    csv_lines = [l.strip() for l in csv_resp.text.strip().splitlines() if l.strip()]
    check(
        "G11 CSV header & attachment headers",
        csv_resp.status_code == 200
        and csv_lines[:1] == ["date,unit,total,ok,warn,alert,invalid,error,ok_rate"]
        and "text/csv" in csv_resp.headers.get("content-type", "")
        and "attachment" in csv_resp.headers.get("content-disposition", ""),
        csv_lines[:1],
    )
    csv_by_unit = {l.split(",")[1]: l.split(",") for l in csv_lines[1:] if len(l.split(",")) == 9}
    for unit in ("U1", "U2"):
        pr = prows.get(unit, {})
        expected_cols = [
            pr.get("data-total"), pr.get("data-n-ok"), pr.get("data-n-warn"), pr.get("data-n-alert"),
            pr.get("data-n-invalid"), pr.get("data-n-error"), pr.get("data-ok-rate"),
        ]
        got_cols = csv_by_unit.get(unit, [])[2:]
        check(f"G11 CSV {unit} matches /report report-row", got_cols == expected_cols, f"csv={got_cols} page={expected_cols}")


def v14() -> None:
    reset()
    s1, s2, rv, adm = login("staff1"), login("staff2"), login("reviewer1"), login("admin1")
    submit(s1, jpgs(["kA_f90_d100_s1.jpg"]))
    submit(s2, jpgs(["kA_f90_d100_s2.jpg"]))
    wait_final(rv, 2, 30)

    check("G12 staff1 /api/results only U1", [i["unit"] for i in items(s1)] == ["U1"])
    check("G12 staff2 /api/results only U2", [i["unit"] for i in items(s2)] == ["U2"])
    h2 = get_page(s2, "/results").text
    check("G12 staff2 /results HTML has U2 and no U1", 'data-unit="U2"' in h2 and 'data-unit="U1"' not in h2)
    check("G12 reviewer1 sees U1 and U2", sorted(i["unit"] for i in items(rv)) == ["U1", "U2"])

    for uname, sess in (("staff1", s1), ("staff2", s2)):
        for p in ("/report", "/telemetry"):
            r = get_page(sess, p)
            check(f"G12 {uname} {p} → /login or 403", denied(r), f"{r.status_code} {r.headers.get('location')}")
        for api in ("/api/report", "/api/report/csv", "/api/telemetry"):
            check(f"G12 {uname} GET {api} → 403", sess.get(f"{BASE}{api}", timeout=10).status_code == 403)

    check("G12 reviewer1 /report → 200", get_page(rv, "/report").status_code == 200)
    check("G12 reviewer1 /submit → /login or 403", denied(get_page(rv, "/submit")))
    check("G12 reviewer1 /telemetry → /login or 403", denied(get_page(rv, "/telemetry")))
    check("G12 reviewer1 POST /api/batches → 403", submit(rv, jpgs(["x.jpg"])).status_code == 403)
    check("G12 reviewer1 GET /api/telemetry → 403", rv.get(f"{BASE}/api/telemetry", timeout=10).status_code == 403)

    check("G12 admin1 /telemetry → 200", get_page(adm, "/telemetry").status_code == 200)
    for p in ("/submit", "/results", "/report"):
        r = get_page(adm, p)
        check(f"G12 admin1 {p} → /login or 403", denied(r), f"{r.status_code} {r.headers.get('location')}")
    before = n_items()
    check(
        "G12 admin1 POST /api/batches → 403 (0 rows)",
        submit(adm, jpgs(["x.jpg"])).status_code == 403 and n_items() == before,
    )
    check("G12 admin1 GET /api/results → 403", adm.get(f"{BASE}/api/results", timeout=10).status_code == 403)
    check("G12 admin1 GET /api/report → 403", adm.get(f"{BASE}/api/report", timeout=10).status_code == 403)

    anon = requests.Session()
    for p in ("/submit", "/results", "/report", "/telemetry"):
        check(f"G12 anonymous {p} → /login", denied(get_page(anon, p)))
    check("G12 anonymous GET /api/results → 401", anon.get(f"{BASE}/api/results", timeout=10).status_code == 401)
    check("G12 anonymous POST /api/batches → 401", submit(anon, jpgs(["x.jpg"])).status_code == 401)
    check("G12 anonymous GET /api/report → 401", anon.get(f"{BASE}/api/report", timeout=10).status_code == 401)
    check("G12 anonymous GET /api/telemetry → 401", anon.get(f"{BASE}/api/telemetry", timeout=10).status_code == 401)

    check("test reset without X-Test-Key → 403", requests.post(f"{BASE}/api/test/reset", timeout=10).status_code == 403)
    check(
        "test reset with wrong X-Test-Key → 403",
        requests.post(f"{BASE}/api/test/reset", headers={"X-Test-Key": "wrong-key"}, timeout=10).status_code == 403,
    )
    check(
        "test dispatcher without X-Test-Key → 403",
        requests.post(f"{BASE}/api/test/dispatcher", json={"paused": True}, timeout=10).status_code == 403,
    )


def v15() -> None:
    reset()
    s1, adm = login("staff1"), login("admin1")
    off = log_size()
    t0 = time.time()
    r = submit(s1, jpgs([f"kA_f90_d100_lb{i:02d}.jpg" for i in range(1, 31)]))
    its, _ = wait_final(s1, 30, 60)
    dt = time.time() - t0
    check(
        "V15 30 items all OK within 60 s",
        r.status_code == 201 and len(its) == 30 and all(i["status"] == "OK" for i in its) and dt <= 60,
        f"{dt:.2f}s",
    )

    t = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
    ups = t.get("upstreams", [])
    check(
        "V15 /api/telemetry has 2 upstreams, both count > 0, sum == 30",
        len(ups) == 2 and all(u["count"] > 0 for u in ups) and sum(u["count"] for u in ups) == 30,
        [(u["upstream"], u["count"], u["state"]) for u in ups],
    )

    html = get_page(adm, "/telemetry").text
    rows = re.findall(r'<tr[^>]*data-testid="upstream-row"[^>]*>', html)
    counts = [int(re.search(r'data-count="(\d+)"', x).group(1)) for x in rows]
    check("/telemetry page: 2 upstream-row with data-count > 0", len(rows) == 2 and all(c > 0 for c in counts), counts)

    up_set = {u["upstream"] for u in ups}
    seen = {i["upstream"] for i in its}
    check("item data-upstream ⊆ telemetry upstreams", seen <= up_set, (seen, up_set))

    time.sleep(0.3)
    lines = [l for l in log_lines_since(off) if "|/v1/chat/completions|" in l]
    addrs: set[str] = set()
    valid_fmt = True
    for l in lines:
        parts = l.split("|")
        if len(parts) != 9 or parts[8] != TAG:
            valid_fmt = False
        if len(parts) >= 3:
            addrs.update(a.strip() for a in parts[2].split(",") if a.strip() and a.strip() != "-")
    check(
        "logs/nginx_access.log: 9-field hw format ending with tag & ≥ 2 distinct upstreams",
        len(lines) == 30 and valid_fmt and len(addrs) >= 2,
        f"lines={len(lines)} addrs={sorted(addrs)}",
    )

    # Verify NGINX enforces Bearer API key
    out = compose(
        "exec", "-T", "web", "node", "-e",
        "fetch('http://nginx:8080/v1/models').then(r=>console.log(r.status))",
    ).strip()
    check("NGINX rejects /v1/models without Bearer key → 401", out == "401", out)


def v16() -> None:
    reset()
    s1, adm = login("staff1"), login("admin1")
    # Brief 4-item warmup so both upstreams appear in upstream_stats before failover
    r_warm = submit(s1, jpgs([f"kA_f90_d100_warm{i}.jpg" for i in range(1, 5)]))
    wait_final(s1, 4, 30)
    check("V16 warmup 4 items accepted", r_warm.status_code == 201)

    compose("stop", "mock-ai-1")
    try:
        time.sleep(10)
        fo_names = [f"kA_f90_d100_fo{i:02d}.jpg" for i in range(1, 21)]
        r = submit(s1, jpgs(fo_names))
        its, dt = wait_final(s1, 24, 90)
        fo_items = [i for i in its if i["filename"] in fo_names]
        sts = [i["status"] for i in fo_items]
        check(
            "V16 mock-ai-1 stopped: 20/20 items OK, 0 ERROR",
            r.status_code == 201 and len(fo_items) == 20 and all(st == "OK" for st in sts),
            f"{dt:.1f}s ok={sts.count('OK')} err={sts.count('ERROR')}",
        )
        t = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
        states = sorted(u["state"] for u in t.get("upstreams", []))
        check(
            "V16 /api/telemetry shows 1 down and 1 up upstream",
            states == ["down", "up"],
            [(u["upstream"], u["count"], u["state"]) for u in t.get("upstreams", [])],
        )
        html = get_page(adm, "/telemetry").text
        check(
            "V16 /telemetry page renders data-state=down and data-state=up",
            'data-state="down"' in html and 'data-state="up"' in html,
        )
    finally:
        compose("start", "mock-ai-1")
        compose("restart", "nginx")  # NGINX resolves mock-ai-1 DNS at startup
        time.sleep(2)


def v17() -> None:
    reset()
    env_path = os.path.join(APP_DIR, ".env")
    orig = open(env_path, encoding="utf-8").read()

    def set_bug_mode(val: str) -> None:
        if re.search(r"(?m)^BUG_MODE=", orig):
            updated = re.sub(r"(?m)^BUG_MODE=.*$", f"BUG_MODE={val}", orig)
        else:
            updated = orig.rstrip("\n") + f"\nBUG_MODE={val}\n"
        with open(env_path, "w", encoding="utf-8") as f:
            f.write(updated)
        compose("up", "-d", "web")

    try:
        set_bug_mode("1")
        hs = wait_health(300)
        check("V17 web healthy with BUG_MODE=1", hs >= 0, f"{hs:.1f}s")
        reset()
        s1 = login("staff1")

        # BUG-01 (R1 conf_pct=80 → WARN instead of OK) & non-bug rules still OK
        r1_files = jpgs([
            "kA_f79_d100.jpg", "kA_f80_d100.jpg", "kA_f81_d100.jpg",
            "kA_f90_d20.jpg", "kP_f90_d100.jpg", "shirt.jpg",
        ])
        submit(s1, r1_files)
        its, _ = wait_final(s1, len(r1_files), 60)
        m = {k: v["status"] for k, v in by_name(its).items()}
        check(
            "V17 BUG-01 (R1): f80 → WARN (should be OK), f79=WARN, f81=OK",
            m.get("kA_f80_d100.jpg") == "WARN" and m.get("kA_f79_d100.jpg") == "WARN" and m.get("kA_f81_d100.jpg") == "OK",
            m,
        )
        check(
            "V17 non-bug rules (R2 d20, R3 kP, default) still correct",
            m.get("kA_f90_d20.jpg") == "OK" and m.get("kP_f90_d100.jpg") == "WARN" and m.get("shirt.jpg") == "OK",
            m,
        )

        # BUG-02 (R4 50x80 → INVALID instead of OK; 49→INVALID, 51→OK)
        reset()
        submit(s1, [
            ("kA_f90_d100.jpg", fx.jpeg(49, 80)),
            ("kA_f90_d100.jpg", fx.jpeg(50, 80)),
            ("kA_f90_d100.jpg", fx.jpeg(51, 80)),
        ])
        its_r4, _ = wait_final(s1, 3, 60)
        by_s = {i["short_side_px"]: i["status"] for i in its_r4}
        check(
            "V17 BUG-02 (R4): 50x80 → INVALID (should be OK), 49=INVALID, 51=OK",
            by_s.get(49) == "INVALID" and by_s.get(50) == "INVALID" and by_s.get(51) == "OK",
            by_s,
        )

        # BUG-03 (G6 P+n=201 → 201 Created instead of 429; P+n=202 → 429 Retry-After: 60)
        reset()
        pause(True)
        codes = submit_chunked(s1, jpgs([f"kA_f90_d100_b{i:03d}.jpg" for i in range(1, 201)]), chunk_size=30)
        r201 = submit(s1, jpgs(["kA_f90_d100_b201.jpg"]))
        r202 = submit(s1, jpgs(["kA_f90_d100_b202.jpg"]))
        check(
            "V17 BUG-03 (G6): P+n=201 → 201 Created (should be 429), P+n=202 → 429 RA=60",
            all(c == 201 for c in codes)
            and r201.status_code == 201
            and r202.status_code == 429
            and r202.headers.get("Retry-After") == "60",
            f"r201={r201.status_code} r202={r202.status_code} RA={r202.headers.get('Retry-After')}",
        )

        html = requests.get(f"{BASE}/login", timeout=10).text.lower()
        check("V17 no BUG_MODE hint on /login", "bug_mode" not in html and "bug-mode" not in html)
    finally:
        with open(env_path, "w", encoding="utf-8") as f:
            f.write(orig)
        compose("up", "-d", "web")
        hs2 = wait_health(300)
        reset()
        s1 = login("staff1")
        submit(s1, [("kA_f80_d100.jpg", fx.jpeg(60, 80)), ("kA_f90_d100.jpg", fx.jpeg(50, 80))])
        its_ok, _ = wait_final(s1, 2, 30)
        m_ok = {i["filename"]: i["status"] for i in its_ok}
        # Also confirm G6 restored: 201 → 429 Retry-After: 60
        reset()
        pause(True)
        submit_chunked(s1, jpgs([f"kA_f90_d100_ok{i:03d}.jpg" for i in range(1, 201)]), chunk_size=30)
        r201_restored = submit(s1, jpgs(["kA_f90_d100_ok201.jpg"]))
        reset()
        check(
            "V17 restored BUG_MODE=0: f80=OK · 50x80=OK · P+n=201 → 429 RA=60",
            hs2 >= 0
            and m_ok.get("kA_f80_d100.jpg") == "OK"
            and m_ok.get("kA_f90_d100.jpg") == "OK"
            and r201_restored.status_code == 429
            and r201_restored.headers.get("Retry-After") == "60",
            f"hs={hs2:.1f}s m={m_ok} r201={r201_restored.status_code} RA={r201_restored.headers.get('Retry-After')}",
        )


SECTIONS: dict[str, Callable[[], object]] = {
    "V1": v1,
    "V2": v2,
    "V3": v3,
    "V4": v4,
    "V5": v5,
    "V6": v6,
    "V7": v7,
    "V8": v8,
    "V9": v9,
    "V10": v10,
    "V11": v11,
    "V12": v12,
    "V13": v13,
    "V14": v14,
    "V15": v15,
    "V16": v16,
    "V17": v17,
}


def main() -> int:
    ap = argparse.ArgumentParser(description="ShopSnap mock-mode smoke test (V1–V17)")
    ap.add_argument("--only", nargs="*", default=None, help="Run only these sections (e.g. V1 V9 V10)")
    ap.add_argument("--skip", nargs="*", default=[], help="Skip these sections (e.g. V16 V17)")
    ap.add_argument(
        "--out",
        default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "smoke-results.json"),
        help="Path to write JSON results",
    )
    a = ap.parse_args()

    t_all = time.time()
    hs = wait_health(600)
    print(f"health ready after {hs:.1f}s" if hs >= 0 else "health NOT ready", flush=True)
    if hs < 0:
        check("healthcheck ready within 600s", False, "timeout")
        return 1

    for key, fn in SECTIONS.items():
        if a.only and key not in a.only:
            continue
        if key in a.skip:
            continue
        CURRENT["section"] = key
        print(f"== {key}", flush=True)
        t0 = time.time()
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            check(f"{key} raised", False, repr(e))
        print(f"   ({time.time() - t0:.1f}s)", flush=True)

    try:
        reset()
    except Exception:  # noqa: BLE001
        pass

    passed = sum(1 for r in RESULTS if r["ok"])
    total = len(RESULTS)
    summary: dict[str, list[int]] = {}
    for r in RESULTS:
        s = summary.setdefault(r["section"], [0, 0])
        s[0] += 1 if r["ok"] else 0
        s[1] += 1

    print("\n== summary")
    for k, (p, t) in summary.items():
        print(f"  {k:4} {p}/{t} {'PASS' if p == t else 'FAIL'}")
    print(f"  total {passed}/{total} in {time.time() - t_all:.1f}s")

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(
            {
                "passed": passed,
                "total": total,
                "sections": summary,
                "checks": RESULTS,
                "duration_s": round(time.time() - t_all, 2),
                "finished_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            },
            f,
            ensure_ascii=False,
            indent=2,
        )
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
