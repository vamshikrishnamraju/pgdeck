import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { api } from '../api';

interface McpHubViewProps {
  connectionId: string | null;
  profileId: string;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

export const McpHubView: React.FC<McpHubViewProps> = ({ connectionId, profileId, onNotify }) => {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.getMcpInfo>> | null>(null);
  const [tab, setTab] = useState(0);
  const [selectedTool, setSelectedTool] = useState('list_schemas');
  const [argsText, setArgsText] = useState(JSON.stringify({ connectionId: connectionId ?? '' }, null, 2));
  const [rpcOutput, setRpcOutput] = useState<string>('');
  const [running, setRunning] = useState(false);

  useEffect(() => {
    api.getMcpInfo().then(setInfo).catch((err) => onNotify(err.message, 'error'));
  }, [onNotify]);

  useEffect(() => {
    if (selectedTool === 'list_profiles') setArgsText('{}');
    else if (selectedTool === 'list_connections') setArgsText(JSON.stringify({ profileId }, null, 2));
    else if (selectedTool === 'describe_table') setArgsText(JSON.stringify({ connectionId: connectionId ?? '', schema: 'public', table: 'users' }, null, 2));
    else if (selectedTool === 'run_query') setArgsText(JSON.stringify({ connectionId: connectionId ?? '', sql: 'SELECT name, plan FROM public.organizations ORDER BY id LIMIT 5;' }, null, 2));
    else if (selectedTool === 'explain_query') setArgsText(JSON.stringify({ connectionId: connectionId ?? '', sql: "SELECT * FROM public.orders WHERE status = 'delivered'", analyze: true }, null, 2));
    else if (selectedTool === 'list_objects' || selectedTool === 'get_er_diagram') setArgsText(JSON.stringify({ connectionId: connectionId ?? '', schema: 'public' }, null, 2));
    else setArgsText(JSON.stringify({ connectionId: connectionId ?? '' }, null, 2));
  }, [selectedTool, connectionId, profileId]);

  const handleRunTool = async () => {
    setRunning(true);
    try {
      const parsedArgs = JSON.parse(argsText || '{}');
      const res = await api.callMcpRpc({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: selectedTool, arguments: parsedArgs },
      });
      setRpcOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setRpcOutput(JSON.stringify({ error: err instanceof Error ? err.message : 'Invalid JSON or RPC error' }, null, 2));
    } finally {
      setRunning(false);
    }
  };

  if (!info) {
    return (
      <Stack alignItems="center" justifyContent="center" sx={{ height: '100%' }}>
        <CircularProgress size={24} />
      </Stack>
    );
  }

  return (
    <Box data-testid="mcp-hub-view" sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', p: 1.5, gap: 1.25 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle1" fontWeight={700}>
            PgDeck MCP Server Hub
          </Typography>
          <Chip label={`${info.server.name} v${info.server.version}`} size="small" color="primary" variant="outlined" sx={{ height: 20 }} />
          <Chip label={`Protocol ${info.server.protocolVersion}`} size="small" sx={{ height: 20 }} />
          <Chip label={`${info.tools.length} Tools · ${info.prompts.length} Prompts`} size="small" color="success" variant="outlined" sx={{ height: 20 }} />
        </Stack>
      </Stack>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ minHeight: 34, '& .MuiTab-root': { minHeight: 34, py: 0.25 } }}>
        <Tab label="Interactive Tool Tester" />
        <Tab label="Client Config (HTTP & stdio)" />
        <Tab label="Resources & Prompts" />
      </Tabs>

      {tab === 0 && (
        <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '260px 1fr', gap: 1.25, overflow: 'hidden' }}>
          <Paper variant="outlined" sx={{ overflowY: 'auto', p: 0.75 }}>
            <Stack spacing={0.5}>
              {info.tools.map((tool) => (
                <Box
                  key={tool.name}
                  data-testid={`mcp-tool-${tool.name}`}
                  onClick={() => setSelectedTool(tool.name)}
                  sx={{
                    p: 0.85,
                    borderRadius: 1,
                    cursor: 'pointer',
                    border: '1px solid',
                    borderColor: selectedTool === tool.name ? 'primary.main' : 'transparent',
                    bgcolor: selectedTool === tool.name ? 'action.selected' : 'transparent',
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  <Typography variant="body2" fontWeight={700} fontFamily='"JetBrains Mono", monospace' fontSize={12}>
                    {tool.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {tool.description}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Paper>

          <Stack spacing={1} sx={{ minHeight: 0, overflow: 'hidden' }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="subtitle2" fontFamily='"JetBrains Mono", monospace'>
                tools/call → {selectedTool}
              </Typography>
              <Button
                data-testid="mcp-call-btn"
                variant="contained"
                startIcon={<PlayArrowRoundedIcon />}
                disabled={running}
                onClick={handleRunTool}
              >
                {running ? 'Calling...' : 'Invoke Tool'}
              </Button>
            </Stack>
            <TextField
              multiline
              minRows={4}
              maxRows={6}
              label="Arguments (JSON)"
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace', fontSize: 12 } }}
            />
            <Paper
              data-testid="mcp-rpc-output"
              variant="outlined"
              component="pre"
              sx={{
                flex: 1,
                m: 0,
                p: 1.25,
                overflow: 'auto',
                fontFamily: '"JetBrains Mono", monospace',
                fontSize: 11.5,
                bgcolor: 'background.default',
              }}
            >
              {rpcOutput || '// Invoke a tool to inspect the live JSON-RPC 2.0 response'}
            </Paper>
          </Stack>
        </Box>
      )}

      {tab === 1 && (
        <Box sx={{ flex: 1, overflow: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          {(['http', 'stdio'] as const).map((mode) => {
            const json = JSON.stringify(info.configs[mode], null, 2);
            return (
              <Paper key={mode} variant="outlined" sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Typography variant="subtitle2" fontWeight={700}>
                    {mode === 'http' ? 'HTTP / JSON-RPC Transport' : 'Stdio Transport (Claude / Cursor / Antigravity)'}
                  </Typography>
                  <Button
                    size="small"
                    startIcon={<ContentCopyIcon sx={{ fontSize: 14 }} />}
                    onClick={() => {
                      navigator.clipboard?.writeText(json);
                      onNotify(`Copied ${mode.toUpperCase()} MCP config`, 'info');
                    }}
                  >
                    Copy
                  </Button>
                </Stack>
                <Box component="pre" sx={{ m: 0, p: 1.25, bgcolor: 'background.default', borderRadius: 1, fontFamily: '"JetBrains Mono", monospace', fontSize: 12, overflow: 'auto' }}>
                  {json}
                </Box>
              </Paper>
            );
          })}
        </Box>
      )}

      {tab === 2 && (
        <Box sx={{ flex: 1, overflow: 'auto', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
          <Paper variant="outlined" sx={{ p: 1.5 }}>
            <Typography variant="subtitle2" fontWeight={700} gutterBottom>
              Readable Resources
            </Typography>
            <Stack spacing={1}>
              {info.resources.map((r) => (
                <Box key={r.uri} sx={{ p: 1, borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>
                  <Typography variant="body2" fontWeight={600} fontFamily='"JetBrains Mono", monospace'>
                    {r.uri}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {r.description}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Paper>
          <Paper variant="outlined" sx={{ p: 1.5 }}>
            <Typography variant="subtitle2" fontWeight={700} gutterBottom>
              Reusable Architect Prompts
            </Typography>
            <Stack spacing={1}>
              {info.prompts.map((p) => (
                <Box key={p.name} sx={{ p: 1, borderRadius: 1, border: '1px solid', borderColor: 'divider' }}>
                  <Typography variant="body2" fontWeight={600} fontFamily='"JetBrains Mono", monospace'>
                    {p.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {p.description}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Paper>
        </Box>
      )}
    </Box>
  );
};
