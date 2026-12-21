#!/usr/bin/env python3
"""OpenAI-compatible mock AI server for ShopSnap (mock-ai-0 / mock-ai-1)."""

from __future__ import annotations

import json
import math
import os
import posixpath
import re
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

PORT = int(os.environ.get("PORT", "8000"))
INSTANCE_NAME = os.environ.get("INSTANCE_NAME", "mock-ai")
AI_API_KEY = os.environ.get("AI_API_KEY", "mock-key")
MOCK_DELAY_MS = int(os.environ.get("MOCK_DELAY_MS", "200"))
STUDENT_TAG = os.environ.get("STUDENT_TAG", "hw-38b-efupa7")

CATEGORY_MAP = {
    "A": "Apparel",
    "C": "Accessories",
    "F": "Footwear",
    "P": "Personal Care",
}

FILENAME_LINE_RE = re.compile(r"filename\s*:\s*([^\s\"'<>]+)", re.IGNORECASE)
PATTERN_START_RE = re.compile(r"^k([ACFP])_f(\d{1,3})_d(\d{1,4})")
PATTERN_ANY_RE = re.compile(r"(?:^|_)k([ACFP])_f(\d{1,3})_d(\d{1,4})")


def extract_user_text(messages: list[dict[str, Any]]) -> str:
    user_parts: list[str] = []
    all_parts: list[str] = []
    for msg in messages:
        if not isinstance(msg, dict):
            continue
        role = msg.get("role", "")
        content = msg.get("content", "")
        texts: list[str] = []
        if isinstance(content, str):
            texts.append(content)
        elif isinstance(content, list):
            for part in content:
                if isinstance(part, dict) and part.get("type") == "text":
                    t = part.get("text")
                    if isinstance(t, str):
                        texts.append(t)
        joined = "\n".join(texts)
        all_parts.append(joined)
        if role == "user":
            user_parts.append(joined)
    return "\n".join(user_parts) if user_parts else "\n".join(all_parts)


def extract_filename(messages: list[dict[str, Any]]) -> str:
    text = extract_user_text(messages)
    m = FILENAME_LINE_RE.search(text)
    if m:
        raw = m.group(1).strip().rstrip(",.;:")
        return posixpath.basename(raw.replace("\\", "/"))
    # Fallback: search directly for pattern or poison/fail2 tokens in text
    m2 = re.search(r"([A-Za-z0-9._-]*(?:poison|fail2)[A-Za-z0-9._-]*)", text, re.IGNORECASE)
    if m2:
        return posixpath.basename(m2.group(1))
    m3 = re.search(r"(k[ACFP]_f\d{1,3}_d\d{1,4}[A-Za-z0-9._-]*)", text)
    if m3:
        return posixpath.basename(m3.group(1))
    return ""


def parse_filename_spec(filename: str) -> tuple[str, int, int]:
    """Return (category, conf_pct, desc_len) from filename, default kA_f90_d100."""
    base = posixpath.basename(filename) if filename else ""
    m = PATTERN_START_RE.match(base) or PATTERN_ANY_RE.search(base)
    if not m:
        return CATEGORY_MAP["A"], 90, 100
    cat_code = m.group(1)
    conf_pct = max(0, min(100, int(m.group(2))))
    desc_len = max(0, int(m.group(3)))
    return CATEGORY_MAP[cat_code], conf_pct, desc_len


def build_description(length: int) -> str:
    if length <= 0:
        return ""
    return "A" + ("a" * (length - 1))


def category_logprob(conf_pct: int) -> float:
    if conf_pct >= 100:
        return 0.0
    return math.log((conf_pct + 0.5) / 100.0)


def build_answer_and_logprobs(
    category: str, conf_pct: int, desc_len: int
) -> tuple[str, list[dict[str, Any]]]:
    gender = "Unisex"
    colour = "Black"
    description = build_description(desc_len)
    cat_lp = category_logprob(conf_pct)

    parts: list[tuple[str, float]] = [
        ('{"category": "', -0.0001),
        (category, cat_lp),
        ('", "gender": "', -0.0001),
        (gender, -0.0001),
        ('", "colour": "', -0.0001),
        (colour, -0.0001),
        ('", "description": ', -0.0001),
        (json.dumps(description), -0.0001),
        ("}", -0.0001),
    ]

    content = "".join(tok for tok, _ in parts)
    logprob_entries: list[dict[str, Any]] = []
    for tok, lp in parts:
        tok_bytes = list(tok.encode("utf-8"))
        logprob_entries.append(
            {
                "token": tok,
                "logprob": lp,
                "bytes": tok_bytes,
                "top_logprobs": [
                    {
                        "token": tok,
                        "logprob": lp,
                        "bytes": tok_bytes,
                    }
                ],
            }
        )
    return content, logprob_entries


class MockAIHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Keep container logs concise
        pass

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Mock-Instance", INSTANCE_NAME)
        self.end_headers()
        self.wfile.write(body)

    def _check_auth(self) -> bool:
        if not AI_API_KEY:
            return True
        auth = self.headers.get("Authorization", "")
        if auth != f"Bearer {AI_API_KEY}":
            self._send_json(
                401,
                {"error": {"message": "Invalid API key", "type": "auth_error"}},
            )
            return False
        return True

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "instance": INSTANCE_NAME,
                    "tag": STUDENT_TAG,
                },
            )
            return

        if path == "/v1/models":
            if not self._check_auth():
                return
            self._send_json(
                200,
                {
                    "object": "list",
                    "data": [
                        {
                            "id": "shopsnap",
                            "object": "model",
                            "owned_by": "shopsnap",
                        },
                        {
                            "id": "Qwen/Qwen3-VL-2B-Instruct",
                            "object": "model",
                            "owned_by": "Qwen",
                        },
                    ],
                },
            )
            return

        self._send_json(
            404,
            {"error": {"message": "Not Found", "type": "not_found"}},
        )

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        if path != "/v1/chat/completions":
            self._send_json(
                404,
                {"error": {"message": "Not Found", "type": "not_found"}},
            )
            return

        if not self._check_auth():
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0

        raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"
        try:
            req = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            self._send_json(
                400,
                {"error": {"message": f"Invalid JSON: {exc}", "type": "invalid_request"}},
            )
            return

        if MOCK_DELAY_MS > 0:
            time.sleep(MOCK_DELAY_MS / 1000.0)

        messages = req.get("messages") or []
        model = str(req.get("model") or "shopsnap")
        stream = bool(req.get("stream", False))
        stream_options = req.get("stream_options") or {}
        include_usage = bool(
            isinstance(stream_options, dict) and stream_options.get("include_usage", False)
        )
        want_logprobs = bool(req.get("logprobs", True))

        filename = extract_filename(messages)
        lower_name = filename.lower()

        try:
            attempt = int(self.headers.get("X-Attempt", "1"))
        except ValueError:
            attempt = 1

        if "poison" in lower_name:
            self._send_json(
                500,
                {
                    "error": {
                        "message": f"Simulated poison failure for {filename}",
                        "type": "mock_poison",
                    }
                },
            )
            return

        if "fail2" in lower_name and attempt <= 2:
            self._send_json(
                500,
                {
                    "error": {
                        "message": f"Simulated fail2 failure for {filename} (attempt {attempt})",
                        "type": "mock_fail2",
                    }
                },
            )
            return

        category, conf_pct, desc_len = parse_filename_spec(filename)
        content, logprob_entries = build_answer_and_logprobs(category, conf_pct, desc_len)

        completion_id = f"chatcmpl-{uuid.uuid4().hex[:24]}"
        created = int(time.time())
        prompt_tokens = 128
        completion_tokens = len(logprob_entries)
        usage = {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        }

        if not stream:
            resp = {
                "id": completion_id,
                "object": "chat.completion",
                "created": created,
                "model": model,
                "choices": [
                    {
                        "index": 0,
                        "message": {
                            "role": "assistant",
                            "content": content,
                        },
                        "logprobs": {"content": logprob_entries} if want_logprobs else None,
                        "finish_reason": "stop",
                    }
                ],
                "usage": usage,
            }
            self._send_json(200, resp)
            return

        # Streaming SSE response
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self.send_header("X-Mock-Instance", INSTANCE_NAME)
        self.end_headers()
        self.close_connection = True

        def send_sse(obj: dict[str, Any]) -> None:
            line = f"data: {json.dumps(obj, ensure_ascii=False)}\n\n".encode("utf-8")
            self.wfile.write(line)
            self.wfile.flush()

        for idx, entry in enumerate(logprob_entries):
            delta: dict[str, Any] = {"content": entry["token"]}
            if idx == 0:
                delta["role"] = "assistant"
            chunk = {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": model,
                "choices": [
                    {
                        "index": 0,
                        "delta": delta,
                        "logprobs": {"content": [entry]} if want_logprobs else None,
                        "finish_reason": None,
                    }
                ],
            }
            send_sse(chunk)

        finish_chunk = {
            "id": completion_id,
            "object": "chat.completion.chunk",
            "created": created,
            "model": model,
            "choices": [
                {
                    "index": 0,
                    "delta": {},
                    "logprobs": None,
                    "finish_reason": "stop",
                }
            ],
        }
        send_sse(finish_chunk)

        if include_usage:
            usage_chunk = {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": model,
                "choices": [],
                "usage": usage,
            }
            send_sse(usage_chunk)

        self.wfile.write(b"data: [DONE]\n\n")
        self.wfile.flush()


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    server = ReusableThreadingHTTPServer(("0.0.0.0", PORT), MockAIHandler)
    print(
        f"[{INSTANCE_NAME}] listening on 0.0.0.0:{PORT} "
        f"(MOCK_DELAY_MS={MOCK_DELAY_MS}, tag={STUDENT_TAG})",
        flush=True,
    )
    server.serve_forever()


if __name__ == "__main__":
    main()
