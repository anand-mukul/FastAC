"""
FastAC — Lightweight In-Process Prometheus & JSON Metrics Registry
Zero external runtime dependencies; thread/coroutine-safe atomic counters,
fixed-bucket latency histograms, and DB/queue gauges for /metrics exposition.
"""

from collections import defaultdict
import threading
import time
from typing import Callable, Dict, List, Tuple


_LATENCY_BUCKETS: Tuple[float, ...] = (
    0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 15.0, 30.0, 60.0
)


def _escape_label(val: str) -> str:
    return str(val).replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def _format_labels(labels: Tuple[Tuple[str, str], ...]) -> str:
    if not labels:
        return ""
    joined = ",".join(f'{k}="{_escape_label(v)}"' for k, v in labels)
    return f"{{{joined}}}"


class _HistogramData:
    __slots__ = ("bucket_counts", "count", "sum")

    def __init__(self, num_buckets: int) -> None:
        self.bucket_counts = [0] * num_buckets
        self.count = 0
        self.sum = 0.0


class MetricsRegistry:
    """Thread-safe metrics registry exporting Prometheus text format 0.0.4 and JSON summaries."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counters: Dict[Tuple[str, Tuple[Tuple[str, str], ...]], float] = defaultdict(float)
        self._gauges: Dict[Tuple[str, Tuple[Tuple[str, str], ...]], float] = {}
        self._gauge_callbacks: Dict[str, Tuple[str, Callable[[], float]]] = {}
        self._histograms: Dict[Tuple[str, Tuple[Tuple[str, str], ...]], _HistogramData] = {}
        self._help: Dict[str, Tuple[str, str]] = {}

    def register_help(self, name: str, metric_type: str, help_text: str) -> None:
        self._help[name] = (metric_type, help_text)

    def inc_counter(self, name: str, amount: float = 1.0, **labels: str) -> None:
        key = (name, tuple(sorted((k, str(v)) for k, v in labels.items())))
        with self._lock:
            self._counters[key] += amount

    def set_gauge(self, name: str, value: float, **labels: str) -> None:
        key = (name, tuple(sorted((k, str(v)) for k, v in labels.items())))
        with self._lock:
            self._gauges[key] = float(value)

    def observe_histogram(self, name: str, value_seconds: float, **labels: str) -> None:
        key = (name, tuple(sorted((k, str(v)) for k, v in labels.items())))
        with self._lock:
            h = self._histograms.get(key)
            if h is None:
                h = _HistogramData(len(_LATENCY_BUCKETS))
                self._histograms[key] = h
            h.count += 1
            h.sum += max(0.0, float(value_seconds))
            for idx, upper in enumerate(_LATENCY_BUCKETS):
                if value_seconds <= upper:
                    h.bucket_counts[idx] += 1

    def register_gauge_callback(self, name: str, help_text: str, fn: Callable[[], float]) -> None:
        self.register_help(name, "gauge", help_text)
        self._gauge_callbacks[name] = (help_text, fn)

    def render_prometheus(self) -> str:
        lines: List[str] = []
        with self._lock:
            counters_snap = dict(self._counters)
            gauges_snap = dict(self._gauges)
            hist_snap = {
                k: (list(v.bucket_counts), v.count, v.sum)
                for k, v in self._histograms.items()
            }

        # Include dynamic callback gauges outside registry lock to avoid lock inversion
        for name, (_, cb) in list(self._gauge_callbacks.items()):
            try:
                gauges_snap[(name, ())] = float(cb())
            except Exception:
                pass

        emitted_headers = set()

        def _ensure_header(metric_name: str, default_type: str) -> None:
            if metric_name not in emitted_headers:
                m_type, help_txt = self._help.get(metric_name, (default_type, metric_name))
                lines.append(f"# HELP {metric_name} {help_txt}")
                lines.append(f"# TYPE {metric_name} {m_type}")
                emitted_headers.add(metric_name)

        for (name, labels), val in sorted(counters_snap.items()):
            _ensure_header(name, "counter")
            lines.append(f"{name}{_format_labels(labels)} {val:g}")

        for (name, labels), val in sorted(gauges_snap.items()):
            _ensure_header(name, "gauge")
            lines.append(f"{name}{_format_labels(labels)} {val:g}")

        for (name, labels), (buckets, count, total_sum) in sorted(hist_snap.items()):
            _ensure_header(name, "histogram")
            base_lbl = dict(labels)
            for idx, upper in enumerate(_LATENCY_BUCKETS):
                lbl = tuple(sorted({**base_lbl, "le": str(upper)}.items()))
                lines.append(f"{name}_bucket{_format_labels(lbl)} {buckets[idx]}")
            inf_lbl = tuple(sorted({**base_lbl, "le": "+Inf"}.items()))
            lines.append(f"{name}_bucket{_format_labels(inf_lbl)} {count}")
            lines.append(f"{name}_sum{_format_labels(labels)} {total_sum:.6f}")
            lines.append(f"{name}_count{_format_labels(labels)} {count}")

        return "\n".join(lines) + ("\n" if lines else "")

    def snapshot_json(self) -> Dict[str, object]:
        with self._lock:
            counters = {
                f"{name}{_format_labels(labels)}": val
                for (name, labels), val in self._counters.items()
            }
            gauges = {
                f"{name}{_format_labels(labels)}": val
                for (name, labels), val in self._gauges.items()
            }
            histograms = {
                f"{name}{_format_labels(labels)}": {
                    "count": v.count,
                    "sum_seconds": round(v.sum, 6),
                    "avg_ms": round((v.sum / v.count) * 1000.0, 2) if v.count else 0.0,
                }
                for (name, labels), v in self._histograms.items()
            }
        for name, (_, cb) in list(self._gauge_callbacks.items()):
            try:
                gauges[name] = float(cb())
            except Exception:
                pass
        return {
            "timestamp": time.time(),
            "counters": counters,
            "gauges": gauges,
            "histograms": histograms,
        }


metrics = MetricsRegistry()
metrics.register_help("fastac_http_requests_total", "counter", "Total HTTP requests processed by route and status")
metrics.register_help("fastac_http_request_duration_seconds", "histogram", "HTTP request latency distribution in seconds")
metrics.register_help("fastac_auth_cache_total", "counter", "Auth, session, device, plan, and subscription cache outcomes")
metrics.register_help("fastac_redis_ops_total", "counter", "Redis operations by transport mode and status")
metrics.register_help("fastac_ai_requests_total", "counter", "AI gateway attempts by provider, model, hop, and outcome")
metrics.register_help("fastac_ai_request_duration_seconds", "histogram", "Upstream AI provider duration in seconds")
metrics.register_help("fastac_telemetry_queue_depth", "gauge", "Current queued background telemetry events")
metrics.register_help("fastac_telemetry_dropped_total", "counter", "Telemetry events dropped due to full queue")
metrics.register_help("fastac_db_pool_wait_seconds", "histogram", "SQLAlchemy connection pool checkout wait duration")
