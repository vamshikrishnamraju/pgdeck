import { describe, it, expect } from 'vitest';
import {
  AUTO_REFRESH_OPTIONS,
  shouldTriggerAutoRefresh,
  reorderArray,
  LAYOUT_PRESETS,
  rowsToCsv,
  rowsToSqlInserts,
  formatCellValue,
  formatDurationMs,
} from '../src/utils/workbenchUtils';

describe('workbench utilities', () => {
  it('provides exact auto-refresh intervals: Off, 5s, 10s, 20s, 25s', () => {
    expect(AUTO_REFRESH_OPTIONS.map((o) => o.value)).toEqual([0, 5, 10, 20, 25]);
  });

  it('pauses auto-refresh when editing, loading, or disconnected', () => {
    expect(shouldTriggerAutoRefresh({ intervalSec: 5, isEditing: false, isLoading: false, hasConnection: true })).toBe(true);
    expect(shouldTriggerAutoRefresh({ intervalSec: 0, isEditing: false, isLoading: false, hasConnection: true })).toBe(false);
    expect(shouldTriggerAutoRefresh({ intervalSec: 10, isEditing: true, isLoading: false, hasConnection: true })).toBe(false);
    expect(shouldTriggerAutoRefresh({ intervalSec: 20, isEditing: false, isLoading: true, hasConnection: true })).toBe(false);
    expect(shouldTriggerAutoRefresh({ intervalSec: 25, isEditing: false, isLoading: false, hasConnection: false })).toBe(false);
  });

  it('reorders tabs and panels cleanly via drag-and-drop index swap', () => {
    expect(reorderArray(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(reorderArray(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    expect(reorderArray(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('exposes layout presets for classic IDE, side-by-side, focus grid, and focus SQL', () => {
    expect(LAYOUT_PRESETS.map((p) => p.id)).toEqual(['classic', 'side-by-side', 'focus-grid', 'focus-sql']);
  });

  it('exports rows to properly escaped CSV and SQL INSERT statements', () => {
    const cols = ['id', 'name', 'meta', 'active'];
    const rows = [
      { id: 1, name: 'Acme, "Inc."', meta: { a: 1 }, active: true },
      { id: 2, name: null, meta: null, active: false },
    ];
    const csv = rowsToCsv(cols, rows);
    expect(csv).toContain('"Acme, ""Inc."""');
    expect(csv).toContain('2,,,false');

    const sql = rowsToSqlInserts('public', 'orgs', cols, rows);
    expect(sql).toContain('INSERT INTO "public"."orgs" ("id", "name", "meta", "active") VALUES (1, \'Acme, "Inc."\'');
    expect(sql).toContain('VALUES (2, NULL, NULL, FALSE);');
  });

  it('formats cells and durations compactly', () => {
    expect(formatCellValue(null)).toBe('NULL');
    expect(formatCellValue({ k: 'v' })).toBe('{"k":"v"}');
    expect(formatDurationMs(4.23)).toBe('4.2 ms');
    expect(formatDurationMs(1420)).toBe('1.42 s');
  });
});
