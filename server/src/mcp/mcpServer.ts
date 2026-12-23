import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MetadataStore } from '../db/store.js';
import type { PgManager } from '../pg/manager.js';
import { detectDestructiveSql } from '../pg/sqlBuilder.js';

function resolvePackageVersion(): string {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(here, '..', '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
    return pkg.version ?? '1.1.0';
  } catch {
    return '1.1.0';
  }
}

export interface McpServerOptions {
  readOnly?: boolean;
  allowProdDestructive?: boolean;
  authRequired?: boolean;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_INFO = { name: 'pgdeck-mcp', version: resolvePackageVersion() };

export const MCP_TOOLS = [
  {
    name: 'list_profiles',
    description: 'List all PgDeck user profiles stored in the local metadata SQLite database.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_connections',
    description: 'List saved PostgreSQL connections (passwords are never returned).',
    inputSchema: {
      type: 'object',
      properties: { profileId: { type: 'string', description: 'Optional profile ID filter' } },
      additionalProperties: false,
    },
  },
  {
    name: 'list_schemas',
    description: 'List non-system PostgreSQL schemas and relation counts for a connection.',
    inputSchema: {
      type: 'object',
      properties: { connectionId: { type: 'string' } },
      required: ['connectionId'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_objects',
    description: 'List tables, views, materialized views, functions, sequences, indexes, triggers, and enums in a schema.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        schema: { type: 'string', default: 'public' },
      },
      required: ['connectionId'],
      additionalProperties: false,
    },
  },
  {
    name: 'describe_table',
    description: 'Return full columns, primary keys, foreign keys, indexes, triggers, size stats, and DDL for a table or view.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        schema: { type: 'string', default: 'public' },
        table: { type: 'string' },
      },
      required: ['connectionId', 'table'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_er_diagram',
    description: 'Return tables, PK/FK columns, and foreign-key relationship edges for a schema ER diagram.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        schema: { type: 'string', default: 'public' },
      },
      required: ['connectionId'],
      additionalProperties: false,
    },
  },
  {
    name: 'run_query',
    description: 'Execute a SQL query against a PostgreSQL connection. Blocks destructive SQL unless allowDestructive is true.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        sql: { type: 'string' },
        profileId: { type: 'string' },
        allowDestructive: { type: 'boolean', default: false },
      },
      required: ['connectionId', 'sql'],
      additionalProperties: false,
    },
  },
  {
    name: 'explain_query',
    description: 'Run EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) to diagnose query performance.',
    inputSchema: {
      type: 'object',
      properties: {
        connectionId: { type: 'string' },
        sql: { type: 'string' },
        analyze: { type: 'boolean', default: true },
      },
      required: ['connectionId', 'sql'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_server_stats',
    description: 'Fetch live pg_stat_activity, cache hit ratio, database size, and connection counts.',
    inputSchema: {
      type: 'object',
      properties: { connectionId: { type: 'string' } },
      required: ['connectionId'],
      additionalProperties: false,
    },
  },
];

export const MCP_RESOURCES = [
  {
    uri: 'pgdeck://profiles',
    name: 'User Profiles',
    description: 'All configured PgDeck user profiles',
    mimeType: 'application/json',
  },
  {
    uri: 'pgdeck://connections',
    name: 'PostgreSQL Connections',
    description: 'All saved PostgreSQL connection summaries (redacted)',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS = [
  {
    name: 'analyze_slow_query',
    description: 'Analyze a slow PostgreSQL query using EXPLAIN ANALYZE and recommend indexes or rewrites.',
    arguments: [
      { name: 'connectionId', description: 'Target connection ID', required: true },
      { name: 'sql', description: 'Slow SQL query', required: true },
    ],
  },
  {
    name: 'design_index',
    description: 'Inspect a table schema and indexes, then propose optimal composite or partial indexes.',
    arguments: [
      { name: 'schema', description: 'Schema name', required: true },
      { name: 'table', description: 'Table name', required: true },
    ],
  },
  {
    name: 'audit_schema',
    description: 'Review tables, foreign keys, and constraints for normalization, missing indexes, and naming issues.',
    arguments: [{ name: 'schema', description: 'Schema name', required: true }],
  },
];

export class PgDeckMcpServer {
  private readonly options: Required<McpServerOptions>;

  constructor(
    private readonly store: MetadataStore,
    private readonly pgManager: PgManager,
    options: McpServerOptions = {},
  ) {
    this.options = {
      readOnly: options.readOnly ?? false,
      allowProdDestructive: options.allowProdDestructive ?? false,
      authRequired: options.authRequired ?? false,
    };
  }

  getInfo(baseUrl = 'http://127.0.0.1:3456') {
    const httpConfig = this.options.authRequired
      ? {
          url: `${baseUrl}/api/mcp`,
          transport: 'http',
          headers: { Authorization: 'Bearer <PGDECK_MCP_TOKEN>' },
        }
      : {
          url: `${baseUrl}/api/mcp`,
          transport: 'http',
        };
    return {
      server: { ...MCP_SERVER_INFO, protocolVersion: MCP_PROTOCOL_VERSION },
      security: { ...this.options },
      tools: MCP_TOOLS,
      resources: MCP_RESOURCES,
      prompts: MCP_PROMPTS,
      configs: {
        http: {
          mcpServers: {
            pgdeck: httpConfig,
          },
        },
        stdio: {
          mcpServers: {
            pgdeck: {
              command: 'node',
              args: ['server/dist/mcp/stdio.js'],
            },
          },
        },
      },
    };
  }

  private requireConn(connectionId: string) {
    const conn = this.store.getConnectionWithSecret(connectionId);
    if (!conn) {
      throw new Error(`Connection not found: ${connectionId}`);
    }
    return conn;
  }

  async handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse> {
    const id = req.id ?? null;
    try {
      switch (req.method) {
        case 'initialize':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: MCP_PROTOCOL_VERSION,
              serverInfo: MCP_SERVER_INFO,
              capabilities: {
                tools: {},
                resources: {},
                prompts: {},
              },
            },
          };

        case 'notifications/initialized':
        case 'ping':
          return { jsonrpc: '2.0', id, result: {} };

        case 'tools/list':
          return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };

        case 'tools/call': {
          const toolName = String(req.params?.name ?? '');
          const args = (req.params?.arguments ?? {}) as Record<string, unknown>;
          try {
            const payload = await this.executeTool(toolName, args);
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
                isError: false,
              },
            };
          } catch (err) {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: err instanceof Error ? err.message : 'Tool execution error' }],
                isError: true,
              },
            };
          }
        }

        case 'resources/list': {
          const dynamicResources = this.store.listConnections().flatMap((c) => [
            {
              uri: `pgdeck://schema/${c.id}/public`,
              name: `${c.name} · public schema`,
              description: `ER diagram and object summary for ${c.database}.public`,
              mimeType: 'application/json',
            },
          ]);
          return {
            jsonrpc: '2.0',
            id,
            result: { resources: [...MCP_RESOURCES, ...dynamicResources] },
          };
        }

        case 'resources/read': {
          const uri = String(req.params?.uri ?? '');
          if (uri === 'pgdeck://profiles') {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [
                  { uri, mimeType: 'application/json', text: JSON.stringify({ profiles: this.store.listProfiles() }, null, 2) },
                ],
              },
            };
          }
          if (uri === 'pgdeck://connections') {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [
                  { uri, mimeType: 'application/json', text: JSON.stringify({ connections: this.store.listConnections() }, null, 2) },
                ],
              },
            };
          }
          const schemaMatch = uri.match(/^pgdeck:\/\/schema\/([^/]+)\/([^/]+)$/);
          if (schemaMatch) {
            const [, connId, schema] = schemaMatch;
            const conn = this.requireConn(connId);
            const diagram = await this.pgManager.getErDiagram(conn, schema);
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(diagram, null, 2) }],
              },
            };
          }
          return { jsonrpc: '2.0', id, error: { code: -32002, message: `Resource not found: ${uri}` } };
        }

        case 'prompts/list':
          return { jsonrpc: '2.0', id, result: { prompts: MCP_PROMPTS } };

        case 'prompts/get': {
          const name = String(req.params?.name ?? '');
          const args = (req.params?.arguments ?? {}) as Record<string, string>;
          let text = '';
          if (name === 'analyze_slow_query') {
            text = `Use explain_query on connection "${args.connectionId ?? ''}" for SQL:\n${args.sql ?? ''}\nThen identify bottlenecks (Seq Scan, Nested Loop, high buffer reads) and propose concrete index/rewrite optimizations.`;
          } else if (name === 'design_index') {
            text = `Use describe_table on ${args.schema ?? 'public'}.${args.table ?? ''} to inspect columns, PKs, FKs, and existing indexes. Recommend minimal, high-impact composite or partial PostgreSQL indexes with exact CREATE INDEX statements.`;
          } else if (name === 'audit_schema') {
            text = `Use get_er_diagram and list_objects on schema "${args.schema ?? 'public'}". Audit foreign-key coverage, missing indexes on FK columns, data types, and naming consistency.`;
          } else {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown prompt: ${name}` } };
          }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              messages: [{ role: 'user', content: { type: 'text', text } }],
            },
          };
        }

        default:
          return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } };
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err instanceof Error ? err.message : 'Internal MCP error' },
      };
    }
  }

  private async executeTool(name: string, args: Record<string, unknown>) {
    switch (name) {
      case 'list_profiles':
        return { profiles: this.store.listProfiles() };

      case 'list_connections':
        return {
          connections: this.store.listConnections(args.profileId ? String(args.profileId) : undefined),
        };

      case 'list_schemas': {
        const conn = this.requireConn(String(args.connectionId));
        return { schemas: await this.pgManager.listSchemas(conn) };
      }

      case 'list_objects': {
        const conn = this.requireConn(String(args.connectionId));
        return this.pgManager.listSchemaObjects(conn, String(args.schema ?? 'public'));
      }

      case 'describe_table': {
        const conn = this.requireConn(String(args.connectionId));
        return this.pgManager.getTableStructure(conn, String(args.schema ?? 'public'), String(args.table));
      }

      case 'get_er_diagram': {
        const conn = this.requireConn(String(args.connectionId));
        return this.pgManager.getErDiagram(conn, String(args.schema ?? 'public'));
      }

      case 'run_query': {
        const conn = this.requireConn(String(args.connectionId));
        const sql = String(args.sql ?? '');
        const safety = detectDestructiveSql(sql);
        if (this.options.readOnly && safety.destructive) {
          throw new Error(`Blocked by MCP read-only mode (${safety.reasons.join(', ')}).`);
        }
        if (safety.destructive && !args.allowDestructive) {
          throw new Error(`Blocked destructive SQL (${safety.reasons.join(', ')}). Pass allowDestructive: true to override.`);
        }
        if (safety.destructive && conn.environment === 'prod' && !this.options.allowProdDestructive) {
          throw new Error(
            `Blocked destructive SQL on production connection "${conn.name}". Set PGDECK_MCP_ALLOW_PROD_DESTRUCTIVE=1 to override.`,
          );
        }
        const effectiveConn = this.options.readOnly ? { ...conn, isReadOnly: true } : conn;
        const exec = await this.pgManager.executeSql(effectiveConn, sql);
        if (args.profileId) {
          this.store.recordHistory({
            profileId: String(args.profileId),
            connectionId: conn.id,
            sqlText: sql,
            executionMs: exec.totalExecutionMs,
            rowCount: exec.totalRows,
            status: 'ok',
          });
        }
        const first = exec.results[0];
        return {
          command: first?.command,
          rowCount: first?.rowCount ?? 0,
          executionMs: exec.totalExecutionMs,
          columns: first?.columns ?? [],
          rows: first?.rows ?? [],
        };
      }

      case 'explain_query': {
        const conn = this.requireConn(String(args.connectionId));
        return this.pgManager.explainQuery(conn, String(args.sql ?? ''), args.analyze !== false);
      }

      case 'get_server_stats': {
        const conn = this.requireConn(String(args.connectionId));
        return this.pgManager.getServerStats(conn);
      }

      default:
        throw new Error(`Unknown MCP tool: ${name}`);
    }
  }
}
