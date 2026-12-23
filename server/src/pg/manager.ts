import pg from 'pg';
import type { ConnectionInput, ConnectionWithSecret } from '../types.js';
import {
  buildAddColumnSql,
  buildAlterColumnSql,
  buildBulkUpdateColumnQuery,
  buildDeleteRowsQuery,
  buildDropColumnSql,
  buildInsertRowQuery,
  buildSelectRowsQuery,
  buildUpdateRowQuery,
  qualifiedName,
  quoteIdent,
  splitSqlStatements,
  type AddColumnSpec,
  type AlterColumnSpec,
  type FilterSpec,
  type SortSpec,
} from './sqlBuilder.js';

const { Pool, types } = pg;

// Preserve numeric/bigint precision cleanly as strings/numbers without silent overflow
types.setTypeParser(types.builtins.INT8, (val) => {
  const n = Number(val);
  return Number.isSafeInteger(n) ? n : val;
});

// Preserve bare DATE and TIMESTAMP literals without JS timezone shifts
types.setTypeParser(types.builtins.DATE, (val) => val);
types.setTypeParser(types.builtins.TIMESTAMP, (val) => val);

interface PoolEntry {
  pool: pg.Pool;
  fingerprint: string;
  isReadOnly: boolean;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface RunningQuery {
  connectionId: string;
  pid: number;
}

export interface ColumnInfo {
  name: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  comment: string | null;
  enumValues?: string[];
  ordinalPosition: number;
}

export interface AutocompletePayload {
  schemas: string[];
  relations: Array<{
    schema: string;
    name: string;
    type: 'table' | 'view' | 'materialized_view';
    columns: Array<{ name: string; type: string; pk: boolean }>;
  }>;
  functions: Array<{ schema: string; name: string; args: string; returns: string }>;
  enums: Array<{ schema: string; name: string; values: string[] }>;
}

const METADATA_CACHE_TTL_MS = 15_000;

export class PgManager {
  private readonly pools = new Map<string, PoolEntry>();
  private readonly runningQueries = new Map<string, RunningQuery>();
  private readonly autocompleteCache = new Map<string, CacheEntry<AutocompletePayload>>();
  private readonly tableMetaCache = new Map<
    string,
    CacheEntry<{ columns: ColumnInfo[]; primaryKeys: string[]; allowedMap: Map<string, string>; estimatedRows: number }>
  >();

  private buildSslConfig(sslMode: ConnectionInput['sslMode']): boolean | { rejectUnauthorized: boolean } {
    if (sslMode === 'disable') return false;
    return { rejectUnauthorized: sslMode === 'require' };
  }

  private fingerprint(conn: ConnectionWithSecret): string {
    return `${conn.host}:${conn.port}/${conn.database}@${conn.username}:${conn.sslMode}:${conn.isReadOnly}:${conn.poolSize ?? 20}:${conn.password}`;
  }

  getPool(conn: ConnectionWithSecret): pg.Pool {
    const fp = this.fingerprint(conn);
    const existing = this.pools.get(conn.id);
    if (existing && existing.fingerprint === fp) {
      return existing.pool;
    }
    if (existing) {
      existing.pool.end().catch(() => {});
      this.pools.delete(conn.id);
      this.invalidateConnectionCache(conn.id);
    }

    const pool = new Pool({
      host: conn.host,
      port: conn.port,
      database: conn.database,
      user: conn.username,
      password: conn.password,
      ssl: this.buildSslConfig(conn.sslMode),
      max: Math.min(50, Math.max(4, conn.poolSize ?? 20)),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 6_000,
      statement_timeout: 30_000,
      application_name: 'pgdeck-workbench',
    });

    this.pools.set(conn.id, { pool, fingerprint: fp, isReadOnly: conn.isReadOnly });
    return pool;
  }

  invalidateConnectionCache(connId: string): void {
    this.autocompleteCache.delete(connId);
    for (const key of this.tableMetaCache.keys()) {
      if (key.startsWith(`${connId}:`)) {
        this.tableMetaCache.delete(key);
      }
    }
  }

  async dropPool(connId: string): Promise<void> {
    this.invalidateConnectionCache(connId);
    const entry = this.pools.get(connId);
    if (entry) {
      this.pools.delete(connId);
      await entry.pool.end().catch(() => {});
    }
  }

  async closeAll(): Promise<void> {
    const entries = Array.from(this.pools.values());
    this.pools.clear();
    this.autocompleteCache.clear();
    this.tableMetaCache.clear();
    await Promise.all(entries.map((e) => e.pool.end().catch(() => {})));
  }

  async testConnection(
    config: Pick<ConnectionInput, 'host' | 'port' | 'database' | 'username' | 'sslMode'> & { password?: string },
  ): Promise<{ ok: boolean; latencyMs: number; version?: string; database?: string; error?: string }> {
    const start = performance.now();
    const client = new pg.Client({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.username,
      password: config.password ?? '',
      ssl: this.buildSslConfig(config.sslMode),
      connectionTimeoutMillis: 5_000,
      application_name: 'pgdeck-test',
    });
    try {
      await client.connect();
      const res = await client.query('SELECT version() AS version, current_database() AS db');
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      return {
        ok: true,
        latencyMs,
        version: String(res.rows[0].version).split(',')[0],
        database: String(res.rows[0].db),
      };
    } catch (err) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      return {
        ok: false,
        latencyMs,
        error: err instanceof Error ? err.message : 'Connection failed',
      };
    } finally {
      await client.end().catch(() => {});
    }
  }

  async listSchemas(conn: ConnectionWithSecret): Promise<Array<{ name: string; owner: string; tableCount: number }>> {
    const pool = this.getPool(conn);
    const res = await pool.query(`
      SELECT
        n.nspname AS name,
        pg_get_userbyid(n.nspowner) AS owner,
        (SELECT COUNT(*)::int FROM pg_class c WHERE c.relnamespace = n.oid AND c.relkind IN ('r','p','v','m')) AS "tableCount"
      FROM pg_namespace n
      WHERE n.nspname NOT LIKE 'pg_%'
        AND n.nspname <> 'information_schema'
      ORDER BY CASE WHEN n.nspname = 'public' THEN 0 ELSE 1 END, n.nspname ASC
    `);
    return res.rows;
  }

  async listSchemaObjects(conn: ConnectionWithSecret, schema: string) {
    const pool = this.getPool(conn);

    const [relationsRes, functionsRes, sequencesRes, indexesRes, triggersRes, enumsRes] = await Promise.all([
      pool.query(
        `
        SELECT
          c.relname AS name,
          c.relkind AS kind,
          GREATEST(c.reltuples::bigint, 0) AS "estimatedRows",
          pg_size_pretty(pg_total_relation_size(c.oid)) AS "totalSize",
          pg_total_relation_size(c.oid)::bigint AS "sizeBytes",
          obj_description(c.oid, 'pg_class') AS comment
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1
          AND c.relkind IN ('r', 'p', 'v', 'm')
        ORDER BY c.relname ASC
        `,
        [schema],
      ),
      pool.query(
        `
        SELECT
          p.proname AS name,
          pg_get_function_identity_arguments(p.oid) AS args,
          pg_get_function_result(p.oid) AS "returnType",
          l.lanname AS language,
          p.prokind AS kind,
          obj_description(p.oid, 'pg_proc') AS comment
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        JOIN pg_language l ON l.oid = p.prolang
        WHERE n.nspname = $1
        ORDER BY p.proname ASC
        `,
        [schema],
      ),
      pool.query(
        `
        SELECT
          c.relname AS name,
          s.seqstart::text AS "startValue",
          s.seqincrement::text AS "incrementBy",
          pg_size_pretty(pg_relation_size(c.oid)) AS size
        FROM pg_sequence s
        JOIN pg_class c ON c.oid = s.seqrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1
        ORDER BY c.relname ASC
        `,
        [schema],
      ),
      pool.query(
        `
        SELECT
          ic.relname AS name,
          tc.relname AS "tableName",
          am.amname AS method,
          ix.indisunique AS "isUnique",
          ix.indisprimary AS "isPrimary",
          pg_size_pretty(pg_relation_size(ic.oid)) AS size
        FROM pg_index ix
        JOIN pg_class ic ON ic.oid = ix.indexrelid
        JOIN pg_class tc ON tc.oid = ix.indrelid
        JOIN pg_namespace n ON n.oid = tc.relnamespace
        JOIN pg_am am ON am.oid = ic.relam
        WHERE n.nspname = $1
        ORDER BY tc.relname ASC, ic.relname ASC
        `,
        [schema],
      ),
      pool.query(
        `
        SELECT
          t.tgname AS name,
          c.relname AS "tableName",
          p.proname AS "functionName",
          pg_get_triggerdef(t.oid) AS definition
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE n.nspname = $1 AND NOT t.tgisinternal
        ORDER BY c.relname ASC, t.tgname ASC
        `,
        [schema],
      ),
      pool.query(
        `
        SELECT
          t.typname AS name,
          array_agg(e.enumlabel ORDER BY e.enumsortorder) AS values
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE n.nspname = $1
        GROUP BY t.typname
        ORDER BY t.typname ASC
        `,
        [schema],
      ),
    ]);

    return {
      schema,
      tables: relationsRes.rows.filter((r) => r.kind === 'r' || r.kind === 'p'),
      views: relationsRes.rows.filter((r) => r.kind === 'v'),
      materializedViews: relationsRes.rows.filter((r) => r.kind === 'm'),
      functions: functionsRes.rows,
      sequences: sequencesRes.rows,
      indexes: indexesRes.rows,
      triggers: triggersRes.rows,
      enums: enumsRes.rows,
    };
  }

  async getAutocompleteMetadata(conn: ConnectionWithSecret, forceRefresh = false): Promise<AutocompletePayload> {
    const cached = this.autocompleteCache.get(conn.id);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const pool = this.getPool(conn);
    const [schemasRes, colsRes, funcsRes, enumsRes] = await Promise.all([
      pool.query(`
        SELECT nspname AS name
        FROM pg_namespace
        WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'
        ORDER BY nspname ASC
      `),
      pool.query(`
        SELECT
          n.nspname AS schema,
          c.relname AS rel_name,
          c.relkind AS rel_kind,
          a.attname AS col_name,
          format_type(a.atttypid, a.atttypmod) AS col_type,
          EXISTS (
            SELECT 1 FROM pg_constraint con
            WHERE con.conrelid = c.oid AND con.contype = 'p' AND a.attnum = ANY(con.conkey)
          ) AS is_pk
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE n.nspname NOT LIKE 'pg_%'
          AND n.nspname <> 'information_schema'
          AND c.relkind IN ('r','p','v','m')
        ORDER BY n.nspname, c.relname, a.attnum
      `),
      pool.query(`
        SELECT
          n.nspname AS schema,
          p.proname AS name,
          pg_get_function_identity_arguments(p.oid) AS args,
          pg_get_function_result(p.oid) AS returns
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema'
        ORDER BY n.nspname, p.proname
      `),
      pool.query(`
        SELECT
          n.nspname AS schema,
          t.typname AS name,
          array_agg(e.enumlabel ORDER BY e.enumsortorder) AS values
        FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema'
        GROUP BY n.nspname, t.typname
      `),
    ]);

    const relMap = new Map<string, AutocompletePayload['relations'][number]>();
    for (const row of colsRes.rows) {
      const key = `${row.schema}.${row.rel_name}`;
      let rel = relMap.get(key);
      if (!rel) {
        const type = row.rel_kind === 'v' ? 'view' : row.rel_kind === 'm' ? 'materialized_view' : 'table';
        rel = { schema: row.schema, name: row.rel_name, type, columns: [] };
        relMap.set(key, rel);
      }
      rel.columns.push({ name: row.col_name, type: row.col_type, pk: Boolean(row.is_pk) });
    }

    const payload: AutocompletePayload = {
      schemas: schemasRes.rows.map((r) => String(r.name)),
      relations: Array.from(relMap.values()),
      functions: funcsRes.rows.map((r) => ({
        schema: String(r.schema),
        name: String(r.name),
        args: String(r.args ?? ''),
        returns: String(r.returns ?? ''),
      })),
      enums: enumsRes.rows.map((r) => ({
        schema: String(r.schema),
        name: String(r.name),
        values: Array.isArray(r.values) ? r.values.map(String) : [],
      })),
    };

    this.autocompleteCache.set(conn.id, { value: payload, expiresAt: Date.now() + METADATA_CACHE_TTL_MS });
    return payload;
  }

  async getTableMeta(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    forceRefresh = false,
  ): Promise<{ columns: ColumnInfo[]; primaryKeys: string[]; allowedMap: Map<string, string>; estimatedRows: number }> {
    const cacheKey = `${conn.id}:${schema}.${table}`;
    const cached = this.tableMetaCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const pool = this.getPool(conn);
    const colsRes = await pool.query(
      `
      SELECT
        a.attname AS name,
        format_type(a.atttypid, a.atttypmod) AS "dataType",
        t.typname AS "udtName",
        NOT a.attnotnull AS "isNullable",
        pg_get_expr(d.adbin, d.adrelid) AS "defaultValue",
        a.attnum AS "ordinalPosition",
        GREATEST(c.reltuples::bigint, 0)::bigint AS "estimatedRows",
        col_description(c.oid, a.attnum) AS comment,
        EXISTS (
          SELECT 1 FROM pg_constraint con
          WHERE con.conrelid = c.oid AND con.contype = 'p' AND a.attnum = ANY(con.conkey)
        ) AS "isPrimaryKey",
        EXISTS (
          SELECT 1 FROM pg_constraint con
          WHERE con.conrelid = c.oid AND con.contype = 'f' AND a.attnum = ANY(con.conkey)
        ) AS "isForeignKey",
        (
          SELECT array_agg(e.enumlabel ORDER BY e.enumsortorder)
          FROM pg_enum e WHERE e.enumtypid = t.oid
        ) AS "enumValues"
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE n.nspname = $1
        AND c.relname = $2
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY a.attnum ASC
      `,
      [schema, table],
    );

    if (colsRes.rows.length === 0) {
      throw new Error(`Object "${schema}"."${table}" not found or has no columns`);
    }

    const columns: ColumnInfo[] = colsRes.rows.map((r) => ({
      name: String(r.name),
      dataType: String(r.dataType),
      udtName: String(r.udtName),
      isNullable: Boolean(r.isNullable),
      defaultValue: r.defaultValue ? String(r.defaultValue) : null,
      isPrimaryKey: Boolean(r.isPrimaryKey),
      isForeignKey: Boolean(r.isForeignKey),
      comment: r.comment ? String(r.comment) : null,
      enumValues: Array.isArray(r.enumValues) ? r.enumValues.map(String) : undefined,
      ordinalPosition: Number(r.ordinalPosition),
    }));

    const estimatedRows = Number(colsRes.rows[0]?.estimatedRows ?? 0);
    const primaryKeys = columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
    const allowedMap = new Map(columns.map((c) => [c.name, c.dataType]));
    const result = { columns, primaryKeys, allowedMap, estimatedRows };

    this.tableMetaCache.set(cacheKey, { value: result, expiresAt: Date.now() + METADATA_CACHE_TTL_MS });
    return result;
  }

  async getTableStructure(conn: ConnectionWithSecret, schema: string, table: string) {
    const pool = this.getPool(conn);
    const meta = await this.getTableMeta(conn, schema, table, true);

    const [constraintsRes, foreignKeysRes, indexesRes, triggersRes, sizeRes, kindRes] = await Promise.all([
      pool.query(
        `
        SELECT conname AS name, contype AS type, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conrelid = (quote_ident($1) || '.' || quote_ident($2))::regclass
        ORDER BY contype ASC, conname ASC
        `,
        [schema, table],
      ),
      pool.query(
        `
        SELECT
          con.conname AS name,
          att.attname AS column_name,
          fn.nspname AS foreign_schema,
          fc.relname AS foreign_table,
          fatt.attname AS foreign_column
        FROM pg_constraint con
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY(con.conkey)
        JOIN pg_class fc ON fc.oid = con.confrelid
        JOIN pg_namespace fn ON fn.oid = fc.relnamespace
        JOIN pg_attribute fatt ON fatt.attrelid = con.confrelid AND fatt.attnum = ANY(con.confkey)
        WHERE con.conrelid = (quote_ident($1) || '.' || quote_ident($2))::regclass
          AND con.contype = 'f'
        ORDER BY con.conname ASC
        `,
        [schema, table],
      ),
      pool.query(
        `
        SELECT
          ic.relname AS name,
          ix.indisunique AS "isUnique",
          ix.indisprimary AS "isPrimary",
          pg_get_indexdef(ic.oid) AS definition,
          pg_size_pretty(pg_relation_size(ic.oid)) AS size
        FROM pg_index ix
        JOIN pg_class ic ON ic.oid = ix.indexrelid
        WHERE ix.indrelid = (quote_ident($1) || '.' || quote_ident($2))::regclass
        ORDER BY ic.relname ASC
        `,
        [schema, table],
      ),
      pool.query(
        `
        SELECT tgname AS name, pg_get_triggerdef(oid) AS definition
        FROM pg_trigger
        WHERE tgrelid = (quote_ident($1) || '.' || quote_ident($2))::regclass
          AND NOT tgisinternal
        ORDER BY tgname ASC
        `,
        [schema, table],
      ),
      pool.query(
        `
        SELECT
          pg_size_pretty(pg_table_size((quote_ident($1) || '.' || quote_ident($2))::regclass)) AS "tableSize",
          pg_size_pretty(pg_indexes_size((quote_ident($1) || '.' || quote_ident($2))::regclass)) AS "indexSize",
          pg_size_pretty(pg_total_relation_size((quote_ident($1) || '.' || quote_ident($2))::regclass)) AS "totalSize",
          GREATEST(c.reltuples::bigint, 0) AS "estimatedRows",
          obj_description(c.oid, 'pg_class') AS comment
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2
        `,
        [schema, table],
      ),
      pool.query(
        `
        SELECT c.relkind, pg_get_viewdef(c.oid, true) AS viewdef
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2
        `,
        [schema, table],
      ),
    ]);

    const kind = kindRes.rows[0]?.relkind ?? 'r';
    let ddl = '';
    if (kind === 'v') {
      ddl = `CREATE OR REPLACE VIEW ${qualifiedName(schema, table)} AS\n${kindRes.rows[0]?.viewdef ?? ''}`;
    } else if (kind === 'm') {
      ddl = `CREATE MATERIALIZED VIEW ${qualifiedName(schema, table)} AS\n${kindRes.rows[0]?.viewdef ?? ''}`;
    } else {
      const colLines = meta.columns.map((c) => {
        const parts = [`  ${quoteIdent(c.name)} ${c.dataType}`];
        if (!c.isNullable) parts.push('NOT NULL');
        if (c.defaultValue) parts.push(`DEFAULT ${c.defaultValue}`);
        return parts.join(' ');
      });
      const conLines = constraintsRes.rows.map((con) => `  CONSTRAINT ${quoteIdent(con.name)} ${con.definition}`);
      const allLines = [...colLines, ...conLines];
      ddl = `CREATE TABLE ${qualifiedName(schema, table)} (\n${allLines.join(',\n')}\n);`;
      if (indexesRes.rows.some((i) => !i.isPrimary)) {
        ddl +=
          '\n\n' +
          indexesRes.rows
            .filter((i) => !i.isPrimary)
            .map((i) => `${i.definition};`)
            .join('\n');
      }
      if (triggersRes.rows.length > 0) {
        ddl += '\n\n' + triggersRes.rows.map((t) => `${t.definition};`).join('\n');
      }
    }

    return {
      schema,
      name: table,
      kind: kind === 'v' ? 'view' : kind === 'm' ? 'materialized_view' : 'table',
      columns: meta.columns,
      primaryKeys: meta.primaryKeys,
      foreignKeys: foreignKeysRes.rows,
      constraints: constraintsRes.rows,
      indexes: indexesRes.rows,
      triggers: triggersRes.rows,
      stats: sizeRes.rows[0] ?? null,
      ddl,
    };
  }

  async getObjectDdl(conn: ConnectionWithSecret, schema: string, name: string, type: string): Promise<string> {
    const pool = this.getPool(conn);
    if (type === 'function') {
      const res = await pool.query(
        `
        SELECT pg_get_functiondef(p.oid) AS ddl
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = $1 AND p.proname = $2
        LIMIT 1
        `,
        [schema, name],
      );
      return res.rows[0]?.ddl ?? '-- Function DDL unavailable';
    }
    if (type === 'enum') {
      const res = await pool.query(
        `
        SELECT array_agg(quote_literal(e.enumlabel) ORDER BY e.enumsortorder) AS vals
        FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
        JOIN pg_enum e ON e.enumtypid = t.oid
        WHERE n.nspname = $1 AND t.typname = $2
        `,
        [schema, name],
      );
      const vals = res.rows[0]?.vals ?? [];
      return `CREATE TYPE ${qualifiedName(schema, name)} AS ENUM (${vals.join(', ')});`;
    }
    if (type === 'sequence') {
      const res = await pool.query(
        `
        SELECT s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle
        FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2
        `,
        [schema, name],
      );
      const row = res.rows[0];
      if (!row) return '-- Sequence DDL unavailable';
      return `CREATE SEQUENCE ${qualifiedName(schema, name)}\n  START WITH ${row.seqstart}\n  INCREMENT BY ${row.seqincrement}\n  MINVALUE ${row.seqmin}\n  MAXVALUE ${row.seqmax}\n  CACHE ${row.seqcache}${row.seqcycle ? '\n  CYCLE' : ''};`;
    }
    const struct = await this.getTableStructure(conn, schema, name);
    return struct.ddl;
  }

  async fetchTableRows(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    opts: {
      page: number;
      pageSize: number;
      sorting: SortSpec[];
      filters: FilterSpec[];
      globalFilter?: string;
      exactCount?: boolean;
      approxThreshold?: number;
    },
  ) {
    const start = performance.now();
    const meta = await this.getTableMeta(conn, schema, table);
    const threshold = opts.approxThreshold ?? 100_000;
    const effectiveSorting =
      opts.sorting.length > 0
        ? opts.sorting
        : meta.primaryKeys.length > 0 && meta.estimatedRows < threshold
          ? meta.primaryKeys.map((pk) => ({ id: pk, desc: false }))
          : [];
    const built = buildSelectRowsQuery({
      schema,
      table,
      allowedColumns: meta.allowedMap,
      page: opts.page,
      pageSize: opts.pageSize,
      sorting: effectiveSorting,
      filters: opts.filters,
      globalFilter: opts.globalFilter,
    });

    const pool = this.getPool(conn);
    const hasFilter = opts.filters.length > 0 || Boolean(opts.globalFilter?.trim());
    let isEstimatedCount = false;
    let totalCount = 0;
    let cleanedRows: Array<Record<string, unknown>> = [];

    if (!hasFilter && !opts.exactCount && meta.estimatedRows >= threshold) {
      isEstimatedCount = true;
      totalCount = meta.estimatedRows;
      const fastSql = built.dataSql.replace(
        'SELECT *, COUNT(*) OVER()::bigint AS "__pgdeck_total_count"',
        'SELECT *',
      );
      const fastRes = await pool.query(fastSql, built.dataParams);
      cleanedRows = fastRes.rows;
    }

    if (!isEstimatedCount) {
      const dataRes = await pool.query(built.dataSql, built.dataParams);
      cleanedRows = dataRes.rows.map((row) => {
        if (row.__pgdeck_total_count !== undefined) {
          totalCount = Number(row.__pgdeck_total_count);
          const copy = { ...row };
          delete copy.__pgdeck_total_count;
          return copy;
        }
        return row;
      });

      // If requested page is past the end (empty slice on page > 0), run countSql once
      if (cleanedRows.length === 0 && opts.page > 0) {
        const countRes = await pool.query(built.countSql, built.countParams);
        totalCount = Number(countRes.rows[0]?.total ?? 0);
      }
    }

    const executionMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      schema,
      table,
      columns: meta.columns,
      primaryKeys: meta.primaryKeys,
      rows: cleanedRows,
      totalCount,
      isEstimatedCount,
      page: opts.page,
      pageSize: opts.pageSize,
      executionMs,
      generatedSql: built.previewSql,
      isEditable: meta.primaryKeys.length > 0 && !conn.isReadOnly,
    };
  }

  async insertRow(conn: ConnectionWithSecret, schema: string, table: string, data: Record<string, unknown>) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const meta = await this.getTableMeta(conn, schema, table);
    const { sql, params } = buildInsertRowQuery(schema, table, meta.allowedMap, data);
    const pool = this.getPool(conn);
    const res = await pool.query(sql, params);
    return { row: res.rows[0], sql };
  }

  async updateRow(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    primaryKey: Record<string, unknown>,
    changes: Record<string, unknown>,
  ) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const meta = await this.getTableMeta(conn, schema, table);
    const { sql, params } = buildUpdateRowQuery(schema, table, meta.allowedMap, primaryKey, changes);
    const pool = this.getPool(conn);
    const res = await pool.query(sql, params);
    if (res.rowCount === 0) {
      throw Object.assign(new Error('Row not found (may have been modified or deleted)'), { statusCode: 404 });
    }
    return { row: res.rows[0], sql };
  }

  async deleteRows(conn: ConnectionWithSecret, schema: string, table: string, primaryKeys: Record<string, unknown>[]) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const meta = await this.getTableMeta(conn, schema, table);
    if (meta.primaryKeys.length === 0) {
      throw Object.assign(new Error('Table has no primary key; cannot safely delete rows'), { statusCode: 400 });
    }
    const { sql, params } = buildDeleteRowsQuery(schema, table, meta.allowedMap, meta.primaryKeys, primaryKeys);
    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(sql, params);
      await client.query('COMMIT');
      return { deletedCount: res.rowCount ?? 0, sql };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async executeSql(conn: ConnectionWithSecret, sqlText: string, queryId?: string) {
    const start = performance.now();
    const statements = splitSqlStatements(sqlText);
    if (statements.length === 0) {
      throw Object.assign(new Error('SQL query is empty'), { statusCode: 400 });
    }

    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      if (conn.isReadOnly) {
        await client.query('SET default_transaction_read_only = on');
      }
      const pidRes = await client.query('SELECT pg_backend_pid() AS pid');
      const pid = Number(pidRes.rows[0].pid);
      if (queryId) {
        this.runningQueries.set(queryId, { connectionId: conn.id, pid });
      }

      const results: Array<{
        sql: string;
        command: string;
        rowCount: number;
        columns: Array<{ name: string; dataTypeID: number }>;
        rows: Record<string, unknown>[];
        executionMs: number;
      }> = [];

      let totalRows = 0;
      for (const stmt of statements) {
        const sStart = performance.now();
        const res = await client.query({ text: stmt });
        const sMs = Math.round((performance.now() - sStart) * 100) / 100;
        const rows = Array.isArray(res.rows) ? res.rows.slice(0, 1000) : [];
        const columns = Array.isArray(res.fields)
          ? res.fields.map((f) => ({ name: f.name, dataTypeID: f.dataTypeID }))
          : [];
        const rowCount = res.rowCount ?? rows.length;
        totalRows += rowCount;
        results.push({
          sql: stmt,
          command: res.command || 'QUERY',
          rowCount,
          columns,
          rows,
          executionMs: sMs,
        });
      }

      const totalExecutionMs = Math.round((performance.now() - start) * 100) / 100;
      return {
        results,
        totalExecutionMs,
        totalRows,
        pid,
        statementCount: statements.length,
      };
    } finally {
      if (conn.isReadOnly) {
        await client.query('SET default_transaction_read_only = off').catch(() => {});
      }
      if (queryId) {
        this.runningQueries.delete(queryId);
      }
      client.release();
    }
  }

  async cancelQuery(conn: ConnectionWithSecret, queryId: string): Promise<boolean> {
    const running = this.runningQueries.get(queryId);
    if (!running || running.connectionId !== conn.id) return false;
    const pool = this.getPool(conn);
    const res = await pool.query('SELECT pg_cancel_backend($1) AS cancelled', [running.pid]);
    return Boolean(res.rows[0]?.cancelled);
  }

  async explainQuery(conn: ConnectionWithSecret, sqlText: string, analyze: boolean) {
    const statements = splitSqlStatements(sqlText);
    if (statements.length === 0) {
      throw Object.assign(new Error('SQL query is empty'), { statusCode: 400 });
    }
    const targetSql = statements[0];
    const explainSql = analyze
      ? `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${targetSql}`
      : `EXPLAIN (FORMAT JSON) ${targetSql}`;

    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      if (analyze && conn.isReadOnly) {
        await client.query('SET default_transaction_read_only = on');
      }
      const res = await client.query(explainSql);
      const planJson = res.rows[0]?.['QUERY PLAN']?.[0];
      return { plan: planJson, analyze, sql: targetSql };
    } finally {
      if (analyze && conn.isReadOnly) {
        await client.query('SET default_transaction_read_only = off').catch(() => {});
      }
      client.release();
    }
  }

  async getServerStats(conn: ConnectionWithSecret) {
    const pool = this.getPool(conn);
    const [summaryRes, activeRes] = await Promise.all([
      pool.query(`
        SELECT
          split_part(version(), ',', 1) AS version,
          current_database() AS database,
          pg_size_pretty(pg_database_size(current_database())) AS "dbSize",
          pg_database_size(current_database())::bigint AS "dbSizeBytes",
          (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS "totalConnections",
          (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND state = 'active') AS "activeConnections",
          (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle') AS "idleConnections",
          (SELECT setting::int FROM pg_settings WHERE name = 'max_connections') AS "maxConnections",
          (SELECT CASE WHEN sum(blks_hit + blks_read) = 0 THEN 100.0
                       ELSE round((sum(blks_hit)::numeric / sum(blks_hit + blks_read)) * 100, 2) END
           FROM pg_stat_database WHERE datname = current_database()) AS "cacheHitRatio",
          pg_postmaster_start_time() AS "startedAt"
      `),
      pool.query(`
        SELECT
          pid,
          usename AS user,
          client_addr::text AS "clientAddr",
          application_name AS application,
          state,
          wait_event_type AS "waitEventType",
          wait_event AS "waitEvent",
          round(EXTRACT(EPOCH FROM (now() - query_start))::numeric, 3) AS "durationSec",
          left(query, 300) AS query
        FROM pg_stat_activity
        WHERE datname = current_database()
        ORDER BY state = 'active' DESC, query_start DESC NULLS LAST
        LIMIT 50
      `),
    ]);

    return {
      ...summaryRes.rows[0],
      activeQueries: activeRes.rows,
    };
  }

  async terminateBackend(conn: ConnectionWithSecret, pid: number, cancelOnly = true) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const pool = this.getPool(conn);
    const fn = cancelOnly ? 'pg_cancel_backend' : 'pg_terminate_backend';
    const res = await pool.query(`SELECT ${fn}($1) AS ok`, [pid]);
    return Boolean(res.rows[0]?.ok);
  }

  async exportTable(conn: ConnectionWithSecret, schema: string, table: string, format: 'csv' | 'json') {
    const pool = this.getPool(conn);
    const res = await pool.query(`SELECT * FROM ${qualifiedName(schema, table)} LIMIT 10000`);
    if (format === 'json') {
      return {
        contentType: 'application/json; charset=utf-8',
        filename: `${schema}_${table}.json`,
        body: JSON.stringify(res.rows, null, 2),
      };
    }

    const headers = res.fields.map((f) => f.name);
    const escapeCsv = (val: unknown): string => {
      if (val === null || val === undefined) return '';
      const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
      if (/[",\n\r]/.test(str)) {
        return `"${str.replaceAll('"', '""')}"`;
      }
      return str;
    };
    const lines = [
      headers.map(escapeCsv).join(','),
      ...res.rows.map((row) => headers.map((h) => escapeCsv(row[h])).join(',')),
    ];
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `${schema}_${table}.csv`,
      body: lines.join('\n'),
    };
  }

  async streamExportTable(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    format: 'csv' | 'json',
    onChunk: (chunk: string) => void | Promise<void>,
    batchSize = 500,
    maxRows = 100_000,
  ): Promise<{ rowCount: number }> {
    const pool = this.getPool(conn);
    const client = await pool.connect();
    const cursorName = 'pgdeck_export_cursor';
    let rowCount = 0;

    const escapeCsv = (val: unknown): string => {
      if (val === null || val === undefined) return '';
      const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
      if (/[",\n\r]/.test(str)) {
        return `"${str.replaceAll('"', '""')}"`;
      }
      return str;
    };

    try {
      await client.query('BEGIN READ ONLY');
      const target = qualifiedName(schema, table);
      const limitClause = maxRows > 0 ? ` LIMIT ${Math.floor(maxRows)}` : '';
      await client.query(`DECLARE ${cursorName} NO SCROLL CURSOR FOR SELECT * FROM ${target}${limitClause}`);

      let wroteHeader = false;
      let headers: string[] = [];
      let firstJsonRow = true;
      if (format === 'json') {
        await onChunk('[\n');
      }

      while (true) {
        const res = await client.query(`FETCH ${Math.max(50, Math.min(2000, batchSize))} FROM ${cursorName}`);
        if (!wroteHeader) {
          headers = res.fields.map((f) => f.name);
          if (format === 'csv') {
            await onChunk(headers.map(escapeCsv).join(','));
          }
          wroteHeader = true;
        }
        if (res.rows.length === 0) break;

        if (format === 'csv') {
          const batchLines = res.rows.map((row) => headers.map((h) => escapeCsv(row[h])).join(','));
          await onChunk('\n' + batchLines.join('\n'));
        } else {
          const parts: string[] = [];
          for (const row of res.rows) {
            parts.push(`${firstJsonRow ? '  ' : ',\n  '}${JSON.stringify(row)}`);
            firstJsonRow = false;
          }
          await onChunk(parts.join(''));
        }
        rowCount += res.rows.length;
      }

      if (format === 'json') {
        await onChunk(firstJsonRow ? ']' : '\n]');
      }

      await client.query(`CLOSE ${cursorName}`);
      await client.query('COMMIT');
      return { rowCount };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async getErDiagram(conn: ConnectionWithSecret, schema: string) {
    const pool = this.getPool(conn);
    const [colsRes, edgesRes] = await Promise.all([
      pool.query(
        `
        SELECT
          c.relname AS table_name,
          GREATEST(c.reltuples::bigint, 0) AS est_rows,
          a.attname AS col_name,
          format_type(a.atttypid, a.atttypmod) AS col_type,
          EXISTS (
            SELECT 1 FROM pg_constraint con
            WHERE con.conrelid = c.oid AND con.contype = 'p' AND a.attnum = ANY(con.conkey)
          ) AS is_pk,
          EXISTS (
            SELECT 1 FROM pg_constraint con
            WHERE con.conrelid = c.oid AND con.contype = 'f' AND a.attnum = ANY(con.conkey)
          ) AS is_fk
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        WHERE n.nspname = $1 AND c.relkind IN ('r', 'p')
        ORDER BY c.relname, a.attnum
        `,
        [schema],
      ),
      pool.query(
        `
        SELECT
          con.conname AS constraint_name,
          sc.relname AS source_table,
          sa.attname AS source_column,
          tn.nspname AS target_schema,
          tc.relname AS target_table,
          ta.attname AS target_column
        FROM pg_constraint con
        JOIN pg_class sc ON sc.oid = con.conrelid
        JOIN pg_namespace sn ON sn.oid = sc.relnamespace
        JOIN pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = ANY(con.conkey)
        JOIN pg_class tc ON tc.oid = con.confrelid
        JOIN pg_namespace tn ON tn.oid = tc.relnamespace
        JOIN pg_attribute ta ON ta.attrelid = con.confrelid AND ta.attnum = ANY(con.confkey)
        WHERE sn.nspname = $1 AND con.contype = 'f'
        ORDER BY sc.relname, con.conname
        `,
        [schema],
      ),
    ]);

    const tableMap = new Map<
      string,
      {
        name: string;
        schema: string;
        estimatedRows: number;
        columns: Array<{ name: string; type: string; pk: boolean; fk: boolean }>;
      }
    >();

    for (const r of colsRes.rows) {
      let tbl = tableMap.get(r.table_name);
      if (!tbl) {
        tbl = { name: r.table_name, schema, estimatedRows: Number(r.est_rows ?? 0), columns: [] };
        tableMap.set(r.table_name, tbl);
      }
      tbl.columns.push({ name: r.col_name, type: r.col_type, pk: Boolean(r.is_pk), fk: Boolean(r.is_fk) });
    }

    return {
      schema,
      tables: Array.from(tableMap.values()),
      edges: edgesRes.rows.map((e) => ({
        name: String(e.constraint_name),
        sourceTable: String(e.source_table),
        sourceColumn: String(e.source_column),
        targetSchema: String(e.target_schema),
        targetTable: String(e.target_table),
        targetColumn: String(e.target_column),
      })),
    };
  }

  async lookupForeignKeyRow(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    column: string,
    value: unknown,
  ) {
    const pool = this.getPool(conn);
    const fkRes = await pool.query(
      `
      SELECT
        tn.nspname AS target_schema,
        tc.relname AS target_table,
        ta.attname AS target_column
      FROM pg_constraint con
      JOIN pg_class sc ON sc.oid = con.conrelid
      JOIN pg_namespace sn ON sn.oid = sc.relnamespace
      JOIN pg_attribute sa ON sa.attrelid = con.conrelid AND sa.attnum = ANY(con.conkey)
      JOIN pg_class tc ON tc.oid = con.confrelid
      JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      JOIN pg_attribute ta ON ta.attrelid = con.confrelid AND ta.attnum = ANY(con.confkey)
      WHERE sn.nspname = $1 AND sc.relname = $2 AND sa.attname = $3 AND con.contype = 'f'
      LIMIT 1
      `,
      [schema, table, column],
    );
    if (fkRes.rows.length === 0) {
      throw Object.assign(new Error(`Column "${column}" is not a foreign key`), { statusCode: 404 });
    }
    const fk = fkRes.rows[0];
    const rowRes = await pool.query(
      `SELECT * FROM ${qualifiedName(fk.target_schema, fk.target_table)} WHERE ${quoteIdent(fk.target_column)} = $1 LIMIT 1`,
      [value],
    );
    return {
      targetSchema: String(fk.target_schema),
      targetTable: String(fk.target_table),
      targetColumn: String(fk.target_column),
      row: rowRes.rows[0] ?? null,
    };
  }

  async importRowsTransactional(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    rows: Record<string, unknown>[],
  ) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    if (!rows.length) {
      throw Object.assign(new Error('No rows provided to import'), { statusCode: 400 });
    }
    const meta = await this.getTableMeta(conn, schema, table);
    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let insertedCount = 0;
      for (let i = 0; i < rows.length; i++) {
        const built = buildInsertRowQuery(schema, table, meta.allowedMap, rows[i]);
        try {
          await client.query(built.sql, built.params);
          insertedCount++;
        } catch (rowErr) {
          throw Object.assign(
            new Error(`Row ${i + 1} failed: ${rowErr instanceof Error ? rowErr.message : 'insert error'}`),
            { statusCode: 400 },
          );
        }
      }
      await client.query('COMMIT');
      return { insertedCount };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async broadcastQuery(conns: ConnectionWithSecret[], sqlText: string) {
    const results = await Promise.all(
      conns.map(async (conn) => {
        const start = performance.now();
        try {
          const exec = await this.executeSql(
            { ...conn, isReadOnly: true },
            sqlText,
          );
          const first = exec.results[0];
          return {
            connectionId: conn.id,
            connectionName: conn.name,
            environment: conn.environment,
            colorTag: conn.colorTag,
            ok: true,
            executionMs: Math.round((performance.now() - start) * 100) / 100,
            rowCount: first?.rowCount ?? 0,
            columns: first?.columns ?? [],
            rows: first?.rows ?? [],
          };
        } catch (err) {
          return {
            connectionId: conn.id,
            connectionName: conn.name,
            environment: conn.environment,
            colorTag: conn.colorTag,
            ok: false,
            executionMs: Math.round((performance.now() - start) * 100) / 100,
            rowCount: 0,
            columns: [],
            rows: [],
            error: err instanceof Error ? err.message : 'Query failed',
          };
        }
      }),
    );

    const okResults = results.filter((r) => r.ok);
    const colSigs = okResults.map((r) => r.columns.map((c) => c.name).join(','));
    const rowCounts = okResults.map((r) => r.rowCount);
    return {
      results,
      drift: {
        schemaMismatch: new Set(colSigs).size > 1,
        rowCountMismatch: new Set(rowCounts).size > 1,
        anyError: results.some((r) => !r.ok),
      },
    };
  }

  async addColumn(conn: ConnectionWithSecret, schema: string, table: string, spec: AddColumnSpec) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const statements = buildAddColumnSql(schema, table, spec);
    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const stmt of statements) {
        await client.query(stmt);
      }
      await client.query('COMMIT');
      this.invalidateConnectionCache(conn.id);
      return { statements };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async alterColumn(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    columnName: string,
    spec: AlterColumnSpec,
  ) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const meta = await this.getTableMeta(conn, schema, table, true);
    const existing = meta.columns.find((c) => c.name === columnName);
    if (!existing) {
      throw Object.assign(new Error(`Column "${columnName}" not found on "${schema}"."${table}"`), {
        statusCode: 404,
      });
    }
    const statements = buildAlterColumnSql(
      schema,
      table,
      {
        name: existing.name,
        dataType: existing.dataType,
        isNullable: existing.isNullable,
        defaultValue: existing.defaultValue,
        comment: existing.comment,
      },
      spec,
    );
    if (statements.length === 0) {
      return { statements: [] };
    }
    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const stmt of statements) {
        await client.query(stmt);
      }
      await client.query('COMMIT');
      this.invalidateConnectionCache(conn.id);
      return { statements };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async dropColumn(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    columnName: string,
    cascade = false,
  ) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const sql = buildDropColumnSql(schema, table, columnName, cascade);
    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
      this.invalidateConnectionCache(conn.id);
      return { sql };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async bulkUpdateColumn(
    conn: ConnectionWithSecret,
    schema: string,
    table: string,
    primaryKeys: Record<string, unknown>[],
    column: string,
    value: unknown,
  ) {
    if (conn.isReadOnly) {
      throw Object.assign(new Error('Connection is marked read-only'), { statusCode: 403 });
    }
    const meta = await this.getTableMeta(conn, schema, table);
    const { sql, params } = buildBulkUpdateColumnQuery(
      schema,
      table,
      meta.allowedMap,
      meta.primaryKeys,
      primaryKeys,
      column,
      value,
    );
    const pool = this.getPool(conn);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(sql, params);
      await client.query('COMMIT');
      return { updatedCount: res.rowCount ?? 0, rows: res.rows, sql };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}
