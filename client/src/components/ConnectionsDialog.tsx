import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import type { ConnectionInput, ConnectionSummary, EnvironmentType, SslMode } from '../types';
import { api } from '../api';

interface ConnectionsDialogProps {
  open: boolean;
  onClose: () => void;
  profileId: string;
  connections: ConnectionSummary[];
  activeConnectionId: string | null;
  onConnectionsChanged: (conns: ConnectionSummary[], selectId?: string) => void;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

const ENV_COLORS: Record<EnvironmentType, string> = {
  local: '#38bdf8',
  dev: '#22c55e',
  staging: '#f59e0b',
  prod: '#ef4444',
};

const EMPTY_FORM: ConnectionInput = {
  name: '',
  host: '127.0.0.1',
  port: 5432,
  database: 'pgdeck_demo',
  username: 'pgdeck',
  password: '',
  sslMode: 'disable',
  colorTag: '#38bdf8',
  environment: 'local',
  isReadOnly: false,
  poolSize: 20,
};

export const ConnectionsDialog: React.FC<ConnectionsDialogProps> = ({
  open,
  onClose,
  profileId,
  connections,
  activeConnectionId,
  onConnectionsChanged,
  onNotify,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ConnectionInput>({ ...EMPTY_FORM });
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const startNew = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setTestResult(null);
  };

  const startEdit = (conn: ConnectionSummary) => {
    setEditingId(conn.id);
    setForm({
      name: conn.name,
      host: conn.host,
      port: conn.port,
      database: conn.database,
      username: conn.username,
      password: '',
      sslMode: conn.sslMode,
      colorTag: conn.colorTag,
      environment: conn.environment,
      isReadOnly: conn.isReadOnly,
      poolSize: conn.poolSize ?? 20,
    });
    setTestResult(null);
  };

  const handleDuplicate = async (conn: ConnectionSummary) => {
    try {
      const { connection } = await api.createConnection(profileId, {
        name: `${conn.name} (Copy)`,
        host: conn.host,
        port: conn.port,
        database: conn.database,
        username: conn.username,
        password: '',
        sslMode: conn.sslMode,
        colorTag: conn.colorTag,
        environment: conn.environment,
        isReadOnly: conn.isReadOnly,
      });
      onConnectionsChanged([...connections, connection]);
      onNotify(`Duplicated "${conn.name}"`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate failed', 'error');
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res =
        editingId && !form.password
          ? await api.testConnection(editingId)
          : await api.testNewConnection(form);
      if (res.ok) {
        setTestResult({ ok: true, msg: `Connected in ${res.latencyMs} ms · ${res.version}` });
      } else {
        setTestResult({ ok: false, msg: res.error ?? 'Connection failed' });
      }
    } catch (err) {
      setTestResult({ ok: false, msg: err instanceof Error ? err.message : 'Test failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.host.trim() || !form.database.trim() || !form.username.trim()) {
      setTestResult({ ok: false, msg: 'Name, host, database, and username are required.' });
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        const patch: Partial<ConnectionInput> = { ...form };
        if (!patch.password) delete patch.password;
        const { connection } = await api.updateConnection(editingId, patch);
        onConnectionsChanged(connections.map((c) => (c.id === editingId ? connection : c)), connection.id);
        onNotify(`Updated connection "${connection.name}"`, 'success');
      } else {
        const { connection } = await api.createConnection(profileId, form);
        onConnectionsChanged([...connections, connection], connection.id);
        onNotify(`Created connection "${connection.name}"`, 'success');
      }
      startNew();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (conn: ConnectionSummary) => {
    try {
      await api.deleteConnection(conn.id);
      const next = connections.filter((c) => c.id !== conn.id);
      onConnectionsChanged(next, activeConnectionId === conn.id ? next[0]?.id : activeConnectionId ?? undefined);
      if (editingId === conn.id) startNew();
      onNotify(`Deleted "${conn.name}"`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <Dialog data-testid="connections-dialog" open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="subtitle1" fontWeight={700}>
            Connection Manager
          </Typography>
          <Button startIcon={<AddIcon />} onClick={startNew}>
            New Connection
          </Button>
        </Stack>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0, display: 'grid', gridTemplateColumns: '270px 1fr', minHeight: 420 }}>
        {/* Saved Connections List */}
        <Box sx={{ borderRight: '1px solid', borderColor: 'divider', overflowY: 'auto', p: 1 }}>
          <Stack spacing={0.5}>
            {connections.map((conn) => (
              <Box
                key={conn.id}
                data-testid={`conn-list-item-${conn.name}`}
                onClick={() => startEdit(conn)}
                sx={{
                  p: 1,
                  borderRadius: 1,
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: editingId === conn.id ? 'primary.main' : 'transparent',
                  bgcolor: editingId === conn.id ? 'action.selected' : 'transparent',
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <Stack direction="row" alignItems="center" spacing={0.75}>
                  <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: conn.colorTag, flexShrink: 0 }} />
                  <Typography variant="body2" fontWeight={600} noWrap sx={{ flex: 1 }}>
                    {conn.name}
                  </Typography>
                  {conn.isReadOnly && <LockOutlinedIcon sx={{ fontSize: 13, color: 'warning.main' }} />}
                </Stack>
                <Typography variant="caption" color="text.secondary" display="block" noWrap sx={{ fontFamily: '"JetBrains Mono", monospace', pl: 2 }}>
                  {conn.host}:{conn.port}/{conn.database}
                </Typography>
                <Stack direction="row" justifyContent="space-between" alignItems="center" mt={0.5} pl={2}>
                  <Chip label={conn.environment} size="small" sx={{ height: 16, fontSize: '9.5px', textTransform: 'uppercase' }} />
                  <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
                    <Tooltip title="Edit">
                      <IconButton size="small" onClick={() => startEdit(conn)} sx={{ p: 0.25 }}>
                        <EditOutlinedIcon sx={{ fontSize: 14 }} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Duplicate">
                      <IconButton size="small" onClick={() => handleDuplicate(conn)} sx={{ p: 0.25 }}>
                        <ContentCopyIcon sx={{ fontSize: 13 }} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Delete">
                      <IconButton
                        data-testid={`conn-delete-${conn.name}`}
                        size="small"
                        color="error"
                        onClick={() => handleDelete(conn)}
                        sx={{ p: 0.25 }}
                      >
                        <DeleteOutlineIcon sx={{ fontSize: 14 }} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </Stack>
              </Box>
            ))}
            {connections.length === 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ p: 2, textAlign: 'center' }}>
                No connections saved for this profile yet.
              </Typography>
            )}
          </Stack>
        </Box>

        {/* Connection Form */}
        <Box sx={{ p: 2, overflowY: 'auto' }}>
          <Stack spacing={1.5}>
            <Typography variant="subtitle2" fontWeight={700}>
              {editingId ? 'Edit Connection' : 'Add PostgreSQL Connection'}
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                data-testid="conn-name-input"
                label="Connection Name"
                fullWidth
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="e.g. Analytics Replica"
              />
              <TextField
                select
                label="Environment"
                value={form.environment}
                onChange={(e) => {
                  const env = e.target.value as EnvironmentType;
                  setForm((p) => ({ ...p, environment: env, colorTag: ENV_COLORS[env] }));
                }}
                sx={{ minWidth: 130 }}
              >
                <MenuItem value="local">Local</MenuItem>
                <MenuItem value="dev">Dev</MenuItem>
                <MenuItem value="staging">Staging</MenuItem>
                <MenuItem value="prod">Production</MenuItem>
              </TextField>
            </Stack>

            <Stack direction="row" spacing={1}>
              <TextField
                data-testid="conn-host-input"
                label="Host"
                fullWidth
                value={form.host}
                onChange={(e) => setForm((p) => ({ ...p, host: e.target.value }))}
              />
              <TextField
                data-testid="conn-port-input"
                label="Port"
                type="number"
                value={form.port}
                onChange={(e) => setForm((p) => ({ ...p, port: Number(e.target.value) || 5432 }))}
                sx={{ width: 120 }}
              />
            </Stack>

            <Stack direction="row" spacing={1}>
              <TextField
                data-testid="conn-db-input"
                label="Database"
                fullWidth
                value={form.database}
                onChange={(e) => setForm((p) => ({ ...p, database: e.target.value }))}
              />
              <TextField
                data-testid="conn-user-input"
                label="Username"
                fullWidth
                value={form.username}
                onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
              />
            </Stack>

            <Stack direction="row" spacing={1}>
              <TextField
                data-testid="conn-password-input"
                label={editingId ? 'Password (leave blank to keep)' : 'Password'}
                type="password"
                fullWidth
                value={form.password ?? ''}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
              />
              <TextField
                select
                label="SSL Mode"
                value={form.sslMode}
                onChange={(e) => setForm((p) => ({ ...p, sslMode: e.target.value as SslMode }))}
                sx={{ minWidth: 130 }}
              >
                <MenuItem value="disable">Disable</MenuItem>
                <MenuItem value="prefer">Prefer</MenuItem>
                <MenuItem value="require">Require</MenuItem>
              </TextField>
            </Stack>

            <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
              <FormControlLabel
                control={
                  <Switch
                    data-testid="conn-readonly-switch"
                    checked={form.isReadOnly}
                    onChange={(e) => setForm((p) => ({ ...p, isReadOnly: e.target.checked }))}
                  />
                }
                label="Read-only safety mode"
              />
              <TextField
                data-testid="conn-poolsize-input"
                label="Pool Size"
                type="number"
                inputProps={{ min: 4, max: 50 }}
                value={form.poolSize ?? 20}
                onChange={(e) => setForm((p) => ({ ...p, poolSize: Math.min(50, Math.max(4, Number(e.target.value) || 20)) }))}
                sx={{ width: 110 }}
              />
            </Stack>

            {testResult && (
              <Alert
                data-testid="conn-test-result"
                severity={testResult.ok ? 'success' : 'error'}
                icon={testResult.ok ? <CheckCircleOutlineIcon fontSize="small" /> : undefined}
              >
                {testResult.msg}
              </Alert>
            )}

            <Divider />

            <Stack direction="row" spacing={1} justifyContent="space-between">
              <Button data-testid="conn-test-btn" variant="outlined" disabled={testing} onClick={handleTest}>
                {testing ? 'Testing...' : 'Test Connection'}
              </Button>
              <Button data-testid="conn-save-btn" variant="contained" disabled={saving} onClick={handleSave}>
                {saving ? 'Saving...' : editingId ? 'Update Connection' : 'Save Connection'}
              </Button>
            </Stack>
          </Stack>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};
