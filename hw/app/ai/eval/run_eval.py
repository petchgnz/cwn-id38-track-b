#!/usr/bin/env python3
"""ShopSnap (Track B) · Hidden-eval & Validation runner via NGINX (127.0.0.1:8080).

Sends 1 request per item in nonce-derived ORDER with bounded concurrency (default 4)
through NGINX (/v1/chat/completions), using the exact same prompt, image preprocessing
(longer side -> image_size, PIL BICUBIC, JPEG q95), temperature=0, max_tokens=160 and
logprobs=True/top_logprobs=1 for both baseline and trained models.

Reads X-Request-Id and X-Upstream strictly from HTTP response headers (never synthesized).
Any failure (HTTP != 200, timeout > 60s, invalid JSON, missing category logprobs) records
answer=null and error=<reason> without retrying or dropping the item.

Examples:
  # Hidden eval (200 items, writes ~/hw/results/quality/{baseline_predictions,predictions}.jsonl)
  python3 run_eval.py --mode hidden --model baseline
  python3 run_eval.py --mode hidden --model shopsnap

  # Validation eval (1,000 val items x 2 models -> ~/hw/results/train/val_predictions.jsonl)
  python3 run_eval.py --mode val --model both
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import aiohttp
from PIL import Image

DEFAULT_BASE_MODEL = "Qwen/Qwen3-VL-2B-Instruct"
DEFAULT_LORA_MODEL = "shopsnap"
DEFAULT_USER_TEXT = "Return one JSON object with keys category, gender, colour, description."
DEFAULT_IMAGE_SIZE = 320
DEFAULT_MAX_TOKENS = 160
JPEG_QUALITY = 95


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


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
            "temperature": float(spec.get("temperature", 0)),
            "models": {
                "baseline": str((spec.get("models") or {}).get("baseline") or DEFAULT_BASE_MODEL),
                "trained": str((spec.get("models") or {}).get("trained") or DEFAULT_LORA_MODEL),
            },
        }

    # If a sibling prompt.json exists next to prompt.md, check it only if explicitly asked;
    # here parse prompt.md directly so --prompt prompt.md works standalone too.
    md = prompt_path.read_text(encoding="utf-8")
    m_sys = re.search(r"##\s+System prompt\s+```(?:text)?\s*\n(.*?)\n```", md, re.DOTALL | re.IGNORECASE)
    if not m_sys:
        m_sys = re.search(r"```text\s*\n(.*?)\n```", md, re.DOTALL)
    if not m_sys:
        raise ValueError(f"Could not extract System prompt fenced block from {prompt_path}")
    system_prompt = m_sys.group(1).strip()

    m_user = re.search(r"ข้อความ:\s*`([^`]+)`", md)
    user_text = m_user.group(1).strip() if m_user else DEFAULT_USER_TEXT

    m_img = re.search(r"`image_size`\s*=\s*\*\*(\d+)\*\*", md) or re.search(r"image_size\s*=\s*(\d+)", md)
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


def resolve_api_key(args: argparse.Namespace) -> str:
    if args.api_key:
        return args.api_key.strip()
    if args.api_key_file:
        p = Path(args.api_key_file).expanduser()
        if p.is_file():
            key = p.read_text(encoding="utf-8").strip()
            if key:
                return key
    env_key = os.environ.get("AI_API_KEY", "").strip()
    if env_key:
        return env_key
    default_file = Path("/root/hw/runtime/api_key")
    if default_file.is_file():
        key = default_file.read_text(encoding="utf-8").strip()
        if key:
            return key
    sys.exit("API key missing: set --api-key, --api-key-file, AI_API_KEY env, or /root/hw/runtime/api_key")


def encode_image_data_url(path: Path, image_size: int) -> str:
    """Exact match with train.py: RGB -> longer side = image_size (PIL BICUBIC) -> JPEG q95 -> base64."""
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


# ============================================================ response parsing (DESIGN.md §2.4 / web/lib/rules.ts)
FENCE_RE = re.compile(r"^\s*```[A-Za-z0-9_-]*[ \t]*\r?\n?([\s\S]*?)\r?\n?[ \t]*```\s*$")


def strip_fence(text: str) -> tuple[str, int]:
    m = FENCE_RE.match(text)
    if not m:
        return text, 0
    inner = m.group(1)
    fence_end = text.index("```") + 3
    offset = text.index(inner, fence_end)
    return inner, offset


def top_level_value_span(json_str: str, wanted_key: str) -> tuple[int, int] | None:
    """Character span [start, end) of top-level string value for wanted_key (excluding quotes)."""
    depth = 0
    expect_key = False
    last_key: str | None = None
    i = 0
    n = len(json_str)
    while i < n:
        ch = json_str[i]
        if ch == '"':
            start = i
            i += 1
            while i < n and json_str[i] != '"':
                i += 2 if json_str[i] == "\\" else 1
            end = i
            if depth == 1:
                if expect_key:
                    try:
                        last_key = json.loads(json_str[start : end + 1])
                    except Exception:
                        last_key = None
                elif last_key == wanted_key:
                    return (start + 1, end)
            i += 1
            continue
        if ch in "{[":
            depth += 1
            if depth == 1 and ch == "{":
                expect_key = True
        elif ch in "}]":
            depth -= 1
        elif depth == 1:
            if ch == ",":
                expect_key = True
            elif ch == ":":
                expect_key = False
        i += 1
    return None


def extract_token_list(logprobs_obj: Any) -> list[dict[str, Any]]:
    if not logprobs_obj:
        return []
    arr = logprobs_obj if isinstance(logprobs_obj, list) else logprobs_obj.get("content")
    if not isinstance(arr, list):
        return []
    out: list[dict[str, Any]] = []
    for item in arr:
        if not isinstance(item, dict):
            continue
        tok = item.get("token")
        lp = item.get("logprob")
        if isinstance(tok, str) and isinstance(lp, (int, float)) and math.isfinite(lp):
            out.append({"token": tok, "logprob": float(lp)})
    return out


def select_category_tokens(
    raw_text: str, span: tuple[int, int], category_val: str, toks: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Select the exact ordered logprob tokens overlapping the category string value."""
    if not toks:
        return []
    joined = "".join(t["token"] for t in toks)
    base = joined.find(raw_text) if raw_text else -1
    if base < 0 and raw_text and span[1] <= len(raw_text):
        # Fallback if a later field (e.g., description) has split UTF-8 bytes in tokens
        prefix = raw_text[: min(len(raw_text), span[1] + 1)]
        if prefix:
            base = joined.find(prefix)
    if base >= 0:
        from_pos = base + span[0]
        to_pos = base + span[1]
        selected: list[dict[str, Any]] = []
        pos = 0
        for t in toks:
            s = pos
            e = pos + len(t["token"])
            pos = e
            if s < to_pos and e > from_pos:
                selected.append(t)
        return selected

    # Fallback when joined tokens differ from raw_text (e.g., tokenizer normalization):
    # start searching after the "category" key if present to avoid matching inside description.
    target = category_val.strip()
    if not target:
        return []
    start_idx = 0
    acc_key = ""
    for idx, t in enumerate(toks):
        acc_key += t["token"]
        if '"category"' in acc_key or "category" in acc_key:
            start_idx = idx + 1
            break

    for search_start in (start_idx, 0):
        for i in range(search_start, len(toks)):
            acc = ""
            for j in range(i, len(toks)):
                acc += toks[j]["token"]
                core = acc.strip(" \t\r\n\":,}")
                if j == i and not core:
                    break
                if core == target:
                    return toks[i : j + 1]
                if not target.startswith(core):
                    break
    return []


def parse_completion_payload(
    payload: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any] | None, str | None]:
    """Return (raw_dict, answer_dict_or_none, error_or_none)."""
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
        return (
            {"text": None, "logprobs": [], "completion_tokens": 0},
            None,
            "missing_choices",
        )
    choice = choices[0]
    msg = choice.get("message") or {}
    raw_text = msg.get("content")
    toks = extract_token_list(choice.get("logprobs"))
    usage = payload.get("usage") or {}
    comp_tokens = usage.get("completion_tokens")
    if not isinstance(comp_tokens, int):
        comp_tokens = len(toks)

    if not isinstance(raw_text, str):
        return (
            {"text": None, "logprobs": [], "completion_tokens": comp_tokens},
            None,
            "missing_message_content",
        )

    body, offset = strip_fence(raw_text)
    try:
        obj = json.loads(body)
    except Exception as exc:
        return (
            {"text": raw_text, "logprobs": [], "completion_tokens": comp_tokens},
            None,
            f"invalid_json: {exc}",
        )

    if not isinstance(obj, dict):
        return (
            {"text": raw_text, "logprobs": [], "completion_tokens": comp_tokens},
            None,
            "json_not_object",
        )

    for k in ("category", "gender", "colour", "description"):
        if not isinstance(obj.get(k), str):
            return (
                {"text": raw_text, "logprobs": [], "completion_tokens": comp_tokens},
                None,
                f"missing_or_non_string_field:{k}",
            )

    rel_span = top_level_value_span(body, "category")
    if rel_span is None:
        return (
            {"text": raw_text, "logprobs": [], "completion_tokens": comp_tokens},
            None,
            "category_span_not_found",
        )
    abs_span = (rel_span[0] + offset, rel_span[1] + offset)
    cat_toks = select_category_tokens(raw_text, abs_span, obj["category"], toks)
    if not cat_toks:
        return (
            {"text": raw_text, "logprobs": [], "completion_tokens": comp_tokens},
            None,
            "missing_category_logprobs",
        )

    lp_sum = sum(t["logprob"] for t in cat_toks)
    conf_val = math.exp(lp_sum) * 100.0
    if not math.isfinite(conf_val):
        return (
            {"text": raw_text, "logprobs": [], "completion_tokens": comp_tokens},
            None,
            "non_finite_logprob",
        )
    conf_pct = max(0, min(100, math.floor(conf_val)))

    raw_out = {
        "text": raw_text,
        "logprobs": [{"token": t["token"], "logprob": t["logprob"]} for t in cat_toks],
        "completion_tokens": comp_tokens,
    }
    answer_out = {
        "category": obj["category"].strip(),
        "gender": obj["gender"].strip(),
        "colour": obj["colour"].strip(),
        "conf_pct": conf_pct,
        "desc_len": len(obj["description"].strip()),
    }
    return raw_out, answer_out, None


# ============================================================ item loading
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
            expected_sha = (row.get("sha256") or "").strip().lower()
            if expected_sha:
                actual_sha = sha256_file(img_path)
                if actual_sha != expected_sha:
                    print(
                        f"WARNING: sha256 mismatch for {item_id}: expected {expected_sha[:12]} got {actual_sha[:12]}",
                        file=sys.stderr,
                        flush=True,
                    )
            items.append({"id": item_id, "image_path": img_path, "truth": None})
    items.sort(key=lambda it: order_key(nonce, it["id"]))
    return items


def load_val_items(data_dir: Path, rows_path: Path, nonce: str) -> list[dict[str, Any]]:
    if not rows_path.is_file():
        sys.exit(f"rows.jsonl not found: {rows_path} (run train.py prepare first)")
    items: list[dict[str, Any]] = []
    with open(rows_path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            r = json.loads(line)
            if r.get("split") != "val":
                continue
            img_path = data_dir / r["file"]
            if not img_path.is_file():
                sys.exit(f"Validation image not found: {img_path}")
            items.append(
                {
                    "id": str(r["id"]),
                    "image_path": img_path,
                    "truth": {
                        "category": str(r["category"]).strip(),
                        "gender": str(r["gender"]).strip(),
                        "colour": str(r["colour"]).strip(),
                    },
                }
            )
    items.sort(key=lambda it: order_key(nonce, it["id"]))
    return items


# ============================================================ async evaluator
def score_val_records(records: list[dict[str, Any]]) -> dict[str, Any]:
    """PROBLEM.md §6: acc_category, acc_gender, acc_colour (1 dec), acc_mean from unrounded (1 dec)."""
    m = len(records)
    if m == 0:
        return {"M": 0, "acc_category": 0.0, "acc_gender": 0.0, "acc_colour": 0.0, "acc_mean": 0.0}
    c_cat = c_gen = c_col = 0
    for rec in records:
        ans = rec.get("answer")
        truth = rec.get("truth")
        if not ans or not truth:
            continue
        if ans["category"].strip().lower() == truth["category"].strip().lower():
            c_cat += 1
        if ans["gender"].strip().lower() == truth["gender"].strip().lower():
            c_gen += 1
        if ans["colour"].strip().lower() == truth["colour"].strip().lower():
            c_col += 1
    p_cat = c_cat / m * 100.0
    p_gen = c_gen / m * 100.0
    p_col = c_col / m * 100.0
    return {
        "M": m,
        "correct": {"category": c_cat, "gender": c_gen, "colour": c_col},
        "acc_category": round(p_cat, 1),
        "acc_gender": round(p_gen, 1),
        "acc_colour": round(p_col, 1),
        "acc_mean": round((p_cat + p_gen + p_col) / 3.0, 1),
    }


async def eval_one(
    session: aiohttp.ClientSession,
    endpoint: str,
    headers: dict[str, str],
    tag: str,
    model_label: str,
    api_model: str,
    spec: dict[str, Any],
    item: dict[str, Any],
    timeout_s: float,
    include_filename: bool,
) -> dict[str, Any]:
    data_url = encode_image_data_url(item["image_path"], spec["image_size"])
    user_text = spec["user_text"]
    if include_filename:
        user_text = f"{user_text}\nfilename: {item['image_path'].name}"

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
        "temperature": spec["temperature"],
        "max_tokens": spec["max_tokens"],
        "logprobs": True,
        "top_logprobs": 1,
        "stream": False,
    }

    request_id: str | None = None
    x_upstream: str | None = None
    http_status = 0
    raw_out: dict[str, Any] = {"text": None, "logprobs": [], "completion_tokens": 0}
    answer_out: dict[str, Any] | None = None
    error: str | None = None

    t_send = utc_now()
    try:
        timeout = aiohttp.ClientTimeout(total=timeout_s)
        async with session.post(endpoint, json=body, headers=headers, timeout=timeout) as resp:
            http_status = resp.status
            rid = resp.headers.get("X-Request-Id")
            xup = resp.headers.get("X-Upstream")
            request_id = rid.strip() if rid and rid.strip() else None
            x_upstream = xup.strip() if xup and xup.strip() else None
            resp_text = await resp.text()
            t_recv = utc_now()

            if http_status != 200:
                error = f"http_{http_status}: {resp_text.strip()[:200]}"
            else:
                try:
                    payload = json.loads(resp_text)
                except Exception as exc:
                    error = f"response_not_json: {exc}"
                else:
                    raw_out, answer_out, error = parse_completion_payload(payload)
    except asyncio.TimeoutError:
        t_recv = utc_now()
        http_status = 0
        error = f"timeout_after_{timeout_s:g}s"
    except Exception as exc:
        t_recv = utc_now()
        http_status = 0
        error = f"request_error: {type(exc).__name__}: {exc}"

    rec: dict[str, Any] = {
        "tag": tag,
        "id": item["id"],
        "model": model_label,
        "request_id": request_id,
        "x_upstream": x_upstream,
        "t_send": t_send,
        "t_recv": t_recv,
        "status": http_status,
        "raw": raw_out,
        "answer": answer_out if error is None else None,
        "error": error,
    }
    if item.get("truth") is not None:
        rec["truth"] = item["truth"]
    return rec


async def run_pass(
    items: list[dict[str, Any]],
    out_file,
    url: str,
    api_key: str,
    tag: str,
    model_label: str,
    api_model: str,
    spec: dict[str, Any],
    concurrency: int,
    timeout_s: float,
    include_filename: bool,
) -> list[dict[str, Any]]:
    endpoint = url.rstrip("/") + "/v1/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    sem = asyncio.Semaphore(concurrency)
    write_lock = asyncio.Lock()
    done = 0
    errors = 0
    upstreams: Counter[str] = Counter()
    records: list[dict[str, Any]] = []
    total = len(items)

    prompt_hash = hashlib.sha256(spec["system"].encode("utf-8")).hexdigest()[:12]
    print(
        f"[{utc_now()}] START model={model_label} (api_model={api_model}) items={total} "
        f"concurrency={concurrency} image_size={spec['image_size']} max_tokens={spec['max_tokens']} "
        f"prompt_sha={prompt_hash} url={endpoint}",
        flush=True,
    )

    async def worker(item: dict[str, Any]) -> None:
        nonlocal done, errors
        async with sem:
            rec = await eval_one(
                session=session,
                endpoint=endpoint,
                headers=headers,
                tag=tag,
                model_label=model_label,
                api_model=api_model,
                spec=spec,
                item=item,
                timeout_s=timeout_s,
                include_filename=include_filename,
            )
        async with write_lock:
            out_file.write(json.dumps(rec, ensure_ascii=False) + "\n")
            out_file.flush()
            records.append(rec)
            done += 1
            if rec["error"] is not None or rec["answer"] is None:
                errors += 1
            upstreams[rec["x_upstream"] or "(none)"] += 1
            if done % 20 == 0 or done == total:
                print(
                    f"[{utc_now()}] {model_label}: {done}/{total} errors={errors} upstreams={dict(upstreams)}",
                    flush=True,
                )

    conn = aiohttp.TCPConnector(limit=max(concurrency * 2, 16))
    async with aiohttp.ClientSession(connector=conn) as session:
        # Dispatch strictly in ORDER; semaphore bounds in-flight requests to `concurrency` (4)
        tasks = [asyncio.create_task(worker(it)) for it in items]
        await asyncio.gather(*tasks)

    print(
        f"[{utc_now()}] DONE model={model_label} total={done} errors={errors} upstreams={dict(upstreams)}",
        flush=True,
    )
    if items and items[0].get("truth") is not None:
        metrics = score_val_records(records)
        print(f"[{utc_now()}] VAL METRICS ({model_label}): {json.dumps(metrics)}", flush=True)
    return records


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["hidden", "val"], default="hidden")
    ap.add_argument(
        "--model",
        choices=["baseline", "trained", "shopsnap", "both"],
        default="trained",
        help="baseline | trained (alias: shopsnap) | both (val mode only)",
    )
    ap.add_argument("--api-model", default=None, help="override HTTP JSON body model name")
    ap.add_argument("--url", default=os.environ.get("EVAL_URL", "http://127.0.0.1:8080"))
    ap.add_argument("--api-key", default=None)
    ap.add_argument("--api-key-file", default=None)
    ap.add_argument("--nonce", default=os.environ.get("NONCE", ""))
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", ""))
    ap.add_argument("--hw-dir", default=os.environ.get("HW_DIR", "~/hw"))
    ap.add_argument("--prompt", default=None, help="path to prompt.json or prompt.md")
    ap.add_argument("--image-size", type=int, default=None)
    ap.add_argument("--max-tokens", type=int, default=None)
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--timeout", type=float, default=60.0)
    ap.add_argument("--hidden-dir", default=None, help="default <hw-dir>/hidden_eval")
    ap.add_argument("--manifest", default=None, help="default <hidden-dir>/manifest.csv")
    ap.add_argument("--data-dir", default=None, help="default <hw-dir>/data/shopsnap")
    ap.add_argument("--rows", default=None, help="default <data-dir>/rows.jsonl")
    ap.add_argument("--out", default=None, help="output JSONL path")
    ap.add_argument("--append", action="store_true", help="append to --out instead of overwriting")
    ap.add_argument("--limit", type=int, default=0, help="optional cap on items (0 = all)")
    ap.add_argument(
        "--include-filename",
        action="store_true",
        help="append 'filename: <name>' to user text (ONLY for mock-ai testing; leave OFF on GPU)",
    )
    args = ap.parse_args()

    nonce = args.nonce.strip()
    tag = args.tag.strip()
    if not nonce or not tag:
        sys.exit("Missing NONCE or STUDENT_TAG: set --nonce/--tag or export NONCE and STUDENT_TAG")
    if args.concurrency < 1:
        sys.exit("--concurrency must be >= 1")
    if args.model == "both" and args.mode != "val":
        sys.exit("--model both is only supported with --mode val (hidden eval writes separate files)")

    hw_dir = Path(args.hw_dir).expanduser().resolve()
    prompt_path = resolve_prompt_path(args.prompt, hw_dir)
    spec = load_prompt_spec(prompt_path)
    if args.image_size is not None:
        spec["image_size"] = args.image_size
    if args.max_tokens is not None:
        spec["max_tokens"] = args.max_tokens
    spec["temperature"] = 0

    api_key = resolve_api_key(args)

    if args.mode == "hidden":
        hidden_dir = Path(args.hidden_dir).expanduser() if args.hidden_dir else (hw_dir / "hidden_eval")
        manifest_path = Path(args.manifest).expanduser() if args.manifest else (hidden_dir / "manifest.csv")
        items = load_hidden_items(hidden_dir, manifest_path, nonce)
        model_label = "baseline" if args.model == "baseline" else "trained"
        default_out = hw_dir / "results" / "quality" / (
            "baseline_predictions.jsonl" if model_label == "baseline" else "predictions.jsonl"
        )
        passes = [model_label]
    else:
        data_dir = Path(args.data_dir).expanduser() if args.data_dir else (hw_dir / "data" / "shopsnap")
        rows_path = Path(args.rows).expanduser() if args.rows else (data_dir / "rows.jsonl")
        items = load_val_items(data_dir, rows_path, nonce)
        default_out = hw_dir / "results" / "train" / "val_predictions.jsonl"
        if args.model == "both":
            passes = ["baseline", "trained"]
        else:
            passes = ["baseline" if args.model == "baseline" else "trained"]

    if args.limit > 0:
        items = items[: args.limit]
    if not items:
        sys.exit("No items to evaluate")

    out_path = Path(args.out).expanduser() if args.out else default_out
    out_path.parent.mkdir(parents=True, exist_ok=True)
    file_mode = "a" if args.append else "w"

    async def runner() -> None:
        with open(out_path, file_mode, encoding="utf-8") as f:
            for ml in passes:
                api_m = args.api_model or spec["models"][ml]
                await run_pass(
                    items=items,
                    out_file=f,
                    url=args.url,
                    api_key=api_key,
                    tag=tag,
                    model_label=ml,
                    api_model=api_m,
                    spec=spec,
                    concurrency=args.concurrency,
                    timeout_s=args.timeout,
                    include_filename=args.include_filename,
                )

    asyncio.run(runner())
    print(f"[{utc_now()}] Saved -> {out_path}", flush=True)


if __name__ == "__main__":
    main()
