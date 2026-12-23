# PgDeck PSR Test Report

- **Timestamp**: 2026-12-23T01:56:56.822Z
- **Target**: http://127.0.0.1:3456
- **Verdict**: **PASS** (12/12 checks passed)

| ID | Category | Metric | Actual | Limit | Unit | Status |
|----|----------|--------|--------|-------|------|--------|
| P1 | Performance | Health endpoint p95 | 1.65 | 25 | ms | PASS |
| P2 | Performance | Profile state hydration p95 | 1.54 | 75 | ms | PASS |
| P3 | Performance | Schema objects introspection p95 | 5.47 | 150 | ms | PASS |
| P4 | Performance | Cached autocomplete metadata p95 | 1.38 | 40 | ms | PASS |
| P5 | Performance | MRT rows (filter+sort+page) p95 | 3.65 | 120 | ms | PASS |
| P6 | Performance | SQL aggregation + history write p95 | 9.09 | 120 | ms | PASS |
| P7 | Performance | Client JS gzipped bundle | 554.3 | 750 | KB | PASS |
| S1 | Scalability | Mixed 25-user load throughput | 921.9 | 250 | req/s (min) | PASS |
| S2 | Scalability | 40-client burst grid query p95 | 66.02 | 150 | ms | PASS |
| S3 | Scalability | Concurrent SQLite WAL writes errors | 0 | 0 | errors | PASS |
| R1 | Reliability | 400-req soak errors & drift | 0 | 0 | errors | PASS |
| R2 | Reliability | Fault isolation (20 bad / 20 good) | 40 | 40 | expected | PASS |

## Soak Wave p95 (ms)
Waves: 18.4 ms → 19.8 ms → 23.8 ms → 43.48 ms (drift: 136%)
