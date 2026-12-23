import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MaterialReactTable,
  useMaterialReactTable,
  type MRT_ColumnDef,
  type MRT_SortingState,
  type MRT_ColumnFiltersState,
  type MRT_PaginationState,
  type MRT_RowSelectionState,
  type MRT_DensityState,
  type MRT_VisibilityState,
  type MRT_ColumnPinningState,
} from 'material-react-table';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Menu,
  MenuItem,
  Popover,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import RefreshIcon from '@mui/icons-material/Refresh';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import KeyIcon from '@mui/icons-material/Key';
import LinkIcon from '@mui/icons-material/Link';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutline';
import DataObjectIcon from '@mui/icons-material/DataObject';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import type { AutoRefreshInterval, ColumnInfo } from '../types';
import {
  AUTO_REFRESH_OPTIONS,
  formatCellValue,
  formatDurationMs,
  rowsToCsv,
  rowsToSqlInserts,
  triggerFileDownload,
} from '../utils/workbenchUtils';
import {
  computeColumnProfile,
  computeRowDiff,
  formatDisplayNumeric,
  type ColumnProfile,
  type RowDiffResult,
} from '../utils/analyticsUtils';
import { api } from '../api';
import { SnapshotDiffDialog } from './SnapshotDiffDialog';
import { CsvImportDialog } from './CsvImportDialog';

interface DataGridMrtProps {
  rows: Record<string, unknown>[];
  columnsMeta: ColumnInfo[];
  primaryKeys: string[];
  totalCount: number;
  isEstimatedCount?: boolean;
  onRequestExactCount?: () => void;
  loading: boolean;
  executionMs?: number;
  generatedSql?: string;
  isEditable: boolean;
  manualMode?: boolean;
  connectionId?: string | null;
  schemaName?: string;
  tableName?: string;
  autoRefreshSeconds: AutoRefreshInterval;
  onAutoRefreshChange: (sec: AutoRefreshInterval) => void;
  onRefresh: () => void;
  onQueryChange?: (query: {
    page: number;
    pageSize: number;
    sorting: MRT_SortingState;
    filters: MRT_ColumnFiltersState;
    globalFilter: string;
  }) => void;
  onInsertRow?: (data: Record<string, unknown>) => Promise<void>;
  onUpdateRow?: (primaryKey: Record<string, unknown>, changes: Record<string, unknown>) => Promise<void>;
  onBulkUpdateColumn?: (primaryKeys: Record<string, unknown>[], column: string, value: unknown) => Promise<void>;
  onDeleteRows?: (primaryKeys: Record<string, unknown>[]) => Promise<void>;
  onOpenTable?: (schema: string, name: string, type: 'table') => void;
  initialUiState?: Record<string, unknown>;
  onUiStateChange?: (state: Record<string, unknown>) => void;
  onEditingChange?: (editing: boolean) => void;
  onNotify?: (msg: string, severity?: 'success' | 'error' | 'info') => void;
  compactHeader?: boolean;
}

function isNumericColType(dt: string): boolean {
  const n = dt.toLowerCase();
  return (
    n.includes('int') ||
    n.includes('numeric') ||
    n.includes('decimal') ||
    n.includes('double') ||
    n.includes('real') ||
    n.includes('serial') ||
    n === 'value'
  );
}

export const DataGridMrt: React.FC<DataGridMrtProps> = ({
  rows,
  columnsMeta,
  primaryKeys,
  totalCount,
  isEstimatedCount = false,
  onRequestExactCount,
  loading,
  executionMs,
  isEditable,
  manualMode = false,
  connectionId,
  schemaName = 'public',
  tableName = 'query_result',
  autoRefreshSeconds,
  onAutoRefreshChange,
  onRefresh,
  onQueryChange,
  onInsertRow,
  onUpdateRow,
  onBulkUpdateColumn,
  onDeleteRows,
  onOpenTable,
  initialUiState,
  onUiStateChange,
  onEditingChange,
  onNotify,
}) => {
  const [sorting, setSorting] = useState<MRT_SortingState>((initialUiState?.sorting as MRT_SortingState) ?? []);
  const [columnFilters, setColumnFilters] = useState<MRT_ColumnFiltersState>(
    (initialUiState?.columnFilters as MRT_ColumnFiltersState) ?? [],
  );
  const [globalFilter, setGlobalFilter] = useState<string>(String(initialUiState?.globalFilter ?? ''));
  const [pagination, setPagination] = useState<MRT_PaginationState>({
    pageIndex: 0,
    pageSize: Number(initialUiState?.pageSize ?? 25),
  });
  const [columnVisibility, setColumnVisibility] = useState<MRT_VisibilityState>(
    (initialUiState?.columnVisibility as MRT_VisibilityState) ?? {},
  );
  const [columnPinning, setColumnPinning] = useState<MRT_ColumnPinningState>(
    (initialUiState?.columnPinning as MRT_ColumnPinningState) ?? {},
  );
  const [density, setDensity] = useState<MRT_DensityState>((initialUiState?.density as MRT_DensityState) ?? 'compact');
  const [rowSelection, setRowSelection] = useState<MRT_RowSelectionState>({});

  // Insert / Edit / Delete / Bulk / Inline dialog state
  const [insertOpen, setInsertOpen] = useState(false);
  const [insertDraft, setInsertDraft] = useState<Record<string, string>>({});
  const [nullFlags, setNullFlags] = useState<Record<string, boolean>>({});
  const [editRow, setEditRow] = useState<Record<string, unknown> | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, unknown>>({});
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown>[] | null>(null);
  const [inlineCell, setInlineCell] = useState<{ rowId: string; pk: Record<string, unknown>; col: ColumnInfo; value: string } | null>(null);
  const [bulkEdit, setBulkEdit] = useState<{ pks: Record<string, unknown>[]; column: string; value: string; setNull: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  // Import CSV dialog
  const [importOpen, setImportOpen] = useState(false);

  // Cell inspector drawer
  const [inspectCell, setInspectCell] = useState<{ column: string; value: unknown } | null>(null);

  // Column stats profiler drawer (Zero-query profiling)
  const [colStats, setColStats] = useState<ColumnProfile | null>(null);

  // Snapshot Diff (A <-> B)
  const [snapshotA, setSnapshotA] = useState<{ rows: Record<string, unknown>[]; label: string } | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);
  const [activeDiff, setActiveDiff] = useState<RowDiffResult | null>(null);

  // Auto-Refresh Diff Heatmap
  const prevRowsRef = useRef<Record<string, unknown>[]>([]);
  const [liveDiff, setLiveDiff] = useState<RowDiffResult | null>(null);

  // FK Inline Peek Popover
  const [fkPeek, setFkPeek] = useState<{
    anchorEl: HTMLElement;
    loading: boolean;
    targetSchema?: string;
    targetTable?: string;
    row?: Record<string, unknown> | null;
    error?: string;
  } | null>(null);

  // Export menu
  const [exportAnchor, setExportAnchor] = useState<null | HTMLElement>(null);

  // Auto-refresh countdown
  const [countdown, setCountdown] = useState<number>(autoRefreshSeconds);
  const isEditing = Boolean(insertOpen || editRow || deleteTarget || importOpen || inlineCell || bulkEdit);

  useEffect(() => {
    onEditingChange?.(isEditing);
  }, [isEditing, onEditingChange]);

  // Auto-refresh live diff heatmap when rows change
  useEffect(() => {
    if (prevRowsRef.current.length > 0 && rows.length > 0 && autoRefreshSeconds > 0) {
      const d = computeRowDiff(prevRowsRef.current, rows, primaryKeys);
      if (d.addedKeys.length > 0 || d.totalChangedCells > 0) {
        setLiveDiff(d);
        const timer = window.setTimeout(() => setLiveDiff(null), 4000);
        prevRowsRef.current = rows;
        return () => window.clearTimeout(timer);
      }
    }
    prevRowsRef.current = rows;
  }, [rows, primaryKeys, autoRefreshSeconds]);

  useEffect(() => {
    setCountdown(autoRefreshSeconds);
    if (autoRefreshSeconds <= 0) return;

    const timer = window.setInterval(() => {
      if (isEditing || loading) return;
      setCountdown((prev) => {
        if (prev <= 1) {
          onRefresh();
          return autoRefreshSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [autoRefreshSeconds, isEditing, loading, onRefresh]);

  useEffect(() => {
    if (!manualMode || !onQueryChange) return;
    const t = window.setTimeout(() => {
      onQueryChange({
        page: pagination.pageIndex,
        pageSize: pagination.pageSize,
        sorting,
        filters: columnFilters,
        globalFilter,
      });
    }, 120);
    return () => window.clearTimeout(t);
  }, [manualMode, pagination.pageIndex, pagination.pageSize, sorting, columnFilters, globalFilter]);

  useEffect(() => {
    if (!onUiStateChange) return;
    const t = window.setTimeout(() => {
      onUiStateChange({
        sorting,
        columnFilters,
        columnVisibility,
        columnPinning,
        density,
        pageSize: pagination.pageSize,
      });
    }, 450);
    return () => window.clearTimeout(t);
  }, [sorting, columnFilters, columnVisibility, columnPinning, density, pagination.pageSize]);

  const extractPk = (row: Record<string, unknown>): Record<string, unknown> => {
    const pk: Record<string, unknown> = {};
    for (const k of primaryKeys) pk[k] = row[k];
    return pk;
  };

  const handleFkPeek = async (e: React.MouseEvent<HTMLElement>, col: ColumnInfo, value: unknown) => {
    if (!connectionId || value === null || value === undefined) return;
    e.stopPropagation();
    const anchorEl = e.currentTarget;
    setFkPeek({ anchorEl, loading: true });
    try {
      const res = await api.lookupFkRow(connectionId, schemaName, tableName, col.name, value);
      setFkPeek({
        anchorEl,
        loading: false,
        targetSchema: res.targetSchema,
        targetTable: res.targetTable,
        row: res.row,
      });
    } catch (err) {
      setFkPeek({ anchorEl, loading: false, error: err instanceof Error ? err.message : 'FK lookup failed' });
    }
  };

  const openInsertModal = () => {
    const draft: Record<string, string> = {};
    const nulls: Record<string, boolean> = {};
    for (const col of columnsMeta) {
      if (col.dataType.includes('bool')) draft[col.name] = 'true';
      else if (col.enumValues?.length) draft[col.name] = col.enumValues[0];
      else draft[col.name] = '';
      nulls[col.name] = false;
    }
    setInsertDraft(draft);
    setNullFlags(nulls);
    setInsertOpen(true);
  };

  const coerceValue = (col: ColumnInfo, raw: string, isNull: boolean): unknown => {
    if (isNull) return null;
    const dt = col.dataType.toLowerCase();
    if (dt === 'boolean') return raw === 'true' || raw === '1';
    if (raw === '') return undefined;
    if (dt.includes('int') || dt.includes('serial') || dt.includes('numeric') || dt.includes('double') || dt.includes('real')) {
      const n = Number(raw);
      return Number.isNaN(n) ? raw : n;
    }
    if (dt === 'json' || dt === 'jsonb') {
      try {
        return JSON.parse(raw);
      } catch {
        throw new Error(`Invalid JSON for column "${col.name}"`);
      }
    }
    return raw;
  };

  const handleConfirmInsert = async () => {
    if (!onInsertRow) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {};
      for (const col of columnsMeta) {
        const coerced = coerceValue(col, insertDraft[col.name] ?? '', Boolean(nullFlags[col.name]));
        if (coerced !== undefined) payload[col.name] = coerced;
      }
      await onInsertRow(payload);
      setInsertOpen(false);
      onNotify?.('Row inserted successfully', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Insert failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (row: Record<string, unknown>) => {
    setEditRow(row);
    const draft: Record<string, unknown> = {};
    for (const col of columnsMeta) {
      const val = row[col.name];
      if (val === null || val === undefined) draft[col.name] = '';
      else if (typeof val === 'object') draft[col.name] = JSON.stringify(val, null, 2);
      else draft[col.name] = String(val);
    }
    setEditDraft(draft);
  };

  const handleConfirmEdit = async () => {
    if (!onUpdateRow || !editRow) return;
    setSaving(true);
    try {
      const changes: Record<string, unknown> = {};
      for (const col of columnsMeta) {
        const orig = editRow[col.name];
        const origStr =
          orig === null || orig === undefined ? '' : typeof orig === 'object' ? JSON.stringify(orig, null, 2) : String(orig);
        const nextStr = String(editDraft[col.name] ?? '');
        if (nextStr === origStr) continue;
        if (nextStr.toLowerCase() === 'null' && col.isNullable) {
          changes[col.name] = null;
        } else {
          const dt = col.dataType.toLowerCase();
          if (dt === 'boolean') changes[col.name] = nextStr === 'true';
          else if (dt === 'json' || dt === 'jsonb') changes[col.name] = JSON.parse(nextStr);
          else if (dt.includes('int') || dt.includes('numeric') || dt.includes('double') || dt.includes('real'))
            changes[col.name] = nextStr === '' ? null : Number(nextStr);
          else changes[col.name] = nextStr;
        }
      }
      if (Object.keys(changes).length === 0) {
        setEditRow(null);
        return;
      }
      await onUpdateRow(extractPk(editRow), changes);
      setEditRow(null);
      onNotify?.('Row updated', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!onDeleteRows || !deleteTarget) return;
    setSaving(true);
    try {
      await onDeleteRows(deleteTarget);
      setDeleteTarget(null);
      setRowSelection({});
      onNotify?.(`Deleted ${deleteTarget.length} row(s)`, 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCommitInlineCell = async () => {
    if (!inlineCell || !onUpdateRow) {
      setInlineCell(null);
      return;
    }
    const { pk, col, value } = inlineCell;
    setSaving(true);
    try {
      let coerced: unknown = value;
      const dt = col.dataType.toLowerCase();
      if (value.trim().toLowerCase() === 'null' && col.isNullable) coerced = null;
      else if (dt === 'boolean') coerced = value.trim().toLowerCase() === 'true' || value.trim() === '1';
      else if (dt === 'json' || dt === 'jsonb') coerced = JSON.parse(value);
      else if (dt.includes('int') || dt.includes('numeric') || dt.includes('double') || dt.includes('real'))
        coerced = value.trim() === '' ? null : Number(value);
      await onUpdateRow(pk, { [col.name]: coerced });
      setInlineCell(null);
      onNotify?.(`Updated ${col.name}`, 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Inline edit failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmBulkEdit = async () => {
    if (!bulkEdit || !onBulkUpdateColumn) return;
    const colMeta = columnsMeta.find((c) => c.name === bulkEdit.column);
    if (!colMeta) return;
    setSaving(true);
    try {
      let coerced: unknown = null;
      if (!bulkEdit.setNull) {
        const dt = colMeta.dataType.toLowerCase();
        if (dt === 'boolean') coerced = bulkEdit.value.trim().toLowerCase() === 'true' || bulkEdit.value.trim() === '1';
        else if (dt === 'json' || dt === 'jsonb') coerced = JSON.parse(bulkEdit.value);
        else if (dt.includes('int') || dt.includes('numeric') || dt.includes('double') || dt.includes('real'))
          coerced = Number(bulkEdit.value);
        else coerced = bulkEdit.value;
      }
      await onBulkUpdateColumn(bulkEdit.pks, bulkEdit.column, coerced);
      onNotify?.(`Updated "${bulkEdit.column}" on ${bulkEdit.pks.length} row(s)`, 'success');
      setBulkEdit(null);
      setRowSelection({});
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Bulk update failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const mrtColumns = useMemo<MRT_ColumnDef<Record<string, unknown>>[]>(
    () =>
      columnsMeta.map((col) => {
        const numeric = isNumericColType(col.dataType);
        const shortType = col.dataType
          .replace('character varying', 'varchar')
          .replace('timestamp with time zone', 'timestamptz')
          .replace('double precision', 'float8');
        const colHeaderWidth = Math.max(
          col.isPrimaryKey ? 102 : 120,
          Math.min(280, col.name.length * 9 + 64),
        );

        return {
          accessorKey: col.name,
          header: col.name,
          size: col.dataType.includes('json') || col.dataType.includes('text') ? 225 : colHeaderWidth,
          minSize: 92,
          maxSize: 460,
          Header: () => (
            <Stack sx={{ minWidth: 0, overflow: 'hidden', lineHeight: 1.15 }}>
              <Stack direction="row" spacing={0.4} alignItems="center">
                {col.isPrimaryKey && <KeyIcon sx={{ fontSize: 11, color: 'warning.main', flexShrink: 0 }} />}
                {col.isForeignKey && <LinkIcon sx={{ fontSize: 11, color: 'info.main', flexShrink: 0 }} />}
                <Typography
                  component="span"
                  sx={{ fontSize: '12px', fontWeight: 700, fontFamily: '"JetBrains Mono", monospace' }}
                  noWrap
                >
                  {col.name}
                </Typography>
                <Tooltip title={`Profile ${col.name}`}>
                  <IconButton
                    data-testid={`col-stats-btn-${col.name}`}
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      setColStats(computeColumnProfile(rows, col.name));
                    }}
                    sx={{ p: 0.15, ml: 0.2, opacity: 0.45, '&:hover': { opacity: 1 } }}
                  >
                    <BarChartOutlinedIcon sx={{ fontSize: 12 }} />
                  </IconButton>
                </Tooltip>
              </Stack>
              {col.dataType !== 'value' && (
                <Typography
                  component="span"
                  sx={{ fontSize: '9.5px', color: 'text.secondary', opacity: 0.72, fontFamily: '"JetBrains Mono", monospace' }}
                  noWrap
                >
                  {shortType}
                </Typography>
              )}
            </Stack>
          ),
          Cell: ({ cell, row }) => {
            const val = cell.getValue();
            const rowKey = row.id;
            const isAddedRow = liveDiff?.addedKeys.includes(rowKey);
            const isChangedCell = Boolean(liveDiff?.modifiedCells[rowKey]?.[col.name]);
            const canInlineEdit = isEditable && !col.isPrimaryKey && Boolean(onUpdateRow) && typeof val !== 'object';
            const isEditingThisCell = inlineCell?.rowId === rowKey && inlineCell?.col.name === col.name;

            if (isEditingThisCell && inlineCell) {
              return (
                <TextField
                  data-testid="inline-cell-input"
                  size="small"
                  autoFocus
                  fullWidth
                  value={inlineCell.value}
                  onChange={(e) => setInlineCell((p) => (p ? { ...p, value: e.target.value } : null))}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCommitInlineCell();
                    } else if (e.key === 'Escape') {
                      setInlineCell(null);
                    }
                  }}
                  onBlur={() => setInlineCell(null)}
                  InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace', fontSize: 12, padding: '0 4px' } }}
                  sx={{ '& input': { py: 0.25, px: 0.5 } }}
                />
              );
            }

            const startInline = () => {
              if (canInlineEdit) {
                setInlineCell({
                  rowId: rowKey,
                  pk: extractPk(row.original),
                  col,
                  value: val === null || val === undefined ? '' : String(val),
                });
              } else {
                setInspectCell({ column: col.name, value: val });
              }
            };

            if (val === null || val === undefined) {
              return (
                <Typography
                  data-testid={`cell-${row.index}-${col.name}`}
                  component="span"
                  onDoubleClick={startInline}
                  sx={{ fontStyle: 'italic', opacity: 0.45, fontSize: '11px', fontFamily: '"JetBrains Mono", monospace', cursor: canInlineEdit ? 'cell' : 'default', display: 'inline-block', width: '100%' }}
                >
                  NULL
                </Typography>
              );
            }
            if (typeof val === 'boolean') {
              return (
                <Chip
                  data-testid={`cell-${row.index}-${col.name}`}
                  onDoubleClick={startInline}
                  label={val ? 'true' : 'false'}
                  size="small"
                  color={val ? 'success' : 'default'}
                  variant="outlined"
                  sx={{ height: 18, fontSize: '10.5px', fontFamily: '"JetBrains Mono", monospace', cursor: canInlineEdit ? 'cell' : 'default' }}
                />
              );
            }
            const rawFormatted = formatCellValue(val);
            const display = typeof val === 'object' ? rawFormatted : formatDisplayNumeric(rawFormatted);
            const isComplex = typeof val === 'object' || rawFormatted.length > 52;
            const isRightAlign = numeric && /^-?\d+(\.\d+)?$/.test(display);

            return (
              <Stack
                data-testid={`cell-${row.index}-${col.name}`}
                direction="row"
                alignItems="center"
                justifyContent={isRightAlign ? 'flex-end' : 'flex-start'}
                spacing={0.4}
                onDoubleClick={startInline}
                title={canInlineEdit ? 'Double-click to edit inline (Enter to save, Esc to cancel)' : undefined}
                sx={{
                  width: '100%',
                  overflow: 'hidden',
                  borderRadius: 0.5,
                  px: isChangedCell || isAddedRow ? 0.5 : 0,
                  cursor: canInlineEdit ? 'cell' : 'default',
                  bgcolor: isChangedCell
                    ? 'rgba(251, 191, 36, 0.24)'
                    : isAddedRow
                      ? 'rgba(52, 211, 153, 0.18)'
                      : 'transparent',
                  transition: 'background-color 600ms ease',
                }}
              >
                {col.isForeignKey && connectionId ? (
                  <Typography
                    component="button"
                    data-testid={`fk-peek-${row.index}-${col.name}`}
                    onClick={(e) => handleFkPeek(e, col, val)}
                    sx={{
                      all: 'unset',
                      cursor: 'pointer',
                      color: 'primary.main',
                      textDecoration: 'underline',
                      textDecorationStyle: 'dotted',
                      fontFamily: '"JetBrains Mono", monospace',
                      fontSize: '12px',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {display}
                  </Typography>
                ) : (
                  <Typography
                    component="span"
                    sx={{
                      fontFamily: '"JetBrains Mono", monospace',
                      fontSize: '12px',
                      fontVariantNumeric: 'tabular-nums',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {display}
                  </Typography>
                )}
                {isComplex && (
                  <IconButton
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      setInspectCell({ column: col.name, value: val });
                    }}
                    sx={{ p: 0.15, opacity: 0.55, '&:hover': { opacity: 1 } }}
                    aria-label={`Inspect ${col.name}`}
                  >
                    <DataObjectIcon sx={{ fontSize: 12 }} />
                  </IconButton>
                )}
              </Stack>
            );
          },
          muiFilterTextFieldProps: {
            placeholder: numeric ? '>100, =5...' : 'Filter...',
            size: 'small',
            sx: { '& input': { fontSize: '11.5px', py: 0.35 } },
          },
        };
      }),
    [columnsMeta, rows, liveDiff, connectionId, inlineCell, isEditable, onUpdateRow],
  );

  const handleExport = (format: 'csv' | 'json' | 'sql') => {
    setExportAnchor(null);
    const colNames = columnsMeta.map((c) => c.name);
    if (format === 'csv') {
      triggerFileDownload(rowsToCsv(colNames, rows), `${schemaName}_${tableName}.csv`, 'text/csv;charset=utf-8');
    } else if (format === 'json') {
      triggerFileDownload(JSON.stringify(rows, null, 2), `${schemaName}_${tableName}.json`, 'application/json');
    } else {
      triggerFileDownload(rowsToSqlInserts(schemaName, tableName, colNames, rows), `${schemaName}_${tableName}.sql`, 'text/sql');
    }
    onNotify?.(`Exported ${rows.length} rows as ${format.toUpperCase()}`, 'success');
  };

  const handleFullTableExport = (format: 'csv' | 'json') => {
    setExportAnchor(null);
    if (!connectionId || !manualMode) return;
    const url = `/api/db/${encodeURIComponent(connectionId)}/table/${encodeURIComponent(schemaName)}/${encodeURIComponent(tableName)}/export?format=${format}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schemaName}_${tableName}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify?.(`Streaming full ${schemaName}.${tableName} export as ${format.toUpperCase()}`, 'info');
  };

  const selectedCount = Object.keys(rowSelection).filter((k) => rowSelection[k]).length;

  const table = useMaterialReactTable({
    columns: mrtColumns,
    data: rows,
    enableColumnResizing: true,
    enableColumnOrdering: true,
    enableColumnPinning: true,
    enableColumnFilters: true,
    enableMultiSort: true,
    enableGlobalFilter: true,
    enableDensityToggle: true,
    enableFullScreenToggle: false,
    enableColumnDragging: false,
    enableStickyHeader: true,
    enableStickyFooter: true,
    enableRowSelection: isEditable,
    enableRowActions: isEditable,
    manualPagination: manualMode,
    manualSorting: manualMode,
    manualFiltering: manualMode,
    rowCount: manualMode ? totalCount : rows.length,
    getRowId: (row, index) => {
      if (primaryKeys.length > 0) return primaryKeys.map((pk) => String(row[pk] ?? index)).join('::');
      return String(index);
    },
    state: {
      isLoading: loading,
      sorting,
      columnFilters,
      globalFilter,
      pagination,
      columnVisibility,
      columnPinning,
      density,
      rowSelection,
    },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnPinningChange: setColumnPinning,
    onDensityChange: setDensity,
    onRowSelectionChange: setRowSelection,
    initialState: { showGlobalFilter: false, showColumnFilters: false },
    positionActionsColumn: 'first',
    displayColumnDefOptions: {
      'mrt-row-actions': { header: '', size: 68 },
      'mrt-row-select': { size: 36 },
    },
    renderRowActions: ({ row }) => (
      <Stack direction="row" spacing={0.25}>
        <Tooltip title="Edit Row">
          <IconButton data-testid={`row-edit-${row.index}`} size="small" onClick={() => openEditModal(row.original)} sx={{ p: 0.35 }}>
            <EditOutlinedIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title="Delete Row">
          <IconButton
            data-testid={`row-delete-${row.index}`}
            size="small"
            color="error"
            onClick={() => setDeleteTarget([extractPk(row.original)])}
            sx={{ p: 0.35 }}
          >
            <DeleteOutlineIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      </Stack>
    ),
    renderTopToolbarCustomActions: ({ table: mrt }) => (
      <Stack direction="row" spacing={0.6} alignItems="center" flexWrap="wrap">
        {isEditable && onInsertRow && (
          <Button data-testid="grid-add-row-btn" variant="contained" startIcon={<AddIcon sx={{ fontSize: 15 }} />} onClick={openInsertModal}>
            Add Row
          </Button>
        )}
        {isEditable && connectionId && (
          <Button
            data-testid="grid-import-btn"
            variant="outlined"
            startIcon={<UploadFileOutlinedIcon sx={{ fontSize: 14 }} />}
            onClick={() => setImportOpen(true)}
          >
            Import
          </Button>
        )}
        {isEditable && onBulkUpdateColumn && selectedCount > 0 && (
          <Button
            data-testid="grid-bulk-edit-btn"
            variant="outlined"
            startIcon={<EditOutlinedIcon sx={{ fontSize: 15 }} />}
            onClick={() => {
              const pks = mrt.getSelectedRowModel().rows.map((r) => extractPk(r.original));
              const firstEditable = columnsMeta.find((c) => !c.isPrimaryKey)?.name ?? '';
              setBulkEdit({ pks, column: firstEditable, value: '', setNull: false });
            }}
          >
            Bulk Edit ({selectedCount})
          </Button>
        )}
        {isEditable && onDeleteRows && selectedCount > 0 && (
          <Button
            data-testid="grid-bulk-delete-btn"
            variant="outlined"
            color="error"
            startIcon={<DeleteOutlineIcon sx={{ fontSize: 15 }} />}
            onClick={() => {
              const pks = mrt.getSelectedRowModel().rows.map((r) => extractPk(r.original));
              setDeleteTarget(pks);
            }}
          >
            Delete ({selectedCount})
          </Button>
        )}
        <Tooltip title="Refresh data">
          <IconButton
            data-testid="grid-refresh-btn"
            onClick={() => {
              setCountdown(autoRefreshSeconds);
              onRefresh();
            }}
          >
            <RefreshIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
        <Stack direction="row" spacing={0.5} alignItems="center">
          <Select
            data-testid="grid-auto-refresh-select"
            size="small"
            value={autoRefreshSeconds}
            onChange={(e) => onAutoRefreshChange(Number(e.target.value) as AutoRefreshInterval)}
            sx={{ height: 25, fontSize: '11.5px', minWidth: 74, '& .MuiSelect-select': { py: 0.25, px: 1 } }}
          >
            {AUTO_REFRESH_OPTIONS.map((opt) => (
              <MenuItem key={opt.value} value={opt.value} data-testid={`refresh-opt-${opt.value}`}>
                {opt.value === 0 ? 'Auto: Off' : `Auto: ${opt.label}`}
              </MenuItem>
            ))}
          </Select>
          {autoRefreshSeconds > 0 && (
            <Chip
              data-testid="auto-refresh-indicator"
              size="small"
              color={isEditing ? 'warning' : 'primary'}
              variant="outlined"
              icon={isEditing ? <PauseCircleOutlineIcon sx={{ fontSize: 13 }} /> : undefined}
              label={isEditing ? 'Paused' : `${countdown}s`}
              sx={{ height: 21, fontSize: '10.5px', fontFamily: '"JetBrains Mono", monospace' }}
            />
          )}
          {liveDiff && (
            <Chip
              data-testid="live-diff-badge"
              size="small"
              color="success"
              label={`+${liveDiff.addedKeys.length} · ~${liveDiff.totalChangedCells}`}
              sx={{ height: 20, fontSize: '10px' }}
            />
          )}
        </Stack>

        {/* Snapshot A <-> B Diff */}
        <Tooltip title="Pin current result as Snapshot A for diff comparison">
          <Button
            data-testid="pin-snapshot-btn"
            size="small"
            variant={snapshotA ? 'outlined' : 'text'}
            startIcon={<PushPinOutlinedIcon sx={{ fontSize: 13 }} />}
            onClick={() => {
              setSnapshotA({ rows: [...rows], label: new Date().toLocaleTimeString() });
              onNotify?.(`Pinned ${rows.length} rows as Snapshot A`, 'info');
            }}
            sx={{ color: snapshotA ? 'warning.main' : 'text.secondary' }}
          >
            {snapshotA ? 'Repin A' : 'Pin A'}
          </Button>
        </Tooltip>
        {snapshotA && (
          <Button
            data-testid="compare-snapshot-btn"
            size="small"
            variant="outlined"
            color="warning"
            startIcon={<CompareArrowsIcon sx={{ fontSize: 14 }} />}
            onClick={() => {
              setActiveDiff(computeRowDiff(snapshotA.rows, rows, primaryKeys));
              setDiffOpen(true);
            }}
          >
            Compare
          </Button>
        )}

        <Button
          data-testid="grid-export-btn"
          variant="text"
          startIcon={<FileDownloadOutlinedIcon sx={{ fontSize: 15 }} />}
          onClick={(e) => setExportAnchor(e.currentTarget)}
          sx={{ color: 'text.secondary' }}
        >
          Export
        </Button>
        <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor)} onClose={() => setExportAnchor(null)}>
          <MenuItem onClick={() => handleExport('csv')}>Export CSV (Page)</MenuItem>
          <MenuItem onClick={() => handleExport('json')}>Export JSON (Page)</MenuItem>
          <MenuItem onClick={() => handleExport('sql')}>Export SQL INSERTs (Page)</MenuItem>
          {manualMode && connectionId && [
            <Divider key="exp-div" />,
            <MenuItem key="exp-full-csv" data-testid="grid-export-full-csv" onClick={() => handleFullTableExport('csv')}>
              Export Full Table CSV (Stream)
            </MenuItem>,
            <MenuItem key="exp-full-json" data-testid="grid-export-full-json" onClick={() => handleFullTableExport('json')}>
              Export Full Table JSON (Stream)
            </MenuItem>,
          ]}
        </Menu>
        <Tooltip
          title={
            isEstimatedCount
              ? 'Fast pg_class.reltuples estimate (table ≥ 100k rows). Click to compute exact COUNT(*).'
              : ''
          }
        >
          <Chip
            data-testid="grid-row-count-chip"
            label={`${isEstimatedCount ? '~' : ''}${totalCount.toLocaleString()} rows${isEstimatedCount ? ' (est)' : ''}${executionMs !== undefined ? ` · ${formatDurationMs(executionMs)}` : ''}`}
            size="small"
            variant="outlined"
            color={isEstimatedCount ? 'info' : 'default'}
            onClick={isEstimatedCount && onRequestExactCount ? onRequestExactCount : undefined}
            sx={{
              height: 20,
              fontSize: '10.5px',
              fontFamily: '"JetBrains Mono", monospace',
              opacity: 0.85,
              cursor: isEstimatedCount && onRequestExactCount ? 'pointer' : 'default',
            }}
          />
        </Tooltip>
      </Stack>
    ),
    muiTablePaperProps: {
      elevation: 0,
      sx: { height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 0, border: 'none' },
    },
    muiTableContainerProps: { sx: { flex: 1, minHeight: 0, overflow: 'auto' } },
    muiTopToolbarProps: { sx: { minHeight: '38px !important', px: 1, py: 0.25, borderBottom: '1px solid', borderColor: 'divider' } },
    muiBottomToolbarProps: { sx: { minHeight: '36px !important', borderTop: '1px solid', borderColor: 'divider' } },
    muiTableHeadCellProps: { sx: { py: 0.55, px: 0.85, borderRight: '1px solid', borderColor: 'divider', whiteSpace: 'nowrap' } },
    muiTableBodyCellProps: {
      sx: { py: density === 'compact' ? 0.35 : 0.7, px: 0.85, borderRight: '1px solid', borderColor: 'divider', maxWidth: 380 },
    },
    muiPaginationProps: { rowsPerPageOptions: [10, 25, 50, 100, 250], showFirstButton: true, showLastButton: true },
  });

  return (
    <Box data-testid="mrt-data-grid" sx={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column', position: 'relative' }}>
      {autoRefreshSeconds > 0 && !isEditing && (
        <LinearProgress variant="determinate" value={((autoRefreshSeconds - countdown) / autoRefreshSeconds) * 100} sx={{ height: 2, flexShrink: 0, opacity: 0.8 }} />
      )}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <MaterialReactTable table={table} />
      </Box>

      {/* Foreign-Key Inline Peek Popover */}
      <Popover
        open={Boolean(fkPeek)}
        anchorEl={fkPeek?.anchorEl}
        onClose={() => setFkPeek(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        PaperProps={{ sx: { p: 1.5, minWidth: 280, maxWidth: 380 } }}
      >
        <Box data-testid="fk-peek-popover">
          {fkPeek?.loading ? (
            <Typography variant="caption">Loading referenced row...</Typography>
          ) : fkPeek?.error ? (
            <Typography variant="caption" color="error">{fkPeek.error}</Typography>
          ) : (
            <Stack spacing={1}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="caption" fontWeight={700} fontFamily='"JetBrains Mono", monospace' color="primary.main">
                  {fkPeek?.targetSchema}.{fkPeek?.targetTable}
                </Typography>
                {onOpenTable && fkPeek?.targetSchema && fkPeek?.targetTable && (
                  <Button
                    size="small"
                    startIcon={<OpenInNewIcon sx={{ fontSize: 12 }} />}
                    onClick={() => {
                      onOpenTable(fkPeek.targetSchema!, fkPeek.targetTable!, 'table');
                      setFkPeek(null);
                    }}
                  >
                    Open
                  </Button>
                )}
              </Stack>
              <Box component="pre" sx={{ m: 0, p: 1, bgcolor: 'action.hover', borderRadius: 1, fontSize: 11, fontFamily: '"JetBrains Mono", monospace', maxHeight: 200, overflow: 'auto' }}>
                {fkPeek?.row ? JSON.stringify(fkPeek.row, null, 2) : 'Row not found'}
              </Box>
            </Stack>
          )}
        </Box>
      </Popover>

      {/* Zero-Query Column Stats Profiler Drawer */}
      <Drawer
        anchor="right"
        open={Boolean(colStats)}
        onClose={() => setColStats(null)}
        PaperProps={{ sx: { width: 340, p: 2 } }}
      >
        {colStats && (
          <Box data-testid="column-stats-drawer">
            <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1.5}>
              <Typography variant="subtitle2" fontWeight={700} fontFamily='"JetBrains Mono", monospace'>
                {colStats.column} · Profile
              </Typography>
              <IconButton size="small" onClick={() => setColStats(null)}>
                <CloseIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Stack>
            <Stack direction="row" spacing={1} flexWrap="wrap" mb={2}>
              <Chip label={`Rows: ${colStats.totalCount}`} size="small" />
              <Chip label={`Distinct: ${colStats.distinctCount}`} size="small" color="primary" variant="outlined" />
              <Chip label={`Nulls: ${colStats.nullPct}%`} size="small" color={colStats.nullPct > 20 ? 'warning' : 'default'} variant="outlined" />
            </Stack>
            {colStats.isNumeric && (
              <Box mb={2}>
                <Stack direction="row" justifyContent="space-between" mb={1}>
                  <Typography variant="caption">Min: <strong>{colStats.min}</strong></Typography>
                  <Typography variant="caption">Avg: <strong>{colStats.avg}</strong></Typography>
                  <Typography variant="caption">Max: <strong>{colStats.max}</strong></Typography>
                </Stack>
                <Typography variant="caption" fontWeight={700} display="block" mb={0.75}>
                  Distribution Histogram
                </Typography>
                <svg width="100%" height={110} viewBox="0 0 280 110">
                  {colStats.histogram.map((b, i) => {
                    const maxC = Math.max(1, ...colStats.histogram.map((x) => x.count));
                    const w = 260 / colStats.histogram.length;
                    const h = Math.max(3, (b.count / maxC) * 76);
                    return (
                      <g key={i}>
                        <rect x={10 + i * w + 2} y={84 - h} width={Math.max(4, w - 4)} height={h} rx={2} fill="#38bdf8" fillOpacity={0.85} />
                        <text x={10 + i * w + w / 2} y={100} fontSize={9} textAnchor="middle" fill="#8b98a8">
                          {b.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </Box>
            )}
            <Typography variant="caption" fontWeight={700} display="block" mb={0.75}>
              Top Values
            </Typography>
            <Stack spacing={0.75}>
              {colStats.topValues.map((tv) => (
                <Box key={tv.value}>
                  <Stack direction="row" justifyContent="space-between" mb={0.2}>
                    <Typography variant="caption" noWrap sx={{ maxWidth: 200, fontFamily: '"JetBrains Mono", monospace' }}>
                      {tv.value}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {tv.count} ({tv.pct}%)
                    </Typography>
                  </Stack>
                  <LinearProgress variant="determinate" value={tv.pct} sx={{ height: 4, borderRadius: 2 }} />
                </Box>
              ))}
            </Stack>
          </Box>
        )}
      </Drawer>

      {/* Snapshot Diff Dialog */}
      <SnapshotDiffDialog
        open={diffOpen}
        onClose={() => setDiffOpen(false)}
        diff={activeDiff}
        columns={columnsMeta.map((c) => c.name)}
        snapshotLabel={snapshotA?.label ?? 'A'}
      />

      {/* CSV/JSON Import Dialog */}
      {connectionId && (
        <CsvImportDialog
          open={importOpen}
          onClose={() => setImportOpen(false)}
          connectionId={connectionId}
          schemaName={schemaName}
          tableName={tableName}
          columns={columnsMeta}
          onImported={onRefresh}
          onNotify={onNotify ?? (() => {})}
        />
      )}

      {/* Insert Row Dialog */}
      <Dialog open={insertOpen} onClose={() => setInsertOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ pb: 1 }}>Insert Row into <code>{schemaName}.{tableName}</code></DialogTitle>
        <DialogContent dividers sx={{ maxHeight: '62vh' }}>
          <Stack spacing={1.5}>
            {columnsMeta.map((col) => {
              const isNull = Boolean(nullFlags[col.name]);
              const isBool = col.dataType.toLowerCase() === 'boolean';
              return (
                <Stack key={col.name} direction="row" spacing={1} alignItems="center">
                  <Box sx={{ flex: 1 }}>
                    {isBool ? (
                      <FormControlLabel
                        control={<Switch disabled={isNull} checked={insertDraft[col.name] === 'true'} onChange={(e) => setInsertDraft((p) => ({ ...p, [col.name]: String(e.target.checked) }))} />}
                        label={`${col.name} (${col.dataType})`}
                      />
                    ) : col.enumValues?.length ? (
                      <TextField select fullWidth disabled={isNull} label={`${col.name} (${col.dataType})`} value={insertDraft[col.name] ?? ''} onChange={(e) => setInsertDraft((p) => ({ ...p, [col.name]: e.target.value }))}>
                        {col.enumValues.map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
                      </TextField>
                    ) : (
                      <TextField
                        fullWidth
                        disabled={isNull}
                        data-testid={`insert-field-${col.name}`}
                        label={`${col.name} (${col.dataType})`}
                        placeholder={col.defaultValue ? `default: ${col.defaultValue}` : col.isNullable ? 'NULL if empty' : 'required'}
                        value={insertDraft[col.name] ?? ''}
                        multiline={col.dataType.includes('json') || col.dataType === 'text'}
                        maxRows={4}
                        onChange={(e) => setInsertDraft((p) => ({ ...p, [col.name]: e.target.value }))}
                        InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace', fontSize: 12.5 } }}
                      />
                    )}
                  </Box>
                  {col.isNullable && (
                    <FormControlLabel
                      sx={{ m: 0 }}
                      control={<Switch size="small" checked={isNull} onChange={(e) => setNullFlags((p) => ({ ...p, [col.name]: e.target.checked }))} />}
                      label={<Typography variant="caption">NULL</Typography>}
                    />
                  )}
                </Stack>
              );
            })}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setInsertOpen(false)}>Cancel</Button>
          <Button data-testid="insert-row-submit" variant="contained" disabled={saving} onClick={handleConfirmInsert}>
            {saving ? 'Inserting...' : 'Insert Row'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Row Dialog */}
      <Dialog open={Boolean(editRow)} onClose={() => setEditRow(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ pb: 1 }}>Edit Row — <code>{schemaName}.{tableName}</code></DialogTitle>
        <DialogContent dividers sx={{ maxHeight: '62vh' }}>
          <Stack spacing={1.5}>
            {columnsMeta.map((col) => {
              const isBool = col.dataType.toLowerCase() === 'boolean';
              return isBool ? (
                <FormControlLabel
                  key={col.name}
                  control={<Switch checked={String(editDraft[col.name]) === 'true'} onChange={(e) => setEditDraft((p) => ({ ...p, [col.name]: String(e.target.checked) }))} />}
                  label={`${col.name} (${col.dataType})`}
                />
              ) : col.enumValues?.length ? (
                <TextField key={col.name} select fullWidth label={`${col.name} (${col.dataType})`} value={String(editDraft[col.name] ?? '')} onChange={(e) => setEditDraft((p) => ({ ...p, [col.name]: e.target.value }))}>
                  {col.enumValues.map((v) => <MenuItem key={v} value={v}>{v}</MenuItem>)}
                </TextField>
              ) : (
                <TextField
                  key={col.name}
                  fullWidth
                  data-testid={`edit-field-${col.name}`}
                  disabled={col.isPrimaryKey}
                  label={`${col.name} (${col.dataType})${col.isPrimaryKey ? ' · PK' : ''}`}
                  value={String(editDraft[col.name] ?? '')}
                  multiline={col.dataType.includes('json') || col.dataType === 'text'}
                  maxRows={5}
                  onChange={(e) => setEditDraft((p) => ({ ...p, [col.name]: e.target.value }))}
                  InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace', fontSize: 12.5 } }}
                />
              );
            })}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditRow(null)}>Cancel</Button>
          <Button data-testid="edit-row-submit" variant="contained" disabled={saving} onClick={handleConfirmEdit}>
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Confirm Row Deletion</DialogTitle>
        <DialogContent>
          <Typography variant="body2" gutterBottom>
            Permanently delete <strong>{deleteTarget?.length ?? 0}</strong> row(s) from <code>{schemaName}.{tableName}</code>?
          </Typography>
          <Box component="pre" sx={{ p: 1, borderRadius: 1, bgcolor: 'action.hover', fontFamily: '"JetBrains Mono", monospace', fontSize: 11, overflow: 'auto', maxHeight: 140, m: 0 }}>
            {JSON.stringify(deleteTarget, null, 2)}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)}>Cancel</Button>
          <Button data-testid="confirm-delete-btn" variant="contained" color="error" disabled={saving} onClick={handleConfirmDelete}>
            {saving ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Bulk Edit Column Dialog */}
      <Dialog data-testid="bulk-edit-dialog" open={Boolean(bulkEdit)} onClose={() => setBulkEdit(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Bulk Update Column ({bulkEdit?.pks.length ?? 0} rows)</DialogTitle>
        <DialogContent dividers>
          {bulkEdit && (
            <Stack spacing={1.5}>
              <TextField
                data-testid="bulk-edit-column-select"
                select
                fullWidth
                label="Target Column"
                value={bulkEdit.column}
                onChange={(e) => setBulkEdit((p) => (p ? { ...p, column: e.target.value } : null))}
              >
                {columnsMeta
                  .filter((c) => !c.isPrimaryKey)
                  .map((c) => (
                    <MenuItem key={c.name} value={c.name}>
                      {c.name} ({c.dataType})
                    </MenuItem>
                  ))}
              </TextField>
              <FormControlLabel
                control={
                  <Switch
                    checked={bulkEdit.setNull}
                    onChange={(e) => setBulkEdit((p) => (p ? { ...p, setNull: e.target.checked } : null))}
                  />
                }
                label="Set value to NULL"
              />
              {!bulkEdit.setNull && (
                <TextField
                  data-testid="bulk-edit-value-input"
                  fullWidth
                  label="New Value"
                  value={bulkEdit.value}
                  onChange={(e) => setBulkEdit((p) => (p ? { ...p, value: e.target.value } : null))}
                  InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace' } }}
                />
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBulkEdit(null)}>Cancel</Button>
          <Button data-testid="bulk-edit-submit" variant="contained" disabled={saving} onClick={handleConfirmBulkEdit}>
            {saving ? 'Updating...' : 'Apply to Selected'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Cell JSON / Detail Inspector Drawer */}
      <Drawer anchor="right" open={Boolean(inspectCell)} onClose={() => setInspectCell(null)} PaperProps={{ sx: { width: 400, p: 2 } }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={1}>
          <Typography variant="subtitle2" fontFamily='"JetBrains Mono", monospace'>{inspectCell?.column}</Typography>
          <Stack direction="row" spacing={0.5}>
            <Tooltip title="Copy value">
              <IconButton
                onClick={() => {
                  const text = typeof inspectCell?.value === 'object' ? JSON.stringify(inspectCell.value, null, 2) : String(inspectCell?.value ?? '');
                  navigator.clipboard?.writeText(text);
                  onNotify?.('Copied cell value', 'info');
                }}
              >
                <ContentCopyIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
            <IconButton onClick={() => setInspectCell(null)}><CloseIcon sx={{ fontSize: 16 }} /></IconButton>
          </Stack>
        </Stack>
        <Box component="pre" sx={{ flex: 1, overflow: 'auto', p: 1.5, m: 0, borderRadius: 1, bgcolor: 'action.hover', fontFamily: '"JetBrains Mono", monospace', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {typeof inspectCell?.value === 'object' ? JSON.stringify(inspectCell.value, null, 2) : String(inspectCell?.value ?? 'NULL')}
        </Box>
      </Drawer>
    </Box>
  );
};
