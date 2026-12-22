import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import RefreshIcon from '@mui/icons-material/Refresh';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong';
import KeyIcon from '@mui/icons-material/Key';
import LinkIcon from '@mui/icons-material/Link';
import type { ErDiagramData } from '../types';
import { api } from '../api';

interface ErDiagramViewProps {
  connectionId: string;
  schemas: Array<{ name: string; owner: string; tableCount: number }>;
  initialSchema: string;
  onOpenTable: (schema: string, table: string, type: 'table') => void;
  onNotify: (msg: string, severity?: 'success' | 'error' | 'info') => void;
}

const CARD_WIDTH = 228;
const CARD_HEADER_H = 34;
const COL_ROW_H = 22;

export const ErDiagramView: React.FC<ErDiagramViewProps> = ({
  connectionId,
  schemas,
  initialSchema,
  onOpenTable,
  onNotify,
}) => {
  const [schema, setSchema] = useState(initialSchema);
  const [data, setData] = useState<ErDiagramData | null>(null);
  const [loading, setLoading] = useState(false);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const dragRef = useRef<{ table: string; startX: number; startY: number; origX: number; origY: number } | null>(null);

  const autoLayout = useCallback((er: ErDiagramData) => {
    const cols = Math.max(2, Math.ceil(Math.sqrt(er.tables.length)));
    const next: Record<string, { x: number; y: number }> = {};
    er.tables.forEach((t, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      next[t.name] = { x: 40 + col * 290, y: 40 + row * 280 };
    });
    setPositions(next);
  }, []);

  const load = useCallback(async (targetSchema: string) => {
    setLoading(true);
    try {
      const res = await api.getErDiagram(connectionId, targetSchema);
      setData(res);
      autoLayout(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load ER diagram', 'error');
    } finally {
      setLoading(false);
    }
  }, [connectionId, autoLayout, onNotify]);

  useEffect(() => {
    load(schema);
  }, [schema, load]);

  const tableHeights = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of data?.tables ?? []) {
      map[t.name] = CARD_HEADER_H + Math.min(t.columns.length, 10) * COL_ROW_H + (t.columns.length > 10 ? 20 : 6);
    }
    return map;
  }, [data]);

  const q = search.trim().toLowerCase();

  const handleMouseMove = (e: React.MouseEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / zoom;
    const dy = (e.clientY - d.startY) / zoom;
    setPositions((p) => ({
      ...p,
      [d.table]: { x: Math.max(10, d.origX + dx), y: Math.max(10, d.origY + dy) },
    }));
  };

  const handleMouseUp = () => {
    dragRef.current = null;
  };

  return (
    <Box
      data-testid="er-diagram-view"
      sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <Stack
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ px: 1.5, py: 0.6, borderBottom: '1px solid', borderColor: 'divider', flexShrink: 0 }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="subtitle2" fontWeight={700}>
            ER Diagram
          </Typography>
          <Select
            data-testid="er-schema-select"
            size="small"
            value={schema}
            onChange={(e) => setSchema(e.target.value)}
            sx={{ height: 26, fontSize: '12px', fontFamily: '"JetBrains Mono", monospace' }}
          >
            {schemas.map((s) => (
              <MenuItem key={s.name} value={s.name}>
                {s.name}
              </MenuItem>
            ))}
          </Select>
          {data && (
            <Chip
              label={`${data.tables.length} tables · ${data.edges.length} relationships`}
              size="small"
              variant="outlined"
              sx={{ height: 20, fontSize: '10.5px' }}
            />
          )}
        </Stack>

        <Stack direction="row" spacing={0.5} alignItems="center">
          <TextField
            size="small"
            placeholder="Highlight table..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ fontSize: 14 }} />
                </InputAdornment>
              ),
              sx: { height: 26, fontSize: '12px', width: 170 },
            }}
          />
          <Tooltip title="Zoom Out">
            <IconButton size="small" onClick={() => setZoom((z) => Math.max(0.55, Math.round((z - 0.1) * 10) / 10))}>
              <ZoomOutIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <Typography variant="caption" sx={{ minWidth: 36, textAlign: 'center', fontFamily: '"JetBrains Mono", monospace' }}>
            {Math.round(zoom * 100)}%
          </Typography>
          <Tooltip title="Zoom In">
            <IconButton size="small" onClick={() => setZoom((z) => Math.min(1.6, Math.round((z + 0.1) * 10) / 10))}>
              <ZoomInIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Auto Arrange">
            <IconButton size="small" onClick={() => { if (data) autoLayout(data); setZoom(1); }}>
              <CenterFocusStrongIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Refresh ER">
            <IconButton size="small" onClick={() => load(schema)}>
              <RefreshIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      <Box sx={{ flex: 1, overflow: 'auto', position: 'relative', bgcolor: 'background.default' }}>
        {loading && (
          <Stack alignItems="center" justifyContent="center" sx={{ height: '100%' }}>
            <CircularProgress size={26} />
          </Stack>
        )}

        {!loading && data && (
          <Box
            sx={{
              position: 'relative',
              width: 1400,
              height: 980,
              transform: `scale(${zoom})`,
              transformOrigin: '0 0',
            }}
          >
            {/* Foreign Key SVG Bezier Connectors */}
            <svg
              width={1400}
              height={980}
              style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
            >
              <defs>
                <marker id="fk-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" fillOpacity="0.85" />
                </marker>
              </defs>
              {data.edges.map((edge) => {
                const src = positions[edge.sourceTable];
                const dst = positions[edge.targetTable];
                if (!src || !dst) return null;
                const srcH = tableHeights[edge.sourceTable] ?? 120;
                const dstH = tableHeights[edge.targetTable] ?? 120;
                const x1 = src.x + CARD_WIDTH / 2;
                const y1 = src.y + srcH / 2;
                const x2 = dst.x + CARD_WIDTH / 2;
                const y2 = dst.y + dstH / 2;
                const dx = Math.abs(x2 - x1) * 0.45 + 40;
                const startRight = x2 >= x1;
                const sx = startRight ? src.x + CARD_WIDTH : src.x;
                const tx = startRight ? dst.x : dst.x + CARD_WIDTH;
                const cx1 = startRight ? sx + dx : sx - dx;
                const cx2 = startRight ? tx - dx : tx + dx;
                const isHighlighted =
                  selectedTable === edge.sourceTable || selectedTable === edge.targetTable;
                return (
                  <path
                    key={edge.name}
                    d={`M ${sx} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${tx} ${y2}`}
                    fill="none"
                    stroke={isHighlighted ? '#38bdf8' : 'rgba(148,163,184,0.45)'}
                    strokeWidth={isHighlighted ? 2.4 : 1.4}
                    markerEnd="url(#fk-arrow)"
                  />
                );
              })}
            </svg>

            {/* Draggable Table Cards */}
            {data.tables.map((tbl) => {
              const pos = positions[tbl.name] ?? { x: 40, y: 40 };
              const matchesSearch = !q || tbl.name.toLowerCase().includes(q);
              const isSelected = selectedTable === tbl.name;
              return (
                <Paper
                  key={tbl.name}
                  data-testid={`er-table-${tbl.name}`}
                  elevation={isSelected ? 6 : 2}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setSelectedTable(tbl.name);
                    dragRef.current = {
                      table: tbl.name,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: pos.x,
                      origY: pos.y,
                    };
                  }}
                  onDoubleClick={() => onOpenTable(tbl.schema, tbl.name, 'table')}
                  sx={{
                    position: 'absolute',
                    left: pos.x,
                    top: pos.y,
                    width: CARD_WIDTH,
                    cursor: 'grab',
                    opacity: matchesSearch ? 1 : 0.25,
                    border: '1px solid',
                    borderColor: isSelected ? 'primary.main' : 'divider',
                    overflow: 'hidden',
                    transition: 'opacity 150ms, border-color 150ms',
                    userSelect: 'none',
                  }}
                >
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                    sx={{
                      px: 1,
                      height: CARD_HEADER_H,
                      bgcolor: isSelected ? 'primary.main' : 'action.hover',
                      color: isSelected ? '#0b0f14' : 'text.primary',
                      borderBottom: '1px solid',
                      borderColor: 'divider',
                    }}
                  >
                    <Typography variant="caption" fontWeight={700} fontFamily='"JetBrains Mono", monospace' noWrap>
                      {tbl.name}
                    </Typography>
                    <Typography variant="caption" sx={{ fontSize: '10px', opacity: 0.78 }}>
                      ~{tbl.estimatedRows}
                    </Typography>
                  </Stack>
                  <Box sx={{ py: 0.25 }}>
                    {tbl.columns.slice(0, 10).map((col) => (
                      <Stack
                        key={col.name}
                        direction="row"
                        alignItems="center"
                        spacing={0.5}
                        sx={{ px: 0.85, height: COL_ROW_H }}
                      >
                        <Box sx={{ width: 14, display: 'flex', justifyContent: 'center' }}>
                          {col.pk ? (
                            <KeyIcon sx={{ fontSize: 11, color: 'warning.main' }} />
                          ) : col.fk ? (
                            <LinkIcon sx={{ fontSize: 11, color: 'info.main' }} />
                          ) : null}
                        </Box>
                        <Typography sx={{ fontSize: '11px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                          {col.name}
                        </Typography>
                        <Typography sx={{ fontSize: '9.5px', color: 'text.secondary' }} noWrap>
                          {col.type.replace('character varying', 'varchar').replace('timestamp with time zone', 'timestamptz')}
                        </Typography>
                      </Stack>
                    ))}
                    {tbl.columns.length > 10 && (
                      <Typography variant="caption" color="text.secondary" sx={{ pl: 1.5, fontSize: '10px' }}>
                        +{tbl.columns.length - 10} more columns
                      </Typography>
                    )}
                  </Box>
                </Paper>
              );
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
};
