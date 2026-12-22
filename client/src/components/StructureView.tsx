import React, { useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  Paper,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import KeyIcon from '@mui/icons-material/Key';
import LinkIcon from '@mui/icons-material/Link';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import type { ColumnInfo } from '../types';
import { api } from '../api';

const PG_COMMON_TYPES = [
  'text',
  'character varying(120)',
  'character varying(255)',
  'integer',
  'bigint',
  'smallint',
  'numeric(12,2)',
  'double precision',
  'boolean',
  'jsonb',
  'json',
  'uuid',
  'date',
  'timestamp with time zone',
  'timestamp without time zone',
  'text[]',
  'integer[]',
  'bytea',
];

interface StructureViewProps {
  connectionId?: string | null;
  isReadOnly?: boolean;
  schema: string;
  name: string;
  kind: string;
  columns: ColumnInfo[];
  foreignKeys: Array<{
    name: string;
    column_name: string;
    foreign_schema: string;
    foreign_table: string;
    foreign_column: string;
  }>;
  constraints: Array<{ name: string; type: string; definition: string }>;
  indexes: Array<{ name: string; isUnique: boolean; isPrimary: boolean; definition: string; size: string }>;
  triggers: Array<{ name: string; definition: string }>;
  stats: { tableSize: string; indexSize: string; totalSize: string; estimatedRows: number; comment: string | null } | null;
  ddl: string;
  onOpenDdlInEditor: (ddl: string) => void;
  onStructureChanged?: () => Promise<void> | void;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

const qIdent = (s: string) => `"${s.replaceAll('"', '""')}"`;

export const StructureView: React.FC<StructureViewProps> = ({
  connectionId,
  isReadOnly = false,
  schema,
  name,
  kind,
  columns,
  foreignKeys,
  constraints,
  indexes,
  triggers,
  stats,
  ddl,
  onOpenDdlInEditor,
  onStructureChanged,
  onNotify,
}) => {
  const [tab, setTab] = useState(columns.length > 0 ? 0 : 4);
  const canEditColumns = Boolean(connectionId && !isReadOnly && kind === 'table');

  // Add Column dialog
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', dataType: 'text', isNullable: true, defaultValue: '', comment: '' });

  // Edit Column dialog
  const [editTarget, setEditTarget] = useState<ColumnInfo | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    dataType: '',
    usingExpression: '',
    isNullable: true,
    defaultValue: '',
    comment: '',
  });

  // Drop Column dialog
  const [dropTarget, setDropTarget] = useState<ColumnInfo | null>(null);
  const [dropCascade, setDropCascade] = useState(false);

  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const addPreviewSql = useMemo(() => {
    const colName = addForm.name.trim() || 'new_column';
    const dt = addForm.dataType.trim() || 'text';
    let sql = `ALTER TABLE ${qIdent(schema)}.${qIdent(name)} ADD COLUMN ${qIdent(colName)} ${dt}`;
    if (!addForm.isNullable) sql += ' NOT NULL';
    if (addForm.defaultValue.trim()) sql += ` DEFAULT ${addForm.defaultValue.trim()}`;
    sql += ';';
    if (addForm.comment.trim()) {
      sql += `\nCOMMENT ON COLUMN ${qIdent(schema)}.${qIdent(name)}.${qIdent(colName)} IS '${addForm.comment.trim().replaceAll("'", "''")}';`;
    }
    return sql;
  }, [schema, name, addForm]);

  const alterPreviewSql = useMemo(() => {
    if (!editTarget) return '';
    const tbl = `${qIdent(schema)}.${qIdent(name)}`;
    const oldId = qIdent(editTarget.name);
    const nextName = editForm.name.trim() || editTarget.name;
    const newId = qIdent(nextName);
    const lines: string[] = [];

    if (editForm.dataType.trim() && editForm.dataType.trim().toLowerCase() !== editTarget.dataType.toLowerCase()) {
      const usingPart = editForm.usingExpression.trim() ? ` USING ${editForm.usingExpression.trim()}` : '';
      lines.push(`ALTER TABLE ${tbl} ALTER COLUMN ${oldId} TYPE ${editForm.dataType.trim()}${usingPart};`);
    }
    if (editForm.isNullable !== editTarget.isNullable) {
      lines.push(`ALTER TABLE ${tbl} ALTER COLUMN ${oldId} ${editForm.isNullable ? 'DROP NOT NULL' : 'SET NOT NULL'};`);
    }
    if (editForm.defaultValue.trim() !== (editTarget.defaultValue ?? '').trim()) {
      lines.push(
        editForm.defaultValue.trim() === ''
          ? `ALTER TABLE ${tbl} ALTER COLUMN ${oldId} DROP DEFAULT;`
          : `ALTER TABLE ${tbl} ALTER COLUMN ${oldId} SET DEFAULT ${editForm.defaultValue.trim()};`,
      );
    }
    if (nextName !== editTarget.name) {
      lines.push(`ALTER TABLE ${tbl} RENAME COLUMN ${oldId} TO ${newId};`);
    }
    if (editForm.comment.trim() !== (editTarget.comment ?? '').trim()) {
      lines.push(
        editForm.comment.trim() === ''
          ? `COMMENT ON COLUMN ${tbl}.${newId} IS NULL;`
          : `COMMENT ON COLUMN ${tbl}.${newId} IS '${editForm.comment.trim().replaceAll("'", "''")}';`,
      );
    }
    return lines.length > 0 ? lines.join('\n') : '-- No column changes detected';
  }, [schema, name, editTarget, editForm]);

  const openEditColumn = (col: ColumnInfo) => {
    setFormError(null);
    setEditTarget(col);
    setEditForm({
      name: col.name,
      dataType: col.dataType,
      usingExpression: '',
      isNullable: col.isNullable,
      defaultValue: col.defaultValue ?? '',
      comment: col.comment ?? '',
    });
  };

  const handleAddColumn = async () => {
    if (!connectionId || !addForm.name.trim() || !addForm.dataType.trim()) {
      setFormError('Column name and data type are required.');
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      await api.addColumn(connectionId, schema, name, {
        name: addForm.name.trim(),
        dataType: addForm.dataType.trim(),
        isNullable: addForm.isNullable,
        defaultValue: addForm.defaultValue.trim() || null,
        comment: addForm.comment.trim() || null,
      });
      setAddOpen(false);
      setAddForm({ name: '', dataType: 'text', isNullable: true, defaultValue: '', comment: '' });
      onNotify(`Added column "${addForm.name.trim()}"`, 'success');
      await onStructureChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to add column');
    } finally {
      setBusy(false);
    }
  };

  const handleAlterColumn = async () => {
    if (!connectionId || !editTarget) return;
    setBusy(true);
    setFormError(null);
    try {
      await api.alterColumn(connectionId, schema, name, editTarget.name, {
        name: editForm.name.trim(),
        dataType: editForm.dataType.trim(),
        usingExpression: editForm.usingExpression.trim() || null,
        isNullable: editForm.isNullable,
        defaultValue: editForm.defaultValue,
        comment: editForm.comment,
      });
      setEditTarget(null);
      onNotify(`Updated column "${editForm.name.trim() || editTarget.name}"`, 'success');
      await onStructureChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to alter column');
    } finally {
      setBusy(false);
    }
  };

  const handleDropColumn = async () => {
    if (!connectionId || !dropTarget) return;
    setBusy(true);
    setFormError(null);
    try {
      await api.dropColumn(connectionId, schema, name, dropTarget.name, dropCascade);
      onNotify(`Dropped column "${dropTarget.name}"`, 'success');
      setDropTarget(null);
      setDropCascade(false);
      await onStructureChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to drop column');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box data-testid="structure-view" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle2" fontFamily='"JetBrains Mono", monospace'>
            {schema}.{name}
          </Typography>
          <Chip label={kind.replace('_', ' ')} size="small" color="primary" variant="outlined" sx={{ height: 20, fontSize: '10.5px' }} />
          {isReadOnly && (
            <Chip icon={<LockOutlinedIcon sx={{ fontSize: 12 }} />} label="Read-Only" size="small" color="warning" variant="outlined" sx={{ height: 20, fontSize: '10.5px' }} />
          )}
          {stats && (
            <>
              <Chip label={`Total: ${stats.totalSize}`} size="small" sx={{ height: 20, fontSize: '10.5px' }} />
              <Chip label={`Index: ${stats.indexSize}`} size="small" sx={{ height: 20, fontSize: '10.5px' }} />
              <Chip label={`~${stats.estimatedRows} rows`} size="small" sx={{ height: 20, fontSize: '10.5px' }} />
            </>
          )}
        </Stack>
        <Stack direction="row" spacing={0.75}>
          {canEditColumns && (
            <Button
              data-testid="add-column-btn"
              variant="contained"
              startIcon={<AddIcon sx={{ fontSize: 15 }} />}
              onClick={() => {
                setFormError(null);
                setAddOpen(true);
              }}
            >
              Add Column
            </Button>
          )}
          <Button
            startIcon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
            onClick={() => {
              navigator.clipboard?.writeText(ddl);
              onNotify('DDL copied to clipboard', 'info');
            }}
          >
            Copy DDL
          </Button>
          <Button variant="outlined" startIcon={<OpenInNewIcon sx={{ fontSize: 14 }} />} onClick={() => onOpenDdlInEditor(ddl)}>
            Open in SQL
          </Button>
        </Stack>
      </Stack>

      <Tabs
        value={tab}
        onChange={(_, v) => setTab(v)}
        sx={{ minHeight: 34, px: 1, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { minHeight: 34, py: 0.25 } }}
      >
        <Tab label={`Columns (${columns.length})`} />
        <Tab label={`Indexes (${indexes.length})`} />
        <Tab label={`Foreign Keys (${foreignKeys.length})`} />
        <Tab label={`Constraints & Triggers (${constraints.length + triggers.length})`} />
        <Tab label="DDL" />
      </Tabs>

      <Box sx={{ flex: 1, overflow: 'auto', p: 1 }}>
        {tab === 0 && (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  <TableCell>#</TableCell>
                  <TableCell>Column</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Nullable</TableCell>
                  <TableCell>Default</TableCell>
                  <TableCell>Comment</TableCell>
                  <TableCell>Keys</TableCell>
                  {canEditColumns && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {columns.map((c) => (
                  <TableRow key={c.name} hover data-testid={`struct-col-row-${c.name}`}>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', opacity: 0.6 }}>{c.ordinalPosition}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{c.name}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', color: 'secondary.main' }}>{c.dataType}</TableCell>
                    <TableCell>{c.isNullable ? 'YES' : 'NO'}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', opacity: 0.8 }}>{c.defaultValue ?? '—'}</TableCell>
                    <TableCell sx={{ fontSize: '11.5px', color: 'text.secondary', maxWidth: 200, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.comment ?? '—'}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5}>
                        {c.isPrimaryKey && <Chip icon={<KeyIcon sx={{ fontSize: 12 }} />} label="PK" size="small" color="warning" sx={{ height: 18, fontSize: '10px' }} />}
                        {c.isForeignKey && <Chip icon={<LinkIcon sx={{ fontSize: 12 }} />} label="FK" size="small" color="info" sx={{ height: 18, fontSize: '10px' }} />}
                      </Stack>
                    </TableCell>
                    {canEditColumns && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Tooltip title="Edit column (rename, type, nullable, default, comment)">
                          <IconButton data-testid={`edit-col-btn-${c.name}`} size="small" onClick={() => openEditColumn(c)}>
                            <EditOutlinedIcon sx={{ fontSize: 15 }} />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Drop column">
                          <IconButton
                            data-testid={`drop-col-btn-${c.name}`}
                            size="small"
                            color="error"
                            disabled={c.isPrimaryKey}
                            onClick={() => {
                              setFormError(null);
                              setDropCascade(false);
                              setDropTarget(c);
                            }}
                          >
                            <DeleteOutlineIcon sx={{ fontSize: 15 }} />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {tab === 1 && (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Index Name</TableCell>
                  <TableCell>Flags</TableCell>
                  <TableCell>Size</TableCell>
                  <TableCell>Definition</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {indexes.map((ix) => (
                  <TableRow key={ix.name} hover>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{ix.name}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5}>
                        {ix.isPrimary && <Chip label="PRIMARY" size="small" color="warning" sx={{ height: 18, fontSize: '10px' }} />}
                        {ix.isUnique && <Chip label="UNIQUE" size="small" color="primary" sx={{ height: 18, fontSize: '10px' }} />}
                      </Stack>
                    </TableCell>
                    <TableCell>{ix.size}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11.5px' }}>{ix.definition}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {tab === 2 && (
          <TableContainer component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Constraint</TableCell>
                  <TableCell>Column</TableCell>
                  <TableCell>References</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {foreignKeys.map((fk) => (
                  <TableRow key={`${fk.name}-${fk.column_name}`} hover>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{fk.name}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{fk.column_name}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', color: 'primary.main' }}>
                      {fk.foreign_schema}.{fk.foreign_table}({fk.foreign_column})
                    </TableCell>
                  </TableRow>
                ))}
                {foreignKeys.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} align="center" sx={{ py: 2, opacity: 0.6 }}>No foreign keys defined</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {tab === 3 && (
          <Stack spacing={1.5}>
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Constraint</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Definition</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {constraints.map((c) => (
                    <TableRow key={c.name} hover>
                      <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{c.name}</TableCell>
                      <TableCell>{c.type}</TableCell>
                      <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{c.definition}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            {triggers.length > 0 && (
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Trigger</TableCell>
                      <TableCell>Definition</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {triggers.map((t) => (
                      <TableRow key={t.name} hover>
                        <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 600 }}>{t.name}</TableCell>
                        <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{t.definition}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Stack>
        )}

        {tab === 4 && (
          <Paper
            variant="outlined"
            component="pre"
            data-testid="ddl-code-block"
            sx={{ m: 0, p: 1.5, fontFamily: '"JetBrains Mono", monospace', fontSize: '12.5px', lineHeight: 1.6, overflow: 'auto', whiteSpace: 'pre-wrap' }}
          >
            {ddl}
          </Paper>
        )}
      </Box>

      {/* Add Column Dialog */}
      <Dialog data-testid="add-column-dialog" open={addOpen} onClose={() => setAddOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add Column to <code>{schema}.{name}</code></DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <TextField data-testid="add-col-name-input" autoFocus label="Column Name" fullWidth value={addForm.name} onChange={(e) => setAddForm((p) => ({ ...p, name: e.target.value }))} />
            <Autocomplete
              freeSolo
              options={PG_COMMON_TYPES}
              inputValue={addForm.dataType}
              onInputChange={(_, val) => setAddForm((p) => ({ ...p, dataType: val }))}
              renderInput={(params) => <TextField {...params} data-testid="add-col-type-input" label="PostgreSQL Data Type" fullWidth />}
            />
            <Stack direction="row" spacing={1.5} alignItems="center">
              <FormControlLabel
                control={<Switch data-testid="add-col-nullable-switch" checked={addForm.isNullable} onChange={(e) => setAddForm((p) => ({ ...p, isNullable: e.target.checked }))} />}
                label="Allow NULL"
              />
              <TextField data-testid="add-col-default-input" label="Default Expression (e.g. 0, 'n/a', NOW())" fullWidth value={addForm.defaultValue} onChange={(e) => setAddForm((p) => ({ ...p, defaultValue: e.target.value }))} />
            </Stack>
            <TextField data-testid="add-col-comment-input" label="Column Comment (optional)" fullWidth value={addForm.comment} onChange={(e) => setAddForm((p) => ({ ...p, comment: e.target.value }))} />
            <Box component="pre" data-testid="add-col-sql-preview" sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontFamily: '"JetBrains Mono", monospace', fontSize: 11.5, whiteSpace: 'pre-wrap' }}>
              {addPreviewSql}
            </Box>
            {formError && <Alert severity="error">{formError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddOpen(false)}>Cancel</Button>
          <Button data-testid="add-col-submit" variant="contained" disabled={busy} onClick={handleAddColumn}>
            {busy ? 'Adding...' : 'Execute ADD COLUMN'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit / Alter Column Dialog */}
      <Dialog data-testid="edit-column-dialog" open={Boolean(editTarget)} onClose={() => setEditTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Alter Column <code>{editTarget?.name}</code></DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            <TextField data-testid="edit-col-name-input" autoFocus label="Column Name" fullWidth value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} />
            <Autocomplete
              freeSolo
              options={PG_COMMON_TYPES}
              inputValue={editForm.dataType}
              onInputChange={(_, val) => setEditForm((p) => ({ ...p, dataType: val }))}
              renderInput={(params) => <TextField {...params} data-testid="edit-col-type-input" label="PostgreSQL Data Type" fullWidth />}
            />
            {editTarget && editForm.dataType.trim().toLowerCase() !== editTarget.dataType.toLowerCase() && (
              <TextField
                data-testid="edit-col-using-input"
                label="USING cast expression (optional)"
                placeholder={`e.g. ${editTarget.name}::${editForm.dataType}`}
                fullWidth
                value={editForm.usingExpression}
                onChange={(e) => setEditForm((p) => ({ ...p, usingExpression: e.target.value }))}
              />
            )}
            <Stack direction="row" spacing={1.5} alignItems="center">
              <FormControlLabel
                control={<Switch data-testid="edit-col-nullable-switch" checked={editForm.isNullable} onChange={(e) => setEditForm((p) => ({ ...p, isNullable: e.target.checked }))} />}
                label="Allow NULL"
              />
              <TextField data-testid="edit-col-default-input" label="Default Expression (blank drops default)" fullWidth value={editForm.defaultValue} onChange={(e) => setEditForm((p) => ({ ...p, defaultValue: e.target.value }))} />
            </Stack>
            <TextField data-testid="edit-col-comment-input" label="Column Comment (blank clears comment)" fullWidth value={editForm.comment} onChange={(e) => setEditForm((p) => ({ ...p, comment: e.target.value }))} />
            <Box component="pre" data-testid="edit-col-sql-preview" sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontFamily: '"JetBrains Mono", monospace', fontSize: 11.5, whiteSpace: 'pre-wrap' }}>
              {alterPreviewSql}
            </Box>
            {formError && <Alert severity="error">{formError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditTarget(null)}>Cancel</Button>
          <Button data-testid="edit-col-submit" variant="contained" disabled={busy} onClick={handleAlterColumn}>
            {busy ? 'Applying...' : 'Apply ALTER COLUMN'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Drop Column Dialog */}
      <Dialog data-testid="drop-column-dialog" open={Boolean(dropTarget)} onClose={() => setDropTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Drop Column <code>{dropTarget?.name}</code>?</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.25}>
            <Alert severity="warning">
              Dropping a column permanently removes its data from <strong>{schema}.{name}</strong>.
            </Alert>
            <FormControlLabel
              control={<Switch checked={dropCascade} onChange={(e) => setDropCascade(e.target.checked)} />}
              label="CASCADE (drop dependent views/constraints)"
            />
            <Box component="pre" sx={{ m: 0, p: 1, borderRadius: 1, bgcolor: 'action.hover', fontFamily: '"JetBrains Mono", monospace', fontSize: 11.5 }}>
              {dropTarget ? `ALTER TABLE ${qIdent(schema)}.${qIdent(name)} DROP COLUMN ${qIdent(dropTarget.name)}${dropCascade ? ' CASCADE' : ''};` : ''}
            </Box>
            {formError && <Alert severity="error">{formError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDropTarget(null)}>Cancel</Button>
          <Button data-testid="drop-col-submit" variant="contained" color="error" disabled={busy} onClick={handleDropColumn}>
            {busy ? 'Dropping...' : 'Drop Column'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
