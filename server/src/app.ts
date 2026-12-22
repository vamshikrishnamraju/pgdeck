import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { MetadataStore } from './db/store.js';
import { PgManager } from './pg/manager.js';
import { detectDestructiveSql } from './pg/sqlBuilder.js';
import { resolveEncryptionSecret } from './utils/keyfile.js';
import { PgDeckMcpServer, type JsonRpcRequest } from './mcp/mcpServer.js';
import type { AutoRefreshInterval, ConnectionInput, OpenTabRecord } from './types.js';

export interface AppOptions {
  dbPath?: string;
  encryptionSecret?: string;
  demoPgUrl?: string;
  serveStatic?: boolean;
  staticDir?: string;
  logger?: boolean;
}

const themeEnum = z.enum([
  'slate-dark',
  'midnight-teal',
  'obsidian-amber',
  'crisp-light',
  'nord-frost',
  'warm-paper',
]);
const refreshEnum = z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(20), z.literal(25)]);
const densityEnum = z.enum(['compact', 'comfortable', 'spacious']);
const envEnum = z.enum(['local', 'dev', 'staging', 'prod']);
const sslEnum = z.enum(['disable', 'prefer', 'require']);

const connectionSchema = z.object({
  name: z.string().min(1).max(120),
  host: z.string().min(1).max(255),
  port: z.coerce.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1).max(128),
  username: z.string().min(1).max(128),
  password: z.string().optional().default(''),
  sslMode: sslEnum.default('disable'),
  colorTag: z.string().default('#38bdf8'),
  environment: envEnum.default('local'),
  isReadOnly: z.boolean().default(false),
  poolSize: z.coerce.number().int().min(4).max(50).optional().default(20),
});

const layoutSchema = z.object({
  explorerPosition: z.enum(['left', 'right']).optional(),
  explorerVisible: z.boolean().optional(),
  explorerWidth: z.number().min(180).max(520).optional(),
  splitDirection: z.enum(['vertical', 'horizontal']).optional(),
  editorFirst: z.boolean().optional(),
  editorSizePct: z.number().min(15).max(85).optional(),
  activePanel: z.enum(['explorer', 'connections', 'queries', 'history', 'monitor']).optional(),
});

const tabSchema = z.object({
  id: z.string().min(1),
  connectionId: z.string().nullable().default(null),
  tabType: z.enum(['query', 'table', 'view', 'structure', 'explain', 'monitor', 'er', 'broadcast', 'mcp']),
  title: z.string().min(1).max(120),
  content: z.string().default(''),
  schemaName: z.string().optional(),
  objectName: z.string().optional(),
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(false),
  autoRefreshSeconds: refreshEnum.default(0),
});

export async function createApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const dbPath = options.dbPath ?? process.env.PGDECK_DB_PATH ?? path.resolve(process.cwd(), 'data', 'pgdeck.db');
  const encryptionSecret = resolveEncryptionSecret(options.encryptionSecret, dbPath);
  const demoPgUrl = options.demoPgUrl ?? process.env.PGDECK_DEMO_PG_URL;

  const store = new MetadataStore(dbPath, encryptionSecret);
  store.seedDemoConnectionIfEmpty(demoPgUrl);
  const pgManager = new PgManager();
  const mcpServer = new PgDeckMcpServer(store, pgManager);

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 10 * 1024 * 1024,
  });

  await app.register(cors, { origin: true });

  app.setErrorHandler((err, _req, reply) => {
    const anyErr = err as { statusCode?: number; message?: string; issues?: unknown };
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: 'Validation failed', details: err.issues });
    }
    const status = anyErr.statusCode && anyErr.statusCode >= 400 ? anyErr.statusCode : 500;
    return reply.status(status).send({ error: anyErr.message ?? 'Internal server error' });
  });

  app.addHook('onClose', async () => {
    await pgManager.closeAll();
    store.close();
  });

  const requireConn = (connId: string) => {
    const conn = store.getConnectionWithSecret(connId);
    if (!conn) {
      throw Object.assign(new Error(`Connection not found: ${connId}`), { statusCode: 404 });
    }
    return conn;
  };

  // Health probe
  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'pgdeck',
    uptimeSec: Math.round(process.uptime()),
  }));

  // ── MCP Server (JSON-RPC 2.0 HTTP transport) ─────────────────────────────
  app.get('/api/mcp/info', async (req) => {
    const host = req.headers.host ?? '127.0.0.1:3456';
    return mcpServer.getInfo(`http://${host}`);
  });

  app.post('/api/mcp', async (req) => {
    const body = req.body as JsonRpcRequest;
    return mcpServer.handleRequest(body);
  });

  // ── User Profiles ────────────────────────────────────────────────────────
  app.get('/api/profiles', async () => ({ profiles: store.listProfiles() }));

  app.post('/api/profiles', async (req, reply) => {
    const body = z
      .object({
        name: z.string().min(1).max(80),
        email: z.string().max(160).optional().default(''),
        avatarColor: z.string().max(24).optional().default('#38bdf8'),
        role: z.string().max(40).optional().default('architect'),
        pin: z.string().max(32).optional(),
      })
      .parse(req.body);
    const profile = store.createProfile(body);
    return reply.status(201).send({ profile });
  });

  app.patch('/api/profiles/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z
      .object({
        name: z.string().min(1).max(80).optional(),
        email: z.string().max(160).optional(),
        avatarColor: z.string().max(24).optional(),
        role: z.string().max(40).optional(),
        pin: z.string().max(32).nullable().optional(),
      })
      .parse(req.body);
    const updated = store.updateProfile(id, body);
    if (!updated) return reply.status(404).send({ error: 'Profile not found' });
    return { profile: updated };
  });

  app.delete('/api/profiles/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      const deleted = store.deleteProfile(id);
      if (!deleted) return reply.status(404).send({ error: 'Profile not found' });
      return { ok: true };
    } catch (err) {
      return reply.status(400).send({ error: err instanceof Error ? err.message : 'Cannot delete profile' });
    }
  });

  app.post('/api/profiles/:id/activate', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z.object({ pin: z.string().optional() }).parse(req.body ?? {});
    try {
      const profile = store.verifyAndActivateProfile(id, body.pin);
      if (!profile) return reply.status(404).send({ error: 'Profile not found' });
      return store.getProfileState(profile.id);
    } catch (err) {
      return reply.status(401).send({ error: err instanceof Error ? err.message : 'Unauthorized' });
    }
  });

  app.get('/api/profiles/:id/state', async (req, reply) => {
    const { id } = req.params as { id: string };
    const profile = store.getProfile(id);
    if (!profile) return reply.status(404).send({ error: 'Profile not found' });
    return store.getProfileState(id);
  });

  app.put('/api/profiles/:id/preferences', async (req) => {
    const { id } = req.params as { id: string };
    const body = z
      .object({
        themeId: themeEnum.optional(),
        fontSize: z.number().int().min(10).max(22).optional(),
        editorTabSize: z.number().int().min(2).max(8).optional(),
        autoRefreshSeconds: refreshEnum.optional(),
        defaultRowLimit: z.number().int().min(10).max(500).optional(),
        density: densityEnum.optional(),
        sidebarCollapsed: z.boolean().optional(),
        confirmDestructiveSql: z.boolean().optional(),
      })
      .parse(req.body);
    return { preferences: store.updatePreferences(id, body) };
  });

  app.put('/api/profiles/:id/layout', async (req) => {
    const { id } = req.params as { id: string };
    const body = layoutSchema.parse(req.body);
    return { layout: store.updateLayout(id, body) };
  });

  app.put('/api/profiles/:id/tabs', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ tabs: z.array(tabSchema).max(40) }).parse(req.body);
    return { tabs: store.replaceTabs(id, body.tabs as OpenTabRecord[]) };
  });

  app.put('/api/profiles/:id/table-state', async (req) => {
    const { id } = req.params as { id: string };
    const body = z
      .object({
        connectionId: z.string().min(1),
        schemaName: z.string().min(1),
        objectName: z.string().min(1),
        state: z.record(z.unknown()),
      })
      .parse(req.body);
    store.saveTableUiState(id, body.connectionId, body.schemaName, body.objectName, body.state);
    return { ok: true };
  });

  app.put('/api/profiles/:id/query-params', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ params: z.record(z.string()) }).parse(req.body);
    return { savedQueryParams: store.saveQueryParams(id, body.params) };
  });

  // ── Connections ──────────────────────────────────────────────────────────
  app.get('/api/connections', async (req) => {
    const { profileId } = req.query as { profileId?: string };
    return { connections: store.listConnections(profileId) };
  });

  app.post('/api/connections', async (req, reply) => {
    const query = req.query as { profileId?: string };
    const bodyObj = req.body as Record<string, unknown>;
    const profileId = String(query.profileId ?? bodyObj.profileId ?? store.listProfiles()[0]?.id);
    const parsed = connectionSchema.parse(req.body);
    const connection = store.createConnection(profileId, parsed as ConnectionInput);
    return reply.status(201).send({ connection });
  });

  app.put('/api/connections/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const parsed = connectionSchema.partial().parse(req.body);
    // Keep existing password if blank string is omitted or explicitly sent only when changing
    const updated = store.updateConnection(id, parsed);
    if (!updated) return reply.status(404).send({ error: 'Connection not found' });
    await pgManager.dropPool(id);
    return { connection: updated };
  });

  app.delete('/api/connections/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    await pgManager.dropPool(id);
    const deleted = store.deleteConnection(id);
    if (!deleted) return reply.status(404).send({ error: 'Connection not found' });
    return { ok: true };
  });

  app.post('/api/connections/test', async (req) => {
    const parsed = connectionSchema.parse(req.body);
    return pgManager.testConnection(parsed);
  });

  app.post('/api/connections/:id/test', async (req) => {
    const { id } = req.params as { id: string };
    const conn = requireConn(id);
    return pgManager.testConnection(conn);
  });

  // ── PostgreSQL Introspection & Autocomplete ──────────────────────────────
  app.get('/api/db/:connId/schemas', async (req) => {
    const { connId } = req.params as { connId: string };
    const conn = requireConn(connId);
    return { schemas: await pgManager.listSchemas(conn) };
  });

  app.get('/api/db/:connId/objects', async (req) => {
    const { connId } = req.params as { connId: string };
    const { schema = 'public' } = req.query as { schema?: string };
    const conn = requireConn(connId);
    return pgManager.listSchemaObjects(conn, schema);
  });

  app.get('/api/db/:connId/autocomplete', async (req) => {
    const { connId } = req.params as { connId: string };
    const { refresh } = req.query as { refresh?: string };
    const conn = requireConn(connId);
    return pgManager.getAutocompleteMetadata(conn, refresh === '1' || refresh === 'true');
  });

  app.get('/api/db/:connId/er-diagram', async (req) => {
    const { connId } = req.params as { connId: string };
    const { schema = 'public' } = req.query as { schema?: string };
    const conn = requireConn(connId);
    return pgManager.getErDiagram(conn, schema);
  });

  app.post('/api/db/:connId/preflight', async (req) => {
    const body = z.object({ sql: z.string() }).parse(req.body ?? {});
    return detectDestructiveSql(body.sql);
  });

  app.post('/api/db/broadcast-query', async (req) => {
    const body = z
      .object({
        connectionIds: z.array(z.string().min(1)).min(1).max(6),
        sql: z.string().min(1),
      })
      .parse(req.body);
    const conns = body.connectionIds.map((id) => requireConn(id));
    return pgManager.broadcastQuery(conns, body.sql);
  });

  app.get('/api/db/:connId/table/:schema/:name/structure', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const conn = requireConn(connId);
    return pgManager.getTableStructure(conn, schema, name);
  });

  app.get('/api/db/:connId/object/:schema/:name/ddl', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const { type = 'table' } = req.query as { type?: string };
    const conn = requireConn(connId);
    const ddl = await pgManager.getObjectDdl(conn, schema, name, type);
    return { schema, name, type, ddl };
  });

  // ── Table Data Grid CRUD (Server-side Sort / Filter / Paginate) ──────────
  app.post('/api/db/:connId/table/:schema/:name/rows', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z
      .object({
        page: z.number().int().min(0).default(0),
        pageSize: z.number().int().min(1).max(500).default(50),
        sorting: z.array(z.object({ id: z.string(), desc: z.boolean().default(false) })).default([]),
        filters: z.array(z.object({ id: z.string(), value: z.unknown() })).default([]),
        globalFilter: z.string().optional(),
      })
      .parse(req.body ?? {});
    const conn = requireConn(connId);
    return pgManager.fetchTableRows(conn, schema, name, body);
  });

  app.post('/api/db/:connId/table/:schema/:name/fk-lookup', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z.object({ column: z.string().min(1), value: z.unknown() }).parse(req.body);
    const conn = requireConn(connId);
    return pgManager.lookupForeignKeyRow(conn, schema, name, body.column, body.value);
  });

  app.post('/api/db/:connId/table/:schema/:name/import', async (req, reply) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z.object({ rows: z.array(z.record(z.unknown())).min(1).max(5000) }).parse(req.body);
    const conn = requireConn(connId);
    const result = await pgManager.importRowsTransactional(conn, schema, name, body.rows);
    return reply.status(201).send(result);
  });

  app.post('/api/db/:connId/table/:schema/:name/row', async (req, reply) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z.object({ data: z.record(z.unknown()) }).parse(req.body);
    const conn = requireConn(connId);
    const res = await pgManager.insertRow(conn, schema, name, body.data);
    return reply.status(201).send(res);
  });

  app.patch('/api/db/:connId/table/:schema/:name/row', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z
      .object({
        primaryKey: z.record(z.unknown()),
        changes: z.record(z.unknown()),
      })
      .parse(req.body);
    const conn = requireConn(connId);
    return pgManager.updateRow(conn, schema, name, body.primaryKey, body.changes);
  });

  app.delete('/api/db/:connId/table/:schema/:name/rows', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z.object({ primaryKeys: z.array(z.record(z.unknown())).min(1) }).parse(req.body);
    const conn = requireConn(connId);
    return pgManager.deleteRows(conn, schema, name, body.primaryKeys);
  });

  // ── Full Column DDL Editing & Bulk Column Update ─────────────────────────
  app.post('/api/db/:connId/table/:schema/:name/columns', async (req, reply) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z
      .object({
        name: z.string().min(1).max(128),
        dataType: z.string().min(1).max(128),
        isNullable: z.boolean().default(true),
        defaultValue: z.string().nullable().optional(),
        comment: z.string().nullable().optional(),
      })
      .parse(req.body);
    const conn = requireConn(connId);
    const res = await pgManager.addColumn(conn, schema, name, body);
    return reply.status(201).send(res);
  });

  app.patch('/api/db/:connId/table/:schema/:name/columns/:col', async (req) => {
    const { connId, schema, name, col } = req.params as {
      connId: string;
      schema: string;
      name: string;
      col: string;
    };
    const body = z
      .object({
        name: z.string().min(1).max(128).optional(),
        dataType: z.string().min(1).max(128).optional(),
        usingExpression: z.string().nullable().optional(),
        isNullable: z.boolean().optional(),
        defaultValue: z.string().nullable().optional(),
        comment: z.string().nullable().optional(),
      })
      .parse(req.body);
    const conn = requireConn(connId);
    return pgManager.alterColumn(conn, schema, name, col, body);
  });

  app.delete('/api/db/:connId/table/:schema/:name/columns/:col', async (req) => {
    const { connId, schema, name, col } = req.params as {
      connId: string;
      schema: string;
      name: string;
      col: string;
    };
    const { cascade } = req.query as { cascade?: string };
    const conn = requireConn(connId);
    return pgManager.dropColumn(conn, schema, name, col, cascade === 'true' || cascade === '1');
  });

  app.patch('/api/db/:connId/table/:schema/:name/bulk-update', async (req) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const body = z
      .object({
        primaryKeys: z.array(z.record(z.unknown())).min(1),
        column: z.string().min(1),
        value: z.unknown(),
      })
      .parse(req.body);
    const conn = requireConn(connId);
    return pgManager.bulkUpdateColumn(conn, schema, name, body.primaryKeys, body.column, body.value ?? null);
  });

  app.get('/api/db/:connId/table/:schema/:name/export', async (req, reply) => {
    const { connId, schema, name } = req.params as { connId: string; schema: string; name: string };
    const { format = 'csv' } = req.query as { format?: 'csv' | 'json' };
    const conn = requireConn(connId);
    const exported = await pgManager.exportTable(conn, schema, name, format === 'json' ? 'json' : 'csv');
    return reply
      .header('Content-Type', exported.contentType)
      .header('Content-Disposition', `attachment; filename="${exported.filename}"`)
      .send(exported.body);
  });

  // ── SQL Query Execution, Explain, Cancel ─────────────────────────────────
  app.post('/api/db/:connId/query', async (req, reply) => {
    const { connId } = req.params as { connId: string };
    const body = z
      .object({
        profileId: z.string().optional(),
        sql: z.string().min(1),
        queryId: z.string().optional(),
      })
      .parse(req.body);

    const conn = requireConn(connId);
    const safety = detectDestructiveSql(body.sql);
    const start = performance.now();
    try {
      const execResult = await pgManager.executeSql(conn, body.sql, body.queryId);
      if (body.profileId) {
        store.recordHistory({
          profileId: body.profileId,
          connectionId: connId,
          sqlText: body.sql,
          executionMs: execResult.totalExecutionMs,
          rowCount: execResult.totalRows,
          status: 'ok',
        });
      }
      return { ...execResult, safety };
    } catch (err) {
      const elapsed = Math.round((performance.now() - start) * 100) / 100;
      const message = err instanceof Error ? err.message : 'Query failed';
      if (body.profileId) {
        store.recordHistory({
          profileId: body.profileId,
          connectionId: connId,
          sqlText: body.sql,
          executionMs: elapsed,
          rowCount: 0,
          status: 'error',
          errorMessage: message,
        });
      }
      return reply.status(400).send({ error: message, executionMs: elapsed });
    }
  });

  app.post('/api/db/:connId/query/cancel', async (req) => {
    const { connId } = req.params as { connId: string };
    const body = z.object({ queryId: z.string().min(1) }).parse(req.body);
    const conn = requireConn(connId);
    return { cancelled: await pgManager.cancelQuery(conn, body.queryId) };
  });

  app.post('/api/db/:connId/explain', async (req) => {
    const { connId } = req.params as { connId: string };
    const body = z.object({ sql: z.string().min(1), analyze: z.boolean().default(true) }).parse(req.body);
    const conn = requireConn(connId);
    return pgManager.explainQuery(conn, body.sql, body.analyze);
  });

  // ── Server Activity Monitor ──────────────────────────────────────────────
  app.get('/api/db/:connId/server-stats', async (req) => {
    const { connId } = req.params as { connId: string };
    const conn = requireConn(connId);
    return pgManager.getServerStats(conn);
  });

  app.post('/api/db/:connId/terminate/:pid', async (req) => {
    const { connId, pid } = req.params as { connId: string; pid: string };
    const body = z.object({ cancelOnly: z.boolean().default(true) }).parse(req.body ?? {});
    const conn = requireConn(connId);
    return { ok: await pgManager.terminateBackend(conn, Number(pid), body.cancelOnly) };
  });

  // ── Saved Queries, History, Pins ─────────────────────────────────────────
  app.get('/api/saved-queries', async (req) => {
    const { profileId } = req.query as { profileId: string };
    return { savedQueries: store.listSavedQueries(profileId) };
  });

  app.post('/api/saved-queries', async (req, reply) => {
    const body = z
      .object({
        profileId: z.string().min(1),
        connectionId: z.string().nullable().optional(),
        folder: z.string().optional(),
        name: z.string().min(1).max(120),
        sqlText: z.string().min(1),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        isFavorite: z.boolean().optional(),
      })
      .parse(req.body);
    const savedQuery = store.createSavedQuery(body.profileId, body);
    return reply.status(201).send({ savedQuery });
  });

  app.patch('/api/saved-queries/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = z
      .object({
        name: z.string().min(1).max(120).optional(),
        folder: z.string().optional(),
        sqlText: z.string().min(1).optional(),
        description: z.string().optional(),
        tags: z.array(z.string()).optional(),
        isFavorite: z.boolean().optional(),
      })
      .parse(req.body);
    const savedQuery = store.updateSavedQuery(id, body);
    if (!savedQuery) return reply.status(404).send({ error: 'Saved query not found' });
    return { savedQuery };
  });

  app.delete('/api/saved-queries/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!store.deleteSavedQuery(id)) return reply.status(404).send({ error: 'Saved query not found' });
    return { ok: true };
  });

  app.get('/api/history', async (req) => {
    const { profileId, limit, search } = req.query as { profileId: string; limit?: string; search?: string };
    return { history: store.listHistory(profileId, limit ? Number(limit) : 100, search ?? '') };
  });

  app.delete('/api/history', async (req) => {
    const { profileId } = req.query as { profileId: string };
    store.clearHistory(profileId);
    return { ok: true };
  });

  app.post('/api/pins', async (req) => {
    const body = z
      .object({
        profileId: z.string().min(1),
        connectionId: z.string().min(1),
        schemaName: z.string().min(1),
        objectName: z.string().min(1),
        objectType: z.string().min(1),
      })
      .parse(req.body);
    store.pinObject(body.profileId, body.connectionId, body.schemaName, body.objectName, body.objectType);
    return { pinnedObjects: store.listPins(body.profileId) };
  });

  app.delete('/api/pins', async (req) => {
    const body = z
      .object({
        profileId: z.string().min(1),
        connectionId: z.string().min(1),
        schemaName: z.string().min(1),
        objectName: z.string().min(1),
      })
      .parse(req.body);
    store.unpinObject(body.profileId, body.connectionId, body.schemaName, body.objectName);
    return { pinnedObjects: store.listPins(body.profileId) };
  });

  // Static production frontend serving
  if (options.serveStatic !== false) {
    const clientDist = path.resolve(process.cwd(), '..', 'client', 'dist');
    const altDist = path.resolve(process.cwd(), 'client', 'dist');
    const distDir =
      options.staticDir && fs.existsSync(options.staticDir)
        ? options.staticDir
        : fs.existsSync(clientDist)
          ? clientDist
          : fs.existsSync(altDist)
            ? altDist
            : null;
    if (distDir) {
      await app.register(fastifyStatic, { root: distDir, prefix: '/' });
      app.setNotFoundHandler((req, reply) => {
        if (req.url.startsWith('/api/')) {
          return reply.status(404).send({ error: `Route not found: ${req.url}` });
        }
        return reply.sendFile('index.html');
      });
    }
  }

  return app;
}

export type { AutoRefreshInterval };
