# PgDeck PSR Test Report

- **Timestamp**: 2026-12-22T02:45:12.269Z
- **Target**: http://127.0.0.1:3456
- **Verdict**: **PASS** (12/12 checks passed)

| ID | Category | Metric | Actual | Limit | Unit | Status |
|----|----------|--------|--------|-------|------|--------|
| P1 | Performance | Health endpoint p95 | 1.93 | 25 | ms | PASS |
| P2 | Performance | Profile state hydration p95 | 1.91 | 75 | ms | PASS |
| P3 | Performance | Schema objects introspection p95 | 5.74 | 150 | ms | PASS |
| P4 | Performance | Cached autocomplete metadata p95 | 1.47 | 40 | ms | PASS |
| P5 | Performance | MRT rows (filter+sort+page) p95 | 3.28 | 120 | ms | PASS |
| P6 | Performance | SQL aggregation + history write p95 | 4.24 | 120 | ms | PASS |
| P7 | Performance | Client JS gzipped bundle | 553.7 | 750 | KB | PASS |
| S1 | Scalability | Mixed 25-user load throughput | 1067.8 | 250 | req/s (min) | PASS |
| S2 | Scalability | 40-client burst grid query p95 | 131.09 | 150 | ms | PASS |
| S3 | Scalability | Concurrent SQLite WAL writes errors | 0 | 0 | errors | PASS |
| R1 | Reliability | 400-req soak errors & drift | 0 | 0 | errors | PASS |
| R2 | Reliability | Fault isolation (20 bad / 20 good) | 40 | 40 | expected | PASS |

## Soak Wave p95 (ms)
Waves: 21.54 ms → 20.31 ms → 23.39 ms → 22.12 ms (drift: 3%)
