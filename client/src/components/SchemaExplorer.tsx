import React, { useMemo, useState } from 'react';
import {
  Box,
  Chip,
  Collapse,
  IconButton,
  InputAdornment,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import RefreshIcon from '@mui/icons-material/Refresh';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import FunctionsIcon from '@mui/icons-material/Functions';
import NumbersIcon from '@mui/icons-material/Numbers';
import BoltIcon from '@mui/icons-material/Bolt';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import FormatListNumberedIcon from '@mui/icons-material/FormatListNumbered';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import CodeIcon from '@mui/icons-material/Code';
import KeyIcon from '@mui/icons-material/Key';
import type { AutocompletePayload, PinnedObject, SchemaObjects } from '../types';

interface SchemaExplorerProps {
  schemas: Array<{ name: string; owner: string; tableCount: number }>;
  activeSchema: string;
  onSchemaChange: (schema: string) => void;
  objects: SchemaObjects | null;
  autocompleteMeta: AutocompletePayload | null;
  pinnedObjects: PinnedObject[];
  connectionId: string | null;
  onRefresh: () => void;
  onOpenTable: (schema: string, name: string, type: 'table' | 'view') => void;
  onOpenStructure: (schema: string, name: string, type: string) => void;
  onGenerateSelect: (schema: string, name: string) => void;
  onTogglePin: (schema: string, name: string, objectType: string) => void;
}

export const SchemaExplorer: React.FC<SchemaExplorerProps> = ({
  schemas,
  activeSchema,
  onSchemaChange,
  objects,
  autocompleteMeta,
  pinnedObjects,
  connectionId,
  onRefresh,
  onOpenTable,
  onOpenStructure,
  onGenerateSelect,
  onTogglePin,
}) => {
  const [filter, setFilter] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    pinned: true,
    tables: true,
    views: true,
    matviews: true,
    functions: false,
    sequences: false,
    indexes: false,
    triggers: false,
    enums: false,
  });
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});

  const toggleGroup = (key: string) => setExpandedGroups((p) => ({ ...p, [key]: !p[key] }));
  const toggleTableCols = (key: string) => setExpandedTables((p) => ({ ...p, [key]: !p[key] }));

  const q = filter.trim().toLowerCase();
  const isPinned = (schema: string, name: string) =>
    pinnedObjects.some((p) => p.connectionId === connectionId && p.schemaName === schema && p.objectName === name);

  const columnsLookup = useMemo(() => {
    const map = new Map<string, Array<{ name: string; type: string; pk: boolean }>>();
    for (const rel of autocompleteMeta?.relations ?? []) {
      map.set(`${rel.schema}.${rel.name}`, rel.columns);
    }
    return map;
  }, [autocompleteMeta]);

  const filterList = <T extends { name: string }>(items: T[] = []): T[] =>
    q ? items.filter((item) => item.name.toLowerCase().includes(q)) : items;

  const connPins = pinnedObjects.filter((p) => p.connectionId === connectionId);

  const renderGroupHeader = (key: string, label: string, count: number, icon: React.ReactNode) => (
    <Stack
      data-testid={`explorer-group-${key}`}
      direction="row"
      alignItems="center"
      spacing={0.5}
      onClick={() => toggleGroup(key)}
      sx={{
        px: 0.75,
        py: 0.35,
        cursor: 'pointer',
        userSelect: 'none',
        borderRadius: 0.75,
        '&:hover': { bgcolor: 'action.hover' },
      }}
    >
      {expandedGroups[key] ? <ExpandMoreIcon sx={{ fontSize: 15 }} /> : <ChevronRightIcon sx={{ fontSize: 15 }} />}
      <Box sx={{ display: 'flex', color: 'text.secondary' }}>{icon}</Box>
      <Typography variant="caption" fontWeight={600} sx={{ flex: 1, letterSpacing: '0.02em' }}>
        {label}
      </Typography>
      <Typography variant="caption" sx={{ color: 'text.secondary', fontSize: '10.5px', fontFamily: '"JetBrains Mono", monospace' }}>
        {count}
      </Typography>
    </Stack>
  );

  const renderRelationItem = (
    name: string,
    type: 'table' | 'view' | 'materialized_view',
    metaBadge: string,
  ) => {
    const key = `${activeSchema}.${name}`;
    const cols = columnsLookup.get(key) ?? [];
    const pinned = isPinned(activeSchema, name);
    const expanded = Boolean(expandedTables[key]);

    return (
      <Box key={key}>
        <Stack
          data-testid={`explorer-item-${activeSchema}.${name}`}
          direction="row"
          alignItems="center"
          spacing={0.4}
          sx={{
            pl: 1.5,
            pr: 0.5,
            py: 0.25,
            borderRadius: 0.75,
            cursor: 'pointer',
            '&:hover': { bgcolor: 'action.hover' },
            '&:hover .row-actions': { opacity: 1 },
          }}
        >
          <IconButton
            size="small"
            onClick={(e) => {
              e.stopPropagation();
              toggleTableCols(key);
            }}
            sx={{ p: 0.15 }}
            aria-label={`Toggle columns for ${name}`}
          >
            {expanded ? <ExpandMoreIcon sx={{ fontSize: 13 }} /> : <ChevronRightIcon sx={{ fontSize: 13 }} />}
          </IconButton>
          <Stack
            direction="row"
            alignItems="center"
            spacing={0.6}
            sx={{ flex: 1, minWidth: 0 }}
            onClick={() => onOpenTable(activeSchema, name, type === 'table' ? 'table' : 'view')}
          >
            {type === 'table' ? (
              <TableChartOutlinedIcon sx={{ fontSize: 14, color: 'primary.main', flexShrink: 0 }} />
            ) : type === 'materialized_view' ? (
              <LayersOutlinedIcon sx={{ fontSize: 14, color: 'warning.main', flexShrink: 0 }} />
            ) : (
              <VisibilityOutlinedIcon sx={{ fontSize: 14, color: 'secondary.main', flexShrink: 0 }} />
            )}
            <Typography
              variant="body2"
              noWrap
              sx={{ flex: 1, fontSize: '12px', fontFamily: '"JetBrains Mono", monospace' }}
            >
              {name}
            </Typography>
          </Stack>
          <Typography
            className="row-meta"
            variant="caption"
            sx={{ color: 'text.secondary', fontSize: '10px', mr: 0.25, flexShrink: 0 }}
          >
            {metaBadge}
          </Typography>
          <Stack className="row-actions" direction="row" sx={{ opacity: pinned ? 1 : 0, transition: 'opacity 120ms' }}>
            <Tooltip title="Structure & DDL">
              <IconButton
                data-testid={`structure-btn-${activeSchema}.${name}`}
                size="small"
                sx={{ p: 0.2 }}
                onClick={() => onOpenStructure(activeSchema, name, type)}
              >
                <AccountTreeOutlinedIcon sx={{ fontSize: 13 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title="Open SELECT query">
              <IconButton size="small" sx={{ p: 0.2 }} onClick={() => onGenerateSelect(activeSchema, name)}>
                <CodeIcon sx={{ fontSize: 13 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title={pinned ? 'Unpin' : 'Pin favorite'}>
              <IconButton
                data-testid={`pin-btn-${activeSchema}.${name}`}
                size="small"
                sx={{ p: 0.2, color: pinned ? 'warning.main' : 'inherit' }}
                onClick={() => onTogglePin(activeSchema, name, type)}
              >
                {pinned ? <PushPinIcon sx={{ fontSize: 13 }} /> : <PushPinOutlinedIcon sx={{ fontSize: 13 }} />}
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
        <Collapse in={expanded} timeout="auto" unmountOnExit>
          <Box sx={{ pl: 4.5, pr: 1, py: 0.25, borderLeft: '1px dashed', borderColor: 'divider', ml: 2.3 }}>
            {cols.map((col) => (
              <Stack key={col.name} direction="row" spacing={0.5} alignItems="center" sx={{ py: 0.1 }}>
                {col.pk ? (
                  <KeyIcon sx={{ fontSize: 10.5, color: 'warning.main' }} />
                ) : (
                  <Box sx={{ width: 10.5 }} />
                )}
                <Typography sx={{ fontSize: '11px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                  {col.name}
                </Typography>
                <Typography sx={{ fontSize: '10px', color: 'text.secondary' }} noWrap>
                  {col.type.replace('character varying', 'varchar').replace('timestamp with time zone', 'timestamptz')}
                </Typography>
              </Stack>
            ))}
          </Box>
        </Collapse>
      </Box>
    );
  };

  if (!connectionId) {
    return (
      <Box sx={{ p: 2, textAlign: 'center', color: 'text.secondary' }}>
        <Typography variant="body2">Select or create a PostgreSQL connection to browse objects.</Typography>
      </Box>
    );
  }

  const tables = filterList(objects?.tables);
  const views = filterList(objects?.views);
  const matviews = filterList(objects?.materializedViews);
  const functions = filterList(objects?.functions);
  const sequences = filterList(objects?.sequences);
  const indexes = filterList(objects?.indexes);
  const triggers = filterList(objects?.triggers);
  const enums = filterList(objects?.enums);

  return (
    <Box data-testid="schema-explorer" sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Stack spacing={0.75} sx={{ p: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" spacing={0.5} alignItems="center">
          <Select
            data-testid="schema-select"
            size="small"
            fullWidth
            value={activeSchema}
            onChange={(e) => onSchemaChange(e.target.value)}
            sx={{ height: 27, fontSize: '12px', fontFamily: '"JetBrains Mono", monospace' }}
          >
            {schemas.map((s) => (
              <MenuItem key={s.name} value={s.name} data-testid={`schema-opt-${s.name}`}>
                <Stack direction="row" justifyContent="space-between" width="100%" alignItems="center">
                  <span>{s.name}</span>
                  <Chip label={s.tableCount} size="small" sx={{ height: 16, fontSize: '10px', ml: 1 }} />
                </Stack>
              </MenuItem>
            ))}
          </Select>
          <Tooltip title="Refresh schema & autocomplete">
            <IconButton data-testid="explorer-refresh-btn" onClick={onRefresh} size="small">
              <RefreshIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        </Stack>
        <TextField
          data-testid="explorer-search-input"
          placeholder="Filter tables, views, functions..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: 15, opacity: 0.7 }} />
              </InputAdornment>
            ),
            sx: { height: 27, fontSize: '12px' },
          }}
        />
      </Stack>

      <Box sx={{ flex: 1, overflowY: 'auto', p: 0.5 }}>
        {connPins.length > 0 && (
          <Box mb={0.5}>
            {renderGroupHeader('pinned', 'Pinned', connPins.length, <PushPinIcon sx={{ fontSize: 14 }} />)}
            <Collapse in={expandedGroups.pinned}>
              {connPins.map((pin) => (
                <Stack
                  key={`${pin.schemaName}.${pin.objectName}`}
                  data-testid={`pinned-item-${pin.schemaName}.${pin.objectName}`}
                  direction="row"
                  alignItems="center"
                  spacing={0.6}
                  onClick={() => onOpenTable(pin.schemaName, pin.objectName, pin.objectType === 'view' ? 'view' : 'table')}
                  sx={{ px: 2, py: 0.25, borderRadius: 0.75, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
                >
                  <PushPinIcon sx={{ fontSize: 12, color: 'warning.main' }} />
                  <Typography sx={{ fontSize: '11.5px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                    {pin.schemaName}.{pin.objectName}
                  </Typography>
                </Stack>
              ))}
            </Collapse>
          </Box>
        )}

        {renderGroupHeader('tables', 'Tables', tables.length, <TableChartOutlinedIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.tables}>
          {tables.map((t) => renderRelationItem(t.name, 'table', `${t.estimatedRows >= 0 ? t.estimatedRows : ''}`))}
        </Collapse>

        {renderGroupHeader('views', 'Views', views.length, <VisibilityOutlinedIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.views}>
          {views.map((v) => renderRelationItem(v.name, 'view', 'view'))}
        </Collapse>

        {renderGroupHeader('matviews', 'Materialized Views', matviews.length, <LayersOutlinedIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.matviews}>
          {matviews.map((m) => renderRelationItem(m.name, 'materialized_view', 'mat'))}
        </Collapse>

        {renderGroupHeader('functions', 'Functions', functions.length, <FunctionsIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.functions}>
          {functions.map((fn) => (
            <Stack
              key={`${fn.name}(${fn.args})`}
              direction="row"
              alignItems="center"
              spacing={0.6}
              onClick={() => onOpenStructure(activeSchema, fn.name, 'function')}
              sx={{ pl: 2.5, pr: 1, py: 0.25, cursor: 'pointer', borderRadius: 0.75, '&:hover': { bgcolor: 'action.hover' } }}
            >
              <FunctionsIcon sx={{ fontSize: 13, color: 'info.main' }} />
              <Typography sx={{ fontSize: '11.5px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                {fn.name}({fn.args})
              </Typography>
            </Stack>
          ))}
        </Collapse>

        {renderGroupHeader('sequences', 'Sequences', sequences.length, <NumbersIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.sequences}>
          {sequences.map((seq) => (
            <Stack
              key={seq.name}
              direction="row"
              alignItems="center"
              spacing={0.6}
              onClick={() => onOpenStructure(activeSchema, seq.name, 'sequence')}
              sx={{ pl: 2.5, pr: 1, py: 0.25, cursor: 'pointer', borderRadius: 0.75, '&:hover': { bgcolor: 'action.hover' } }}
            >
              <FormatListNumberedIcon sx={{ fontSize: 13, color: 'text.secondary' }} />
              <Typography sx={{ fontSize: '11.5px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                {seq.name}
              </Typography>
            </Stack>
          ))}
        </Collapse>

        {renderGroupHeader('indexes', 'Indexes', indexes.length, <KeyIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.indexes}>
          {indexes.map((ix) => (
            <Stack key={ix.name} direction="row" spacing={0.5} sx={{ pl: 2.5, pr: 1, py: 0.2 }}>
              <Typography sx={{ fontSize: '11px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                {ix.name}
              </Typography>
              <Typography variant="caption" sx={{ fontSize: '10px', color: 'text.secondary' }}>
                {ix.size}
              </Typography>
            </Stack>
          ))}
        </Collapse>

        {renderGroupHeader('triggers', 'Triggers', triggers.length, <BoltIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.triggers}>
          {triggers.map((trg) => (
            <Stack key={`${trg.tableName}.${trg.name}`} direction="row" spacing={0.5} sx={{ pl: 2.5, pr: 1, py: 0.2 }}>
              <Typography sx={{ fontSize: '11px', fontFamily: '"JetBrains Mono", monospace' }} noWrap>
                {trg.name} → {trg.tableName}
              </Typography>
            </Stack>
          ))}
        </Collapse>

        {renderGroupHeader('enums', 'Enums / Types', enums.length, <CategoryOutlinedIcon sx={{ fontSize: 14 }} />)}
        <Collapse in={expandedGroups.enums}>
          {enums.map((en) => (
            <Stack
              key={en.name}
              direction="row"
              alignItems="center"
              spacing={0.5}
              onClick={() => onOpenStructure(activeSchema, en.name, 'enum')}
              sx={{ pl: 2.5, pr: 1, py: 0.25, cursor: 'pointer', borderRadius: 0.75, '&:hover': { bgcolor: 'action.hover' } }}
            >
              <Typography sx={{ fontSize: '11.5px', fontFamily: '"JetBrains Mono", monospace', flex: 1 }} noWrap>
                {en.name}
              </Typography>
              <Chip label={en.values.length} size="small" sx={{ height: 15, fontSize: '9.5px' }} />
            </Stack>
          ))}
        </Collapse>
      </Box>
    </Box>
  );
};
