#!/usr/bin/env python3
"""ShopSnap (Problem 4 · Track B) · Closed-loop streaming load generator.

Runs on the GPU host against NGINX (http://127.0.0.1:8080/v1/chat/completions) per
ref/README.md ("การวัด Serving") and ref/PROBLEM.md (§8):
  - Closed-loop simulated users, think time = 0s
  - Streamed SSE (stream=True, temperature=0, max_tokens=160, stream_options.include_usage=True)
  - Prompt & image preprocessing identical to train.py and run_eval.py
  - Concurrency levels N: 1, 2, 4, 8, 16, 32, 64, 128, 256, 512
  - Warm-up 10s + measure 60s; in-flight requests started before end of window drain naturally
    (bounded by 60s per-request timeout) so every request matches nginx_access.log 1:1 (K7)
  - Stops when SLO (ttft_p95 <= 2000ms, speed_p5 >= 15.0 tok/s, error < 1%) fails 2 levels in a row
  - User u (0-indexed), request j (0-indexed) uses ORDER[(u + j) % len(ORDER)]
  - Appends every request (including warm-up and errors) to loadgen_raw.jsonl

Example:
  python3 ai/loadgen/loadgen.py --config c3
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import hashlib
import io
import json
import os
import re
import resource
import sys
import time
from pathlib import Path
from typing import Any

import aiohttp
from PIL import Image

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from summarize import (  # noqa: E402
    DEFAULT_SLO,
    MEASURE_S,
    WARMUP_S,
    format_utc,
    summarize_level,
)

DEFAULT_BASE_MODEL = "Qwen/Qwen3-VL-2B-Instruct"
DEFAULT_LORA_MODEL = "shopsnap"
DEFAULT_USER_TEXT = "Return one JSON object with keys category, gender, colour, description."
DEFAULT_IMAGE_SIZE = 320
DEFAULT_MAX_TOKENS = 160
JPEG_QUALITY = 95
DEFAULT_LEVELS = (1, 2, 4, 8, 16, 32, 64, 128, 256, 512)
REQUEST_TIMEOUT_S = 60.0


def raise_nofile_limit(target: int = 65536) -> None:
    try:
        soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        desired = min(target, hard) if hard != resource.RLIM_INFINITY else target
        if soft < desired:
            resource.setrlimit(resource.RLIMIT_NOFILE, (desired, hard))
    except Exception:
        pass


def order_key(nonce: str, item_id: str) -> str:
    return hashlib.sha256(f"{nonce}:{item_id}".encode("utf-8")).hexdigest()


def load_prompt_spec(prompt_path: Path) -> dict[str, Any]:
    """Load prompt contract from prompt.json (preferred) or prompt.md (fallback)."""
    if prompt_path.suffix.lower() == ".json":
        spec = json.loads(prompt_path.read_text(encoding="utf-8"))
        return {
            "system": str(spec["system"]),
            "user_text": str(spec.get("user_text") or DEFAULT_USER_TEXT),
            "image_size": int(spec.get("image_size") or DEFAULT_IMAGE_SIZE),
            "max_tokens": int(spec.get("max_tokens") or DEFAULT_MAX_TOKENS),
            "temperature": 0,
            "models": {
                "baseline": str((spec.get("models") or {}).get("baseline") or DEFAULT_BASE_MODEL),
                "trained": str((spec.get("models") or {}).get("trained") or DEFAULT_LORA_MODEL),
            },
        }

    md = prompt_path.read_text(encoding="utf-8")
    m_sys = re.search(
        r"##\s+System prompt\s+```(?:text)?\s*\n(.*?)\n```",
        md,
        re.DOTALL | re.IGNORECASE,
    )
    if not m_sys:
        m_sys = re.search(r"```text\s*\n(.*?)\n```", md, re.DOTALL)
    if not m_sys:
        raise ValueError(f"Could not extract System prompt fenced block from {prompt_path}")
    system_prompt = m_sys.group(1).strip()

    m_user = re.search(r"ข้อความ:\s*`([^`]+)`", md)
    user_text = m_user.group(1).strip() if m_user else DEFAULT_USER_TEXT

    m_img = re.search(r"`image_size`\s*=\s*\*\*(\d+)\*\*", md) or re.search(
        r"image_size\s*=\s*(\d+)", md
    )
    image_size = int(m_img.group(1)) if m_img else DEFAULT_IMAGE_SIZE

    m_tok = re.search(r"`max_tokens`\s*=\s*(\d+)", md)
    max_tokens = int(m_tok.group(1)) if m_tok else DEFAULT_MAX_TOKENS

    return {
        "system": system_prompt,
        "user_text": user_text,
        "image_size": image_size,
        "max_tokens": max_tokens,
        "temperature": 0,
        "models": {"baseline": DEFAULT_BASE_MODEL, "trained": DEFAULT_LORA_MODEL},
    }


def resolve_prompt_path(explicit: str | None, hw_dir: Path) -> Path:
    if explicit:
        p = Path(explicit).expanduser()
        if not p.is_file():
            sys.exit(f"Prompt file not found: {p}")
        return p
    for cand in (
        hw_dir / "results" / "train" / "prompt.json",
        hw_dir / "results" / "train" / "prompt.md",
    ):
        if cand.is_file():
            return cand
    sys.exit(
        f"Neither prompt.json nor prompt.md found under {hw_dir / 'results' / 'train'}. "
        "Pass --prompt explicitly."
    )


def resolve_api_key(
    api_key: str | None = None,
    api_key_file: str | None = None,
) -> str:
    if api_key:
        return api_key.strip()
    if api_key_file:
        p = Path(api_key_file).expanduser()
        if p.is_file():
            key = p.read_text(encoding="utf-8").strip()
            if key:
                return key
    env_key = os.environ.get("AI_API_KEY", "").strip()
    if env_key:
        return env_key
    runtime_dir = Path(os.environ.get("RUNTIME_DIR", "/root/hw/runtime"))
    default_file = runtime_dir / "api_key"
    if default_file.is_file():
        key = default_file.read_text(encoding="utf-8").strip()
        if key:
            return key
    sys.exit(
        "API key missing: set --api-key, --api-key-file, AI_API_KEY env, or /root/hw/runtime/api_key"
    )


def find_hidden_image(hidden_dir: Path, row: dict[str, str]) -> Path:
    item_id = row["id"].strip()
    for col in ("file", "filename", "path", "image"):
        v = (row.get(col) or "").strip()
        if v:
            p = hidden_dir / v
            if p.is_file():
                return p
            p2 = Path(v)
            if p2.is_file():
                return p2
    for base in (hidden_dir, hidden_dir / "images"):
        for cand in (
            base / item_id,
            base / f"{item_id}.jpg",
            base / f"{item_id}.jpeg",
            base / f"{item_id}.png",
            base / f"{item_id}.JPG",
            base / f"{item_id}.PNG",
        ):
            if cand.is_file():
                return cand
    raise FileNotFoundError(f"Image for hidden_eval id={item_id!r} not found under {hidden_dir}")


def load_hidden_items(hidden_dir: Path, manifest_path: Path, nonce: str) -> list[dict[str, Any]]:
    if not manifest_path.is_file():
        sys.exit(f"manifest.csv not found: {manifest_path}")
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    with open(manifest_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            item_id = (row.get("id") or "").strip()
            if not item_id:
                continue
            if item_id in seen:
                sys.exit(f"Duplicate id in manifest.csv: {item_id}")
            seen.add(item_id)
            img_path = find_hidden_image(hidden_dir, row)
            items.append({"id": item_id, "image_path": img_path})
    items.sort(key=lambda it: order_key(nonce, it["id"]))
    if not items:
        sys.exit(f"No items found in {manifest_path}")
    return items


def encode_image_data_url(path: Path, image_size: int) -> str:
    """Exact match with train.py / run_eval.py: RGB -> longer side=image_size BICUBIC -> JPEG q95."""
    with Image.open(path) as im:
        img = im.convert("RGB")
        w, h = img.size
        scale = image_size / max(w, h)
        nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
        img = img.resize((nw, nh), Image.BICUBIC)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=JPEG_QUALITY)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def prebuild_payloads(
    items: list[dict[str, Any]],
    spec: dict[str, Any],
    api_model: str,
    include_filename: bool = False,
) -> list[tuple[str, bytes]]:
    """Pre-encode all ORDER items into serialized JSON request bodies."""
    payloads: list[tuple[str, bytes]] = []
    for it in items:
        data_url = encode_image_data_url(it["image_path"], spec["image_size"])
        user_text = spec["user_text"]
        if include_filename:
            user_text = f"{user_text}\nfilename: {it['image_path'].name}"
        body = {
            "model": api_model,
            "messages": [
                {"role": "system", "content": spec["system"]},
                {
                    "role": "user",
                    "content": [
                        {"type": "image_url", "image_url": {"url": data_url}},
                        {"type": "text", "text": user_text},
                    ],
                },
            ],
            "temperature": 0,
            "max_tokens": int(spec["max_tokens"]),
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        raw_bytes = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        payloads.append((it["id"], raw_bytes))
    return payloads


def next_run_number(raw_path: Path, config: str, n: int | None = None) -> int:
    """Return max existing run + 1 for (config, n) in raw_path, or 1 if none exist."""
    if not raw_path.is_file():
        return 1
    max_run = 0
    with open(raw_path, encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if not s:
                continue
            try:
                rec = json.loads(s)
            except Exception:
                continue
            if rec.get("config") == config and (n is None or rec.get("n") == n):
                r = int(rec.get("run", 1))
                if r > max_run:
                    max_run = r
    return max_run + 1


async def send_one_stream(
    session: aiohttp.ClientSession,
    endpoint: str,
    headers: dict[str, str],
    payload_bytes: bytes,
    *,
    tag: str,
    config: str,
    n: int,
    run: int,
    user: int,
    item_id: str,
    level_start_utc: str,
    timeout_s: float = REQUEST_TIMEOUT_S,
) -> dict[str, Any]:
    """Send one streaming chat-completion request and return a loadgen_raw.jsonl record."""
    request_id: str | None = None
    x_upstream: str | None = None
    status = 0
    error: str | None = None
    stream_broken = False
    completion_tokens = 0

    t_start_wall = time.time()
    t_start_mono = time.perf_counter()
    t_first_mono: float | None = None
    t_end_mono: float | None = None

    stream_started = False
    saw_done = False
    stream_error: str | None = None
    usage_completion_tokens: int | None = None
    content_chunks = 0

    def process_sse_line(raw_line: bytes) -> bool:
        """Process one SSE line. Returns True if stream should stop (saw [DONE] or error)."""
        nonlocal saw_done, stream_error, usage_completion_tokens, t_first_mono, content_chunks, t_end_mono
        line = raw_line.rstrip(b"\r")
        if not line.startswith(b"data:"):
            return False
        data = line[5:].strip()
        if not data:
            return False
        if data == b"[DONE]":
            saw_done = True
            t_end_mono = time.perf_counter()
            return True
        try:
            ev = json.loads(data.decode("utf-8", errors="replace"))
        except Exception as exc:
            stream_error = f"invalid_sse_json: {exc}"
            t_end_mono = time.perf_counter()
            return True
        if not isinstance(ev, dict):
            return False
        if ev.get("error"):
            stream_error = str(ev["error"])
            t_end_mono = time.perf_counter()
            return True
        usage = ev.get("usage")
        if isinstance(usage, dict) and usage.get("completion_tokens") is not None:
            try:
                usage_completion_tokens = int(usage["completion_tokens"])
            except (TypeError, ValueError):
                pass
        choices = ev.get("choices")
        if isinstance(choices, list) and choices and isinstance(choices[0], dict):
            delta = choices[0].get("delta")
            if isinstance(delta, dict):
                piece = delta.get("content")
                # Track B: first chunk with non-empty text (ignore opening chunk with empty content)
                if isinstance(piece, str) and len(piece) > 0:
                    if t_first_mono is None:
                        t_first_mono = time.perf_counter()
                    content_chunks += 1
        return False

    try:
        async with asyncio.timeout(timeout_s):
            async with session.post(endpoint, data=payload_bytes, headers=headers) as resp:
                status = resp.status
                rid = resp.headers.get("X-Request-Id")
                xup = resp.headers.get("X-Upstream")
                request_id = rid.strip() if rid and rid.strip() else None
                x_upstream = xup.strip() if xup and xup.strip() else None

                if status != 200:
                    body_preview = (await resp.text(errors="replace")).strip()[:200]
                    t_end_mono = time.perf_counter()
                    error = f"http_{status}: {body_preview}" if body_preview else f"http_{status}"
                else:
                    stream_started = True
                    buf = b""
                    stop_early = False
                    async for chunk in resp.content.iter_any():
                        if not chunk:
                            continue
                        if stop_early:
                            # Drain remaining trailing bytes after [DONE] so keep-alive stays healthy
                            continue
                        buf += chunk
                        while b"\n" in buf:
                            raw_line, buf = buf.split(b"\n", 1)
                            if process_sse_line(raw_line):
                                if stream_error is not None:
                                    stop_early = True
                                    break
                                # saw_done == True; finish reading trailing newline/terminator
                                stop_early = True
                                break
                        if stream_error is not None:
                            break
                    if not stop_early and buf:
                        process_sse_line(buf)
                    if t_end_mono is None:
                        t_end_mono = time.perf_counter()

                    completion_tokens = (
                        usage_completion_tokens
                        if usage_completion_tokens is not None
                        else content_chunks
                    )
                    if stream_error is not None:
                        stream_broken = True
                        error = f"stream_error: {stream_error[:160]}"
                    elif not saw_done:
                        stream_broken = True
                        error = "stream_eof_before_done"
                    elif t_first_mono is None:
                        stream_broken = False
                        error = "empty_answer"
                    elif completion_tokens < 2:
                        stream_broken = False
                        error = f"completion_tokens_lt_2:{completion_tokens}"
    except TimeoutError:
        t_end_mono = time.perf_counter()
        if stream_started and not saw_done:
            stream_broken = True
            completion_tokens = (
                usage_completion_tokens
                if usage_completion_tokens is not None
                else content_chunks
            )
        error = f"timeout_{int(timeout_s)}s"
    except Exception as exc:
        t_end_mono = time.perf_counter()
        if stream_started and not saw_done:
            stream_broken = True
            completion_tokens = (
                usage_completion_tokens
                if usage_completion_tokens is not None
                else content_chunks
            )
            error = f"stream_reset: {type(exc).__name__}: {str(exc)[:160]}"
        else:
            error = f"conn_error: {type(exc).__name__}: {str(exc)[:160]}"

    if t_end_mono is None:
        t_end_mono = time.perf_counter()

    t_start_str = format_utc(t_start_wall)
    t_first_str = (
        format_utc(t_start_wall + max(0.0, t_first_mono - t_start_mono))
        if t_first_mono is not None
        else None
    )
    t_end_str = format_utc(t_start_wall + max(0.0, t_end_mono - t_start_mono))

    return {
        "tag": tag,
        "request_id": request_id,
        "x_upstream": x_upstream,
        "status": int(status),
        "error": error,
        "config": config,
        "n": int(n),
        "run": int(run),
        "user": int(user),
        "item_id": item_id,
        "level_start": level_start_utc,
        "t_start": t_start_str,
        "t_first": t_first_str,
        "t_end": t_end_str,
        "completion_tokens": int(completion_tokens),
        "stream_broken": bool(stream_broken),
    }


async def run_level_async(
    *,
    url: str,
    api_key: str,
    payloads: list[tuple[str, bytes]],
    tag: str,
    config: str,
    n: int,
    run: int,
    total_duration_s: float,
    out_file,
    timeout_s: float = REQUEST_TIMEOUT_S,
    t0_epoch: float | None = None,
    error_backoff_s: float = 0.2,
) -> tuple[float, str, list[dict[str, Any]]]:
    """Run N closed-loop users (think=0s) for total_duration_s and drain in-flight requests.

    Returns (t0_epoch, level_start_utc, records).
    """
    endpoint = url.rstrip("/") + "/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
    }

    t0 = t0_epoch if t0_epoch is not None else time.time()
    level_start_utc = format_utc(t0)
    stop_sending_at = t0 + total_duration_s
    num_items = len(payloads)
    records: list[dict[str, Any]] = []
    write_lock = asyncio.Lock()

    if t0 > time.time():
        await asyncio.sleep(t0 - time.time())

    conn = aiohttp.TCPConnector(limit=0, keepalive_timeout=30)
    client_timeout = aiohttp.ClientTimeout(total=None, sock_connect=10.0)

    async def user_loop(uid: int, session: aiohttp.ClientSession) -> None:
        j = 0
        while time.time() < stop_sending_at:
            item_id, payload_bytes = payloads[(uid + j) % num_items]
            j += 1
            rec = await send_one_stream(
                session=session,
                endpoint=endpoint,
                headers=headers,
                payload_bytes=payload_bytes,
                tag=tag,
                config=config,
                n=n,
                run=run,
                user=uid,
                item_id=item_id,
                level_start_utc=level_start_utc,
                timeout_s=timeout_s,
            )
            async with write_lock:
                out_file.write(json.dumps(rec, ensure_ascii=False) + "\n")
                out_file.flush()
                records.append(rec)
            # Think time is 0s; brief guard only on rapid non-timeout errors so dead server doesn't spin
            if rec["error"] is not None and not str(rec["error"]).startswith("timeout_"):
                if error_backoff_s > 0 and time.time() < stop_sending_at:
                    await asyncio.sleep(min(error_backoff_s, max(0.0, stop_sending_at - time.time())))

    async with aiohttp.ClientSession(
        connector=conn,
        timeout=client_timeout,
        auto_decompress=False,
    ) as session:
        tasks = [asyncio.create_task(user_loop(u, session)) for u in range(n)]
        await asyncio.gather(*tasks)

    return t0, level_start_utc, records


def parse_levels(levels_str: str) -> list[int]:
    vals = [int(x.strip()) for x in levels_str.split(",") if x.strip()]
    if not vals or any(v < 1 for v in vals):
        sys.exit(f"Invalid --levels: {levels_str!r}")
    return vals


async def run_benchmark(args: argparse.Namespace) -> None:
    raise_nofile_limit()

    nonce = args.nonce.strip()
    tag = args.tag.strip()
    if not nonce or not tag:
        sys.exit("Missing NONCE or STUDENT_TAG: pass --nonce/--tag or export NONCE and STUDENT_TAG")

    hw_dir = Path(args.hw_dir).expanduser().resolve()
    prompt_path = resolve_prompt_path(args.prompt, hw_dir)
    spec = load_prompt_spec(prompt_path)
    if args.image_size is not None:
        spec["image_size"] = args.image_size
    if args.max_tokens is not None:
        spec["max_tokens"] = args.max_tokens

    api_model = args.model or spec["models"]["trained"]
    api_key = resolve_api_key(args.api_key, args.api_key_file)

    hidden_dir = (
        Path(args.hidden_dir).expanduser() if args.hidden_dir else (hw_dir / "hidden_eval")
    )
    manifest_path = (
        Path(args.manifest).expanduser() if args.manifest else (hidden_dir / "manifest.csv")
    )
    out_path = (
        Path(args.out).expanduser()
        if args.out
        else (hw_dir / "results" / "serving" / "loadgen_raw.jsonl")
    )
    out_path.parent.mkdir(parents=True, exist_ok=True)

    items = load_hidden_items(hidden_dir, manifest_path, nonce)
    if args.limit > 0:
        items = items[: args.limit]
    print(
        f"[{format_utc(time.time())}] Pre-encoding {len(items)} images "
        f"(image_size={spec['image_size']}, model={api_model}, max_tokens={spec['max_tokens']})...",
        flush=True,
    )
    payloads = prebuild_payloads(
        items, spec, api_model=api_model, include_filename=args.include_filename
    )

    levels = parse_levels(args.levels)
    slo = {
        "ttft_p95_ms_max": args.ttft_p95_max,
        "speed_p5_tps_min": args.speed_p5_min,
        "error_rate_pct_max": args.error_rate_max,
    }
    total_duration = args.warmup + args.duration

    print(
        f"[{format_utc(time.time())}] START loadgen config={args.config} url={args.url} "
        f"levels={levels} warmup={args.warmup}s measure={args.duration}s "
        f"SLO=(ttft_p95<={slo['ttft_p95_ms_max']}ms, speed_p5>={slo['speed_p5_tps_min']}tok/s, "
        f"err<{slo['error_rate_pct_max']}%) out={out_path}",
        flush=True,
    )

    consecutive_fails = 0
    best_pass_n = 0

    with open(out_path, "a", encoding="utf-8") as out_file:
        for idx, n in enumerate(levels):
            run_no = args.run if args.run is not None else next_run_number(out_path, args.config, n)
            print(
                f"[{format_utc(time.time())}] Level {args.config} N={n} run={run_no} "
                f"(warmup {args.warmup:g}s + measure {args.duration:g}s)...",
                flush=True,
            )
            _, _, level_recs = await run_level_async(
                url=args.url,
                api_key=api_key,
                payloads=payloads,
                tag=tag,
                config=args.config,
                n=n,
                run=run_no,
                total_duration_s=total_duration,
                out_file=out_file,
                timeout_s=args.timeout,
            )
            summ = summarize_level(
                level_recs,
                n=n,
                run=run_no,
                slo=slo,
                warmup_s=args.warmup,
                measure_s=args.duration,
            )
            verdict = "PASS" if summ["pass"] else "FAIL"
            print(
                f"[{format_utc(time.time())}] RESULT {args.config} N={n} run={run_no} -> {verdict} | "
                f"req={summ['requests']} err={summ['errors']} ({summ['error_rate_pct']}%) | "
                f"ttft_p95={summ['ttft_p95_ms']}ms speed_p5={summ['speed_p5_tps']}tok/s | "
                f"rps={summ['throughput_rps']} tok/s={summ['tokens_per_s']} "
                f"(raw_lines={len(level_recs)})",
                flush=True,
            )
            if summ["pass"]:
                consecutive_fails = 0
                best_pass_n = max(best_pass_n, n)
            else:
                consecutive_fails += 1
                if consecutive_fails >= 2 and not args.no_early_stop:
                    print(
                        f"[{format_utc(time.time())}] Stopping {args.config}: "
                        f"2 consecutive SLO failures (capacity={best_pass_n})",
                        flush=True,
                    )
                    break
            if idx + 1 < len(levels) and args.cooldown > 0:
                await asyncio.sleep(args.cooldown)

    print(
        f"[{format_utc(time.time())}] DONE loadgen config={args.config} capacity={best_pass_n} "
        f"-> {out_path}",
        flush=True,
    )


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--config", choices=["c1", "c2", "c3"], required=True)
    ap.add_argument("--url", default=os.environ.get("LOADGEN_URL", "http://127.0.0.1:8080"))
    ap.add_argument("--api-key", default=None)
    ap.add_argument("--api-key-file", default=None)
    ap.add_argument("--nonce", default=os.environ.get("NONCE", ""))
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", ""))
    ap.add_argument("--hw-dir", default=os.environ.get("HW_DIR", "~/hw"))
    ap.add_argument("--prompt", default=None, help="path to prompt.json or prompt.md")
    ap.add_argument("--model", default=None, help="override served model name (default: shopsnap)")
    ap.add_argument("--image-size", type=int, default=None)
    ap.add_argument("--max-tokens", type=int, default=None)
    ap.add_argument("--hidden-dir", default=None, help="default <hw-dir>/hidden_eval")
    ap.add_argument("--manifest", default=None, help="default <hidden-dir>/manifest.csv")
    ap.add_argument(
        "--out",
        default=None,
        help="output JSONL path (default: <hw-dir>/results/serving/loadgen_raw.jsonl)",
    )
    ap.add_argument(
        "--levels",
        default=",".join(str(x) for x in DEFAULT_LEVELS),
        help="comma-separated concurrency levels N (default: 1,2,4,8,16,32,64,128,256,512)",
    )
    ap.add_argument("--warmup", type=float, default=WARMUP_S)
    ap.add_argument("--duration", type=float, default=MEASURE_S)
    ap.add_argument("--timeout", type=float, default=REQUEST_TIMEOUT_S)
    ap.add_argument("--cooldown", type=float, default=2.0)
    ap.add_argument("--run", type=int, default=None, help="override run number (default: auto)")
    ap.add_argument("--ttft-p95-max", type=float, default=DEFAULT_SLO["ttft_p95_ms_max"])
    ap.add_argument("--speed-p5-min", type=float, default=DEFAULT_SLO["speed_p5_tps_min"])
    ap.add_argument("--error-rate-max", type=float, default=DEFAULT_SLO["error_rate_pct_max"])
    ap.add_argument("--no-early-stop", action="store_true", help="run all levels without 2-fail stop")
    ap.add_argument("--limit", type=int, default=0, help="optional cap on hidden items (0 = all)")
    ap.add_argument(
        "--include-filename",
        action="store_true",
        help="append 'filename: <name>' to user text (ONLY for mock-ai testing; leave OFF on GPU)",
    )
    args = ap.parse_args()
    asyncio.run(run_benchmark(args))


if __name__ == "__main__":
    main()
