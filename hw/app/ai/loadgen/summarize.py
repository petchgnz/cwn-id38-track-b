#!/usr/bin/env python3
"""ShopSnap (Problem 4 · Track B) · Serving summary calculator (hw_checker definitions).

Computes results/serving/summary.json strictly from loadgen_raw.jsonl (and optional
failover_timeline.json) using the exact definitions in ref/README.md and ref/PROBLEM.md:
  - Per-level measurement window: t_start in [level_start + 10s, level_start + 70s)
    (requests starting in the window and finishing after it are still counted)
  - Duplicate runs of the same (config, n): use the first run (lowest run number, run=1)
  - Track B error: HTTP != 200, timeout, stream_broken before [DONE], completion_tokens < 2,
    or non-null error / missing timestamps
  - Per-request metrics on counted successes:
      ttft_ms   = (t_first - t_start) * 1000
      speed_tps = (completion_tokens - 1) / max(t_end - t_first, 0.001)
  - Nearest-rank percentile: xs[ceil(q * len(xs)) - 1]  (p95: q=0.95, p5: q=0.05)
  - throughput_rps = counted_successes / 60
  - tokens_per_s   = sum(completion_tokens of counted_successes) / 60
  - SLO (ShopSnap): ttft_p95_ms <= 2000.0, speed_p5_tps >= 15.0, error_rate_pct < 1.0
  - capacity = highest N among run levels that passed SLO (0 if none passed)
  - Failover (90s, no warm-up):
      buckets by t_start relative to t0: [0, 30), [30, 40), [40, 90);
      requests with t_start < t0 + 30s that had not finished by stop_utc are counted in [30, 40).
      Counts errors_* and stream_broken_* per bucket; pass iff errors_40_90 == 0.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import sys
from collections import defaultdict
from decimal import Decimal
from pathlib import Path
from typing import Any

DEFAULT_SLO: dict[str, float] = {
    "ttft_p95_ms_max": 2000.0,
    "speed_p5_tps_min": 15.0,
    "error_rate_pct_max": 1.0,
}

WARMUP_S = 10.0
MEASURE_S = 60.0
CONFIGS = ("c1", "c2", "c3")


def parse_utc(ts: str | None) -> float | None:
    """Parse ISO-8601 UTC timestamp string into POSIX epoch seconds (float)."""
    if ts is None:
        return None
    s = str(ts).strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    d = dt.datetime.fromisoformat(s)
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.timestamp()


def format_utc(epoch: float) -> str:
    """Format POSIX epoch seconds as UTC ISO-8601 string with millisecond precision."""
    d = dt.datetime.fromtimestamp(epoch, tz=dt.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def nearest_rank(values: list[float], q: float) -> float | None:
    """Nearest-rank percentile: xs[ceil(q * len(xs)) - 1] on sorted ascending values."""
    if not values:
        return None
    xs = sorted(values)
    # Use Decimal so exact multiples like 0.05 * 140 = 7.0 don't round up due to float error.
    rank = math.ceil(Decimal(str(q)) * len(xs))
    idx = max(0, min(len(xs) - 1, rank - 1))
    return float(xs[idx])


def is_error_record(rec: dict[str, Any]) -> bool:
    """Determine if a Track B loadgen record is an error per README.md."""
    err = rec.get("error")
    if err is not None and str(err).strip() != "":
        return True
    status = rec.get("status")
    if status != 200:
        return True
    if bool(rec.get("stream_broken")):
        return True
    comp = rec.get("completion_tokens")
    if comp is None:
        return True
    try:
        if int(comp) < 2:
            return True
    except (TypeError, ValueError):
        return True
    t_start = parse_utc(rec.get("t_start"))
    t_first = parse_utc(rec.get("t_first"))
    t_end = parse_utc(rec.get("t_end"))
    if t_start is None or t_first is None or t_end is None:
        return True
    return False


def request_metrics(rec: dict[str, Any]) -> tuple[float, float, int]:
    """Return (ttft_ms, speed_tps, completion_tokens) for a valid successful record."""
    t_start = parse_utc(rec["t_start"])
    t_first = parse_utc(rec["t_first"])
    t_end = parse_utc(rec["t_end"])
    assert t_start is not None and t_first is not None and t_end is not None
    comp_tokens = int(rec["completion_tokens"])
    ttft_ms = max(0.0, (t_first - t_start) * 1000.0)
    gen_s = max(t_end - t_first, 0.001)
    speed_tps = (comp_tokens - 1) / gen_s
    return ttft_ms, speed_tps, comp_tokens


def summarize_level(
    records: list[dict[str, Any]],
    n: int,
    run: int,
    slo: dict[str, float] | None = None,
    warmup_s: float = WARMUP_S,
    measure_s: float = MEASURE_S,
) -> dict[str, Any]:
    """Compute Track B metrics for a single (config, n, run) level."""
    slo_cfg = dict(DEFAULT_SLO)
    if slo:
        slo_cfg.update(slo)

    counted: list[dict[str, Any]] = []
    for rec in records:
        ls = parse_utc(rec.get("level_start"))
        ts = parse_utc(rec.get("t_start"))
        if ls is None or ts is None:
            continue
        rel = ts - ls
        if warmup_s <= rel < (warmup_s + measure_s):
            counted.append(rec)

    ttfts: list[float] = []
    speeds: list[float] = []
    total_tokens = 0
    errors = 0

    for rec in counted:
        if is_error_record(rec):
            errors += 1
        else:
            ttft_ms, speed_tps, comp_tokens = request_metrics(rec)
            ttfts.append(ttft_ms)
            speeds.append(speed_tps)
            total_tokens += comp_tokens

    total_req = len(counted)
    successes = len(ttfts)
    error_rate_pct = (errors / total_req * 100.0) if total_req > 0 else 100.0
    throughput_rps = successes / measure_s if measure_s > 0 else 0.0
    tokens_per_s = total_tokens / measure_s if measure_s > 0 else 0.0
    ttft_p95 = nearest_rank(ttfts, 0.95)
    speed_p5 = nearest_rank(speeds, 0.05)

    passed = (
        total_req > 0
        and successes > 0
        and ttft_p95 is not None
        and speed_p5 is not None
        and ttft_p95 <= slo_cfg["ttft_p95_ms_max"]
        and speed_p5 >= slo_cfg["speed_p5_tps_min"]
        and error_rate_pct < slo_cfg["error_rate_pct_max"]
    )

    return {
        "n": int(n),
        "run": int(run),
        "requests": total_req,
        "errors": errors,
        "error_rate_pct": round(error_rate_pct, 3),
        "throughput_rps": round(throughput_rps, 3),
        "ttft_p95_ms": round(ttft_p95, 2) if ttft_p95 is not None else None,
        "speed_p5_tps": round(speed_p5, 2) if speed_p5 is not None else None,
        "tokens_per_s": round(tokens_per_s, 2),
        "pass": bool(passed),
    }


def summarize_config(
    records: list[dict[str, Any]],
    config: str,
    slo: dict[str, float] | None = None,
    warmup_s: float = WARMUP_S,
    measure_s: float = MEASURE_S,
) -> dict[str, Any]:
    """Compute capacity and per-level summaries for one config (c1/c2/c3), using first run."""
    by_n_run: dict[int, dict[int, list[dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    for rec in records:
        if rec.get("config") != config:
            continue
        n_val = rec.get("n")
        if n_val is None:
            continue
        run_val = int(rec.get("run", 1))
        by_n_run[int(n_val)][run_val].append(rec)

    levels: list[dict[str, Any]] = []
    for n in sorted(by_n_run.keys()):
        first_run = min(by_n_run[n].keys())
        lvl = summarize_level(
            by_n_run[n][first_run],
            n=n,
            run=first_run,
            slo=slo,
            warmup_s=warmup_s,
            measure_s=measure_s,
        )
        levels.append(lvl)

    capacity = max((lvl["n"] for lvl in levels if lvl["pass"]), default=0)
    return {
        "capacity": int(capacity),
        "levels": levels,
    }


def summarize_failover(
    records: list[dict[str, Any]],
    timeline: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Compute Track B failover summary across [0, 30), [30, 40), [40, 90) windows.

    Per README.md:
      - Requests with t_start in [t0, t0+30) that had NOT finished when upstream stopped
        (t_end is None or t_end >= stop_utc) are assigned to [30, 40).
      - Stream broken (stream started then cut before [DONE]) is counted separately per window.
      - Pass iff errors_40_90 == 0 (when failover data exists).
    """
    by_run: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        if rec.get("config") != "failover":
            continue
        run_val = int(rec.get("run", 1))
        by_run[run_val].append(rec)

    if not by_run:
        n_users = int(timeline["n_users"]) if (timeline and timeline.get("n_users") is not None) else 0
        return {
            "n_users": n_users,
            "errors_0_30": 0,
            "errors_30_40": 0,
            "errors_40_90": 0,
            "stream_broken_0_30": 0,
            "stream_broken_30_40": 0,
            "stream_broken_40_90": 0,
            "pass": False,
        }

    first_run = min(by_run.keys())
    frecs = by_run[first_run]

    # Determine t0 and stop_utc
    t0: float | None = None
    if timeline and timeline.get("t0_utc"):
        t0 = parse_utc(timeline["t0_utc"])
    if t0 is None:
        ls_vals = [parse_utc(r.get("level_start")) for r in frecs]
        ls_valid = [v for v in ls_vals if v is not None]
        if ls_valid:
            t0 = min(ls_valid)
        else:
            ts_valid = [v for v in (parse_utc(r.get("t_start")) for r in frecs) if v is not None]
            t0 = min(ts_valid) if ts_valid else 0.0

    t_stop: float | None = None
    if timeline and timeline.get("stop_utc"):
        t_stop = parse_utc(timeline["stop_utc"])
    if t_stop is None:
        t_stop = t0 + 30.0

    n_users = (
        int(timeline["n_users"])
        if (timeline and timeline.get("n_users") is not None)
        else int(frecs[0].get("n", 0))
    )

    err_counts = {"0_30": 0, "30_40": 0, "40_90": 0}
    sb_counts = {"0_30": 0, "30_40": 0, "40_90": 0}

    for rec in frecs:
        ts = parse_utc(rec.get("t_start"))
        if ts is None:
            continue
        rel = ts - t0
        if rel < 0.0 or rel >= 90.0:
            continue

        te = parse_utc(rec.get("t_end"))
        if rel < 30.0:
            # Request started before 30s; if it had not finished at stop_utc, count in [30, 40)
            if te is None or te >= t_stop:
                bucket = "30_40"
            else:
                bucket = "0_30"
        elif rel < 40.0:
            bucket = "30_40"
        else:
            bucket = "40_90"

        if is_error_record(rec):
            err_counts[bucket] += 1
        if bool(rec.get("stream_broken")):
            sb_counts[bucket] += 1

    return {
        "n_users": n_users,
        "errors_0_30": err_counts["0_30"],
        "errors_30_40": err_counts["30_40"],
        "errors_40_90": err_counts["40_90"],
        "stream_broken_0_30": sb_counts["0_30"],
        "stream_broken_30_40": sb_counts["30_40"],
        "stream_broken_40_90": sb_counts["40_90"],
        "pass": err_counts["40_90"] == 0,
    }


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    if not path.is_file():
        return records
    with open(path, encoding="utf-8") as f:
        for lineno, line in enumerate(f, start=1):
            s = line.strip()
            if not s:
                continue
            try:
                obj = json.loads(s)
            except json.JSONDecodeError as exc:
                raise ValueError(f"Invalid JSON on line {lineno} of {path}: {exc}") from exc
            if isinstance(obj, dict):
                records.append(obj)
    return records


def build_summary(
    records: list[dict[str, Any]],
    timeline: dict[str, Any] | None = None,
    slo: dict[str, float] | None = None,
    warmup_s: float = WARMUP_S,
    measure_s: float = MEASURE_S,
) -> dict[str, Any]:
    """Build complete Track B summary.json dict from raw records and optional failover timeline."""
    slo_cfg = dict(DEFAULT_SLO)
    if slo:
        slo_cfg.update(slo)

    out: dict[str, Any] = {"slo": slo_cfg}
    for cfg in CONFIGS:
        out[cfg] = summarize_config(
            records,
            config=cfg,
            slo=slo_cfg,
            warmup_s=warmup_s,
            measure_s=measure_s,
        )
    out["failover"] = summarize_failover(records, timeline=timeline)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--hw-dir",
        default=os.environ.get("HW_DIR", "~/hw"),
        help="Base hw directory (default: ~/hw)",
    )
    ap.add_argument(
        "--raw",
        default=None,
        help="Path to loadgen_raw.jsonl (default: <hw-dir>/results/serving/loadgen_raw.jsonl)",
    )
    ap.add_argument(
        "--timeline",
        default=None,
        help="Path to failover_timeline.json (default: <hw-dir>/results/serving/failover_timeline.json)",
    )
    ap.add_argument(
        "--out",
        default=None,
        help="Output summary.json path (default: <hw-dir>/results/serving/summary.json)",
    )
    ap.add_argument("--ttft-p95-max", type=float, default=DEFAULT_SLO["ttft_p95_ms_max"])
    ap.add_argument("--speed-p5-min", type=float, default=DEFAULT_SLO["speed_p5_tps_min"])
    ap.add_argument("--error-rate-max", type=float, default=DEFAULT_SLO["error_rate_pct_max"])
    ap.add_argument("--warmup", type=float, default=WARMUP_S)
    ap.add_argument("--duration", type=float, default=MEASURE_S)
    args = ap.parse_args()

    hw_dir = Path(args.hw_dir).expanduser().resolve()
    serving_dir = hw_dir / "results" / "serving"
    raw_path = Path(args.raw).expanduser() if args.raw else (serving_dir / "loadgen_raw.jsonl")
    timeline_path = (
        Path(args.timeline).expanduser()
        if args.timeline
        else (serving_dir / "failover_timeline.json")
    )
    out_path = Path(args.out).expanduser() if args.out else (serving_dir / "summary.json")

    if not raw_path.is_file():
        sys.exit(f"loadgen_raw.jsonl not found: {raw_path}")

    records = load_jsonl(raw_path)
    timeline = None
    if timeline_path.is_file():
        timeline = json.loads(timeline_path.read_text(encoding="utf-8"))

    slo = {
        "ttft_p95_ms_max": args.ttft_p95_max,
        "speed_p5_tps_min": args.speed_p5_min,
        "error_rate_pct_max": args.error_rate_max,
    }
    summary = build_summary(
        records,
        timeline=timeline,
        slo=slo,
        warmup_s=args.warmup,
        measure_s=args.duration,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(out_path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp_path, out_path)

    print(f"Wrote summary -> {out_path}")
    for cfg in CONFIGS:
        c = summary[cfg]
        print(f"  {cfg}: capacity={c['capacity']} ({len(c['levels'])} levels)")
    fo = summary["failover"]
    print(
        f"  failover: n={fo['n_users']} err=[{fo['errors_0_30']},{fo['errors_30_40']},{fo['errors_40_90']}] "
        f"stream_broken=[{fo['stream_broken_0_30']},{fo['stream_broken_30_40']},{fo['stream_broken_40_90']}] "
        f"pass={fo['pass']}"
    )


if __name__ == "__main__":
    main()
