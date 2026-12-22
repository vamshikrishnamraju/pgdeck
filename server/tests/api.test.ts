import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';

const PG_URL = process.env.TEST_PG_URL ?? 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo';

describe('PgDeck Fastify API integration (live Postgres 16)', () => {
  let app: FastifyInstance;
  let profileId: string;
  let connectionId: string;
  let readonlyConnId: string;

  beforeAll(async () => {
    app = await createApp({
      dbPath: ':memory:',
      encryptionSecret: 'integration-test-secret-key',
      demoPgUrl: PG_URL,
      serveStatic: false,
    });
    await app.ready();

    const profilesRes = await app.inject({ method: 'GET', url: '/api/profiles' });
    const profiles = profilesRes.json().profiles;
    profileId = profiles[0].id;

    const connsRes = await app.inject({
      method: 'GET',
      url: `/api/connections?profileId=${profileId}`,
    });
    connectionId = connsRes.json().connections[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health returns fast OK status', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', service: 'pgdeck' });
  });

  it('manages user profiles, preferences, layout, and state hydration', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/profiles',
      payload: { name: 'QA Engineer', email: 'qa@pgdeck.dev', avatarColor: '#14b8a6' },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().profile;

    const prefRes = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${created.id}/preferences`,
      payload: { themeId: 'midnight-teal', autoRefreshSeconds: 20, density: 'comfortable' },
    });
    expect(prefRes.statusCode).toBe(200);
    expect(prefRes.json().preferences.autoRefreshSeconds).toBe(20);

    const layoutRes = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${created.id}/layout`,
      payload: { explorerPosition: 'right', splitDirection: 'horizontal', editorSizePct: 55 },
    });
    expect(layoutRes.statusCode).toBe(200);
    expect(layoutRes.json().layout.explorerPosition).toBe('right');

    const stateRes = await app.inject({ method: 'GET', url: `/api/profiles/${created.id}/state` });
    expect(stateRes.statusCode).toBe(200);
    const state = stateRes.json();
    expect(state.preferences.themeId).toBe('midnight-teal');
    expect(state.layout.splitDirection).toBe('horizontal');

    // Clean up test profile
    const delRes = await app.inject({ method: 'DELETE', url: `/api/profiles/${created.id}` });
    expect(delRes.statusCode).toBe(200);
  });

  it('tests valid and invalid PostgreSQL connections', async () => {
    const okRes = await app.inject({
      method: 'POST',
      url: `/api/connections/${connectionId}/test`,
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().ok).toBe(true);
    expect(okRes.json().version).toContain('PostgreSQL');
    expect(typeof okRes.json().latencyMs).toBe('number');

    const badRes = await app.inject({
      method: 'POST',
      url: '/api/connections/test',
      payload: {
        name: 'Broken',
        host: '127.0.0.1',
        port: 1,
        database: 'nope',
        username: 'nope',
        password: 'bad',
        sslMode: 'disable',
        colorTag: '#ef4444',
        environment: 'dev',
        isReadOnly: false,
      },
    });
    expect(badRes.statusCode).toBe(200);
    expect(badRes.json().ok).toBe(false);
    expect(badRes.json().error).toMatch(/ECONNREFUSED|connect/i);
  });

  it('introspects schemas, objects, structure/DDL, and autocomplete metadata', async () => {
    const schemasRes = await app.inject({ method: 'GET', url: `/api/db/${connectionId}/schemas` });
    expect(schemasRes.statusCode).toBe(200);
    const schemaNames = schemasRes.json().schemas.map((s: { name: string }) => s.name);
    expect(schemaNames).toEqual(expect.arrayContaining(['public', 'analytics', 'audit']));

    const objectsRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connectionId}/objects?schema=public`,
    });
    expect(objectsRes.statusCode).toBe(200);
    const objBody = objectsRes.json();
    expect(objBody.tables.some((t: { name: string }) => t.name === 'users')).toBe(true);
    expect(objBody.views.some((v: { name: string }) => v.name === 'v_active_users')).toBe(true);
    expect(objBody.functions.length).toBeGreaterThanOrEqual(2);
    expect(objBody.sequences.length).toBeGreaterThanOrEqual(1);
    expect(objBody.enums.some((e: { name: string }) => e.name === 'order_status')).toBe(true);

    const analyticsRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connectionId}/objects?schema=analytics`,
    });
    expect(analyticsRes.json().materializedViews.some((m: { name: string }) => m.name === 'mv_daily_revenue')).toBe(
      true,
    );

    const structRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connectionId}/table/public/users/structure`,
    });
    expect(structRes.statusCode).toBe(200);
    const struct = structRes.json();
    expect(struct.primaryKeys).toEqual(['id']);
    expect(struct.foreignKeys.length).toBeGreaterThanOrEqual(1);
    expect(struct.indexes.length).toBeGreaterThanOrEqual(2);
    expect(struct.ddl).toContain('CREATE TABLE "public"."users"');

    const acRes = await app.inject({ method: 'GET', url: `/api/db/${connectionId}/autocomplete` });
    expect(acRes.statusCode).toBe(200);
    const ac = acRes.json();
    expect(ac.schemas).toEqual(expect.arrayContaining(['public', 'analytics', 'audit']));
    expect(ac.relations.some((r: { schema: string; name: string }) => r.schema === 'public' && r.name === 'users')).toBe(
      true,
    );
    expect(ac.functions.length).toBeGreaterThanOrEqual(1);
  });

  it('paginates, sorts, filters, inserts, updates, and deletes rows safely', async () => {
    // Query with sorting & pagination
    const listRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connectionId}/table/public/products/rows`,
      payload: {
        page: 0,
        pageSize: 5,
        sorting: [{ id: 'price', desc: true }],
        filters: [{ id: 'price', value: '>100' }],
      },
    });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json();
    expect(list.rows.length).toBe(5);
    expect(Number(list.rows[0].price)).toBeGreaterThanOrEqual(Number(list.rows[1].price));
    expect(list.primaryKeys).toEqual(['id']);
    expect(list.totalCount).toBeGreaterThan(5);

    // INSERT
    const uniqueSku = `TDD-${Date.now()}`;
    const insertRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connectionId}/table/public/products/row`,
      payload: {
        data: {
          sku: uniqueSku,
          name: 'TDD Test Product',
          category: 'Security',
          price: 199.99,
          stock_qty: 12,
          is_published: true,
          specs: { tier: 'tdd' },
        },
      },
    });
    expect(insertRes.statusCode).toBe(201);
    const inserted = insertRes.json().row;
    expect(inserted.sku).toBe(uniqueSku);

    // UPDATE
    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/db/${connectionId}/table/public/products/row`,
      payload: {
        primaryKey: { id: inserted.id },
        changes: { name: 'TDD Updated Product', price: 249.5 },
      },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().row.name).toBe('TDD Updated Product');
    expect(Number(updateRes.json().row.price)).toBeCloseTo(249.5, 2);

    // DELETE
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/db/${connectionId}/table/public/products/rows`,
      payload: {
        primaryKeys: [{ id: inserted.id }],
      },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().deletedCount).toBe(1);
  });

  it('executes SQL queries, logs history, runs EXPLAIN ANALYZE, and enforces read-only connections', async () => {
    const queryRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connectionId}/query`,
      payload: {
        profileId,
        sql: "SELECT id, name, plan FROM public.organizations ORDER BY mrr_cents DESC LIMIT 3;",
      },
    });
    expect(queryRes.statusCode).toBe(200);
    const qBody = queryRes.json();
    expect(qBody.results[0].rows).toHaveLength(3);
    expect(qBody.results[0].columns.map((c: { name: string }) => c.name)).toEqual(['id', 'name', 'plan']);

    // History logged
    const histRes = await app.inject({
      method: 'GET',
      url: `/api/history?profileId=${profileId}&limit=10`,
    });
    expect(histRes.json().history.length).toBeGreaterThanOrEqual(1);

    // EXPLAIN ANALYZE
    const explainRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connectionId}/explain`,
      payload: {
        sql: 'SELECT * FROM public.orders WHERE status = \'delivered\'',
        analyze: true,
      },
    });
    expect(explainRes.statusCode).toBe(200);
    const exPlan = explainRes.json().plan;
    expect(exPlan.Plan['Node Type']).toBe('Seq Scan');
    expect(exPlan.Plan['Relation Name']).toBe('orders');
    expect(typeof exPlan['Execution Time']).toBe('number');
    expect(exPlan['Execution Time']).toBeGreaterThanOrEqual(0);

    // Create a read-only connection and confirm mutations are blocked
    const roRes = await app.inject({
      method: 'POST',
      url: `/api/connections?profileId=${profileId}`,
      payload: {
        profileId,
        name: 'ReadOnly Demo',
        host: '127.0.0.1',
        port: 5432,
        database: 'pgdeck_demo',
        username: 'pgdeck',
        password: 'pgdeck_dev_password',
        sslMode: 'disable',
        colorTag: '#f59e0b',
        environment: 'staging',
        isReadOnly: true,
      },
    });
    readonlyConnId = roRes.json().connection.id;

    const blockedInsert = await app.inject({
      method: 'POST',
      url: `/api/db/${readonlyConnId}/table/public/products/row`,
      payload: { data: { sku: 'RO-BLOCK', name: 'No', category: 'No', price: 1 } },
    });
    expect(blockedInsert.statusCode).toBe(403);

    const blockedSql = await app.inject({
      method: 'POST',
      url: `/api/db/${readonlyConnId}/query`,
      payload: { profileId, sql: "INSERT INTO public.products (sku, name, category, price) VALUES ('X','X','X',1)" },
    });
    expect(blockedSql.statusCode).toBe(400);
    expect(blockedSql.json().error.toLowerCase()).toContain('read-only');

    await app.inject({ method: 'DELETE', url: `/api/connections/${readonlyConnId}` });
  });

  it('returns live server stats and exports CSV/JSON', async () => {
    const statsRes = await app.inject({ method: 'GET', url: `/api/db/${connectionId}/server-stats` });
    expect(statsRes.statusCode).toBe(200);
    expect(statsRes.json().version).toContain('PostgreSQL');
    expect(Array.isArray(statsRes.json().activeQueries)).toBe(true);

    const csvRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connectionId}/table/public/organizations/export?format=csv`,
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(csvRes.body).toContain('Northstar Systems');

    const jsonRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connectionId}/table/public/organizations/export?format=json`,
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.json()).toHaveLength(8);
  });
});
