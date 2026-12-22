# PgDeck — PSR Requirements (Performance, Scalability & Reliability)

This document defines the measurable non-functional SLOs/SLAs enforced by the automated PSR test suite (`npm run test:psr`).

## 1. Performance Requirements (Latency & Bundle Budget)

| ID | Metric / Endpoint | Target (p95) | Hard Fail Threshold |
|----|-------------------|--------------|---------------------|
| P1 | `GET /api/health` | < 10 ms | 25 ms |
| P2 | `GET /api/profiles/:id/state` (Full workspace hydration) | < 30 ms | 75 ms |
| P3 | `GET /api/db/:connId/objects?schema=public` (Full schema explorer) | < 60 ms | 150 ms |
| P4 | `GET /api/db/:connId/autocomplete` (Cached schema/col index) | < 15 ms | 40 ms |
| P5 | `POST /api/db/:connId/table/public/orders/rows` (Sort + Filter + Page) | < 45 ms | 120 ms |
| P6 | `POST /api/db/:connId/query` (Aggregation SQL + History write) | < 45 ms | 120 ms |
| P7 | Client JS production bundle (gzipped total) | < 600 KB | 750 KB |
| P8 | Server cold start time (HTTP ready) | < 1200 ms | 3000 ms |

## 2. Scalability Requirements (Concurrency & Throughput)

| ID | Workload | Concurrency | Target |
|----|----------|-------------|--------|
| S1 | Mixed Read Workload (health, state, autocomplete, rows, SQL) | 25 concurrent clients, 250 total requests | >= 250 req/s, 0% errors |
| S2 | Burst Spike Workload (table pagination + sorting + filtering) | 40 concurrent clients, 200 total requests | p95 < 150 ms, 0% errors |
| S3 | Concurrent Metadata Writes (SQLite WAL mode: prefs, layout, history, queries) | 20 concurrent writers, 100 total writes | 0 SQLITE_BUSY failures, 100% persisted |

## 3. Reliability Requirements (Soak, Memory & Fault Handling)

| ID | Scenario | Acceptance Criteria |
|----|----------|---------------------|
| R1 | Repeated Soak Burst (400 requests across 4 waves) | 0 failed requests; heap growth < 60 MB; p95 stable across waves |
| R2 | Fault Isolation under Load (invalid SQL + nonexistent table mixed with valid reads) | Valid requests remain 100% successful; errors return structured 4xx JSON |
| R3 | Read-Only Guard Reliability | 100% of INSERT/UPDATE/DELETE attempts on read-only connection rejected |
| R4 | SQLite Integrity Check after Concurrent Writes | `PRAGMA integrity_check` returns `ok` |
| R5 | Automated Report Generation | Outputs machine-readable `psr/reports/latest-psr-report.json` & human-readable `psr/reports/latest-psr-report.md` |
