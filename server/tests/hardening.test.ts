import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { MCP_SERVER_INFO } from '../src/mcp/mcpServer.js';

const DEMO_PG_URL =
  process.env.PGDECK_DEMO_PG_URL ?? 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo';

describe('Sprint 1 hardening & correctness fixes', () => {
  let tmpDir: string;
  let app: FastifyInstance;
  let connId: string;
  let prodConnId: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pgdeck-hardening-'));
    app = await createApp({
      dbPath: path.join(tmpDir, 'hardening.db'),
      demoPgUrl: DEMO_PG_URL,
      mcpToken: 'super-secret-mcp-token-123',
      mcpReadOnly: false,
      mcpAllowProdDestructive: false,
      serveStatic: false,
    });
    await app.ready();

    const connsRes = await app.inject({ method: 'GET', url: '/api/connections' });
    expect(connsRes.statusCode).toBe(200);
    connId = connsRes.json().connections[0].id;

    const prodRes = await app.inject({
      method: 'POST',
      url: '/api/connections',
      payload: {
        name: 'Simulated Prod',
        host: '127.0.0.1',
        port: 5432,
        database: 'pgdeck_demo',
        username: 'pgdeck',
        password: 'pgdeck_dev_password',
        sslMode: 'disable',
        environment: 'prod',
        isReadOnly: false,
      },
    });
    expect(prodRes.statusCode).toBe(201);
    prodConnId = prodRes.json().connection.id;
  });

  afterAll(async () => {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('syncs MCP server version with root package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '..', 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(MCP_SERVER_INFO.version).toBe(pkg.version);
  });

  it('allows localhost CORS origins and blocks external origins', async () => {
    const localRes = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://localhost:5173' },
    });
    expect(localRes.statusCode).toBe(200);
    expect(localRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');

    const evilRes = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(evilRes.statusCode).toBe(200);
    expect(evilRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('requires valid Bearer token on POST /api/mcp when mcpToken is set and exposes authRequired in info', async () => {
    const infoRes = await app.inject({ method: 'GET', url: '/api/mcp/info' });
    expect(infoRes.statusCode).toBe(200);
    expect(infoRes.json().security).toEqual({
      readOnly: false,
      allowProdDestructive: false,
      authRequired: true,
    });
    expect(infoRes.json().configs.http.mcpServers.pgdeck.headers).toEqual({
      Authorization: 'Bearer <PGDECK_MCP_TOKEN>',
    });

    const unauthRes = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(unauthRes.statusCode).toBe(401);
    expect(unauthRes.json().error.code).toBe(-32001);

    const badTokenRes = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { authorization: 'Bearer wrong-token' },
      payload: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    expect(badTokenRes.statusCode).toBe(401);

    const okRes = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { authorization: 'Bearer super-secret-mcp-token-123' },
      payload: { jsonrpc: '2.0', id: 3, method: 'initialize' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().result.serverInfo.version).toBe(MCP_SERVER_INFO.version);
  });

  it('blocks destructive MCP SQL on prod connections even with allowDestructive: true', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: { authorization: 'Bearer super-secret-mcp-token-123' },
      payload: {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'run_query',
          arguments: {
            connectionId: prodConnId,
            sql: 'DROP TABLE public.does_not_exist;',
            allowDestructive: true,
          },
        },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().result.isError).toBe(true);
    expect(res.json().result.content[0].text).toBe(
      'Blocked destructive SQL on production connection "Simulated Prod". Set PGDECK_MCP_ALLOW_PROD_DESTRUCTIVE=1 to override.',
    );
  });

  it('enforces MCP readOnly mode via PostgreSQL read-only transaction', async () => {
    const roDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pgdeck-mcp-ro-'));
    const roApp = await createApp({
      dbPath: path.join(roDir, 'ro.db'),
      demoPgUrl: DEMO_PG_URL,
      mcpReadOnly: true,
      serveStatic: false,
    });
    try {
      const roConnId = (await roApp.inject({ method: 'GET', url: '/api/connections' })).json().connections[0].id;
      const blockedDrop = await roApp.inject({
        method: 'POST',
        url: '/api/mcp',
        payload: {
          jsonrpc: '2.0',
          id: 21,
          method: 'tools/call',
          params: {
            name: 'run_query',
            arguments: { connectionId: roConnId, sql: 'DROP TABLE public.orders;', allowDestructive: true },
          },
        },
      });
      expect(blockedDrop.json().result.isError).toBe(true);
      expect(blockedDrop.json().result.content[0].text).toBe('Blocked by MCP read-only mode (Contains DROP statement).');

      const blockedInsert = await roApp.inject({
        method: 'POST',
        url: '/api/mcp',
        payload: {
          jsonrpc: '2.0',
          id: 22,
          method: 'tools/call',
          params: {
            name: 'run_query',
            arguments: {
              connectionId: roConnId,
              sql: "INSERT INTO public.organizations (name, slug, plan) VALUES ('RO Fail', 'ro-fail', 'starter');",
            },
          },
        },
      });
      expect(blockedInsert.json().result.isError).toBe(true);
      expect(blockedInsert.json().result.content[0].text).toMatch(/read-only transaction/i);
    } finally {
      await roApp.close();
      fs.rmSync(roDir, { recursive: true, force: true });
    }
  });

  it('enforces server-side PIN lock session tokens on locked profile endpoints', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/profiles',
      payload: { name: 'Locked Vault', pin: '4321' },
    });
    expect(createRes.statusCode).toBe(201);
    const lockedId = createRes.json().profile.id as string;
    expect(createRes.json().profile.hasPin).toBe(true);
    expect(typeof createRes.json().pinSessionToken).toBe('string');

    // Without token/cookie -> 401
    const unauthState = await app.inject({ method: 'GET', url: `/api/profiles/${lockedId}/state` });
    expect(unauthState.statusCode).toBe(401);
    const unauthPrefs = await app.inject({
      method: 'PUT',
      url: `/api/profiles/${lockedId}/preferences`,
      payload: { themeId: 'nord-frost' },
    });
    expect(unauthPrefs.statusCode).toBe(401);
    const unauthConns = await app.inject({ method: 'GET', url: `/api/connections?profileId=${lockedId}` });
    expect(unauthConns.statusCode).toBe(401);

    // Wrong PIN -> 401
    const wrongPin = await app.inject({
      method: 'POST',
      url: `/api/profiles/${lockedId}/activate`,
      payload: { pin: '0000' },
    });
    expect(wrongPin.statusCode).toBe(401);

    // Correct PIN -> 200 + Set-Cookie + pinSessionToken
    const unlockRes = await app.inject({
      method: 'POST',
      url: `/api/profiles/${lockedId}/activate`,
      payload: { pin: '4321' },
    });
    expect(unlockRes.statusCode).toBe(200);
    const token = unlockRes.json().pinSessionToken as string;
    expect(String(unlockRes.headers['set-cookie'])).toContain('HttpOnly');
    expect(String(unlockRes.headers['set-cookie'])).toContain('SameSite=Strict');

    // With header token -> 200
    const okState = await app.inject({
      method: 'GET',
      url: `/api/profiles/${lockedId}/state`,
      headers: { 'x-pgdeck-pin-token': token },
    });
    expect(okState.statusCode).toBe(200);
    expect(okState.json().profile.id).toBe(lockedId);
  });

  it('preserves bare PostgreSQL DATE and TIMESTAMP literals without timezone shifting', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/query`,
      payload: {
        sql: "SELECT DATE '2026-12-23' AS d, TIMESTAMP '2026-12-23 00:00:00' AS ts;",
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results[0].rows).toEqual([
      { d: '2026-12-23', ts: '2026-12-23 00:00:00' },
    ]);
  });

  it('streams full-table CSV and JSON exports via PostgreSQL cursor', async () => {
    const countRes = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/orders/rows`,
      payload: { page: 0, pageSize: 1, sorting: [], filters: [], exactCount: true },
    });
    const exactOrders = countRes.json().totalCount as number;

    const csvRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connId}/table/public/orders/export?format=csv`,
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(csvRes.headers['x-pgdeck-export-mode']).toBe('cursor-stream');
    const lines = csvRes.body.trim().split('\n');
    expect(lines[0]).toContain('invoice_no');
    expect(lines).toHaveLength(exactOrders + 1);

    const jsonRes = await app.inject({
      method: 'GET',
      url: `/api/db/${connId}/table/public/orders/export?format=json`,
    });
    expect(jsonRes.statusCode).toBe(200);
    expect(jsonRes.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(jsonRes.headers['x-pgdeck-export-mode']).toBe('cursor-stream');
    const parsed = JSON.parse(jsonRes.body) as Array<Record<string, unknown>>;
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(exactOrders);
  });

  it('returns isEstimatedCount: false for small tables and supports exactCount', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/db/${connId}/table/public/orders/rows`,
      payload: { page: 0, pageSize: 5, sorting: [], filters: [] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().isEstimatedCount).toBe(false);
    expect(res.json().rows).toHaveLength(5);
  });
});
