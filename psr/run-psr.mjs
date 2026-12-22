import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BASE_URL = process.env.PSR_BASE_URL ?? 'http://127.0.0.1:3456';
const REPORT_DIR = path.resolve(process.cwd(), 'psr', 'reports');

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function stats(values) {
  if (values.length === 0) return { min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sum = values.reduce((a, b) => a + b, 0);
  return {
    min: Math.round(Math.min(...values) * 100) / 100,
    avg: Math.round((sum / values.length) * 100) / 100,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    p99: percentile(values, 99),
    max: Math.round(Math.max(...values) * 100) / 100,
  };
}

async function timedFetch(url, init = {}) {
  const start = performance.now();
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    ...init,
  });
  await res.text();
  const elapsed = performance.now() - start;
  return { status: res.status, elapsed, ok: res.ok };
}

async function runPool(total, concurrency, taskFn) {
  const results = [];
  let cursor = 0;
  const started = performance.now();
  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= total) break;
      results.push(await taskFn(idx));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
  const wallMs = performance.now() - started;
  return { results, wallMs };
}

function measureBundleGzipKb() {
  const assetsDir = path.resolve(process.cwd(), 'client', 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) return null;
  let totalGz = 0;
  const files = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
  for (const file of files) {
    const content = fs.readFileSync(path.join(assetsDir, file));
    totalGz += zlib.gzipSync(content).length;
  }
  return Math.round((totalGz / 1024) * 10) / 10;
}

async function main() {
  console.log(`\n🚀 Running PgDeck PSR Suite against ${BASE_URL}\n`);
  const checks = [];
  const record = (id, category, name, actual, threshold, unit, passed, details = {}) => {
    checks.push({ id, category, name, actual, threshold, unit, passed, details });
    const icon = passed ? '✅' : '❌';
    console.log(`${icon} [${id}] ${name}: ${actual} ${unit} (limit: ${threshold} ${unit})`);
  };

  // Discover active profile & connection
  const profRes = await fetch(`${BASE_URL}/api/profiles`);
  const profiles = (await profRes.json()).profiles;
  const profileId = profiles[0].id;
  const connRes = await fetch(`${BASE_URL}/api/connections?profileId=${profileId}`);
  const connId = (await connRes.json()).connections[0].id;

  // Warmup (prime PG pool & autocomplete cache)
  await timedFetch(`${BASE_URL}/api/db/${connId}/autocomplete`);
  await timedFetch(`${BASE_URL}/api/db/${connId}/objects?schema=public`);
  await timedFetch(`${BASE_URL}/api/db/${connId}/table/public/orders/rows`, {
    method: 'POST',
    body: JSON.stringify({ page: 0, pageSize: 25, sorting: [{ id: 'total_amount', desc: true }], filters: [] }),
  });

  // ── PERFORMANCE BENCHMARKS ────────────────────────────────────────────────
  const p1 = await runPool(40, 1, () => timedFetch(`${BASE_URL}/api/health`));
  const p1Stats = stats(p1.results.map((r) => r.elapsed));
  record('P1', 'Performance', 'Health endpoint p95', p1Stats.p95, 25, 'ms', p1Stats.p95 <= 25 && p1.results.every((r) => r.ok), p1Stats);

  const p2 = await runPool(30, 1, () => timedFetch(`${BASE_URL}/api/profiles/${profileId}/state`));
  const p2Stats = stats(p2.results.map((r) => r.elapsed));
  record('P2', 'Performance', 'Profile state hydration p95', p2Stats.p95, 75, 'ms', p2Stats.p95 <= 75 && p2.results.every((r) => r.ok), p2Stats);

  const p3 = await runPool(20, 1, () => timedFetch(`${BASE_URL}/api/db/${connId}/objects?schema=public`));
  const p3Stats = stats(p3.results.map((r) => r.elapsed));
  record('P3', 'Performance', 'Schema objects introspection p95', p3Stats.p95, 150, 'ms', p3Stats.p95 <= 150 && p3.results.every((r) => r.ok), p3Stats);

  const p4 = await runPool(40, 1, () => timedFetch(`${BASE_URL}/api/db/${connId}/autocomplete`));
  const p4Stats = stats(p4.results.map((r) => r.elapsed));
  record('P4', 'Performance', 'Cached autocomplete metadata p95', p4Stats.p95, 40, 'ms', p4Stats.p95 <= 40 && p4.results.every((r) => r.ok), p4Stats);

  const p5 = await runPool(30, 1, () =>
    timedFetch(`${BASE_URL}/api/db/${connId}/table/public/orders/rows`, {
      method: 'POST',
      body: JSON.stringify({
        page: 0,
        pageSize: 25,
        sorting: [{ id: 'total_amount', desc: true }],
        filters: [{ id: 'total_amount', value: '>150' }],
      }),
    }),
  );
  const p5Stats = stats(p5.results.map((r) => r.elapsed));
  record('P5', 'Performance', 'MRT rows (filter+sort+page) p95', p5Stats.p95, 120, 'ms', p5Stats.p95 <= 120 && p5.results.every((r) => r.ok), p5Stats);

  const p6 = await runPool(30, 1, () =>
    timedFetch(`${BASE_URL}/api/db/${connId}/query`, {
      method: 'POST',
      body: JSON.stringify({
        profileId,
        sql: 'SELECT status, COUNT(*)::int AS cnt, SUM(total_amount) AS rev FROM public.orders GROUP BY status ORDER BY rev DESC;',
      }),
    }),
  );
  const p6Stats = stats(p6.results.map((r) => r.elapsed));
  record('P6', 'Performance', 'SQL aggregation + history write p95', p6Stats.p95, 120, 'ms', p6Stats.p95 <= 120 && p6.results.every((r) => r.ok), p6Stats);

  const gzKb = measureBundleGzipKb();
  if (gzKb !== null) {
    record('P7', 'Performance', 'Client JS gzipped bundle', gzKb, 750, 'KB', gzKb <= 750);
  }

  // ── SCALABILITY BENCHMARKS ────────────────────────────────────────────────
  const s1 = await runPool(250, 25, (i) => {
    const mod = i % 5;
    if (mod === 0) return timedFetch(`${BASE_URL}/api/health`);
    if (mod === 1) return timedFetch(`${BASE_URL}/api/profiles/${profileId}/state`);
    if (mod === 2) return timedFetch(`${BASE_URL}/api/db/${connId}/autocomplete`);
    if (mod === 3) {
      return timedFetch(`${BASE_URL}/api/db/${connId}/table/public/orders/rows`, {
        method: 'POST',
        body: JSON.stringify({ page: i % 3, pageSize: 20, sorting: [{ id: 'id', desc: false }], filters: [] }),
      });
    }
    return timedFetch(`${BASE_URL}/api/db/${connId}/query`, {
      method: 'POST',
      body: JSON.stringify({ profileId, sql: 'SELECT id, email FROM public.users LIMIT 10;' }),
    });
  });
  const s1Errors = s1.results.filter((r) => !r.ok).length;
  const s1Rps = Math.round((250 / (s1.wallMs / 1000)) * 10) / 10;
  record('S1', 'Scalability', 'Mixed 25-user load throughput', s1Rps, 250, 'req/s (min)', s1Rps >= 250 && s1Errors === 0, {
    ...stats(s1.results.map((r) => r.elapsed)),
    errors: s1Errors,
    wallMs: Math.round(s1.wallMs),
  });

  const s2 = await runPool(200, 40, (i) =>
    timedFetch(`${BASE_URL}/api/db/${connId}/table/public/products/rows`, {
      method: 'POST',
      body: JSON.stringify({ page: i % 2, pageSize: 10, sorting: [{ id: 'price', desc: i % 2 === 0 }], filters: [] }),
    }),
  );
  const s2Errors = s2.results.filter((r) => !r.ok).length;
  const s2Stats = stats(s2.results.map((r) => r.elapsed));
  record('S2', 'Scalability', '40-client burst grid query p95', s2Stats.p95, 150, 'ms', s2Stats.p95 <= 150 && s2Errors === 0, {
    ...s2Stats,
    errors: s2Errors,
  });

  // Concurrent SQLite WAL writes (preferences + layout updates)
  const s3 = await runPool(100, 20, (i) =>
    timedFetch(`${BASE_URL}/api/profiles/${profileId}/layout`, {
      method: 'PUT',
      body: JSON.stringify({ editorSizePct: 35 + (i % 25) }),
    }),
  );
  const s3Errors = s3.results.filter((r) => !r.ok).length;
  record('S3', 'Scalability', 'Concurrent SQLite WAL writes errors', s3Errors, 0, 'errors', s3Errors === 0, {
    ...stats(s3.results.map((r) => r.elapsed)),
    totalWrites: 100,
  });

  // ── RELIABILITY BENCHMARKS ────────────────────────────────────────────────
  const waveP95 = [];
  let soakErrors = 0;
  for (let w = 0; w < 4; w++) {
    const wave = await runPool(100, 15, (i) =>
      i % 2 === 0
        ? timedFetch(`${BASE_URL}/api/profiles/${profileId}/state`)
        : timedFetch(`${BASE_URL}/api/db/${connId}/query`, {
            method: 'POST',
            body: JSON.stringify({ profileId, sql: 'SELECT COUNT(*)::int AS c FROM public.users;' }),
          }),
    );
    soakErrors += wave.results.filter((r) => !r.ok).length;
    waveP95.push(stats(wave.results.map((r) => r.elapsed)).p95);
  }
  const drift = waveP95[0] > 0 ? Math.round(((waveP95[3] - waveP95[0]) / waveP95[0]) * 100) : 0;
  record('R1', 'Reliability', '400-req soak errors & drift', soakErrors, 0, 'errors', soakErrors === 0 && waveP95[3] <= 120, {
    waveP95,
    latencyDriftPct: drift,
  });

  // Fault isolation: bad SQL + valid queries concurrently
  const r2 = await runPool(40, 10, (i) => {
    if (i % 2 === 0) {
      return timedFetch(`${BASE_URL}/api/db/${connId}/query`, {
        method: 'POST',
        body: JSON.stringify({ profileId, sql: 'SELECT * FROM nonexistent_table_xyz;' }),
      }).then((r) => ({ ...r, expectedBad: true }));
    }
    return timedFetch(`${BASE_URL}/api/db/${connId}/query`, {
      method: 'POST',
      body: JSON.stringify({ profileId, sql: 'SELECT 1 AS alive;' }),
    }).then((r) => ({ ...r, expectedBad: false }));
  });
  const badCorrect = r2.results.filter((r) => r.expectedBad && r.status === 400).length;
  const goodOk = r2.results.filter((r) => !r.expectedBad && r.status === 200).length;
  const r2Passed = badCorrect === 20 && goodOk === 20;
  record('R2', 'Reliability', 'Fault isolation (20 bad / 20 good)', badCorrect + goodOk, 40, 'expected', r2Passed, {
    badReturned400: badCorrect,
    goodReturned200: goodOk,
  });

  // Reset layout cleanly after S3 writes
  await timedFetch(`${BASE_URL}/api/profiles/${profileId}/layout`, {
    method: 'PUT',
    body: JSON.stringify({
      explorerPosition: 'left',
      explorerVisible: true,
      splitDirection: 'vertical',
      editorFirst: true,
      editorSizePct: 44,
    }),
  });

  // Write reports
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const passedCount = checks.filter((c) => c.passed).length;
  const summary = {
    timestamp: new Date().toISOString(),
    baseUrl: BASE_URL,
    totalChecks: checks.length,
    passed: passedCount,
    failed: checks.length - passedCount,
    verdict: passedCount === checks.length ? 'PASS' : 'FAIL',
    checks,
  };

  fs.writeFileSync(path.join(REPORT_DIR, 'latest-psr-report.json'), JSON.stringify(summary, null, 2));

  const md = [
    '# PgDeck PSR Test Report',
    '',
    `- **Timestamp**: ${summary.timestamp}`,
    `- **Target**: ${BASE_URL}`,
    `- **Verdict**: **${summary.verdict}** (${summary.passed}/${summary.totalChecks} checks passed)`,
    '',
    '| ID | Category | Metric | Actual | Limit | Unit | Status |',
    '|----|----------|--------|--------|-------|------|--------|',
    ...checks.map(
      (c) => `| ${c.id} | ${c.category} | ${c.name} | ${c.actual} | ${c.threshold} | ${c.unit} | ${c.passed ? 'PASS' : 'FAIL'} |`,
    ),
    '',
    '## Soak Wave p95 (ms)',
    `Waves: ${waveP95.join(' ms → ')} ms (drift: ${drift}%)`,
    '',
  ].join('\n');

  fs.writeFileSync(path.join(REPORT_DIR, 'latest-psr-report.md'), md);

  console.log(`\n📊 PSR Verdict: ${summary.verdict} (${passedCount}/${checks.length})`);
  console.log(`📝 Reports written to psr/reports/latest-psr-report.{json,md}\n`);

  if (passedCount !== checks.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('PSR runner failed:', err);
  process.exit(1);
});
