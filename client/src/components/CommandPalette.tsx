import React, { useMemo, useState } from 'react';
import {
  Box,
  Chip,
  Dialog,
  InputAdornment,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import AddIcon from '@mui/icons-material/Add';
import type { AutocompletePayload, SavedQuery, ThemeId } from '../types';
import { WORKBENCH_THEMES } from '../theme/themes';
import { LAYOUT_PRESETS, type LayoutPreset } from '../utils/workbenchUtils';

interface CommandItem {
  id: string;
  label: string;
  subtitle: string;
  group: string;
  icon: React.ReactNode;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  autocompleteMeta: AutocompletePayload | null;
  savedQueries: SavedQuery[];
  onOpenTable: (schema: string, name: string, type: 'table' | 'view') => void;
  onOpenSavedQuery: (q: SavedQuery) => void;
  onNewQueryTab: () => void;
  onSelectTheme: (themeId: ThemeId) => void;
  onApplyPreset: (preset: LayoutPreset) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  autocompleteMeta,
  savedQueries,
  onOpenTable,
  onOpenSavedQuery,
  onNewQueryTab,
  onSelectTheme,
  onApplyPreset,
}) => {
  const [search, setSearch] = useState('');

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'new-query',
        label: 'New SQL Query Tab',
        subtitle: 'Open a blank PostgreSQL query editor',
        group: 'Action',
        icon: <AddIcon fontSize="small" />,
        action: onNewQueryTab,
      },
    ];

    for (const rel of autocompleteMeta?.relations ?? []) {
      list.push({
        id: `rel-${rel.schema}.${rel.name}`,
        label: `${rel.schema}.${rel.name}`,
        subtitle: `${rel.type.replace('_', ' ')} · ${rel.columns.length} columns`,
        group: 'Object',
        icon: rel.type === 'table' ? <TableChartOutlinedIcon fontSize="small" /> : <VisibilityOutlinedIcon fontSize="small" />,
        action: () => onOpenTable(rel.schema, rel.name, rel.type === 'table' ? 'table' : 'view'),
      });
    }

    for (const sq of savedQueries) {
      list.push({
        id: `sq-${sq.id}`,
        label: sq.name,
        subtitle: `${sq.folder} · ${sq.sqlText.slice(0, 50)}`,
        group: 'Saved Query',
        icon: <BookmarkBorderIcon fontSize="small" />,
        action: () => onOpenSavedQuery(sq),
      });
    }

    for (const preset of LAYOUT_PRESETS) {
      list.push({
        id: `layout-${preset.id}`,
        label: `Layout: ${preset.label}`,
        subtitle: preset.description,
        group: 'Layout',
        icon: <DashboardCustomizeOutlinedIcon fontSize="small" />,
        action: () => onApplyPreset(preset),
      });
    }

    for (const theme of WORKBENCH_THEMES) {
      list.push({
        id: `theme-${theme.id}`,
        label: `Theme: ${theme.label}`,
        subtitle: `${theme.mode} material theme`,
        group: 'Theme',
        icon: <PaletteOutlinedIcon fontSize="small" />,
        action: () => onSelectTheme(theme.id),
      });
    }

    return list;
  }, [autocompleteMeta, savedQueries, onNewQueryTab, onOpenTable, onOpenSavedQuery, onApplyPreset, onSelectTheme]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items.slice(0, 30);
    return items.filter((i) => i.label.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q) || i.group.toLowerCase().includes(q)).slice(0, 30);
  }, [items, search]);

  return (
    <Dialog
      data-testid="command-palette"
      open={open}
      onClose={() => {
        setSearch('');
        onClose();
      }}
      maxWidth="sm"
      fullWidth
      PaperProps={{ sx: { mt: '-15vh' } }}
    >
      <Box sx={{ p: 1.25, borderBottom: '1px solid', borderColor: 'divider' }}>
        <TextField
          autoFocus
          fullWidth
          data-testid="command-palette-input"
          placeholder="Jump to table, view, saved query, layout preset, or theme..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && filtered[0]) {
              filtered[0].action();
              setSearch('');
              onClose();
            }
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
          }}
        />
      </Box>
      <List dense sx={{ maxHeight: 360, overflowY: 'auto', p: 0.5 }}>
        {filtered.map((item) => (
          <ListItemButton
            key={item.id}
            data-testid={`cmd-item-${item.id}`}
            onClick={() => {
              item.action();
              setSearch('');
              onClose();
            }}
            sx={{ borderRadius: 1 }}
          >
            <ListItemIcon sx={{ minWidth: 32 }}>{item.icon}</ListItemIcon>
            <ListItemText
              primary={item.label}
              secondary={item.subtitle}
              primaryTypographyProps={{ fontSize: 13, fontWeight: 600 }}
              secondaryTypographyProps={{ fontSize: 11, noWrap: true }}
            />
            <Chip label={item.group} size="small" variant="outlined" sx={{ height: 18, fontSize: '10px' }} />
          </ListItemButton>
        ))}
        {filtered.length === 0 && (
          <Typography variant="body2" color="text.secondary" align="center" sx={{ py: 3 }}>
            No matching commands or objects
          </Typography>
        )}
      </List>
    </Dialog>
  );
};
