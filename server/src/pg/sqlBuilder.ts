export interface SortSpec {
  id: string;
  desc: boolean;
}

export interface FilterSpec {
  id: string;
  value?: unknown;
}

export interface SelectRowsOptions {
  schema: string;
  table: string;
  allowedColumns: Map<string, string>;
  page: number;
  pageSize: number;
  sorting: SortSpec[];
  filters: FilterSpec[];
  globalFilter?: string;
}

export function quoteIdent(identifier: string): string {
  if (!identifier || identifier.includes('\0')) {
    throw new Error('Invalid SQL identifier');
  }
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function qualifiedName(schema: string, name: string): string {
  return `${quoteIdent(schema)}.${quoteIdent(name)}`;
}

const NUMERIC_TYPES = new Set([
  'smallint',
  'integer',
  'bigint',
  'decimal',
  'numeric',
  'real',
  'double precision',
  'smallserial',
  'serial',
  'bigserial',
  'int2',
  'int4',
  'int8',
  'float4',
  'float8',
]);

function isNumericType(pgType: string): boolean {
  const normalized = pgType.toLowerCase().trim();
  return NUMERIC_TYPES.has(normalized) || normalized.startsWith('numeric(') || normalized.startsWith('decimal(');
}

export function buildSelectRowsQuery(options: SelectRowsOptions): {
  dataSql: string;
  dataParams: unknown[];
  countSql: string;
  countParams: unknown[];
  previewSql: string;
} {
  const { schema, table, allowedColumns, sorting, filters, globalFilter } = options;
  const page = Math.max(0, Math.floor(options.page));
  const pageSize = Math.min(500, Math.max(1, Math.floor(options.pageSize)));
  const offset = page * pageSize;

  const target = qualifiedName(schema, table);
  const whereClauses: string[] = [];
  const params: unknown[] = [];

  for (const filter of filters) {
    const colType = allowedColumns.get(filter.id);
    if (!colType) continue;
    const raw = filter.value;
    if (raw === undefined || raw === null) continue;
    const strVal = String(raw).trim();
    if (!strVal) continue;

    const colIdent = quoteIdent(filter.id);
    const lower = strVal.toLowerCase();

    if (lower === 'is null' || lower === 'null') {
      whereClauses.push(`${colIdent} IS NULL`);
      continue;
    }
    if (lower === 'is not null' || lower === '!null') {
      whereClauses.push(`${colIdent} IS NOT NULL`);
      continue;
    }

    const opMatch = strVal.match(/^(>=|<=|!=|=|>|<)\s*(.+)$/);
    if (opMatch) {
      const [, op, operand] = opMatch;
      if (isNumericType(colType) && !Number.isNaN(Number(operand))) {
        params.push(Number(operand));
        whereClauses.push(`${colIdent} ${op} $${params.length}`);
      } else {
        params.push(operand);
        whereClauses.push(`${colIdent}::text ${op} $${params.length}`);
      }
      continue;
    }

    params.push(`%${strVal}%`);
    whereClauses.push(`${colIdent}::text ILIKE $${params.length}`);
  }

  const trimmedGlobal = globalFilter?.trim();
  if (trimmedGlobal && allowedColumns.size > 0) {
    params.push(`%${trimmedGlobal}%`);
    const paramRef = `$${params.length}`;
    const orParts = Array.from(allowedColumns.keys()).map((col) => `${quoteIdent(col)}::text ILIKE ${paramRef}`);
    whereClauses.push(`(${orParts.join(' OR ')})`);
  }

  const whereSql = whereClauses.length > 0 ? ` WHERE ${whereClauses.join(' AND ')}` : '';
  const orderParts = sorting
    .filter((s) => allowedColumns.has(s.id))
    .map((s) => `${quoteIdent(s.id)} ${s.desc ? 'DESC' : 'ASC'}`);
  const orderSql = orderParts.length > 0 ? ` ORDER BY ${orderParts.join(', ')}` : '';

  const countParams = [...params];
  const countSql = `SELECT COUNT(*)::bigint AS total FROM ${target}${whereSql}`;

  const dataParams = [...params, pageSize, offset];
  const dataSql = `SELECT *, COUNT(*) OVER()::bigint AS "__pgdeck_total_count" FROM ${target}${whereSql}${orderSql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;

  const previewSql = `SELECT * FROM ${target}${whereSql}${orderSql} LIMIT ${pageSize} OFFSET ${offset}`;

  return { dataSql, dataParams, countSql, countParams, previewSql };
}

function serializeValueForPg(value: unknown, pgType: string): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const normalized = pgType.toLowerCase();
  if ((normalized === 'json' || normalized === 'jsonb') && typeof value === 'object') {
    return JSON.stringify(value);
  }
  if (normalized.endsWith('[]') && typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return trimmed;
      }
    }
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return trimmed;
    }
    return trimmed ? trimmed.split(',').map((s) => s.trim()) : [];
  }
  return value;
}

export function buildInsertRowQuery(
  schema: string,
  table: string,
  allowedColumns: Map<string, string>,
  rowData: Record<string, unknown>,
): { sql: string; params: unknown[] } {
  const columns: string[] = [];
  const params: unknown[] = [];

  for (const [key, value] of Object.entries(rowData)) {
    const pgType = allowedColumns.get(key);
    if (!pgType || value === undefined) continue;
    columns.push(quoteIdent(key));
    params.push(serializeValueForPg(value, pgType));
  }

  const target = qualifiedName(schema, table);
  if (columns.length === 0) {
    return { sql: `INSERT INTO ${target} DEFAULT VALUES RETURNING *`, params: [] };
  }

  const placeholders = params.map((_, idx) => `$${idx + 1}`).join(', ');
  return {
    sql: `INSERT INTO ${target} (${columns.join(', ')}) VALUES (${placeholders}) RETURNING *`,
    params,
  };
}

export function buildUpdateRowQuery(
  schema: string,
  table: string,
  allowedColumns: Map<string, string>,
  primaryKey: Record<string, unknown>,
  changes: Record<string, unknown>,
): { sql: string; params: unknown[] } {
  const pkEntries = Object.entries(primaryKey).filter(([k, v]) => allowedColumns.has(k) && v !== undefined);
  if (pkEntries.length === 0) {
    throw new Error('Cannot update row without primary key values');
  }

  const setClauses: string[] = [];
  const params: unknown[] = [];

  for (const [key, value] of Object.entries(changes)) {
    const pgType = allowedColumns.get(key);
    if (!pgType || value === undefined) continue;
    params.push(serializeValueForPg(value, pgType));
    setClauses.push(`${quoteIdent(key)} = $${params.length}`);
  }

  if (setClauses.length === 0) {
    throw new Error('No valid columns provided to update');
  }

  const whereClauses = pkEntries.map(([key, value]) => {
    const pgType = allowedColumns.get(key)!;
    params.push(serializeValueForPg(value, pgType));
    return `${quoteIdent(key)} = $${params.length}`;
  });

  const target = qualifiedName(schema, table);
  return {
    sql: `UPDATE ${target} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')} RETURNING *`,
    params,
  };
}

export function buildDeleteRowsQuery(
  schema: string,
  table: string,
  allowedColumns: Map<string, string>,
  primaryKeyColumns: string[],
  rows: Record<string, unknown>[],
): { sql: string; params: unknown[] } {
  if (primaryKeyColumns.length === 0 || primaryKeyColumns.some((c) => !allowedColumns.has(c))) {
    throw new Error('Valid primary key columns are required to delete rows');
  }
  if (rows.length === 0) {
    throw new Error('At least one row must be specified to delete');
  }

  const params: unknown[] = [];
  const tuples: string[] = [];

  for (const row of rows) {
    const conds = primaryKeyColumns.map((col) => {
      if (!(col in row) || row[col] === undefined) {
        throw new Error(`Missing primary key value for column "${col}"`);
      }
      params.push(serializeValueForPg(row[col], allowedColumns.get(col)!));
      return `${quoteIdent(col)} = $${params.length}`;
    });
    tuples.push(`(${conds.join(' AND ')})`);
  }

  const target = qualifiedName(schema, table);
  return {
    sql: `DELETE FROM ${target} WHERE (${tuples.join(' OR ')}) RETURNING *`,
    params,
  };
}

export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag: string | null = null;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }

    if (inBlockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    if (dollarTag) {
      if (sql.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length;
        dollarTag = null;
        continue;
      }
      current += ch;
      i++;
      continue;
    }

    if (inSingle) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i++;
      continue;
    }

    if (inDouble) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i++;
      continue;
    }

    if (ch === '-' && next === '-') {
      current += '--';
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === '/' && next === '*') {
      current += '/*';
      inBlockComment = true;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      current += ch;
      i++;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      current += ch;
      i++;
      continue;
    }

    if (ch === '$') {
      const match = sql.slice(i).match(/^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/);
      if (match) {
        dollarTag = match[0];
        current += dollarTag;
        i += dollarTag.length;
        continue;
      }
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function stripSqlCommentsAndStrings(sql: string): string {
  return sql
    .replace(/--.*$/gm, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''");
}

export function detectDestructiveSql(sql: string): { destructive: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const statements = splitSqlStatements(sql);

  for (const stmt of statements) {
    const clean = stripSqlCommentsAndStrings(stmt).replace(/\s+/g, ' ').trim();
    if (/^DROP\s+/i.test(clean)) {
      reasons.push('Contains DROP statement');
    } else if (/^TRUNCATE\s+/i.test(clean)) {
      reasons.push('Contains TRUNCATE statement');
    } else if (/^DELETE\s+FROM\s+/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      reasons.push('DELETE without WHERE clause');
    } else if (/^UPDATE\s+\S+\s+SET\b/i.test(clean) && !/\bWHERE\b/i.test(clean)) {
      reasons.push('UPDATE without WHERE clause');
    }
  }

  return { destructive: reasons.length > 0, reasons: Array.from(new Set(reasons)) };
}

export interface AddColumnSpec {
  name: string;
  dataType: string;
  isNullable: boolean;
  defaultValue?: string | null;
  comment?: string | null;
}

export interface AlterColumnTarget {
  name: string;
  dataType: string;
  isNullable: boolean;
  defaultValue: string | null;
  comment: string | null;
}

export interface AlterColumnSpec {
  name?: string;
  dataType?: string;
  usingExpression?: string | null;
  isNullable?: boolean;
  defaultValue?: string | null;
  comment?: string | null;
}

const SAFE_PG_TYPE_RE = /^[A-Za-z_][A-Za-z0-9_.\s(),"]*(\[\])*$/;

function assertSafePgType(dataType: string): string {
  const trimmed = dataType.trim();
  if (!trimmed || trimmed.includes(';') || trimmed.includes('--') || !SAFE_PG_TYPE_RE.test(trimmed)) {
    throw new Error(`Invalid PostgreSQL data type: "${dataType}"`);
  }
  return trimmed;
}

function assertSafeExpr(expr: string, label: string): string {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.includes(';') || trimmed.includes('--')) {
    throw new Error(`Invalid SQL ${label} expression`);
  }
  return trimmed;
}

function quoteLiteral(text: string): string {
  return `'${text.replaceAll("'", "''")}'`;
}

export function buildAddColumnSql(schema: string, table: string, spec: AddColumnSpec): string[] {
  const target = qualifiedName(schema, table);
  const colIdent = quoteIdent(spec.name.trim());
  const safeType = assertSafePgType(spec.dataType);

  const parts = [`ALTER TABLE ${target} ADD COLUMN ${colIdent} ${safeType}`];
  if (!spec.isNullable) parts.push('NOT NULL');
  if (spec.defaultValue !== undefined && spec.defaultValue !== null && spec.defaultValue.trim() !== '') {
    parts.push(`DEFAULT ${assertSafeExpr(spec.defaultValue, 'default')}`);
  }

  const stmts = [parts.join(' ')];
  if (spec.comment !== undefined && spec.comment !== null && spec.comment.trim() !== '') {
    stmts.push(`COMMENT ON COLUMN ${target}.${colIdent} IS ${quoteLiteral(spec.comment.trim())}`);
  }
  return stmts;
}

export function buildAlterColumnSql(
  schema: string,
  table: string,
  existing: AlterColumnTarget,
  next: AlterColumnSpec,
): string[] {
  const target = qualifiedName(schema, table);
  const oldIdent = quoteIdent(existing.name);
  const nextName = next.name?.trim() ? next.name.trim() : existing.name;
  const newIdent = quoteIdent(nextName);
  const stmts: string[] = [];

  if (next.dataType !== undefined && next.dataType.trim() !== '' && next.dataType.trim().toLowerCase() !== existing.dataType.trim().toLowerCase()) {
    const safeType = assertSafePgType(next.dataType);
    const usingClause =
      next.usingExpression && next.usingExpression.trim() !== ''
        ? ` USING ${assertSafeExpr(next.usingExpression, 'USING')}`
        : '';
    stmts.push(`ALTER TABLE ${target} ALTER COLUMN ${oldIdent} TYPE ${safeType}${usingClause}`);
  }

  if (next.isNullable !== undefined && next.isNullable !== existing.isNullable) {
    stmts.push(
      `ALTER TABLE ${target} ALTER COLUMN ${oldIdent} ${next.isNullable ? 'DROP NOT NULL' : 'SET NOT NULL'}`,
    );
  }

  if (next.defaultValue !== undefined) {
    const cleanNext = (next.defaultValue ?? '').trim();
    const cleanPrev = (existing.defaultValue ?? '').trim();
    if (cleanNext !== cleanPrev) {
      if (cleanNext === '') {
        stmts.push(`ALTER TABLE ${target} ALTER COLUMN ${oldIdent} DROP DEFAULT`);
      } else {
        stmts.push(`ALTER TABLE ${target} ALTER COLUMN ${oldIdent} SET DEFAULT ${assertSafeExpr(cleanNext, 'default')}`);
      }
    }
  }

  if (nextName !== existing.name) {
    stmts.push(`ALTER TABLE ${target} RENAME COLUMN ${oldIdent} TO ${newIdent}`);
  }

  if (next.comment !== undefined) {
    const cleanNext = (next.comment ?? '').trim();
    const cleanPrev = (existing.comment ?? '').trim();
    if (cleanNext !== cleanPrev) {
      stmts.push(
        cleanNext === ''
          ? `COMMENT ON COLUMN ${target}.${newIdent} IS NULL`
          : `COMMENT ON COLUMN ${target}.${newIdent} IS ${quoteLiteral(cleanNext)}`,
      );
    }
  }

  return stmts;
}

export function buildDropColumnSql(schema: string, table: string, column: string, cascade = false): string {
  return `ALTER TABLE ${qualifiedName(schema, table)} DROP COLUMN ${quoteIdent(column)}${cascade ? ' CASCADE' : ''}`;
}

export function buildBulkUpdateColumnQuery(
  schema: string,
  table: string,
  allowedColumns: Map<string, string>,
  primaryKeyColumns: string[],
  rows: Record<string, unknown>[],
  column: string,
  value: unknown,
): { sql: string; params: unknown[] } {
  const colType = allowedColumns.get(column);
  if (!colType) {
    throw new Error(`Unknown column: "${column}"`);
  }
  if (primaryKeyColumns.length === 0 || primaryKeyColumns.some((c) => !allowedColumns.has(c))) {
    throw new Error('Valid primary key columns are required for bulk update');
  }
  if (rows.length === 0) {
    throw new Error('At least one row must be specified for bulk update');
  }

  const params: unknown[] = [serializeValueForPg(value, colType)];
  const tuples = rows.map((row) => {
    const conds = primaryKeyColumns.map((pk) => {
      if (!(pk in row) || row[pk] === undefined) {
        throw new Error(`Missing primary key value for column "${pk}"`);
      }
      params.push(serializeValueForPg(row[pk], allowedColumns.get(pk)!));
      return `${quoteIdent(pk)} = $${params.length}`;
    });
    return `(${conds.join(' AND ')})`;
  });

  return {
    sql: `UPDATE ${qualifiedName(schema, table)} SET ${quoteIdent(column)} = $1 WHERE (${tuples.join(' OR ')}) RETURNING *`,
    params,
  };
}
