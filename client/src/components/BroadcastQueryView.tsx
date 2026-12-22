import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import type { BroadcastQueryResult, ConnectionSummary } from '../types';
import { api } from '../api';
import { formatCellValue, formatDurationMs } from '../utils/workbenchUtils';

interface BroadcastQueryViewProps {
  connections: ConnectionSummary[];
  initialSql?: string;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

export const BroadcastQueryView: React.FC<BroadcastQueryViewProps> = ({
  connections,
  initialSql = 'SELECT id, name, plan, mrr_cents FROM public.organizations ORDER BY id ASC LIMIT 8;',
  onNotify,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(connections.slice(0, 3).map((c) => c.id));
  const [sql, setSql] = useState(initialSql);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BroadcastQueryResult | null>(null);

  const toggleConn = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleRun = async () => {
    if (selectedIds.length === 0 || !sql.trim()) return;
    setLoading(true);
    try {
      const res = await api.broadcastQuery(selectedIds, sql);
      setResult(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Broadcast failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box data-testid="broadcast-query-view" sx={{ height: '100%', display: 'flex', flexDirection: 'column', p: 1.5, gap: 1.25, overflow: 'hidden' }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle1" fontWeight={700}>
            Multi-Environment Broadcast Query
          </Typography>
          <Chip label="Read-Only Safe Mode" size="small" color="info" variant="outlined" sx={{ height: 20, fontSize: '10.5px' }} />
        </Stack>
        <Button
          data-testid="broadcast-run-btn"
          variant="contained"
          disabled={loading || selectedIds.length === 0}
          startIcon={<PlayArrowRoundedIcon />}
          onClick={handleRun}
        >
          {loading ? 'Running...' : `Broadcast to ${selectedIds.length} Env(s)`}
        </Button>
      </Stack>

      <Stack direction="row" spacing={1} flexWrap="wrap" alignItems="center">
        {connections.map((c) => (
          <FormControlLabel
            key={c.id}
            sx={{ m: 0, pr: 1, border: '1px solid', borderColor: selectedIds.includes(c.id) ? 'primary.main' : 'divider', borderRadius: 1 }}
            control={
              <Checkbox
                size="small"
                checked={selectedIds.includes(c.id)}
                onChange={() => toggleConn(c.id)}
              />
            }
            label={
              <Stack direction="row" spacing={0.6} alignItems="center">
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.colorTag }} />
                <Typography variant="caption" fontWeight={600}>
                  {c.name}
                </Typography>
                <Chip label={c.environment} size="small" sx={{ height: 15, fontSize: '9px' }} />
              </Stack>
            }
          />
        ))}
      </Stack>

      <TextField
        data-testid="broadcast-sql-input"
        multiline
        minRows={3}
        maxRows={5}
        fullWidth
        value={sql}
        onChange={(e) => setSql(e.target.value)}
        InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace', fontSize: 12.5 } }}
      />

      {result && (
        <Stack direction="row" spacing={1} alignItems="center">
          {result.drift.schemaMismatch || result.drift.rowCountMismatch || result.drift.anyError ? (
            <Chip
              data-testid="broadcast-drift-badge"
              icon={<WarningAmberIcon sx={{ fontSize: 14 }} />}
              label={`Drift Detected: ${[
                result.drift.schemaMismatch ? 'Schema mismatch' : '',
                result.drift.rowCountMismatch ? 'Row count mismatch' : '',
                result.drift.anyError ? 'Connection error' : '',
              ]
                .filter(Boolean)
                .join(' · ')}`}
              color="warning"
              size="small"
            />
          ) : (
            <Chip
              data-testid="broadcast-drift-badge"
              icon={<CheckCircleOutlineIcon sx={{ fontSize: 14 }} />}
              label="No Drift — Schemas & Row Counts Match"
              color="success"
              size="small"
            />
          )}
        </Stack>
      )}

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'grid', gridTemplateColumns: `repeat(${Math.max(1, Math.min(result?.results.length ?? 1, 3))}, minmax(300px, 1fr))`, gap: 1.25 }}>
        {(result?.results ?? []).map((r) => (
          <Paper key={r.connectionId} variant="outlined" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            <Stack
              direction="row"
              justifyContent="space-between"
              alignItems="center"
              sx={{ px: 1.25, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'action.hover' }}
            >
              <Stack direction="row" spacing={0.75} alignItems="center">
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: r.colorTag }} />
                <Typography variant="body2" fontWeight={700}>
                  {r.connectionName}
                </Typography>
                <Chip label={r.environment} size="small" sx={{ height: 16, fontSize: '9.5px' }} />
              </Stack>
              <Typography variant="caption" sx={{ fontFamily: '"JetBrains Mono", monospace' }}>
                {r.rowCount} rows · {formatDurationMs(r.executionMs)}
              </Typography>
            </Stack>
            {r.ok ? (
              <TableContainer sx={{ flex: 1, overflow: 'auto' }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      {r.columns.map((c) => (
                        <TableCell key={c.name} sx={{ fontWeight: 700, fontFamily: '"JetBrains Mono", monospace' }}>
                          {c.name}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {r.rows.slice(0, 50).map((row, idx) => (
                      <TableRow key={idx} hover>
                        {r.columns.map((c) => (
                          <TableCell key={c.name} sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                            {formatCellValue(row[c.name])}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            ) : (
              <Box sx={{ p: 1.5 }}>
                <Alert severity="error">{r.error}</Alert>
              </Box>
            )}
          </Paper>
        ))}
      </Box>
    </Box>
  );
};
