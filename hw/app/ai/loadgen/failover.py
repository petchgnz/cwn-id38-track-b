#!/usr/bin/env python3
"""ShopSnap (Problem 4 · Track B) · Failover benchmark runner.

Runs on the GPU host against c3 (2 GPUs: 8001 + 8002 behind NGINX :8080) per ref/README.md:
  - N_f = max(1, floor(cap_c3 * 0.5)) closed-loop streaming users (think time = 0s)
  - Duration = 90s, no warm-up (t0 = start of load)
  - At second 30: stops GPU 1 (port 8002) via ai/serve/cluster.sh stop-gpu1 --at <t0+30>
    and keeps it down until after the 90s test finishes
  - Appends every request (config="failover") to loadgen_raw.jsonl
  - Writes failover_timeline.json with tag, t0_utc, stop_utc, restart_utc,
    stopped_upstreams, n_users
  - Restarts GPU 1 via cluster.sh start-gpu1 after the 90s run finishes (unless --no-restart)

Example:
  python3 ai/loadgen/failover.py
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import shlex
import sys
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

from loadgen import (  # noqa: E402
    REQUEST_TIMEOUT_S,
    load_hidden_items,
    load_prompt_spec,
    next_run_number,
    prebuild_payloads,
    raise_nofile_limit,
    resolve_api_key,
    resolve_prompt_path,
    run_level_async,
)
from summarize import (  # noqa: E402
    format_utc,
    load_jsonl,
    summarize_config,
    summarize_failover,
)

DEFAULT_CLUSTER_SCRIPT = HERE.parent / "serve" / "cluster.sh"
DEFAULT_DURATION_S = 90.0
DEFAULT_STOP_AT_S = 30.0
DEFAULT_STOPPED_UPSTREAMS = ("127.0.0.1:8002",)


def compute_n_failover(cap_c3: int) -> int:
    """N_f = max(1, floor(cap_c3 * 0.5)) per ref/README.md."""
    return max(1, math.floor(cap_c3 * 0.5))


def resolve_n_users(args: argparse.Namespace, serving_dir: Path, raw_path: Path) -> int:
    if args.n_users is not None:
        if args.n_users < 1:
            sys.exit("--n-users must be >= 1")
        return int(args.n_users)

    if args.cap_c3 is not None:
        return compute_n_failover(int(args.cap_c3))

    summary_path = (
        Path(args.summary).expanduser() if args.summary else (serving_dir / "summary.json")
    )
    if summary_path.is_file():
        try:
            summ = json.loads(summary_path.read_text(encoding="utf-8"))
            c3 = summ.get("c3")
            if isinstance(c3, dict) and c3.get("capacity") is not None:
                cap_c3 = int(c3["capacity"])
                print(
                    f"[{format_utc(time.time())}] Read cap_c3={cap_c3} from {summary_path} "
                    f"-> N_f={compute_n_failover(cap_c3)}",
                    flush=True,
                )
                return compute_n_failover(cap_c3)
        except Exception as exc:
            print(f"WARNING: could not read cap_c3 from {summary_path}: {exc}", file=sys.stderr)

    if raw_path.is_file():
        records = load_jsonl(raw_path)
        c3_summ = summarize_config(records, config="c3")
        if c3_summ["levels"]:
            cap_c3 = int(c3_summ["capacity"])
            print(
                f"[{format_utc(time.time())}] Computed cap_c3={cap_c3} from {raw_path} "
                f"-> N_f={compute_n_failover(cap_c3)}",
                flush=True,
            )
            return compute_n_failover(cap_c3)

    sys.exit(
        "Cannot determine cap_c3: pass --cap-c3, --n-users, or run loadgen.py --config c3 first."
    )


async def trigger_stop_gpu1(
    *,
    stop_epoch: float,
    cluster_script: Path,
    stop_cmd: str | None,
    runtime_dir: Path,
) -> str:
    """Stop GPU 1 at stop_epoch and return the UTC ISO-8601 timestamp when it was stopped."""
    marker_file = runtime_dir / "gpu1_stopped_utc"
    if not stop_cmd and marker_file.is_file():
        try:
            marker_file.unlink()
        except OSError:
            pass

    if stop_cmd:
        delay = stop_epoch - time.time()
        if delay > 0:
            await asyncio.sleep(delay)
        t_stop_utc = format_utc(time.time())
        print(f"[{t_stop_utc}] Running custom stop command: {stop_cmd}", flush=True)
        proc = await asyncio.create_subprocess_shell(stop_cmd)
        rc = await proc.wait()
        if rc != 0:
            print(f"WARNING: custom stop command exited with code {rc}", file=sys.stderr, flush=True)
        return t_stop_utc

    if not cluster_script.is_file():
        sys.exit(f"cluster.sh not found: {cluster_script} (pass --cluster-script or --stop-cmd)")

    cmd = ["bash", str(cluster_script), "stop-gpu1", "--at", f"{stop_epoch:.3f}"]
    print(
        f"[{format_utc(time.time())}] Scheduled: {' '.join(shlex.quote(c) for c in cmd)}",
        flush=True,
    )
    proc = await asyncio.create_subprocess_exec(*cmd)
    rc = await proc.wait()
    fallback_utc = format_utc(time.time())
    if rc != 0:
        print(f"WARNING: cluster.sh stop-gpu1 exited with code {rc}", file=sys.stderr, flush=True)

    if marker_file.is_file():
        val = marker_file.read_text(encoding="utf-8").strip()
        if val:
            return val
    return fallback_utc


async def trigger_start_gpu1(
    *,
    cluster_script: Path,
    restart_cmd: str | None,
) -> str | None:
    """Restore GPU 1 after failover test finishes; return UTC ISO-8601 timestamp."""
    if restart_cmd:
        print(
            f"[{format_utc(time.time())}] Running custom restart command: {restart_cmd}",
            flush=True,
        )
        proc = await asyncio.create_subprocess_shell(restart_cmd)
        rc = await proc.wait()
        if rc != 0:
            print(
                f"WARNING: custom restart command exited with code {rc}",
                file=sys.stderr,
                flush=True,
            )
            return None
        return format_utc(time.time())

    if not cluster_script.is_file():
        print(f"WARNING: cluster.sh not found for restart: {cluster_script}", file=sys.stderr)
        return None

    cmd = ["bash", str(cluster_script), "start-gpu1"]
    print(
        f"[{format_utc(time.time())}] Restoring GPU 1: {' '.join(shlex.quote(c) for c in cmd)}",
        flush=True,
    )
    proc = await asyncio.create_subprocess_exec(*cmd)
    rc = await proc.wait()
    if rc != 0:
        print(f"WARNING: cluster.sh start-gpu1 exited with code {rc}", file=sys.stderr, flush=True)
        return None
    return format_utc(time.time())


async def run_failover(args: argparse.Namespace) -> None:
    raise_nofile_limit()

    nonce = args.nonce.strip()
    tag = args.tag.strip()
    if not nonce or not tag:
        sys.exit("Missing NONCE or STUDENT_TAG: pass --nonce/--tag or export NONCE and STUDENT_TAG")

    hw_dir = Path(args.hw_dir).expanduser().resolve()
    serving_dir = hw_dir / "results" / "serving"
    serving_dir.mkdir(parents=True, exist_ok=True)
    runtime_dir = Path(os.environ.get("RUNTIME_DIR", "/root/hw/runtime"))

    raw_path = Path(args.out).expanduser() if args.out else (serving_dir / "loadgen_raw.jsonl")
    timeline_path = (
        Path(args.timeline_out).expanduser()
        if args.timeline_out
        else (serving_dir / "failover_timeline.json")
    )
    raw_path.parent.mkdir(parents=True, exist_ok=True)
    timeline_path.parent.mkdir(parents=True, exist_ok=True)

    n_users = resolve_n_users(args, serving_dir, raw_path)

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
    items = load_hidden_items(hidden_dir, manifest_path, nonce)
    if args.limit > 0:
        items = items[: args.limit]
    payloads = prebuild_payloads(
        items, spec, api_model=api_model, include_filename=args.include_filename
    )

    cluster_script = Path(args.cluster_script).expanduser().resolve()
    stopped_upstreams = [u.strip() for u in args.stopped_upstreams.split(",") if u.strip()]
    run_no = args.run if args.run is not None else next_run_number(raw_path, "failover", None)

    # Start on a clean future timestamp (0.5s lead) so load and stop-gpu1 share the exact same t0
    t0 = time.time() + 0.5
    t0_utc = format_utc(t0)
    stop_epoch = t0 + args.stop_at

    print(
        f"[{format_utc(time.time())}] START failover N_f={n_users} run={run_no} "
        f"duration={args.duration:g}s stop_at={args.stop_at:g}s t0={t0_utc} url={args.url}",
        flush=True,
    )

    with open(raw_path, "a", encoding="utf-8") as out_file:
        stop_task = asyncio.create_task(
            trigger_stop_gpu1(
                stop_epoch=stop_epoch,
                cluster_script=cluster_script,
                stop_cmd=args.stop_cmd,
                runtime_dir=runtime_dir,
            )
        )
        load_task = asyncio.create_task(
            run_level_async(
                url=args.url,
                api_key=api_key,
                payloads=payloads,
                tag=tag,
                config="failover",
                n=n_users,
                run=run_no,
                total_duration_s=args.duration,
                out_file=out_file,
                timeout_s=args.timeout,
                t0_epoch=t0,
            )
        )
        stop_utc, (_, level_start_utc, records) = await asyncio.gather(stop_task, load_task)

    # Ensure we never restart GPU 1 before the full duration has elapsed
    remaining = (t0 + args.duration) - time.time()
    if remaining > 0:
        await asyncio.sleep(remaining)

    restart_utc: str | None = None
    if not args.no_restart:
        restart_utc = await trigger_start_gpu1(
            cluster_script=cluster_script,
            restart_cmd=args.restart_cmd,
        )

    timeline: dict[str, Any] = {
        "tag": tag,
        "t0_utc": level_start_utc,
        "stop_utc": stop_utc,
        "restart_utc": restart_utc,
        "stopped_upstreams": stopped_upstreams,
        "n_users": int(n_users),
    }

    tmp_path = timeline_path.with_suffix(timeline_path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(timeline, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp_path, timeline_path)

    fo_summary = summarize_failover(records, timeline=timeline)
    print(
        f"[{format_utc(time.time())}] DONE failover -> timeline={timeline_path} | "
        f"raw_lines={len(records)} | "
        f"errors=[0-30:{fo_summary['errors_0_30']}, 30-40:{fo_summary['errors_30_40']}, "
        f"40-90:{fo_summary['errors_40_90']}] | "
        f"stream_broken=[0-30:{fo_summary['stream_broken_0_30']}, "
        f"30-40:{fo_summary['stream_broken_30_40']}, 40-90:{fo_summary['stream_broken_40_90']}] | "
        f"pass={fo_summary['pass']}",
        flush=True,
    )


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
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
    ap.add_argument("--summary", default=None, help="summary.json to read c3 capacity from")
    ap.add_argument("--cap-c3", type=int, default=None, help="c3 capacity (computes N_f=max(1,floor(cap*0.5)))")
    ap.add_argument("--n-users", type=int, default=None, help="explicit N_f override")
    ap.add_argument(
        "--out",
        default=None,
        help="output loadgen_raw.jsonl path (default: <hw-dir>/results/serving/loadgen_raw.jsonl)",
    )
    ap.add_argument(
        "--timeline-out",
        default=None,
        help="output failover_timeline.json path (default: <hw-dir>/results/serving/failover_timeline.json)",
    )
    ap.add_argument("--duration", type=float, default=DEFAULT_DURATION_S)
    ap.add_argument("--stop-at", type=float, default=DEFAULT_STOP_AT_S)
    ap.add_argument("--timeout", type=float, default=REQUEST_TIMEOUT_S)
    ap.add_argument("--run", type=int, default=None, help="override run number (default: auto)")
    ap.add_argument(
        "--cluster-script",
        default=str(DEFAULT_CLUSTER_SCRIPT),
        help="path to ai/serve/cluster.sh",
    )
    ap.add_argument(
        "--stopped-upstreams",
        default=",".join(DEFAULT_STOPPED_UPSTREAMS),
        help="comma-separated upstream addresses stopped at t=30s (default: 127.0.0.1:8002)",
    )
    ap.add_argument("--stop-cmd", default=None, help="custom shell command instead of cluster.sh stop-gpu1")
    ap.add_argument("--restart-cmd", default=None, help="custom shell command instead of cluster.sh start-gpu1")
    ap.add_argument("--no-restart", action="store_true", help="do not restart GPU 1 after failover")
    ap.add_argument("--limit", type=int, default=0, help="optional cap on hidden items (0 = all)")
    ap.add_argument(
        "--include-filename",
        action="store_true",
        help="append 'filename: <name>' to user text (ONLY for mock-ai testing; leave OFF on GPU)",
    )
    args = ap.parse_args()
    asyncio.run(run_failover(args))


if __name__ == "__main__":
    main()
