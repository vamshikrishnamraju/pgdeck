export function formatDisplayNumeric(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : String(value);
  }
  if (typeof value !== 'string') return String(value ?? '');
  if (!/^-?\d+\.\d+$/.test(value)) return value;
  const trimmed = value.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

export function extractQueryParams(sql: string): string[] {
  const regex = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
  const seen = new Set<string>();
  const ordered: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sql)) !== null) {
    const name = match[1];
    if (!seen.has(name)) {
      seen.add(name);
      ordered.push(name);
    }
  }
  return ordered;
}

export function interpolateQueryParams(sql: string, values: Record<string, string>): string {
  return sql.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (full, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? values[name] : full,
  );
}

export interface RowDiffResult {
  addedKeys: string[];
  addedRows: Record<string, unknown>[];
  removedRows: Record<string, unknown>[];
  modifiedCells: Record<string, Record<string, { before: unknown; after: unknown }>>;
  unchangedCount: number;
  totalChangedCells: number;
}

function buildRowKey(row: Record<string, unknown>, pkCols: string[], idx: number): string {
  if (pkCols.length > 0 && pkCols.every((c) => c in row)) {
    return pkCols.map((c) => String(row[c] ?? '')).join('::');
  }
  return `row-${idx}`;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (typeof a === 'object' || typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return String(a) === String(b);
}

export function computeRowDiff(
  beforeRows: Record<string, unknown>[],
  afterRows: Record<string, unknown>[],
  primaryKeys: string[],
): RowDiffResult {
  const beforeMap = new Map<string, Record<string, unknown>>();
  beforeRows.forEach((row, idx) => beforeMap.set(buildRowKey(row, primaryKeys, idx), row));

  const afterKeys = new Set<string>();
  const addedKeys: string[] = [];
  const addedRows: Record<string, unknown>[] = [];
  const modifiedCells: Record<string, Record<string, { before: unknown; after: unknown }>> = {};
  let unchangedCount = 0;
  let totalChangedCells = 0;

  afterRows.forEach((afterRow, idx) => {
    const key = buildRowKey(afterRow, primaryKeys, idx);
    afterKeys.add(key);
    const beforeRow = beforeMap.get(key);
    if (!beforeRow) {
      addedKeys.push(key);
      addedRows.push(afterRow);
      return;
    }

    const colSet = new Set([...Object.keys(beforeRow), ...Object.keys(afterRow)]);
    const rowChanges: Record<string, { before: unknown; after: unknown }> = {};
    for (const col of colSet) {
      if (!valuesEqual(beforeRow[col], afterRow[col])) {
        rowChanges[col] = { before: beforeRow[col], after: afterRow[col] };
        totalChangedCells++;
      }
    }
    if (Object.keys(rowChanges).length > 0) {
      modifiedCells[key] = rowChanges;
    } else {
      unchangedCount++;
    }
  });

  const removedRows: Record<string, unknown>[] = [];
  for (const [key, row] of beforeMap.entries()) {
    if (!afterKeys.has(key)) {
      removedRows.push(row);
    }
  }

  return {
    addedKeys,
    addedRows,
    removedRows,
    modifiedCells,
    unchangedCount,
    totalChangedCells,
  };
}

export interface ColumnProfile {
  column: string;
  totalCount: number;
  nullCount: number;
  nullPct: number;
  distinctCount: number;
  isNumeric: boolean;
  min?: number;
  max?: number;
  avg?: number;
  histogram: Array<{ label: string; count: number; pct: number }>;
  topValues: Array<{ value: string; count: number; pct: number }>;
}

export function computeColumnProfile(rows: Record<string, unknown>[], column: string): ColumnProfile {
  const totalCount = rows.length;
  let nullCount = 0;
  const nonNull: unknown[] = [];
  const freq = new Map<string, number>();

  for (const r of rows) {
    const v = r[column];
    if (v === null || v === undefined || v === '') {
      nullCount++;
      continue;
    }
    nonNull.push(v);
    const key = typeof v === 'object' ? JSON.stringify(v) : String(v);
    freq.set(key, (freq.get(key) ?? 0) + 1);
  }

  const nullPct = totalCount === 0 ? 0 : Math.round((nullCount / totalCount) * 1000) / 10;
  const distinctCount = freq.size;

  const topValues = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([value, count]) => ({
      value,
      count,
      pct: totalCount === 0 ? 0 : Math.round((count / totalCount) * 1000) / 10,
    }));

  const numericVals = nonNull
    .map((v) => (typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN))
    .filter((n) => Number.isFinite(n));

  const isNumeric = nonNull.length > 0 && numericVals.length === nonNull.length;
  let min: number | undefined;
  let max: number | undefined;
  let avg: number | undefined;
  let histogram: Array<{ label: string; count: number; pct: number }> = [];

  if (isNumeric) {
    min = Math.min(...numericVals);
    max = Math.max(...numericVals);
    avg = Math.round((numericVals.reduce((s, n) => s + n, 0) / numericVals.length) * 100) / 100;

    const bucketCount = Math.min(8, Math.max(2, distinctCount));
    const span = max - min;
    if (span === 0) {
      histogram = [{ label: formatDisplayNumeric(min), count: numericVals.length, pct: 100 }];
    } else {
      const counts = new Array<number>(bucketCount).fill(0);
      for (const n of numericVals) {
        const idx = Math.min(bucketCount - 1, Math.floor(((n - min) / span) * bucketCount));
        counts[idx]++;
      }
      histogram = counts.map((count, i) => {
        const start = min! + (span / bucketCount) * i;
        return {
          label: Number.isInteger(start) ? String(start) : start.toFixed(1),
          count,
          pct: Math.round((count / numericVals.length) * 1000) / 10,
        };
      });
    }
  }

  return { column, totalCount, nullCount, nullPct, distinctCount, isNumeric, min, max, avg, histogram, topValues };
}

export function parseCsvText(raw: string): { headers: string[]; rows: Record<string, string>[] } {
  const text = raw.trim();
  if (!text) return { headers: [], rows: [] };

  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.length > 0)) {
    records.push(row);
  }

  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0].map((h) => h.trim());
  const rows = records.slice(1).map((cols) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = cols[i] ?? '';
    });
    return obj;
  });

  return { headers, rows };
}

export interface ExplainGutterAnnotation {
  lineNumber: number;
  severity: 'error' | 'warning' | 'info';
  nodeType: string;
  relation?: string;
  actualMs: number;
  message: string;
  suggestion?: string;
}

export function extractExplainAnnotations(
  planRoot: Record<string, unknown>,
  sqlText: string,
): ExplainGutterAnnotation[] {
  const annotations: ExplainGutterAnnotation[] = [];
  const lines = sqlText.split('\n');
  const maxTime = Number(planRoot['Execution Time'] ?? 0);

  const findLineForRelation = (rel: string): number => {
    const lower = rel.toLowerCase();
    const idx = lines.findIndex((ln) => new RegExp(`\\b${lower}\\b`, 'i').test(ln));
    return idx >= 0 ? idx + 1 : 1;
  };

  const walk = (node: Record<string, unknown> | undefined) => {
    if (!node) return;
    const nodeType = String(node['Node Type'] ?? '');
    const relation = node['Relation Name'] ? String(node['Relation Name']) : undefined;
    const actualMs = Number(node['Actual Total Time'] ?? 0);
    const filter = node['Filter'] ? String(node['Filter']) : undefined;

    if (nodeType === 'Seq Scan' && relation) {
      const colMatch = filter?.match(/\(([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=|!=|<|>|<=|>=|~~)/);
      const suggestedCol = colMatch?.[1];
      annotations.push({
        lineNumber: findLineForRelation(relation),
        severity: maxTime > 0 && actualMs / maxTime > 0.7 ? 'warning' : 'warning',
        nodeType,
        relation,
        actualMs,
        message: `Seq Scan on ${relation} (${actualMs.toFixed(2)} ms)${filter ? ` · Filter: ${filter}` : ''}`,
        suggestion: suggestedCol
          ? `CREATE INDEX idx_${relation}_${suggestedCol} ON ${relation}(${suggestedCol});`
          : undefined,
      });
    } else if (nodeType === 'Nested Loop' && actualMs > 5) {
      annotations.push({
        lineNumber: 1,
        severity: 'error',
        nodeType,
        actualMs,
        message: `Slow Nested Loop (${actualMs.toFixed(2)} ms)`,
      });
    }

    const children = node['Plans'];
    if (Array.isArray(children)) {
      for (const child of children) {
        walk(child as Record<string, unknown>);
      }
    }
  };

  walk(planRoot['Plan'] as Record<string, unknown> | undefined);
  return annotations;
}
