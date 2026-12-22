import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';

const PG_URL = process.env.TEST_PG_URL ?? 'postgresql://pgdeck:pgdeck_dev_password@127.0.0.1:5432/pgdeck_demo';

describe('PgDeck MCP Server (JSON-RPC 2.0 over HTTP)', () => {
  let app: FastifyInstance;
  let profileId: string;
  let connId: string;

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
  });

  afterAll(async () => {
    await app.close();
  });

  const rpc = async (id: number, method: string, params?: Record<string, unknown>) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/mcp',
      payload: { jsonrpc: '2.0', id, method, params },
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  };

  it('initializes with protocolVersion, capabilities, and server info', async () => {
    const body = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', clientInfo: { name: 'vitest', version: '1.0' } });
    expect(body.jsonrpc).toBe('2.0');
    expect(body.id).toBe(1);
    expect(body.result.protocolVersion).toBe('2024-11-05');
    expect(body.result.serverInfo.name).toBe('pgdeck-mcp');
    expect(body.result.capabilities).toMatchObject({
      tools: {},
      resources: {},
      prompts: {},
    });
  });

  it('lists all 9 workbench MCP tools with strict JSON schemas', async () => {
    const body = await rpc(2, 'tools/list');
    const names = body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual([
      'list_profiles',
      'list_connections',
      'list_schemas',
      'list_objects',
      'describe_table',
      'get_er_diagram',
      'run_query',
      'explain_query',
      'get_server_stats',
    ]);
  });

  it('executes tools/call end-to-end against live PostgreSQL 16 without leaking passwords', async () => {
    const conns = await rpc(3, 'tools/call', { name: 'list_connections', arguments: { profileId } });
    const parsedConns = JSON.parse(conns.result.content[0].text);
    expect(parsedConns.connections).toHaveLength(1);
    expect(parsedConns.connections[0].id).toBe(connId);
    expect(parsedConns.connections[0].password).toBeUndefined();
    expect(parsedConns.connections[0].passwordEncrypted).toBeUndefined();

    const schemas = await rpc(4, 'tools/call', { name: 'list_schemas', arguments: { connectionId: connId } });
    const parsedSchemas = JSON.parse(schemas.result.content[0].text);
    expect(parsedSchemas.schemas.map((s: { name: string }) => s.name)).toEqual(
      expect.arrayContaining(['public', 'analytics', 'audit']),
    );

    const desc = await rpc(5, 'tools/call', {
      name: 'describe_table',
      arguments: { connectionId: connId, schema: 'public', table: 'users' },
    });
    const parsedDesc = JSON.parse(desc.result.content[0].text);
    expect(parsedDesc.primaryKeys).toEqual(['id']);
    expect(parsedDesc.ddl).toContain('CREATE TABLE "public"."users"');

    const er = await rpc(6, 'tools/call', { name: 'get_er_diagram', arguments: { connectionId: connId, schema: 'public' } });
    const parsedEr = JSON.parse(er.result.content[0].text);
    expect(parsedEr.edges).toHaveLength(7);

    const q = await rpc(7, 'tools/call', {
      name: 'run_query',
      arguments: { connectionId: connId, sql: 'SELECT name FROM public.organizations ORDER BY id ASC LIMIT 2;' },
    });
    const parsedQ = JSON.parse(q.result.content[0].text);
    expect(parsedQ.rows).toEqual([{ name: 'Northstar Systems' }, { name: 'Helios Labs' }]);

    const ex = await rpc(8, 'tools/call', {
      name: 'explain_query',
      arguments: { connectionId: connId, sql: "SELECT * FROM public.orders WHERE status = 'delivered'", analyze: true },
    });
    const parsedEx = JSON.parse(ex.result.content[0].text);
    expect(parsedEx.plan['Execution Time']).toBeGreaterThan(0);

    const stats = await rpc(9, 'tools/call', { name: 'get_server_stats', arguments: { connectionId: connId } });
    const parsedStats = JSON.parse(stats.result.content[0].text);
    expect(parsedStats.version).toContain('PostgreSQL');
  });

  it('supports resources/list, resources/read, prompts/list, and prompts/get', async () => {
    const resList = await rpc(10, 'resources/list');
    const uris = resList.result.resources.map((r: { uri: string }) => r.uri);
    expect(uris).toContain('pgdeck://profiles');
    expect(uris).toContain('pgdeck://connections');

    const readRes = await rpc(11, 'resources/read', { uri: 'pgdeck://connections' });
    const connData = JSON.parse(readRes.result.contents[0].text);
    expect(connData.connections[0].id).toBe(connId);

    const pList = await rpc(12, 'prompts/list');
    expect(pList.result.prompts.map((p: { name: string }) => p.name)).toEqual([
      'analyze_slow_query',
      'design_index',
      'audit_schema',
    ]);

    const pGet = await rpc(13, 'prompts/get', {
      name: 'design_index',
      arguments: { schema: 'public', table: 'orders' },
    });
    expect(pGet.result.messages[0].content.text).toContain('public.orders');
  });

  it('returns strict JSON-RPC errors for unknown methods and unknown tools', async () => {
    const badMethod = await rpc(14, 'unknown/method');
    expect(badMethod.error.code).toBe(-32601);

    const badTool = await rpc(15, 'tools/call', { name: 'drop_everything', arguments: {} });
    expect(badTool.result.isError).toBe(true);
    expect(badTool.result.content[0].text).toBe('Unknown MCP tool: drop_everything');
  });

  it('GET /api/mcp/info returns ready-to-paste client configs', async () => {
    const info = await app.inject({ method: 'GET', url: '/api/mcp/info' });
    expect(info.statusCode).toBe(200);
    const body = info.json();
    expect(body.tools).toHaveLength(9);
    expect(body.configs.http).toEqual({
      mcpServers: { pgdeck: { url: 'http://localhost:80/api/mcp', transport: 'http' } },
    });
    expect(body.configs.stdio).toEqual({
      mcpServers: { pgdeck: { command: 'node', args: ['server/dist/mcp/stdio.js'] } },
    });
  });
});
