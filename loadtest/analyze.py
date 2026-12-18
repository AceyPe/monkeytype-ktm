"""Per-10-second table of a k6 run, to see where the backend broke.

    python3 loadtest/analyze.py results.json
"""

import json
import sys
from collections import defaultdict
from datetime import datetime

WINDOW = 10  # seconds


def parse_time(value: str) -> float:
    # k6 writes RFC 3339 with nanoseconds; whole seconds are enough here
    tz = "+00:00" if value.endswith("Z") else value[-6:]
    return datetime.fromisoformat(value[:19] + tz).timestamp()


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    values = sorted(values)
    return values[min(len(values) - 1, int(len(values) * p))]


def main() -> None:
    durations: dict[int, list[float]] = defaultdict(list)
    failed: dict[int, int] = defaultdict(int)
    statuses: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    vus: dict[int, float] = {}
    start = None

    with open(sys.argv[1]) as f:
        for line in f:
            point = json.loads(line)
            if point.get("type") != "Point":
                continue
            data = point["data"]
            t = parse_time(data["time"])
            start = t if start is None else min(start, t)
            metric = point["metric"]
            if metric == "http_req_duration":
                durations[int(t)].append(data["value"])
                statuses[int(t)][data["tags"].get("status", "?")] += 1
            elif metric == "http_req_failed":
                failed[int(t)] += int(data["value"])
            elif metric == "vus":
                vus[int(t)] = data["value"]

    if start is None:
        print("no data")
        return

    print(
        f"{'time':>6} {'req/s':>7} {'saved/s':>8} {'fail%':>6} {'p50 ms':>8} "
        f"{'p95 ms':>8} {'p99 ms':>8} {'VUs':>5}  statuses"
    )
    seconds = sorted(durations)
    first = int(start)
    last = seconds[-1]
    peak_ok = 0.0
    for window_start in range(first, last + 1, WINDOW):
        window = range(window_start, window_start + WINDOW)
        values = [v for s in window for v in durations.get(s, [])]
        if not values:
            continue
        fails = sum(failed.get(s, 0) for s in window)
        status_count: dict[str, int] = defaultdict(int)
        for s in window:
            for code, n in statuses.get(s, {}).items():
                status_count[code] += n
        rps = len(values) / WINDOW
        fail_pct = 100 * fails / len(values)
        p95 = percentile(values, 0.95)
        if fail_pct < 5 and p95 < 3000:
            peak_ok = max(peak_ok, rps)
        vu = max((vus.get(s, 0) for s in window), default=0)
        codes = " ".join(f"{k}:{v}" for k, v in sorted(status_count.items()))
        saved = status_count.get("200", 0) / WINDOW
        print(
            f"{window_start - first:>5}s {rps:>7.1f} {saved:>8.1f} {fail_pct:>6.1f} "
            f"{percentile(values, 0.5):>8.0f} {p95:>8.0f} "
            f"{percentile(values, 0.99):>8.0f} {vu:>5.0f}  {codes}"
        )
    print(f"\nhighest healthy throughput (fail<5%, p95<3s): {peak_ok:.1f} req/s")
    answered = {s: len(v) for s, v in durations.items()}
    saved_per_second = {s: c.get("200", 0) for s, c in statuses.items()}
    total_saved = sum(saved_per_second.values())
    print(f"peak answers in one second: {max(answered.values())} req/s")
    print(f"peak 200 answers in one second: {max(saved_per_second.values())} /s")
    print(f"total 200 answers: {total_saved}")


if __name__ == "__main__":
    main()
