import type { AutoRefreshInterval, WorkspaceLayout } from '../types';

export const AUTO_REFRESH_OPTIONS: Array<{ value: AutoRefreshInterval; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 5, label: '5s' },
  { value: 10, label: '10s' },
  { value: 20, label: '20s' },
  { value: 25, label: '25s' },
];

export function shouldTriggerAutoRefresh(opts: {
  intervalSec: AutoRefreshInterval;
  isEditing: boolean;
  isLoading: boolean;
  hasConnection: boolean;
}): boolean {
  return opts.intervalSec > 0 && !opts.isEditing && !opts.isLoading && opts.hasConnection;
}

export function reorderArray<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= list.length || toIndex >= list.length) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface LayoutPreset {
  id: 'classic' | 'side-by-side' | 'focus-grid' | 'focus-sql';
  label: string;
  description: string;
  layout: Partial<WorkspaceLayout>;
}

export const LAYOUT_PRESETS: LayoutPreset[] = [
  {
    id: 'classic',
    label: 'Classic IDE',
    description: 'Left Explorer · SQL Top · Grid Bottom',
    layout: {
      explorerPosition: 'left',
      explorerVisible: true,
      explorerWidth: 256,
      splitDirection: 'vertical',
      editorFirst: true,
      editorSizePct: 44,
    },
  },
  {
    id: 'side-by-side',
    label: 'Side-by-Side',
    description: 'Left Explorer · SQL Left · Grid Right',
    layout: {
      explorerPosition: 'left',
      explorerVisible: true,
      explorerWidth: 240,
      splitDirection: 'horizontal',
      editorFirst: true,
      editorSizePct: 45,
    },
  },
  {
    id: 'focus-grid',
    label: 'Focus Grid',
    description: 'Maximum data grid real estate',
    layout: {
      explorerVisible: false,
      splitDirection: 'vertical',
      editorFirst: true,
      editorSizePct: 24,
    },
  },
  {
    id: 'focus-sql',
    label: 'Focus SQL',
    description: 'Expanded editor canvas for authoring',
    layout: {
      explorerVisible: true,
      explorerWidth: 230,
      splitDirection: 'vertical',
      editorFirst: true,
      editorSizePct: 68,
    },
  },
];

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function formatDurationMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms.toFixed(1)} ms`;
}

export function rowsToCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const escape = (val: unknown): string => {
    if (val === null || val === undefined) return '';
    const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replaceAll('"', '""')}"`;
    }
    return str;
  };
  return [
    columns.map(escape).join(','),
    ...rows.map((row) => columns.map((col) => escape(row[col])).join(',')),
  ].join('\n');
}

export function rowsToSqlInserts(
  schema: string,
  table: string,
  columns: string[],
  rows: Record<string, unknown>[],
): string {
  const q = (id: string) => `"${id.replaceAll('"', '""')}"`;
  const target = `${q(schema)}.${q(table)}`;
  const colList = columns.map(q).join(', ');

  const formatLiteral = (val: unknown): string => {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'number') return String(val);
    if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
    const raw = typeof val === 'object' ? JSON.stringify(val) : String(val);
    return `'${raw.replaceAll("'", "''")}'`;
  };

  return rows
    .map((row) => `INSERT INTO ${target} (${colList}) VALUES (${columns.map((c) => formatLiteral(row[c])).join(', ')});`)
    .join('\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
