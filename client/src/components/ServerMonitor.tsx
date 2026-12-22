import React, { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import RefreshIcon from '@mui/icons-material/Refresh';
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined';
import type { AutoRefreshInterval, ServerStats } from '../types';
import { api } from '../api';
import { AUTO_REFRESH_OPTIONS } from '../utils/workbenchUtils';

interface ServerMonitorProps {
  connectionId: string;
  isReadOnly: boolean;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

export const ServerMonitor: React.FC<ServerMonitorProps> = ({ connectionId, isReadOnly, onNotify }) => {
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshSec, setRefreshSec] = useState<AutoRefreshInterval>(5);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getServerStats(connectionId);
      setStats(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load server stats', 'error');
    } finally {
      setLoading(false);
    }
  }, [connectionId, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (refreshSec <= 0) return;
    const t = window.setInterval(load, refreshSec * 1000);
    return () => window.clearInterval(t);
  }, [refreshSec, load]);

  const handleCancel = async (pid: number) => {
    try {
      await api.terminateBackend(connectionId, pid, true);
      onNotify(`Sent cancel signal to PID ${pid}`, 'success');
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cancel failed', 'error');
    }
  };

  return (
    <Box data-testid="server-monitor" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', p: 1.5, gap: 1.5 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle1" fontWeight={700}>
            Server Activity Monitor
          </Typography>
          {stats && (
            <Chip label={stats.version} size="small" color="primary" variant="outlined" sx={{ height: 22, fontSize: '11px' }} />
          )}
        </Stack>
        <Stack direction="row" spacing={1} alignItems="center">
          <Select
            size="small"
            value={refreshSec}
            onChange={(e) => setRefreshSec(Number(e.target.value) as AutoRefreshInterval)}
            sx={{ height: 26, fontSize: '12px' }}
          >
            {AUTO_REFRESH_OPTIONS.map((o) => (
              <MenuItem key={o.value} value={o.value}>
                {o.value === 0 ? 'Auto: Off' : `Auto: ${o.label}`}
              </MenuItem>
            ))}
          </Select>
          <Button startIcon={<RefreshIcon sx={{ fontSize: 15 }} />} variant="outlined" onClick={load}>
            Refresh
          </Button>
        </Stack>
      </Stack>

      {loading && <LinearProgress sx={{ height: 2 }} />}

      {stats && (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 1 }}>
          <Paper variant="outlined" sx={{ p: 1.25 }}>
            <Typography variant="caption" color="text.secondary">
              Database Size
            </Typography>
            <Typography variant="h6" fontFamily='"JetBrains Mono", monospace' fontWeight={700}>
              {stats.dbSize}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {stats.database}
            </Typography>
          </Paper>
          <Paper variant="outlined" sx={{ p: 1.25 }}>
            <Typography variant="caption" color="text.secondary">
              Cache Hit Ratio
            </Typography>
            <Typography variant="h6" fontFamily='"JetBrains Mono", monospace' fontWeight={700} color="success.main">
              {Number(stats.cacheHitRatio).toFixed(2)}%
            </Typography>
            <LinearProgress variant="determinate" value={Number(stats.cacheHitRatio)} color="success" sx={{ mt: 0.5, height: 4, borderRadius: 2 }} />
          </Paper>
          <Paper variant="outlined" sx={{ p: 1.25 }}>
            <Typography variant="caption" color="text.secondary">
              Active Connections
            </Typography>
            <Typography variant="h6" fontFamily='"JetBrains Mono", monospace' fontWeight={700} color="primary.main">
              {stats.activeConnections} / {stats.totalConnections}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Max allowed: {stats.maxConnections}
            </Typography>
          </Paper>
          <Paper variant="outlined" sx={{ p: 1.25 }}>
            <Typography variant="caption" color="text.secondary">
              Idle Backends
            </Typography>
            <Typography variant="h6" fontFamily='"JetBrains Mono", monospace' fontWeight={700}>
              {stats.idleConnections}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Pooled &amp; ready
            </Typography>
          </Paper>
        </Box>
      )}

      <TableContainer component={Paper} variant="outlined" sx={{ flex: 1, overflow: 'auto' }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>PID</TableCell>
              <TableCell>User</TableCell>
              <TableCell>App</TableCell>
              <TableCell>State</TableCell>
              <TableCell>Duration</TableCell>
              <TableCell>Wait</TableCell>
              <TableCell>Query</TableCell>
              <TableCell align="right">Action</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {(stats?.activeQueries ?? []).map((q) => (
              <TableRow key={q.pid} hover>
                <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>{q.pid}</TableCell>
                <TableCell>{q.user}</TableCell>
                <TableCell sx={{ opacity: 0.8 }}>{q.application || '—'}</TableCell>
                <TableCell>
                  <Chip
                    label={q.state || 'unknown'}
                    size="small"
                    color={q.state === 'active' ? 'success' : 'default'}
                    variant="outlined"
                    sx={{ height: 18, fontSize: '10.5px' }}
                  />
                </TableCell>
                <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace' }}>
                  {q.durationSec !== null ? `${q.durationSec}s` : '—'}
                </TableCell>
                <TableCell>{q.waitEvent ?? '—'}</TableCell>
                <TableCell
                  sx={{
                    fontFamily: '"JetBrains Mono", monospace',
                    fontSize: '11.5px',
                    maxWidth: 420,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {q.query}
                </TableCell>
                <TableCell align="right">
                  {!isReadOnly && q.state === 'active' && (
                    <Tooltip title="Cancel Query (pg_cancel_backend)">
                      <IconButton size="small" color="warning" onClick={() => handleCancel(q.pid)}>
                        <StopCircleOutlinedIcon sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
};
