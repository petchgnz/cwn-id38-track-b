#!/usr/bin/env python3
"""Unit and integration tests for ShopSnap loadgen, failover, and summarize (hw_checker definitions)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any

import aiohttp
from aiohttp import web
from PIL import Image

LOADGEN_DIR = Path(__file__).resolve().parent.parent
if str(LOADGEN_DIR) not in sys.path:
    sys.path.insert(0, str(LOADGEN_DIR))

from failover import compute_n_failover  # noqa: E402
from loadgen import load_hidden_items, order_key, send_one_stream  # noqa: E402
from summarize import (  # noqa: E402
    DEFAULT_SLO,
    build_summary,
    format_utc,
    is_error_record,
    nearest_rank,
    request_metrics,
    summarize_config,
    summarize_failover,
    summarize_level,
)

BASE_EPOCH = 1_766_300_000.0  # 2025-12-21T... fixed reference epoch
TAG = "hw-38b-efupa7"


def make_rec(
    *,
    config: str = "c3",
    n: int = 4,
    run: int = 1,
    user: int = 0,
    item_id: str = "item001",
    level_start_offset: float = 0.0,
    start_offset: float = 15.0,
    ttft_s: float | None = 0.2,
    gen_s: float | None = 0.5,
    status: int = 200,
    error: str | None = None,
    completion_tokens: int = 21,
    stream_broken: bool = False,
    request_id: str | None = "a" * 32,
    x_upstream: str | None = "127.0.0.1:8001",
) -> dict[str, Any]:
    ls = BASE_EPOCH + level_start_offset
    t_start = ls + start_offset
    t_first = (t_start + ttft_s) if ttft_s is not None else None
    if gen_s is not None:
        anchor = t_first if t_first is not None else t_start
        t_end = anchor + gen_s
    else:
        t_end = None
    return {
        "tag": TAG,
        "request_id": request_id,
        "x_upstream": x_upstream,
        "status": status,
        "error": error,
        "config": config,
        "n": n,
        "run": run,
        "user": user,
        "item_id": item_id,
        "level_start": format_utc(ls),
        "t_start": format_utc(t_start),
        "t_first": format_utc(t_first) if t_first is not None else None,
        "t_end": format_utc(t_end) if t_end is not None else None,
        "completion_tokens": completion_tokens,
        "stream_broken": stream_broken,
    }


class TestNearestRankAndMetrics(unittest.TestCase):
    def test_nearest_rank_readme_example(self) -> None:
        # README example: 20 values -> p95 is 19th (ceil(0.95*20)=19), p5 is 1st (ceil(0.05*20)=1)
        xs = [float(i) for i in range(1, 21)]
        self.assertEqual(nearest_rank(xs, 0.95), 19.0)
        self.assertEqual(nearest_rank(xs, 0.05), 1.0)

    def test_nearest_rank_exact_float_multiples(self) -> None:
        # 0.05 * 140 in binary float is 7.000000000000001; Decimal gives exact ceil=7 -> value 7.0
        xs = [float(i) for i in range(1, 141)]
        self.assertEqual(nearest_rank(xs, 0.05), 7.0)
        self.assertEqual(nearest_rank(xs, 0.95), 133.0)

    def test_nearest_rank_single_and_empty(self) -> None:
        self.assertIsNone(nearest_rank([], 0.95))
        self.assertEqual(nearest_rank([42.5], 0.05), 42.5)
        self.assertEqual(nearest_rank([42.5], 0.95), 42.5)

    def test_request_metrics_speed_and_floor(self) -> None:
        # 21 tokens, ttft=0.25s, gen=0.5s -> ttft_ms=250.0, speed=(21-1)/0.5 = 40.0
        r = make_rec(ttft_s=0.25, gen_s=0.5, completion_tokens=21)
        ttft_ms, speed_tps, toks = request_metrics(r)
        self.assertAlmostEqual(ttft_ms, 250.0, places=3)
        self.assertAlmostEqual(speed_tps, 40.0, places=3)
        self.assertEqual(toks, 21)

        # t_end == t_first -> denominator floored at 0.001
        r_zero = make_rec(ttft_s=0.1, gen_s=0.0, completion_tokens=2)
        _, speed_zero, _ = request_metrics(r_zero)
        self.assertAlmostEqual(speed_zero, 1000.0, places=3)

    def test_error_detection_rules(self) -> None:
        self.assertFalse(is_error_record(make_rec(completion_tokens=2)))
        self.assertTrue(is_error_record(make_rec(completion_tokens=1)))
        self.assertTrue(is_error_record(make_rec(completion_tokens=0)))
        self.assertTrue(is_error_record(make_rec(status=502)))
        self.assertTrue(is_error_record(make_rec(error="timeout_60s")))
        self.assertTrue(is_error_record(make_rec(stream_broken=True)))
        self.assertTrue(is_error_record(make_rec(ttft_s=None)))
        self.assertTrue(is_error_record(make_rec(gen_s=None)))


class TestWindowingRunsAndSLO(unittest.TestCase):
    def test_window_boundaries_and_in_flight_finish_after_window(self) -> None:
        recs = [
            make_rec(start_offset=9.999, ttft_s=9.0),  # warm-up -> excluded
            make_rec(start_offset=10.000, ttft_s=0.1, gen_s=0.5, completion_tokens=31),  # included
            make_rec(start_offset=69.999, ttft_s=0.3, gen_s=5.0, completion_tokens=101),  # ends at 75.3s -> STILL INCLUDED
            make_rec(start_offset=70.000, ttft_s=9.0),  # after window -> excluded
        ]
        lvl = summarize_level(recs, n=4, run=1)
        self.assertEqual(lvl["requests"], 2)
        self.assertEqual(lvl["errors"], 0)
        self.assertEqual(lvl["error_rate_pct"], 0.0)
        self.assertAlmostEqual(lvl["throughput_rps"], 2 / 60.0, places=3)
        self.assertAlmostEqual(lvl["tokens_per_s"], (31 + 101) / 60.0, places=2)
        self.assertAlmostEqual(lvl["ttft_p95_ms"], 300.0, places=2)
        # speeds: (31-1)/0.5=60.0, (101-1)/5.0=20.0 -> p5 = 20.0
        self.assertAlmostEqual(lvl["speed_p5_tps"], 20.0, places=2)
        self.assertTrue(lvl["pass"])

    def test_slo_exact_boundaries(self) -> None:
        # Exact pass: ttft=2000ms, speed=(16-1)/1.0=15.0, err=0%
        ok_recs = [make_rec(start_offset=20.0, ttft_s=2.0, gen_s=1.0, completion_tokens=16)]
        self.assertTrue(summarize_level(ok_recs, n=1, run=1)["pass"])

        # TTFT 2001ms -> fail
        slow_ttft = [make_rec(start_offset=20.0, ttft_s=2.001, gen_s=1.0, completion_tokens=16)]
        self.assertFalse(summarize_level(slow_ttft, n=1, run=1)["pass"])

        # Speed 14.9 tok/s -> fail
        slow_spd = [make_rec(start_offset=20.0, ttft_s=0.5, gen_s=1.0, completion_tokens=15)]  # 14 tok/s
        self.assertFalse(summarize_level(slow_spd, n=1, run=1)["pass"])

        # Error rate == 1.0% (1/100) -> FAIL (SLO requires strictly < 1%)
        err_1pct = [make_rec(start_offset=20.0, ttft_s=0.1, gen_s=0.5, completion_tokens=21) for _ in range(99)]
        err_1pct.append(make_rec(start_offset=20.0, status=502, error="http_502"))
        lvl_1pct = summarize_level(err_1pct, n=8, run=1)
        self.assertEqual(lvl_1pct["error_rate_pct"], 1.0)
        self.assertFalse(lvl_1pct["pass"])

        # Error rate == 1/101 (~0.990%) -> PASS
        err_under = err_1pct + [make_rec(start_offset=20.0, ttft_s=0.1, gen_s=0.5, completion_tokens=21)]
        lvl_under = summarize_level(err_under, n=8, run=1)
        self.assertLess(lvl_under["error_rate_pct"], 1.0)
        self.assertTrue(lvl_under["pass"])

    def test_first_run_used_and_capacity(self) -> None:
        recs = [
            # c2 N=1 run=1 PASS
            make_rec(config="c2", n=1, run=1, ttft_s=0.2, gen_s=0.5, completion_tokens=31),
            # c2 N=2 run=1 PASS, run=2 FAIL (must use run=1)
            make_rec(config="c2", n=2, run=1, ttft_s=0.5, gen_s=0.5, completion_tokens=31),
            make_rec(config="c2", n=2, run=2, ttft_s=5.0, gen_s=0.5, completion_tokens=31),
            # c2 N=4 run=1 FAIL, run=2 PASS (must use run=1 -> FAIL!)
            make_rec(config="c2", n=4, run=1, ttft_s=3.0, gen_s=0.5, completion_tokens=31),
            make_rec(config="c2", n=4, run=2, ttft_s=0.5, gen_s=0.5, completion_tokens=31),
        ]
        c2 = summarize_config(recs, config="c2")
        self.assertEqual(c2["capacity"], 2)
        self.assertEqual([lvl["n"] for lvl in c2["levels"]], [1, 2, 4])
        self.assertEqual([lvl["run"] for lvl in c2["levels"]], [1, 1, 1])
        self.assertEqual([lvl["pass"] for lvl in c2["levels"]], [True, True, False])

    def test_capacity_zero_when_none_pass(self) -> None:
        recs = [make_rec(config="c1", n=1, run=1, ttft_s=3.5, gen_s=0.5, completion_tokens=21)]
        c1 = summarize_config(recs, config="c1")
        self.assertEqual(c1["capacity"], 0)


class TestFailoverSummary(unittest.TestCase):
    def test_compute_n_failover(self) -> None:
        self.assertEqual(compute_n_failover(0), 1)
        self.assertEqual(compute_n_failover(1), 1)
        self.assertEqual(compute_n_failover(2), 1)
        self.assertEqual(compute_n_failover(3), 1)
        self.assertEqual(compute_n_failover(4), 2)
        self.assertEqual(compute_n_failover(32), 16)
        self.assertEqual(compute_n_failover(65), 32)

    def test_failover_three_windows_and_inflight_reassignment(self) -> None:
        timeline = {
            "tag": TAG,
            "t0_utc": format_utc(BASE_EPOCH),
            "stop_utc": format_utc(BASE_EPOCH + 30.0),
            "restart_utc": format_utc(BASE_EPOCH + 95.0),
            "stopped_upstreams": ["127.0.0.1:8002"],
            "n_users": 8,
        }
        recs = [
            # [0, 30): finished before stop -> ok
            make_rec(config="failover", n=8, start_offset=5.0, ttft_s=0.1, gen_s=0.4),
            # [0, 30): error finished at 12.2s (< stop_utc) -> errors_0_30
            make_rec(config="failover", n=8, start_offset=12.0, ttft_s=None, gen_s=0.2, status=500, error="http_500"),
            # Started BEFORE 30s (29.5s) but still in flight at stop_utc (ends 30.3s), stream broken -> [30, 40)!
            make_rec(
                config="failover",
                n=8,
                start_offset=29.5,
                ttft_s=0.2,
                gen_s=0.6,
                status=200,
                error="stream_eof_before_done",
                stream_broken=True,
                completion_tokens=5,
            ),
            # [30, 40): HTTP 502 (not stream_broken) -> errors_30_40 only
            make_rec(
                config="failover",
                n=8,
                start_offset=31.0,
                ttft_s=None,
                gen_s=0.1,
                status=502,
                error="http_502",
                stream_broken=False,
                completion_tokens=0,
            ),
            # [40, 90): all healthy
            make_rec(config="failover", n=8, start_offset=40.0, ttft_s=0.2, gen_s=0.4),
            make_rec(config="failover", n=8, start_offset=89.5, ttft_s=0.2, gen_s=0.4),
        ]
        fo = summarize_failover(recs, timeline=timeline)
        self.assertEqual(fo["n_users"], 8)
        self.assertEqual(fo["errors_0_30"], 1)
        self.assertEqual(fo["errors_30_40"], 2)
        self.assertEqual(fo["errors_40_90"], 0)
        self.assertEqual(fo["stream_broken_0_30"], 0)
        self.assertEqual(fo["stream_broken_30_40"], 1)
        self.assertEqual(fo["stream_broken_40_90"], 0)
        self.assertTrue(fo["pass"])

        # Add an error in [40, 90) -> must fail
        recs_fail = recs + [
            make_rec(
                config="failover",
                n=8,
                start_offset=55.0,
                ttft_s=0.1,
                gen_s=0.2,
                status=200,
                error="stream_reset",
                stream_broken=True,
            )
        ]
        fo_fail = summarize_failover(recs_fail, timeline=timeline)
        self.assertEqual(fo_fail["errors_40_90"], 1)
        self.assertEqual(fo_fail["stream_broken_40_90"], 1)
        self.assertFalse(fo_fail["pass"])


class TestStreamingAndCLI(unittest.IsolatedAsyncioTestCase):
    async def test_sse_stream_parsing_and_error_cases(self) -> None:
        async def handle_chat(request: web.Request) -> web.StreamResponse:
            mode = request.headers.get("X-Test-Mode", "ok")
            rid = "0123456789abcdef0123456789abcdef"
            headers = {"X-Request-Id": rid, "X-Upstream": "127.0.0.1:8001"}

            if mode == "http502":
                return web.Response(status=502, text="bad gateway", headers=headers)

            resp = web.StreamResponse(
                status=200,
                headers={**headers, "Content-Type": "text/event-stream"},
            )
            await resp.prepare(request)

            # Opening chunk with empty content (must NOT trigger t_first!)
            await resp.write(
                b'data: {"id":"1","choices":[{"index":0,"delta":{"role":"assistant","content":""}}]}\n\n'
            )
            await asyncio.sleep(0.06)

            if mode == "cut":
                await resp.write(
                    b'data: {"id":"1","choices":[{"index":0,"delta":{"content":"{\\"category\\":"}}]}\n\n'
                )
                await resp.write_eof()
                return resp

            await resp.write(
                b'data: {"id":"1","choices":[{"index":0,"delta":{"content":"{\\"category\\":\\"Apparel\\"}"}}]}\n\n'
            )
            await asyncio.sleep(0.04)

            comp_toks = 1 if mode == "one_token" else 25
            usage_line = json.dumps(
                {"id": "1", "choices": [], "usage": {"prompt_tokens": 50, "completion_tokens": comp_toks}}
            ).encode("utf-8")
            await resp.write(b"data: " + usage_line + b"\n\n")
            await resp.write(b"data: [DONE]\n\n")
            await resp.write_eof()
            return resp

        app = web.Application()
        app.router.add_post("/v1/chat/completions", handle_chat)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]  # type: ignore[union-attr]
        endpoint = f"http://127.0.0.1:{port}/v1/chat/completions"

        try:
            async with aiohttp.ClientSession() as session:
                # 1. Valid stream: t_first should be >= 50ms after t_start (ignored empty opening chunk)
                rec_ok = await send_one_stream(
                    session,
                    endpoint,
                    {"Content-Type": "application/json", "X-Test-Mode": "ok"},
                    b"{}",
                    tag=TAG,
                    config="c3",
                    n=1,
                    run=1,
                    user=0,
                    item_id="img1",
                    level_start_utc=format_utc(BASE_EPOCH),
                )
                self.assertEqual(rec_ok["status"], 200)
                self.assertIsNone(rec_ok["error"])
                self.assertFalse(rec_ok["stream_broken"])
                self.assertEqual(rec_ok["completion_tokens"], 25)
                self.assertEqual(rec_ok["request_id"], "0123456789abcdef0123456789abcdef")
                self.assertEqual(rec_ok["x_upstream"], "127.0.0.1:8001")
                ttft_ms, _, _ = request_metrics(rec_ok)
                self.assertGreaterEqual(ttft_ms, 50.0)

                # 2. Stream cut before [DONE]
                rec_cut = await send_one_stream(
                    session,
                    endpoint,
                    {"Content-Type": "application/json", "X-Test-Mode": "cut"},
                    b"{}",
                    tag=TAG,
                    config="failover",
                    n=1,
                    run=1,
                    user=0,
                    item_id="img1",
                    level_start_utc=format_utc(BASE_EPOCH),
                )
                self.assertEqual(rec_cut["status"], 200)
                self.assertTrue(rec_cut["stream_broken"])
                self.assertIsNotNone(rec_cut["error"])

                # 3. completion_tokens < 2
                rec_one = await send_one_stream(
                    session,
                    endpoint,
                    {"Content-Type": "application/json", "X-Test-Mode": "one_token"},
                    b"{}",
                    tag=TAG,
                    config="c3",
                    n=1,
                    run=1,
                    user=0,
                    item_id="img1",
                    level_start_utc=format_utc(BASE_EPOCH),
                )
                self.assertEqual(rec_one["completion_tokens"], 1)
                self.assertFalse(rec_one["stream_broken"])
                self.assertIsNotNone(rec_one["error"])
                self.assertTrue(is_error_record(rec_one))

                # 4. HTTP 502
                rec_502 = await send_one_stream(
                    session,
                    endpoint,
                    {"Content-Type": "application/json", "X-Test-Mode": "http502"},
                    b"{}",
                    tag=TAG,
                    config="c3",
                    n=1,
                    run=1,
                    user=0,
                    item_id="img1",
                    level_start_utc=format_utc(BASE_EPOCH),
                )
                self.assertEqual(rec_502["status"], 502)
                self.assertFalse(rec_502["stream_broken"])
                self.assertIsNotNone(rec_502["error"])
        finally:
            await runner.cleanup()

    async def test_end_to_end_loadgen_failover_summarize_cli(self) -> None:
        seen_bodies: list[dict[str, Any]] = []

        async def handle_chat(request: web.Request) -> web.StreamResponse:
            body = await request.json()
            seen_bodies.append(body)
            resp = web.StreamResponse(
                status=200,
                headers={
                    "Content-Type": "text/event-stream",
                    "X-Request-Id": "f" * 32,
                    "X-Upstream": "127.0.0.1:8001",
                },
            )
            await resp.prepare(request)
            await resp.write(
                b'data: {"choices":[{"delta":{"content":"{\\"category\\":\\"Apparel\\",\\"gender\\":\\"Men\\",\\"colour\\":\\"Black\\",\\"description\\":\\"Black men shirt.\\"}"}}]}\n\n'
            )
            await asyncio.sleep(0.02)
            await resp.write(
                b'data: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":30}}\n\n'
            )
            await resp.write(b"data: [DONE]\n\n")
            await resp.write_eof()
            return resp

        app = web.Application()
        app.router.add_post("/v1/chat/completions", handle_chat)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]  # type: ignore[union-attr]

        try:
            with tempfile.TemporaryDirectory() as tmp:
                hw = Path(tmp) / "hw"
                hidden = hw / "hidden_eval"
                train_res = hw / "results" / "train"
                serving_res = hw / "results" / "serving"
                hidden.mkdir(parents=True)
                train_res.mkdir(parents=True)
                serving_res.mkdir(parents=True)

                # Create 3 tiny images + manifest.csv
                ids = ["id_a", "id_b", "id_c"]
                with open(hidden / "manifest.csv", "w", encoding="utf-8") as f:
                    f.write("id,sha256\n")
                    for item_id in ids:
                        p = hidden / f"{item_id}.jpg"
                        Image.new("RGB", (60, 80), color=(20, 40, 80)).save(p, format="JPEG")
                        sha = hashlib.sha256(p.read_bytes()).hexdigest()
                        f.write(f"{item_id},{sha}\n")

                # Verify ORDER deterministic sorting
                nonce = "efupa7ainn6r"
                ordered = load_hidden_items(hidden, hidden / "manifest.csv", nonce)
                expected_order = sorted(ids, key=lambda i: order_key(nonce, i))
                self.assertEqual([it["id"] for it in ordered], expected_order)

                # Create prompt.json
                (train_res / "prompt.json").write_text(
                    json.dumps(
                        {
                            "system": "You are ShopSnap.",
                            "user_text": "Return one JSON object.",
                            "image_size": 160,
                            "max_tokens": 160,
                            "temperature": 0,
                            "models": {"trained": "shopsnap", "baseline": "Qwen/Qwen3-VL-2B-Instruct"},
                        }
                    ),
                    encoding="utf-8",
                )

                env = os.environ.copy()
                env.update({"NONCE": nonce, "STUDENT_TAG": TAG, "AI_API_KEY": "test-key", "HW_DIR": str(hw)})

                # Run loadgen.py (short warmup=0.2s, duration=0.8s, N=2)
                proc1 = await asyncio.create_subprocess_exec(
                    sys.executable,
                    str(LOADGEN_DIR / "loadgen.py"),
                    "--config",
                    "c3",
                    "--url",
                    f"http://127.0.0.1:{port}",
                    "--levels",
                    "2",
                    "--warmup",
                    "0.2",
                    "--duration",
                    "0.8",
                    "--cooldown",
                    "0",
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                out1, err1 = await proc1.communicate()
                self.assertEqual(proc1.returncode, 0, msg=err1.decode() + out1.decode())

                # Check request payload contract
                self.assertTrue(seen_bodies)
                sample = seen_bodies[0]
                self.assertEqual(sample["stream"], True)
                self.assertEqual(sample["temperature"], 0)
                self.assertEqual(sample["max_tokens"], 160)
                self.assertEqual(sample["stream_options"], {"include_usage": True})

                # Check deterministic ORDER[(u + j) % len(ORDER)] in loadgen_raw.jsonl
                raw_path = serving_res / "loadgen_raw.jsonl"
                raw_lines = [json.loads(ln) for ln in raw_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
                self.assertGreater(len(raw_lines), 0)
                by_user: dict[int, list[str]] = {0: [], 1: []}
                for r in raw_lines:
                    by_user[r["user"]].append(r["item_id"])
                for u, seq in by_user.items():
                    self.assertGreater(len(seq), 0)
                    for j, got_id in enumerate(seq):
                        self.assertEqual(got_id, expected_order[(u + j) % len(expected_order)])

                # Run failover.py (short 1.2s, stop at 0.4s with custom command)
                proc2 = await asyncio.create_subprocess_exec(
                    sys.executable,
                    str(LOADGEN_DIR / "failover.py"),
                    "--url",
                    f"http://127.0.0.1:{port}",
                    "--cap-c3",
                    "4",
                    "--duration",
                    "1.2",
                    "--stop-at",
                    "0.4",
                    "--stop-cmd",
                    "true",
                    "--no-restart",
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                out2, err2 = await proc2.communicate()
                self.assertEqual(proc2.returncode, 0, msg=err2.decode() + out2.decode())

                timeline_path = serving_res / "failover_timeline.json"
                self.assertTrue(timeline_path.is_file())
                tl = json.loads(timeline_path.read_text(encoding="utf-8"))
                self.assertEqual(tl["tag"], TAG)
                self.assertEqual(tl["n_users"], 2)  # max(1, floor(4 * 0.5))
                self.assertEqual(tl["stopped_upstreams"], ["127.0.0.1:8002"])
                self.assertIsNotNone(tl["t0_utc"])
                self.assertIsNotNone(tl["stop_utc"])

                # Run summarize.py CLI
                proc3 = await asyncio.create_subprocess_exec(
                    sys.executable,
                    str(LOADGEN_DIR / "summarize.py"),
                    "--hw-dir",
                    str(hw),
                    "--warmup",
                    "0.2",
                    "--duration",
                    "0.8",
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                out3, err3 = await proc3.communicate()
                self.assertEqual(proc3.returncode, 0, msg=err3.decode() + out3.decode())

                summary_path = serving_res / "summary.json"
                self.assertTrue(summary_path.is_file())
                summ = json.loads(summary_path.read_text(encoding="utf-8"))
                self.assertEqual(summ["slo"], DEFAULT_SLO)
                self.assertEqual(summ["c3"]["capacity"], 2)
                self.assertEqual(summ["failover"]["n_users"], 2)
                self.assertTrue(summ["failover"]["pass"])
        finally:
            await runner.cleanup()

    async def test_loadgen_stops_after_two_consecutive_slo_failures(self) -> None:
        async def handle_fail(request: web.Request) -> web.Response:
            return web.Response(
                status=503,
                text="overloaded",
                headers={"X-Request-Id": "e" * 32, "X-Upstream": "127.0.0.1:8001"},
            )

        app = web.Application()
        app.router.add_post("/v1/chat/completions", handle_fail)
        runner = web.AppRunner(app)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]  # type: ignore[union-attr]

        try:
            with tempfile.TemporaryDirectory() as tmp:
                hw = Path(tmp) / "hw"
                hidden = hw / "hidden_eval"
                train_res = hw / "results" / "train"
                hidden.mkdir(parents=True)
                train_res.mkdir(parents=True)

                p = hidden / "item1.jpg"
                Image.new("RGB", (60, 80), color=(10, 20, 30)).save(p, format="JPEG")
                (hidden / "manifest.csv").write_text("id,sha256\nitem1,\n", encoding="utf-8")
                (train_res / "prompt.json").write_text(
                    json.dumps({"system": "ShopSnap", "image_size": 160, "max_tokens": 160}),
                    encoding="utf-8",
                )

                env = os.environ.copy()
                env.update(
                    {"NONCE": "efupa7ainn6r", "STUDENT_TAG": TAG, "AI_API_KEY": "k", "HW_DIR": str(hw)}
                )
                proc = await asyncio.create_subprocess_exec(
                    sys.executable,
                    str(LOADGEN_DIR / "loadgen.py"),
                    "--config",
                    "c1",
                    "--url",
                    f"http://127.0.0.1:{port}",
                    "--levels",
                    "1,2,4,8",
                    "--warmup",
                    "0.1",
                    "--duration",
                    "0.3",
                    "--cooldown",
                    "0",
                    env=env,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )
                out, err = await proc.communicate()
                self.assertEqual(proc.returncode, 0, msg=err.decode() + out.decode())

                raw_path = hw / "results" / "serving" / "loadgen_raw.jsonl"
                recs = [json.loads(ln) for ln in raw_path.read_text(encoding="utf-8").splitlines() if ln.strip()]
                ns_seen = sorted({r["n"] for r in recs})
                # Must stop after 2 consecutive failing levels (N=1 and N=2), never running N=4 or N=8
                self.assertEqual(ns_seen, [1, 2])
        finally:
            await runner.cleanup()


if __name__ == "__main__":
    unittest.main()
