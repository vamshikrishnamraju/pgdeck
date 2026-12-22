import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { resolveEncryptionSecret } from '../src/utils/keyfile.js';
import { buildSelectRowsQuery } from '../src/pg/sqlBuilder.js';

const PG_URL = process.env.TEST_PG_URL ?? 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo';

describe('keyfile auto-generation', () => {
  it('generates a random 32-byte keyfile with 0600 perms and reuses it across calls', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pgdeck-keytest-'));
    try {
      const dbPath = path.join(tmpDir, 'pgdeck.db');
      const k1 = resolveEncryptionSecret(undefined, dbPath);
      const k2 = resolveEncryptionSecret(undefined, dbPath);
      expect(k1).toBe(k2);
      expect(k1).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(k1).not.toContain('change-in-prod');

      const mode = fs.statSync(path.join(tmpDir, '.pgdeck.key')).mode & 0o777;
      expect(mode).toBe(0o600);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prefers explicit env secret over keyfile', () => {
    expect(resolveEncryptionSecret('my-explicit-secret', ':memory:')).toBe('my-explicit-secret');
  });
});

describe('single-query window count SQL builder', () => {
  it('emits COUNT(*) OVER() AS __pgdeck_total_count inside dataSql for single-roundtrip pagination', () => {
    const allowed = new Map([
      ['id', 'integer'],
      ['name', 'text'],
    ]);
    const built = buildSelectRowsQuery({
      schema: 'public',
      table: 'organizations',
      allowedColumns: allowed,
      page: 0,
      pageSize: 10,
      sorting: [{ id: 'id', desc: false }],
      filters: [],
    });
    expect(built.dataSql).toContain('COUNT(*) OVER()::bigint AS "__pgdeck_total_count"');
  });
});

describe('rubber-duck enhancement APIs (live Postgres 16)', () => {
  let app: FastifyInstance;
  let profileId: string;
  let connId: string;
  let secondConnId: string;

  beforeAll(async () => {
    app = await createApp({
      dbPath: ':memory:',
      demoPgUrl: PG_URL,
      serveStatic: false,
    });
    await app.ready();

    const pRes = await app.inject({ method: 'GET', url: '/api/profiles' });
    profileId = pRes.json().profiles[0].id;

    const cRes = await app.inject({ method: 'GET', url: `/api/connections?profileId=${profileId}` });
    connId = cRes.json().connections[0].id;

    const c2Res = await app.inject({
      method: 'POST',
      url: `/api/connections?profileId=${profileId}`,
      payload: {
        name: 'Replica PG',
        host: '127.0.0.1',
        port: 5432,
        database: 'pgdeck_demo',
        username: 'pgdeck',
        password: 'pgdeck_dev_password',
        sslMode: 'disable',
        colorTag: '#14b8a6',
        environment: 'staging',
        isReadOnly: true,
        poolSize: 16,
      },
    });
    secondConnId = c2Res.json().connection.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('POST /api/db/:connId/preflight detects destructive SQL accurately', async () => {
    const res1 = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/preflight`,
      payload: { sql: 'DELETE FROM public.orders;' },
    });
    expect(res1.statusCode).toBe(200);
    expect(res1.json().destructive).toBe(true);
    expect(res1.json().reasons[0]).toContain('DELETE without WHERE');

    const res2 = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/preflight`,
      payload: { sql: 'SELECT * FROM public.orders WHERE id = 1;' },
    });
    expect(res2.json().destructive).toBe(false);
  });

  it('GET /api/db/:connId/er-diagram returns tables, columns, PKs, FKs, and relationship edges', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/db/${connId}/er-diagram?schema=public`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.tables.some((t: { name: string }) => t.name === 'users')).toBe(true);
    expect(body.tables.some((t: { name: string }) => t.name === 'orders')).toBe(true);
    expect(
      body.edges.some(
        (e: { sourceTable: string; sourceColumn: string; targetTable: string }) =>
          e.sourceTable === 'orders' && e.sourceColumn === 'org_id' && e.targetTable === 'organizations',
      ),
    ).toBe(true);
  });

  it('POST /api/db/:connId/table/:schema/:name/fk-lookup fetches referenced row', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/orders/fk-lookup`,
      payload: { column: 'org_id', value: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.targetSchema).toBe('public');
    expect(body.targetTable).toBe('organizations');
    expect(body.row.name).toBe('Northstar Systems');
  });

  it('POST /api/db/:connId/table/:schema/:name/import bulk-inserts inside a transaction and cleans up', async () => {
    const stamp = Date.now();
    const importRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/products/import`,
      payload: {
        rows: [
          { sku: `IMP-A-${stamp}`, name: 'Imported A', category: 'Storage', price: 42.5, stock_qty: 10 },
          { sku: `IMP-B-${stamp}`, name: 'Imported B', category: 'Storage', price: 99.0, stock_qty: 5 },
        ],
      },
    });
    expect(importRes.statusCode).toBe(201);
    expect(importRes.json().insertedCount).toBe(2);

    // Clean up inserted rows
    await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/query`,
      payload: { profileId, sql: `DELETE FROM public.products WHERE sku IN ('IMP-A-${stamp}', 'IMP-B-${stamp}');` },
    });

    // Verify rollback on bad batch (duplicate SKU / invalid constraint)
    const badImport = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/products/import`,
      payload: {
        rows: [
          { sku: `IMP-RB-${stamp}`, name: 'Should Rollback', category: 'Storage', price: 10, stock_qty: 1 },
          { sku: `IMP-RB-${stamp}`, name: 'Duplicate SKU', category: 'Storage', price: 10, stock_qty: 1 },
        ],
      },
    });
    expect(badImport.statusCode).toBe(400);

    const checkRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/query`,
      payload: { profileId, sql: `SELECT COUNT(*)::int AS cnt FROM public.products WHERE sku = 'IMP-RB-${stamp}';` },
    });
    expect(checkRes.json().results[0].rows[0].cnt).toBe(0);
  });

  it('POST /api/db/broadcast-query runs SQL across multiple connections and detects drift', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/db/broadcast-query',
      payload: {
        connectionIds: [connId, secondConnId],
        sql: 'SELECT id, name, plan FROM public.organizations ORDER BY id ASC LIMIT 5;',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.results).toHaveLength(2);
    expect(body.results[0].ok).toBe(true);
    expect(body.results[1].ok).toBe(true);
    expect(body.drift.schemaMismatch).toBe(false);
    expect(body.drift.rowCountMismatch).toBe(false);
  });

  it('persists parameterized query values per user profile', async () => {
    const saveRes = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${profileId}/query-params`,
      payload: { params: { org_id: '4', min_amount: '500' } },
    });
    expect(saveRes.statusCode).toBe(200);

    const stateRes = await app.inject({ method: 'GET', url: `/api/profiles/${profileId}/state` });
    expect(stateRes.json().savedQueryParams).toMatchObject({ org_id: '4', min_amount: '500' });
  });
});
