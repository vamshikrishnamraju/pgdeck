# PgDeck PSR Test Report

- **Timestamp**: 2026-12-22T02:17:19.630Z
- **Target**: http://127.0.0.1:3456
- **Verdict**: **PASS** (12/12 checks passed)

| ID | Category | Metric | Actual | Limit | Unit | Status |
|----|----------|--------|--------|-------|------|--------|
| P1 | Performance | Health endpoint p95 | 1.64 | 25 | ms | PASS |
| P2 | Performance | Profile state hydration p95 | 1.53 | 75 | ms | PASS |
| P3 | Performance | Schema objects introspection p95 | 5.73 | 150 | ms | PASS |
| P4 | Performance | Cached autocomplete metadata p95 | 1.37 | 40 | ms | PASS |
| P5 | Performance | MRT rows (filter+sort+page) p95 | 3.09 | 120 | ms | PASS |
| P6 | Performance | SQL aggregation + history write p95 | 4.07 | 120 | ms | PASS |
| P7 | Performance | Client JS gzipped bundle | 550 | 750 | KB | PASS |
| S1 | Scalability | Mixed 25-user load throughput | 1227.7 | 250 | req/s (min) | PASS |
| S2 | Scalability | 40-client burst grid query p95 | 83.48 | 150 | ms | PASS |
| S3 | Scalability | Concurrent SQLite WAL writes errors | 0 | 0 | errors | PASS |
| R1 | Reliability | 400-req soak errors & drift | 0 | 0 | errors | PASS |
| R2 | Reliability | Fault isolation (20 bad / 20 good) | 40 | 40 | expected | PASS |

## Soak Wave p95 (ms)
Waves: 22.82 ms → 19.6 ms → 39.36 ms → 24.14 ms (drift: 6%)
