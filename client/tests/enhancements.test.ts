import { describe, it, expect } from 'vitest';
import {
  formatDisplayNumeric,
  extractQueryParams,
  interpolateQueryParams,
  computeRowDiff,
  computeColumnProfile,
  parseCsvText,
  extractExplainAnnotations,
} from '../src/utils/analyticsUtils';

describe('formatDisplayNumeric', () => {
  it('trims excessive trailing decimal zeros from PostgreSQL numeric strings', () => {
    expect(formatDisplayNumeric('6200.0000000000000000')).toBe('6200');
    expect(formatDisplayNumeric('480.50000')).toBe('480.5');
    expect(formatDisplayNumeric('0.00000000')).toBe('0');
    expect(formatDisplayNumeric('-12.3400')).toBe('-12.34');
    expect(formatDisplayNumeric('199.95')).toBe('199.95');
    expect(formatDisplayNumeric(42)).toBe('42');
    expect(formatDisplayNumeric('hello.00')).toBe('hello.00');
    expect(formatDisplayNumeric('INV-10001')).toBe('INV-10001');
  });
});

describe('parameterized query templates', () => {
  it('extracts unique {{param}} placeholders ignoring single braces', () => {
    const sql = `SELECT * FROM orders WHERE org_id = {{org_id}} AND total >= {{min_amt}} AND status = 'paid' AND payload @> '{"a":1}'::jsonb AND org_id = {{org_id}};`;
    expect(extractQueryParams(sql)).toEqual(['org_id', 'min_amt']);
  });

  it('interpolates parameters cleanly without mutating unrelated SQL', () => {
    const sql = 'SELECT * FROM orders WHERE org_id = {{org_id}} AND note = {{note}} LIMIT 10;';
    expect(interpolateQueryParams(sql, { org_id: '4', note: "'urgent'" })).toBe(
      "SELECT * FROM orders WHERE org_id = 4 AND note = 'urgent' LIMIT 10;",
    );
  });
});

describe('computeRowDiff (Auto-refresh & Snapshot A↔B)', () => {
  it('computes exact added, removed, modified cells, and unchanged counts using PK', () => {
    const before = [
      { id: 1, name: 'Alpha', price: 10 },
      { id: 2, name: 'Beta', price: 20 },
      { id: 3, name: 'Gamma', price: 30 },
    ];
    const after = [
      { id: 1, name: 'Alpha', price: 10 },
      { id: 2, name: 'Beta Pro', price: 25 },
      { id: 4, name: 'Delta', price: 40 },
    ];

    const diff = computeRowDiff(before, after, ['id']);
    expect(diff.addedKeys).toEqual(['4']);
    expect(diff.removedRows).toEqual([{ id: 3, name: 'Gamma', price: 30 }]);
    expect(diff.modifiedCells).toEqual({
      '2': {
        name: { before: 'Beta', after: 'Beta Pro' },
        price: { before: 20, after: 25 },
      },
    });
    expect(diff.unchangedCount).toBe(1);
    expect(diff.totalChangedCells).toBe(2);
  });
});

describe('computeColumnProfile (Zero-query stats & histogram)', () => {
  it('computes exact null %, distinct count, min/max/avg, and histogram bins for numeric column', () => {
    const rows = [
      { amount: 10 },
      { amount: 20 },
      { amount: 30 },
      { amount: 40 },
      { amount: null },
    ];
    const prof = computeColumnProfile(rows, 'amount');
    expect(prof.totalCount).toBe(5);
    expect(prof.nullCount).toBe(1);
    expect(prof.nullPct).toBe(20);
    expect(prof.distinctCount).toBe(4);
    expect(prof.isNumeric).toBe(true);
    expect(prof.min).toBe(10);
    expect(prof.max).toBe(40);
    expect(prof.avg).toBe(25);
    expect(prof.histogram.length).toBeGreaterThanOrEqual(2);
    expect(prof.histogram.reduce((s, b) => s + b.count, 0)).toBe(4);
  });

  it('computes top categorical values sorted descending by frequency', () => {
    const rows = [
      { status: 'delivered' },
      { status: 'delivered' },
      { status: 'delivered' },
      { status: 'pending' },
      { status: 'cancelled' },
    ];
    const prof = computeColumnProfile(rows, 'status');
    expect(prof.isNumeric).toBe(false);
    expect(prof.distinctCount).toBe(3);
    expect(prof.topValues[0]).toEqual({ value: 'delivered', count: 3, pct: 60 });
    expect(prof.topValues[1]).toEqual({ value: 'pending', count: 1, pct: 20 });
  });
});

describe('parseCsvText (Drag-and-drop CSV importer)', () => {
  it('parses quoted fields, escaped quotes, CRLF lines, and coerces booleans/numbers', () => {
    const csv = 'sku,name,price,is_published\r\n"PG-1","Node, ""Pro""",199.5,true\r\n"PG-2","Basic Node",49,false\r\n';
    const parsed = parseCsvText(csv);
    expect(parsed.headers).toEqual(['sku', 'name', 'price', 'is_published']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      sku: 'PG-1',
      name: 'Node, "Pro"',
      price: '199.5',
      is_published: 'true',
    });
    expect(parsed.rows[1].price).toBe('49');
  });

  it('returns empty headers and rows on empty input', () => {
    expect(parseCsvText('   ')).toEqual({ headers: [], rows: [] });
  });
});

describe('extractExplainAnnotations (CodeMirror gutter heatmap)', () => {
  it('extracts Seq Scan warnings with suggested CREATE INDEX SQL', () => {
    const plan = {
      'Execution Time': 14.2,
      Plan: {
        'Node Type': 'Seq Scan',
        'Relation Name': 'orders',
        'Actual Total Time': 12.5,
        'Actual Rows': 150,
        'Plan Rows': 10,
        Filter: "(status = 'delivered'::order_status)",
      },
    };
    const sql = "SELECT *\nFROM public.orders\nWHERE status = 'delivered';";
    const annotations = extractExplainAnnotations(plan, sql);
    expect(annotations).toHaveLength(1);
    expect(annotations[0].lineNumber).toBe(2);
    expect(annotations[0].severity).toBe('warning');
    expect(annotations[0].suggestion).toContain('CREATE INDEX idx_orders_status ON orders(status);');
  });
});
