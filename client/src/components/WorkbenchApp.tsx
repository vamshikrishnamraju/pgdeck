import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  TextField,
  ThemeProvider,
  Tooltip,
  Typography,
  CssBaseline,
} from '@mui/material';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import StopRoundedIcon from '@mui/icons-material/StopRounded';
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined';
import BookmarkAddOutlinedIcon from '@mui/icons-material/BookmarkAddOutlined';
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import HistoryIcon from '@mui/icons-material/History';
import CableIcon from '@mui/icons-material/Cable';
import MonitorHeartOutlinedIcon from '@mui/icons-material/MonitorHeartOutlined';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import CodeIcon from '@mui/icons-material/Code';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import StarIcon from '@mui/icons-material/Star';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import SpeedOutlinedIcon from '@mui/icons-material/SpeedOutlined';
import HubOutlinedIcon from '@mui/icons-material/HubOutlined';
import CompareIcon from '@mui/icons-material/Compare';
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import type {
  AutocompletePayload,
  AutoRefreshInterval,
  ColumnInfo,
  ConnectionSummary,
  OpenTabRecord,
  PanelId,
  PinnedObject,
  QueryHistoryEntry,
  QueryStatementResult,
  SavedQuery,
  SchemaObjects,
  ThemeId,
  UserPreferences,
  UserProfile,
  WorkspaceLayout,
} from '../types';
import { api } from '../api';
import { buildMuiTheme, getThemeDef, WORKBENCH_THEMES } from '../theme/themes';
import { LAYOUT_PRESETS, formatDurationMs, reorderArray, type LayoutPreset } from '../utils/workbenchUtils';
import {
  extractExplainAnnotations,
  extractQueryParams,
  interpolateQueryParams,
  type ExplainGutterAnnotation,
} from '../utils/analyticsUtils';
import { SqlEditor } from './SqlEditor';
import { DataGridMrt } from './DataGridMrt';
import { SchemaExplorer } from './SchemaExplorer';
import { ErrorBoundary } from './ErrorBoundary';

// Lazy-loaded heavy tabs & dialogs for ultra-fast initial boot!
const StructureView = React.lazy(() => import('./StructureView').then((m) => ({ default: m.StructureView })));
const ExplainView = React.lazy(() => import('./ExplainView').then((m) => ({ default: m.ExplainView })));
const ServerMonitor = React.lazy(() => import('./ServerMonitor').then((m) => ({ default: m.ServerMonitor })));
const ErDiagramView = React.lazy(() => import('./ErDiagramView').then((m) => ({ default: m.ErDiagramView })));
const BroadcastQueryView = React.lazy(() => import('./BroadcastQueryView').then((m) => ({ default: m.BroadcastQueryView })));
const McpHubView = React.lazy(() => import('./McpHubView').then((m) => ({ default: m.McpHubView })));
const ConnectionsDialog = React.lazy(() => import('./ConnectionsDialog').then((m) => ({ default: m.ConnectionsDialog })));
const ProfilesDialog = React.lazy(() => import('./ProfilesDialog').then((m) => ({ default: m.ProfilesDialog })));
const CommandPalette = React.lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })));

const DEFAULT_SAMPLE_SQL = `-- Welcome to PgDeck! Press Ctrl+Space for schema-aware autocomplete, Ctrl+Enter to run.
SELECT
  o.name AS organization,
  o.plan,
  COUNT(u.id) AS user_count,
  ROUND(o.mrr_cents / 100.0, 2) AS mrr_usd
FROM public.organizations o
LEFT JOIN public.users u ON u.org_id = o.id
GROUP BY o.id, o.name, o.plan, o.mrr_cents
ORDER BY mrr_usd DESC;`;

interface TableTabRuntime {
  rows: Record<string, unknown>[];
  columns: ColumnInfo[];
  primaryKeys: string[];
  totalCount: number;
  isEstimatedCount?: boolean;
  loading: boolean;
  executionMs?: number;
  generatedSql?: string;
  isEditable: boolean;
  query: {
    page: number;
    pageSize: number;
    sorting: Array<{ id: string; desc: boolean }>;
    filters: Array<{ id: string; value: unknown }>;
    globalFilter: string;
    exactCount?: boolean;
  };
}

interface QueryTabRuntime {
  loading: boolean;
  queryId?: string;
  results: QueryStatementResult[];
  activeResultIdx: number;
  error?: string;
  totalExecutionMs?: number;
}

const DEFAULT_LAYOUT: WorkspaceLayout = {
  explorerPosition: 'left',
  explorerVisible: true,
  explorerWidth: 256,
  splitDirection: 'vertical',
  editorFirst: true,
  editorSizePct: 44,
  activePanel: 'explorer',
};

const SHORTCUTS = [
  ['Ctrl + Enter', 'Run SQL query or selection'],
  ['Ctrl + Space', 'Trigger schema-aware autocomplete'],
  ['Ctrl + Shift + F', 'Format PostgreSQL SQL'],
  ['Ctrl + Shift + E', 'Run EXPLAIN ANALYZE + gutter heatmap'],
  ['Ctrl + S', 'Save query to profile library'],
  ['Ctrl + K', 'Open Command Palette'],
  ['F1', 'Toggle keyboard shortcut cheat sheet'],
];

function makeTabId(): string {
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const LazyFallback = () => (
  <Stack alignItems="center" justifyContent="center" sx={{ height: '100%' }}>
    <CircularProgress size={22} />
  </Stack>
);

export const WorkbenchApp: React.FC = () => {
  const [booting, setBooting] = useState(true);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeProfile, setActiveProfile] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [layout, setLayout] = useState<WorkspaceLayout>(DEFAULT_LAYOUT);
  const [connections, setConnections] = useState<ConnectionSummary[]>([]);
  const [activeConnId, setActiveConnId] = useState<string | null>(null);

  const [tabs, setTabs] = useState<OpenTabRecord[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [savedQueryParams, setSavedQueryParams] = useState<Record<string, string>>({});
  const [historyList, setHistoryList] = useState<QueryHistoryEntry[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [pinnedObjects, setPinnedObjects] = useState<PinnedObject[]>([]);
  const [tableStates, setTableStates] = useState<Record<string, Record<string, unknown>>>({});

  // Schema metadata
  const [schemas, setSchemas] = useState<Array<{ name: string; owner: string; tableCount: number }>>([]);
  const [activeSchema, setActiveSchema] = useState<string>('public');
  const [objects, setObjects] = useState<SchemaObjects | null>(null);
  const [autocompleteMeta, setAutocompleteMeta] = useState<AutocompletePayload | null>(null);

  // Runtime states per tab
  const [queryRuntime, setQueryRuntime] = useState<Record<string, QueryTabRuntime>>({});
  const [tableRuntime, setTableRuntime] = useState<Record<string, TableTabRuntime>>({});
  const [structureData, setStructureData] = useState<Record<string, Awaited<ReturnType<typeof api.getTableStructure>>>>({});
  const [explainData, setExplainData] = useState<Record<string, { plan: Record<string, unknown>; analyze: boolean; sql: string }>>({});
  const [explainHeatmaps, setExplainHeatmaps] = useState<Record<string, ExplainGutterAnnotation[]>>({});

  // Dialogs & Menus
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [saveQueryOpen, setSaveQueryOpen] = useState(false);
  const [saveQueryDraft, setSaveQueryDraft] = useState({ name: '', folder: 'General', description: '' });
  const [destructivePrompt, setDestructivePrompt] = useState<{ tabId: string; sql: string; reasons: string[] } | null>(null);
  const [paramPrompt, setParamPrompt] = useState<{ tabId: string; sql: string; keys: string[]; values: Record<string, string> } | null>(null);
  const [themeAnchor, setThemeAnchor] = useState<null | HTMLElement>(null);
  const [layoutAnchor, setLayoutAnchor] = useState<null | HTMLElement>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Drag-and-drop state
  const [draggingTabIdx, setDraggingTabIdx] = useState<number | null>(null);
  const [draggingPanel, setDraggingPanel] = useState<'sidebar' | 'editor' | 'results' | null>(null);
  const [dropZoneHighlight, setDropZoneHighlight] = useState<'left' | 'right' | 'editor' | 'results' | null>(null);

  const [toast, setToast] = useState<{ open: boolean; msg: string; severity: 'success' | 'error' | 'info' }>({
    open: false,
    msg: '',
    severity: 'info',
  });

  const notify = useCallback((msg: string, severity: 'success' | 'error' | 'info' = 'info') => {
    setToast({ open: true, msg, severity });
  }, []);

  const themeId: ThemeId = preferences?.themeId ?? 'slate-dark';
  const density = preferences?.density ?? 'compact';
  const themeDef = useMemo(() => getThemeDef(themeId), [themeId]);
  const muiTheme = useMemo(() => buildMuiTheme(themeId, density), [themeId, density]);

  const activeConn = useMemo(() => connections.find((c) => c.id === activeConnId) ?? null, [connections, activeConnId]);
  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) ?? tabs[0] ?? null, [tabs, activeTabId]);

  const hydrateProfile = useCallback(async (profileId: string, pin?: string) => {
    const state = await api.activateProfile(profileId, pin);
    setActiveProfile(state.profile);
    setPreferences(state.preferences);
    setLayout(state.layout);
    setConnections(state.connections);
    setSavedQueries(state.savedQueries);
    setSavedQueryParams(state.savedQueryParams ?? {});
    setPinnedObjects(state.pinnedObjects);
    setTableStates(state.tableStates);

    const firstConnId = state.connections[0]?.id ?? null;
    setActiveConnId(firstConnId);

    if (state.tabs.length > 0) {
      setTabs(state.tabs);
      const act = state.tabs.find((t) => t.isActive) ?? state.tabs[0];
      setActiveTabId(act.id);
    } else {
      const initialTab: OpenTabRecord = {
        id: makeTabId(),
        connectionId: firstConnId,
        tabType: 'query',
        title: 'Query 1',
        content: DEFAULT_SAMPLE_SQL,
        sortOrder: 0,
        isActive: true,
        autoRefreshSeconds: state.preferences.autoRefreshSeconds ?? 0,
      };
      setTabs([initialTab]);
      setActiveTabId(initialTab.id);
    }

    localStorage.setItem('pgdeck.activeProfileId', state.profile.id);
    const hist = await api.listHistory(state.profile.id, '', 100);
    setHistoryList(hist.history);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { profiles: list } = await api.listProfiles();
        setProfiles(list);
        const storedId = localStorage.getItem('pgdeck.activeProfileId');
        const target = list.find((p) => p.id === storedId && !p.hasPin) ?? list.find((p) => !p.hasPin) ?? list[0];
        if (target) {
          await hydrateProfile(target.id);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to initialize PgDeck', 'error');
      } finally {
        setBooting(false);
      }
    })();
  }, [hydrateProfile, notify]);

  // Global keyboard shortcuts: Ctrl+K Command Palette & F1 Shortcuts Cheat Sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'F1') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const desktop = (window as unknown as { pgdeckDesktop?: { onMenuAction?: (cb: (action: string) => void) => () => void } }).pgdeckDesktop;
    const unsubscribe = desktop?.onMenuAction?.((action) => {
      if (action === 'command-palette') {
        setPaletteOpen((prev) => !prev);
      } else if (action === 'new-query') {
        document.querySelector<HTMLButtonElement>('[data-testid="new-query-tab-btn"]')?.click();
      } else if (action === 'run-query') {
        document.querySelector<HTMLButtonElement>('[data-testid="run-sql-btn"]')?.click();
      } else if (action === 'save-query') {
        document.querySelector<HTMLButtonElement>('[data-testid="save-sql-btn"]')?.click();
      }
    });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      unsubscribe?.();
    };
  }, []);

  const refreshMetadata = useCallback(async (connId: string, schema?: string, force = false) => {
    try {
      const [schemaRes, acRes] = await Promise.all([api.listSchemas(connId), api.getAutocomplete(connId, force)]);
      setSchemas(schemaRes.schemas);
      setAutocompleteMeta(acRes);
      const targetSchema = schema ?? (schemaRes.schemas.some((s) => s.name === 'public') ? 'public' : schemaRes.schemas[0]?.name ?? 'public');
      setActiveSchema(targetSchema);
      const objRes = await api.listObjects(connId, targetSchema);
      setObjects(objRes);
    } catch (err) {
      setSchemas([]);
      setObjects(null);
      setAutocompleteMeta(null);
      notify(err instanceof Error ? err.message : 'Failed to load database metadata', 'error');
    }
  }, [notify]);

  useEffect(() => {
    if (activeConnId) refreshMetadata(activeConnId);
    else {
      setSchemas([]);
      setObjects(null);
      setAutocompleteMeta(null);
    }
  }, [activeConnId, refreshMetadata]);

  // Calm 800ms debounced tab persistence
  const tabsSaveTimer = useRef<number | null>(null);
  useEffect(() => {
    if (booting || !activeProfile || tabs.length === 0) return;
    setIsSyncing(true);
    if (tabsSaveTimer.current) window.clearTimeout(tabsSaveTimer.current);
    tabsSaveTimer.current = window.setTimeout(() => {
      const payload = tabs.map((t, i) => ({ ...t, sortOrder: i, isActive: t.id === activeTabId }));
      api.saveTabs(activeProfile.id, payload).finally(() => setIsSyncing(false));
    }, 800);
  }, [tabs, activeTabId, activeProfile, booting]);

  const persistLayout = useCallback((patch: Partial<WorkspaceLayout>) => {
    setLayout((prev) => {
      const next = { ...prev, ...patch };
      if (activeProfile) {
        api.updateLayout(activeProfile.id, next).catch(() => {});
      }
      return next;
    });
  }, [activeProfile]);

  const persistPreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => (prev ? { ...prev, ...patch } : prev));
    if (activeProfile) {
      api.updatePreferences(activeProfile.id, patch).then((res) => setPreferences(res.preferences)).catch(() => {});
    }
  }, [activeProfile]);

  const loadTableTab = useCallback(async (tabId: string, connId: string, schema: string, tableName: string, queryOverride?: TableTabRuntime['query']) => {
    const existingQuery = queryOverride ?? tableRuntime[tabId]?.query ?? {
      page: 0,
      pageSize: preferences?.defaultRowLimit ?? 25,
      sorting: [],
      filters: [],
      globalFilter: '',
    };

    setTableRuntime((prev) => ({
      ...prev,
      [tabId]: {
        rows: prev[tabId]?.rows ?? [],
        columns: prev[tabId]?.columns ?? [],
        primaryKeys: prev[tabId]?.primaryKeys ?? [],
        totalCount: prev[tabId]?.totalCount ?? 0,
        isEditable: prev[tabId]?.isEditable ?? false,
        loading: true,
        query: existingQuery,
      },
    }));

    try {
      const data = await api.fetchRows(connId, schema, tableName, existingQuery);
      setTableRuntime((prev) => ({
        ...prev,
        [tabId]: {
          rows: data.rows,
          columns: data.columns,
          primaryKeys: data.primaryKeys,
          totalCount: data.totalCount,
          isEstimatedCount: data.isEstimatedCount,
          executionMs: data.executionMs,
          generatedSql: data.generatedSql,
          isEditable: data.isEditable,
          loading: false,
          query: existingQuery,
        },
      }));
    } catch (err) {
      setTableRuntime((prev) => ({ ...prev, [tabId]: { ...(prev[tabId] as TableTabRuntime), loading: false } }));
      notify(err instanceof Error ? err.message : 'Failed to fetch table rows', 'error');
    }
  }, [preferences?.defaultRowLimit, tableRuntime, notify]);

  useEffect(() => {
    if (!activeTab || !activeConnId) return;
    const connId = activeTab.connectionId ?? activeConnId;
    if ((activeTab.tabType === 'table' || activeTab.tabType === 'view') && activeTab.schemaName && activeTab.objectName) {
      if (!tableRuntime[activeTab.id]) loadTableTab(activeTab.id, connId, activeTab.schemaName, activeTab.objectName);
    } else if (activeTab.tabType === 'structure' && activeTab.schemaName && activeTab.objectName) {
      if (!structureData[activeTab.id]) {
        const objType = activeTab.content || 'table';
        if (objType === 'function' || objType === 'enum' || objType === 'sequence') {
          api.getObjectDdl(connId, activeTab.schemaName, activeTab.objectName, objType).then((res) => {
            setStructureData((p) => ({
              ...p,
              [activeTab.id]: {
                schema: activeTab.schemaName!, name: activeTab.objectName!, kind: objType,
                columns: [], primaryKeys: [], foreignKeys: [], constraints: [], indexes: [], triggers: [], stats: null, ddl: res.ddl,
              },
            }));
          }).catch((err) => notify(err.message, 'error'));
        } else {
          api.getTableStructure(connId, activeTab.schemaName, activeTab.objectName)
            .then((res) => setStructureData((p) => ({ ...p, [activeTab.id]: res })))
            .catch((err) => notify(err.message, 'error'));
        }
      }
    }
  }, [activeTab, activeConnId, tableRuntime, structureData, loadTableTab, notify]);

  const openSingletonTab = useCallback((tabType: OpenTabRecord['tabType'], title: string, content = '') => {
    const existing = tabs.find((t) => t.tabType === tabType);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = makeTabId();
    setTabs((p) => [...p, { id, connectionId: activeConnId, tabType, title, content, sortOrder: p.length, isActive: true, autoRefreshSeconds: tabType === 'monitor' ? 5 : 0 }]);
    setActiveTabId(id);
  }, [tabs, activeConnId]);

  const openNewQueryTab = useCallback((title?: string, sqlText?: string) => {
    const id = makeTabId();
    setTabs((p) => [
      ...p,
      {
        id,
        connectionId: activeConnId,
        tabType: 'query',
        title: title ?? `Query ${p.filter((t) => t.tabType === 'query').length + 1}`,
        content: sqlText ?? 'SELECT * FROM public.users LIMIT 25;',
        sortOrder: p.length,
        isActive: true,
        autoRefreshSeconds: preferences?.autoRefreshSeconds ?? 0,
      },
    ]);
    setActiveTabId(id);
  }, [activeConnId, preferences?.autoRefreshSeconds]);

  const openTableTab = useCallback((schema: string, name: string, type: 'table' | 'view') => {
    const existing = tabs.find((t) => (t.tabType === 'table' || t.tabType === 'view') && t.connectionId === activeConnId && t.schemaName === schema && t.objectName === name);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const id = makeTabId();
    setTabs((p) => [...p, { id, connectionId: activeConnId, tabType: type, title: `${schema}.${name}`, content: '', schemaName: schema, objectName: name, sortOrder: p.length, isActive: true, autoRefreshSeconds: preferences?.autoRefreshSeconds ?? 0 }]);
    setActiveTabId(id);
  }, [tabs, activeConnId, preferences?.autoRefreshSeconds]);

  const openStructureTab = useCallback((schema: string, name: string, type: string) => {
    const id = makeTabId();
    setTabs((p) => [...p, { id, connectionId: activeConnId, tabType: 'structure', title: `DDL: ${name}`, content: type, schemaName: schema, objectName: name, sortOrder: p.length, isActive: true, autoRefreshSeconds: 0 }]);
    setActiveTabId(id);
  }, [activeConnId]);

  const closeTab = useCallback((id: string) => {
    setTabs((prev) => {
      if (prev.length === 1) return prev;
      const idx = prev.findIndex((t) => t.id === id);
      const next = prev.filter((t) => t.id !== id);
      if (activeTabId === id) setActiveTabId(next[Math.max(0, idx - 1)].id);
      return next;
    });
  }, [activeTabId]);

  const executeQueryConfirmed = useCallback(async (tabId: string, sqlToRun: string) => {
    if (!activeConnId || !activeProfile) {
      notify('Select a PostgreSQL connection first', 'error');
      return;
    }
    const queryId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setQueryRuntime((p) => ({
      ...p,
      [tabId]: { loading: true, queryId, results: p[tabId]?.results ?? [], activeResultIdx: 0, error: undefined },
    }));

    try {
      const res = await api.executeSql(activeConnId, activeProfile.id, sqlToRun, queryId);
      setQueryRuntime((p) => ({
        ...p,
        [tabId]: { loading: false, results: res.results, activeResultIdx: Math.max(0, res.results.length - 1), totalExecutionMs: res.totalExecutionMs, error: undefined },
      }));
      api.listHistory(activeProfile.id, historySearch, 100).then((h) => setHistoryList(h.history)).catch(() => {});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Query failed';
      setQueryRuntime((p) => ({ ...p, [tabId]: { loading: false, results: [], activeResultIdx: 0, error: msg } }));
      api.listHistory(activeProfile.id, historySearch, 100).then((h) => setHistoryList(h.history)).catch(() => {});
    }
  }, [activeConnId, activeProfile, historySearch, notify]);

  const proceedWithPreflight = useCallback(async (tabId: string, sqlToRun: string) => {
    if (!activeConnId) return;
    if (preferences?.confirmDestructiveSql) {
      try {
        const preflight = await api.preflightSql(activeConnId, sqlToRun);
        if (preflight.destructive) {
          setDestructivePrompt({ tabId, sql: sqlToRun, reasons: preflight.reasons });
          return;
        }
      } catch {
        // Fallback smoothly if preflight endpoint unreachable
      }
    }
    executeQueryConfirmed(tabId, sqlToRun);
  }, [activeConnId, preferences?.confirmDestructiveSql, executeQueryConfirmed]);

  const handleRunSql = useCallback((tabId: string, sqlToRun: string) => {
    const trimmed = sqlToRun.trim();
    if (!trimmed) return;
    // Detect {{param}} templates first!
    const keys = extractQueryParams(trimmed);
    if (keys.length > 0) {
      const initial: Record<string, string> = {};
      keys.forEach((k) => (initial[k] = savedQueryParams[k] ?? ''));
      setParamPrompt({ tabId, sql: trimmed, keys, values: initial });
      return;
    }
    proceedWithPreflight(tabId, trimmed);
  }, [savedQueryParams, proceedWithPreflight]);

  const handleExplainSql = useCallback(async (tabId: string, sqlText: string) => {
    if (!activeConnId || !sqlText.trim()) return;
    try {
      const res = await api.explainQuery(activeConnId, sqlText, true);
      // Attach inline gutter heatmap annotations directly to source SQL tab!
      setExplainHeatmaps((p) => ({ ...p, [tabId]: extractExplainAnnotations(res.plan, sqlText) }));
      const id = makeTabId();
      setExplainData((p) => ({ ...p, [id]: res }));
      setTabs((p) => [...p, { id, connectionId: activeConnId, tabType: 'explain', title: 'EXPLAIN Plan', content: sqlText, sortOrder: p.length, isActive: true, autoRefreshSeconds: 0 }]);
      setActiveTabId(id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'EXPLAIN failed', 'error');
    }
  }, [activeConnId, notify]);

  const handleFormatTabSql = useCallback(async (tabId: string, sqlText: string) => {
    try {
      const { format } = await import('sql-formatter');
      const formatted = format(sqlText, { language: 'postgresql', tabWidth: 2, keywordCase: 'upper' });
      setTabs((p) => p.map((t) => (t.id === tabId ? { ...t, content: formatted } : t)));
      notify('Formatted SQL', 'info');
    } catch {
      notify('Could not format SQL syntax', 'error');
    }
  }, [notify]);

  const handleSaveQuery = async () => {
    if (!activeProfile || !activeTab || !saveQueryDraft.name.trim()) return;
    try {
      const { savedQuery } = await api.createSavedQuery({
        profileId: activeProfile.id,
        connectionId: activeConnId,
        name: saveQueryDraft.name.trim(),
        folder: saveQueryDraft.folder.trim() || 'General',
        description: saveQueryDraft.description.trim(),
        sqlText: activeTab.content,
      });
      setSavedQueries((p) => [savedQuery, ...p]);
      setSaveQueryOpen(false);
      setSaveQueryDraft({ name: '', folder: 'General', description: '' });
      notify(`Saved query "${savedQuery.name}"`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleTogglePin = async (schema: string, name: string, objectType: string) => {
    if (!activeProfile || !activeConnId) return;
    const exists = pinnedObjects.some((p) => p.connectionId === activeConnId && p.schemaName === schema && p.objectName === name);
    try {
      const res = exists
        ? await api.unpinObject({ profileId: activeProfile.id, connectionId: activeConnId, schemaName: schema, objectName: name })
        : await api.pinObject({ profileId: activeProfile.id, connectionId: activeConnId, schemaName: schema, objectName: name, objectType });
      setPinnedObjects(res.pinnedObjects);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Pin failed', 'error');
    }
  };

  const applyPreset = (preset: LayoutPreset) => {
    persistLayout(preset.layout);
    setLayoutAnchor(null);
    notify(`Applied layout: ${preset.label}`, 'info');
  };

  const updateTabRefresh = (tabId: string, sec: AutoRefreshInterval) => {
    setTabs((prev) => {
      const next = prev.map((t) => (t.id === tabId ? { ...t, autoRefreshSeconds: sec } : t));
      if (activeProfile) {
        api.saveTabs(activeProfile.id, next.map((t, i) => ({ ...t, sortOrder: i, isActive: t.id === activeTabId }))).catch(() => {});
      }
      return next;
    });
    persistPreferences({ autoRefreshSeconds: sec });
  };

  if (booting) {
    return (
      <ThemeProvider theme={muiTheme}>
        <CssBaseline />
        <Stack alignItems="center" justifyContent="center" sx={{ height: '100vh', gap: 1.5 }}>
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary">Starting PgDeck workbench...</Typography>
        </Stack>
      </ThemeProvider>
    );
  }

  const sidebarContent = (
    <Box
      data-testid="sidebar-panel"
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: themeDef.surfaceBg,
        borderLeft: layout.explorerPosition === 'right' ? `1px solid ${themeDef.borderColor}` : 'none',
        borderRight: layout.explorerPosition === 'left' ? `1px solid ${themeDef.borderColor}` : 'none',
        overflow: 'hidden',
      }}
    >
      <Stack
        data-testid="drag-sidebar-handle"
        draggable
        onDragStart={() => setDraggingPanel('sidebar')}
        onDragEnd={() => { setDraggingPanel(null); setDropZoneHighlight(null); }}
        direction="row"
        alignItems="center"
        justifyContent="space-between"
        sx={{ height: 30, px: 1, borderBottom: `1px solid ${themeDef.borderColor}`, bgcolor: themeDef.chromeBg, cursor: 'grab', userSelect: 'none', flexShrink: 0 }}
      >
        <Stack direction="row" spacing={0.5} alignItems="center">
          <DragIndicatorIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
          <Typography variant="caption" fontWeight={700} sx={{ textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: '10.5px' }}>
            {layout.activePanel === 'explorer' && 'Schema Explorer'}
            {layout.activePanel === 'queries' && 'Saved Queries'}
            {layout.activePanel === 'history' && 'Query History'}
            {layout.activePanel === 'connections' && 'Connections'}
          </Typography>
        </Stack>
        <Tooltip title={`Move panel to ${layout.explorerPosition === 'left' ? 'right' : 'left'}`}>
          <IconButton data-testid="swap-sidebar-btn" size="small" sx={{ p: 0.25 }} onClick={() => persistLayout({ explorerPosition: layout.explorerPosition === 'left' ? 'right' : 'left' })}>
            <SwapHorizIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {layout.activePanel === 'explorer' && connections.length === 0 && (
          <Stack
            data-testid="empty-connections-welcome"
            spacing={1.25}
            alignItems="center"
            justifyContent="center"
            sx={{ height: '100%', p: 2.5, textAlign: 'center' }}
          >
            <CableIcon sx={{ fontSize: 32, color: 'primary.main', opacity: 0.85 }} />
            <Typography variant="subtitle2" fontWeight={700}>
              Welcome to PgDeck
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Connect a PostgreSQL database to browse schemas, edit rows &amp; columns, run SQL, and use MCP tools.
            </Typography>
            <Button
              data-testid="welcome-add-connection-btn"
              variant="contained"
              size="small"
              startIcon={<AddIcon sx={{ fontSize: 16 }} />}
              onClick={() => setConnectionsOpen(true)}
            >
              Add Connection
            </Button>
          </Stack>
        )}
        {layout.activePanel === 'explorer' && connections.length > 0 && (
          <SchemaExplorer
            schemas={schemas}
            activeSchema={activeSchema}
            onSchemaChange={async (sc) => {
              setActiveSchema(sc);
              if (activeConnId) setObjects(await api.listObjects(activeConnId, sc));
            }}
            objects={objects}
            autocompleteMeta={autocompleteMeta}
            pinnedObjects={pinnedObjects}
            connectionId={activeConnId}
            onRefresh={() => activeConnId && refreshMetadata(activeConnId, activeSchema, true)}
            onOpenTable={openTableTab}
            onOpenStructure={openStructureTab}
            onGenerateSelect={(sc, name) => openNewQueryTab(`SELECT ${name}`, `SELECT *\nFROM ${sc}.${name}\nLIMIT 100;`)}
            onTogglePin={handleTogglePin}
          />
        )}

        {layout.activePanel === 'queries' && (
          <Box data-testid="saved-queries-panel" sx={{ height: '100%', overflowY: 'auto', p: 1 }}>
            <Stack spacing={0.75}>
              {savedQueries.map((sq) => (
                <Box
                  key={sq.id}
                  data-testid={`saved-query-${sq.name}`}
                  onClick={() => openNewQueryTab(sq.name, sq.sqlText)}
                  sx={{ p: 0.85, borderRadius: 1, border: `1px solid ${themeDef.borderColor}`, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
                >
                  <Stack direction="row" alignItems="center" justifyContent="space-between">
                    <Typography variant="body2" fontWeight={600} noWrap>{sq.name}</Typography>
                    <Stack direction="row" spacing={0.25} onClick={(e) => e.stopPropagation()}>
                      <IconButton size="small" sx={{ p: 0.2, color: sq.isFavorite ? 'warning.main' : 'text.secondary' }} onClick={async () => {
                        const { savedQuery } = await api.updateSavedQuery(sq.id, { isFavorite: !sq.isFavorite });
                        setSavedQueries((p) => p.map((x) => (x.id === sq.id ? savedQuery : x)));
                      }}>
                        <StarIcon sx={{ fontSize: 13 }} />
                      </IconButton>
                      <IconButton size="small" color="error" sx={{ p: 0.2 }} onClick={async () => {
                        await api.deleteSavedQuery(sq.id);
                        setSavedQueries((p) => p.filter((x) => x.id !== sq.id));
                      }}>
                        <DeleteOutlineIcon sx={{ fontSize: 13 }} />
                      </IconButton>
                    </Stack>
                  </Stack>
                  <Typography variant="caption" color="text.secondary" display="block" noWrap sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '10.5px' }}>
                    {sq.sqlText}
                  </Typography>
                </Box>
              ))}
              {savedQueries.length === 0 && (
                <Typography variant="caption" color="text.secondary" align="center" sx={{ py: 3 }}>Save queries with Ctrl+S to build your library.</Typography>
              )}
            </Stack>
          </Box>
        )}

        {layout.activePanel === 'history' && (
          <Box data-testid="history-panel" sx={{ height: '100%', display: 'flex', flexDirection: 'column', p: 1, gap: 0.75 }}>
            <Stack direction="row" spacing={0.5}>
              <TextField
                fullWidth
                placeholder="Search history..."
                value={historySearch}
                onChange={async (e) => {
                  const val = e.target.value;
                  setHistorySearch(val);
                  if (activeProfile) setHistoryList((await api.listHistory(activeProfile.id, val, 100)).history);
                }}
                InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 14 }} /></InputAdornment>, sx: { height: 26, fontSize: '12px' } }}
              />
              <Tooltip title="Clear history">
                <IconButton size="small" onClick={async () => { if (activeProfile) { await api.clearHistory(activeProfile.id); setHistoryList([]); } }}>
                  <DeleteOutlineIcon sx={{ fontSize: 15 }} />
                </IconButton>
              </Tooltip>
            </Stack>
            <Box sx={{ flex: 1, overflowY: 'auto' }}>
              <Stack spacing={0.6}>
                {historyList.map((h) => (
                  <Box key={h.id} onClick={() => openNewQueryTab('History Query', h.sqlText)} sx={{ p: 0.75, borderRadius: 1, border: `1px solid ${themeDef.borderColor}`, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}>
                    <Stack direction="row" spacing={0.5} alignItems="center" mb={0.25}>
                      {h.status === 'ok' ? <CheckCircleIcon sx={{ fontSize: 12, color: 'success.main' }} /> : <ErrorOutlineIcon sx={{ fontSize: 12, color: 'error.main' }} />}
                      <Typography variant="caption" sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '10px', flex: 1 }}>
                        {formatDurationMs(h.executionMs)} · {h.rowCount} rows
                      </Typography>
                    </Stack>
                    <Typography variant="caption" display="block" noWrap sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '10.5px', color: 'text.secondary' }}>
                      {h.sqlText}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            </Box>
          </Box>
        )}

        {layout.activePanel === 'connections' && (
          <Box sx={{ p: 1, height: '100%', overflowY: 'auto' }}>
            <Button fullWidth variant="contained" startIcon={<AddIcon />} onClick={() => setConnectionsOpen(true)} sx={{ mb: 1 }}>Manage Connections</Button>
            <Stack spacing={0.5}>
              {connections.map((c) => (
                <Box key={c.id} onClick={() => setActiveConnId(c.id)} sx={{ p: 0.85, borderRadius: 1, cursor: 'pointer', border: '1px solid', borderColor: c.id === activeConnId ? 'primary.main' : themeDef.borderColor, bgcolor: c.id === activeConnId ? 'action.selected' : 'transparent', '&:hover': { bgcolor: 'action.hover' } }}>
                  <Stack direction="row" alignItems="center" spacing={0.75}>
                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.colorTag }} />
                    <Typography variant="body2" fontWeight={600} noWrap sx={{ flex: 1 }}>{c.name}</Typography>
                    {c.isReadOnly && <LockOutlinedIcon sx={{ fontSize: 12, color: 'warning.main' }} />}
                  </Stack>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ fontFamily: '"JetBrains Mono", monospace', pl: 1.75 }}>
                    {c.host}:{c.port}/{c.database}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </Box>
        )}
      </Box>
    </Box>
  );

  const renderQueryTabWorkspace = (tab: OpenTabRecord) => {
    const rt = queryRuntime[tab.id];
    const activeRes = rt?.results[rt.activeResultIdx];
    const syntheticCols: ColumnInfo[] = (activeRes?.columns ?? []).map((c, idx) => ({
      name: c.name, dataType: 'value', udtName: 'value', isNullable: true, defaultValue: null, isPrimaryKey: false, isForeignKey: false, comment: null, ordinalPosition: idx + 1,
    }));

    const editorPane = (
      <Panel id="editor-pane" order={layout.editorFirst ? 1 : 2} defaultSize={layout.editorSizePct} minSize={15}>
        <Box
          onDragOver={(e) => { if (draggingPanel === 'results') { e.preventDefault(); setDropZoneHighlight('editor'); } }}
          onDragLeave={() => setDropZoneHighlight((z) => (z === 'editor' ? null : z))}
          onDrop={() => { if (draggingPanel === 'results') persistLayout({ editorFirst: !layout.editorFirst }); setDraggingPanel(null); setDropZoneHighlight(null); }}
          sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: themeDef.surfaceBg, outline: dropZoneHighlight === 'editor' ? `2px dashed ${themeDef.primary}` : 'none', outlineOffset: -2 }}
        >
          <Stack
            data-testid="drag-editor-pane"
            draggable
            onDragStart={() => setDraggingPanel('editor')}
            onDragEnd={() => { setDraggingPanel(null); setDropZoneHighlight(null); }}
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            sx={{ height: 32, px: 1, borderBottom: `1px solid ${themeDef.borderColor}`, bgcolor: themeDef.elevatedBg, flexShrink: 0, cursor: 'grab' }}
          >
            <Stack direction="row" spacing={0.5} alignItems="center">
              <DragIndicatorIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
              {rt?.loading ? (
                <Button data-testid="cancel-sql-btn" variant="outlined" color="error" startIcon={<StopRoundedIcon sx={{ fontSize: 16 }} />} onClick={() => activeConnId && rt.queryId && api.cancelQuery(activeConnId, rt.queryId)}>
                  Cancel
                </Button>
              ) : (
                <Button data-testid="run-sql-btn" variant="contained" startIcon={<PlayArrowRoundedIcon sx={{ fontSize: 16 }} />} onClick={() => handleRunSql(tab.id, tab.content)}>
                  Run
                </Button>
              )}
              <Tooltip title="Explain Analyze + Gutter Heatmap (Ctrl+Shift+E)">
                <Button data-testid="explain-sql-btn" variant="text" startIcon={<SpeedOutlinedIcon sx={{ fontSize: 15 }} />} onClick={() => handleExplainSql(tab.id, tab.content)} sx={{ color: 'text.secondary' }}>
                  Explain
                </Button>
              </Tooltip>
              <Tooltip title="Format SQL (Ctrl+Shift+F)">
                <IconButton data-testid="format-sql-btn" onClick={() => handleFormatTabSql(tab.id, tab.content)}>
                  <AutoFixHighOutlinedIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
              <Tooltip title="Save Query (Ctrl+S)">
                <IconButton data-testid="save-sql-btn" onClick={() => setSaveQueryOpen(true)}>
                  <BookmarkAddOutlinedIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
            </Stack>
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Tooltip title="Swap Editor / Results position">
                <IconButton data-testid="swap-split-order-btn" size="small" onClick={() => persistLayout({ editorFirst: !layout.editorFirst })}>
                  <SwapVertIcon sx={{ fontSize: 15 }} />
                </IconButton>
              </Tooltip>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '10.5px' }}>
                Ctrl+Space · Ctrl+Enter · {'{{param}}'}
              </Typography>
            </Stack>
          </Stack>
          <Box sx={{ flex: 1, minHeight: 0 }}>
            <ErrorBoundary label="SQL Editor">
              <SqlEditor
                value={tab.content}
                onChange={(val) => setTabs((p) => p.map((t) => (t.id === tab.id ? { ...t, content: val } : t)))}
                onRun={(sql) => handleRunSql(tab.id, sql)}
                onFormat={() => handleFormatTabSql(tab.id, tab.content)}
                onSave={() => setSaveQueryOpen(true)}
                onExplain={(sql) => handleExplainSql(tab.id, sql)}
                autocompleteMeta={autocompleteMeta}
                explainAnnotations={explainHeatmaps[tab.id] ?? []}
                themeId={themeId}
                fontSize={preferences?.fontSize ?? 13}
              />
            </ErrorBoundary>
          </Box>
        </Box>
      </Panel>
    );

    const resultsPane = (
      <Panel id="results-pane" order={layout.editorFirst ? 2 : 1} defaultSize={100 - layout.editorSizePct} minSize={18}>
        <Box
          onDragOver={(e) => { if (draggingPanel === 'editor') { e.preventDefault(); setDropZoneHighlight('results'); } }}
          onDragLeave={() => setDropZoneHighlight((z) => (z === 'results' ? null : z))}
          onDrop={() => { if (draggingPanel === 'editor') persistLayout({ editorFirst: !layout.editorFirst }); setDraggingPanel(null); setDropZoneHighlight(null); }}
          sx={{ height: '100%', display: 'flex', flexDirection: 'column', bgcolor: themeDef.surfaceBg, outline: dropZoneHighlight === 'results' ? `2px dashed ${themeDef.primary}` : 'none', outlineOffset: -2 }}
        >
          <Stack
            data-testid="drag-results-pane"
            draggable
            onDragStart={() => setDraggingPanel('results')}
            onDragEnd={() => { setDraggingPanel(null); setDropZoneHighlight(null); }}
            direction="row"
            alignItems="center"
            spacing={0.75}
            sx={{ height: 26, px: 1, bgcolor: themeDef.chromeBg, borderBottom: `1px solid ${themeDef.borderColor}`, flexShrink: 0, cursor: 'grab' }}
          >
            <DragIndicatorIcon sx={{ fontSize: 13, color: 'text.secondary' }} />
            <Typography variant="caption" fontWeight={700} sx={{ fontSize: '10.5px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Results
            </Typography>
            {rt?.results.map((r, i) => (
              <Chip
                key={i}
                label={`${r.command} (${r.rowCount})`}
                size="small"
                color={i === rt.activeResultIdx ? 'primary' : 'default'}
                onClick={() => setQueryRuntime((p) => ({ ...p, [tab.id]: { ...p[tab.id], activeResultIdx: i } }))}
                sx={{ height: 17, fontSize: '10px', cursor: 'pointer' }}
              />
            ))}
            {rt?.totalExecutionMs !== undefined && (
              <Typography variant="caption" sx={{ ml: 'auto', fontFamily: '"JetBrains Mono", monospace', fontSize: '10.5px', color: 'text.secondary' }}>
                Total: {formatDurationMs(rt.totalExecutionMs)}
              </Typography>
            )}
          </Stack>
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            <ErrorBoundary label="Results Grid">
              {rt?.error ? (
                <Box sx={{ p: 2 }}>
                  <Alert data-testid="sql-error-alert" severity="error" sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '12px' }}>
                    {rt.error}
                  </Alert>
                </Box>
              ) : activeRes && activeRes.columns.length > 0 ? (
                <DataGridMrt
                  rows={activeRes.rows}
                  columnsMeta={syntheticCols}
                  primaryKeys={[]}
                  totalCount={activeRes.rows.length}
                  loading={Boolean(rt?.loading)}
                  executionMs={activeRes.executionMs}
                  isEditable={false}
                  manualMode={false}
                  autoRefreshSeconds={tab.autoRefreshSeconds}
                  onAutoRefreshChange={(sec) => updateTabRefresh(tab.id, sec)}
                  onRefresh={() => handleRunSql(tab.id, tab.content)}
                  onNotify={notify}
                />
              ) : rt && !rt.loading && activeRes ? (
                <Box sx={{ p: 2 }}>
                  <Alert severity="success">
                    Statement <strong>{activeRes.command}</strong> completed · {activeRes.rowCount} row(s) affected in {formatDurationMs(activeRes.executionMs)}.
                  </Alert>
                </Box>
              ) : (
                <Stack alignItems="center" justifyContent="center" sx={{ height: '100%', color: 'text.secondary', gap: 0.5 }}>
                  <Typography variant="body2">Execute a query with Run or Ctrl+Enter</Typography>
                  <Typography variant="caption">Supports {'{{params}}'}, multi-statement SQL, EXPLAIN heatmap, snapshot diff &amp; auto-refresh</Typography>
                </Stack>
              )}
            </ErrorBoundary>
          </Box>
        </Box>
      </Panel>
    );

    return (
      <PanelGroup
        key={`${layout.splitDirection}-${layout.editorFirst}`}
        direction={layout.splitDirection}
        onLayout={(sizes) => {
          const pct = layout.editorFirst ? sizes[0] : sizes[1];
          if (typeof pct === 'number' && Math.abs(pct - layout.editorSizePct) > 2) {
            persistLayout({ editorSizePct: Math.round(pct) });
          }
        }}
      >
        {layout.editorFirst ? (
          <>
            {editorPane}
            <PanelResizeHandle className={`resize-handle resize-handle-${layout.splitDirection}`} />
            {resultsPane}
          </>
        ) : (
          <>
            {resultsPane}
            <PanelResizeHandle className={`resize-handle resize-handle-${layout.splitDirection}`} />
            {editorPane}
          </>
        )}
      </PanelGroup>
    );
  };

  const renderMainTabBody = () => {
    if (!activeTab) return null;
    if (activeTab.tabType === 'query') return renderQueryTabWorkspace(activeTab);

    if ((activeTab.tabType === 'table' || activeTab.tabType === 'view') && activeTab.schemaName && activeTab.objectName) {
      const rt = tableRuntime[activeTab.id];
      const connId = activeTab.connectionId ?? activeConnId!;
      const stateKey = `${connId}:${activeTab.schemaName}.${activeTab.objectName}`;
      return (
        <ErrorBoundary label="Data Grid">
          <DataGridMrt
            key={activeTab.id}
            rows={rt?.rows ?? []}
            columnsMeta={rt?.columns ?? []}
            primaryKeys={rt?.primaryKeys ?? []}
            totalCount={rt?.totalCount ?? 0}
            isEstimatedCount={Boolean(rt?.isEstimatedCount)}
            onRequestExactCount={() =>
              loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!, {
                ...(rt?.query ?? { page: 0, pageSize: preferences?.defaultRowLimit ?? 25, sorting: [], filters: [], globalFilter: '' }),
                exactCount: true,
              })
            }
            loading={Boolean(rt?.loading)}
            executionMs={rt?.executionMs}
            generatedSql={rt?.generatedSql}
            isEditable={Boolean(rt?.isEditable && activeTab.tabType === 'table')}
            manualMode
            connectionId={connId}
            schemaName={activeTab.schemaName}
            tableName={activeTab.objectName}
            autoRefreshSeconds={activeTab.autoRefreshSeconds}
            onAutoRefreshChange={(sec) => updateTabRefresh(activeTab.id, sec)}
            onRefresh={() => loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!)}
            onOpenTable={openTableTab}
            onQueryChange={(q) => {
              const prev = tableRuntime[activeTab.id]?.query;
              if (prev && prev.page === q.page && prev.pageSize === q.pageSize && prev.globalFilter === q.globalFilter && JSON.stringify(prev.sorting) === JSON.stringify(q.sorting) && JSON.stringify(prev.filters) === JSON.stringify(q.filters)) {
                return;
              }
              loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!, q);
            }}
            onInsertRow={async (data) => {
              await api.insertRow(connId, activeTab.schemaName!, activeTab.objectName!, data);
              await loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!);
            }}
            onUpdateRow={async (pk, changes) => {
              await api.updateRow(connId, activeTab.schemaName!, activeTab.objectName!, pk, changes);
              await loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!);
            }}
            onBulkUpdateColumn={async (pks, column, value) => {
              await api.bulkUpdateColumn(connId, activeTab.schemaName!, activeTab.objectName!, pks, column, value);
              await loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!);
            }}
            onDeleteRows={async (pks) => {
              await api.deleteRows(connId, activeTab.schemaName!, activeTab.objectName!, pks);
              await loadTableTab(activeTab.id, connId, activeTab.schemaName!, activeTab.objectName!);
            }}
            initialUiState={tableStates[stateKey]}
            onUiStateChange={(state) => {
              if (activeProfile) api.saveTableState(activeProfile.id, connId, activeTab.schemaName!, activeTab.objectName!, state).catch(() => {});
            }}
            onNotify={notify}
          />
        </ErrorBoundary>
      );
    }

    if (activeTab.tabType === 'structure') {
      const data = structureData[activeTab.id];
      const connId = activeTab.connectionId ?? activeConnId;
      return (
        <ErrorBoundary label="Structure Inspector">
          <Suspense fallback={<LazyFallback />}>
            {data ? (
              <StructureView
                {...data}
                connectionId={connId}
                isReadOnly={Boolean(connections.find((c) => c.id === connId)?.isReadOnly)}
                onOpenDdlInEditor={(ddl) => openNewQueryTab(`DDL ${data.name}`, ddl)}
                onStructureChanged={async () => {
                  if (!connId || !activeTab.schemaName || !activeTab.objectName) return;
                  const refreshed = await api.getTableStructure(connId, activeTab.schemaName, activeTab.objectName);
                  setStructureData((p) => ({ ...p, [activeTab.id]: refreshed }));
                  await refreshMetadata(connId, activeSchema, true);
                  // Also refresh any open data tab for this exact table
                  for (const t of tabs) {
                    if (t.tabType === 'table' && t.schemaName === activeTab.schemaName && t.objectName === activeTab.objectName) {
                      loadTableTab(t.id, connId, t.schemaName, t.objectName);
                    }
                  }
                }}
                onNotify={notify}
              />
            ) : (
              <LazyFallback />
            )}
          </Suspense>
        </ErrorBoundary>
      );
    }

    if (activeTab.tabType === 'explain') {
      const data = explainData[activeTab.id];
      return data ? (
        <ErrorBoundary label="EXPLAIN Plan">
          <Suspense fallback={<LazyFallback />}><ExplainView planData={data} /></Suspense>
        </ErrorBoundary>
      ) : null;
    }

    if (activeTab.tabType === 'monitor' && activeConnId) {
      return (
        <ErrorBoundary label="Server Monitor">
          <Suspense fallback={<LazyFallback />}><ServerMonitor connectionId={activeConnId} isReadOnly={Boolean(activeConn?.isReadOnly)} onNotify={notify} /></Suspense>
        </ErrorBoundary>
      );
    }

    if (activeTab.tabType === 'er' && activeConnId) {
      return (
        <ErrorBoundary label="ER Diagram">
          <Suspense fallback={<LazyFallback />}><ErDiagramView connectionId={activeConnId} schemas={schemas} initialSchema={activeSchema} onOpenTable={openTableTab} onNotify={notify} /></Suspense>
        </ErrorBoundary>
      );
    }

    if (activeTab.tabType === 'broadcast') {
      return (
        <ErrorBoundary label="Broadcast Query">
          <Suspense fallback={<LazyFallback />}><BroadcastQueryView connections={connections} onNotify={notify} /></Suspense>
        </ErrorBoundary>
      );
    }

    if (activeTab.tabType === 'mcp' && activeProfile) {
      return (
        <ErrorBoundary label="MCP Hub">
          <Suspense fallback={<LazyFallback />}><McpHubView connectionId={activeConnId} profileId={activeProfile.id} onNotify={notify} /></Suspense>
        </ErrorBoundary>
      );
    }

    return null;
  };

  const activityRail = (
    <Stack alignItems="center" spacing={0.5} sx={{ width: 40, py: 0.75, bgcolor: themeDef.chromeBg, borderRight: `1px solid ${themeDef.borderColor}`, flexShrink: 0 }}>
      {([
        { id: 'explorer', label: 'Schema Explorer', icon: <AccountTreeOutlinedIcon sx={{ fontSize: 19 }} /> },
        { id: 'connections', label: 'Connections', icon: <CableIcon sx={{ fontSize: 19 }} /> },
        { id: 'queries', label: 'Saved Queries', icon: <BookmarkBorderIcon sx={{ fontSize: 19 }} /> },
        { id: 'history', label: 'Query History', icon: <HistoryIcon sx={{ fontSize: 19 }} /> },
      ] as Array<{ id: PanelId; label: string; icon: React.ReactNode }>).map((item) => {
        const active = layout.explorerVisible && layout.activePanel === item.id;
        return (
          <Tooltip key={item.id} title={item.label} placement="right">
            <IconButton
              data-testid={`rail-${item.id}`}
              onClick={() => {
                if (layout.explorerVisible && layout.activePanel === item.id) persistLayout({ explorerVisible: false });
                else persistLayout({ explorerVisible: true, activePanel: item.id });
              }}
              sx={{ width: 30, height: 30, borderRadius: 1, color: active ? 'primary.main' : 'text.secondary', bgcolor: active ? 'action.selected' : 'transparent' }}
            >
              {item.icon}
            </IconButton>
          </Tooltip>
        );
      })}
      <Divider flexItem sx={{ my: 0.5, mx: 0.75 }} />
      <Tooltip title="Interactive ER Diagram" placement="right">
        <IconButton data-testid="rail-er" onClick={() => openSingletonTab('er', 'ER Diagram')} sx={{ width: 30, height: 30, borderRadius: 1, color: 'text.secondary' }}>
          <HubOutlinedIcon sx={{ fontSize: 19 }} />
        </IconButton>
      </Tooltip>
      <Tooltip title="Multi-Environment Broadcast Query" placement="right">
        <IconButton data-testid="rail-broadcast" onClick={() => openSingletonTab('broadcast', 'Broadcast')} sx={{ width: 30, height: 30, borderRadius: 1, color: 'text.secondary' }}>
          <CompareIcon sx={{ fontSize: 19 }} />
        </IconButton>
      </Tooltip>
      <Tooltip title="Server Activity Monitor" placement="right">
        <IconButton data-testid="rail-monitor" onClick={() => openSingletonTab('monitor', 'Activity')} sx={{ width: 30, height: 30, borderRadius: 1, color: 'text.secondary' }}>
          <MonitorHeartOutlinedIcon sx={{ fontSize: 19 }} />
        </IconButton>
      </Tooltip>
      <Tooltip title="MCP Server Hub (JSON-RPC / stdio)" placement="right">
        <IconButton data-testid="rail-mcp" onClick={() => openSingletonTab('mcp', 'MCP Hub')} sx={{ width: 30, height: 30, borderRadius: 1, color: 'primary.main' }}>
          <ExtensionOutlinedIcon sx={{ fontSize: 19 }} />
        </IconButton>
      </Tooltip>
      <Box sx={{ flex: 1 }} />
      <Tooltip title="Keyboard Shortcuts (F1)" placement="right">
        <IconButton data-testid="rail-shortcuts" onClick={() => setShortcutsOpen(true)} sx={{ width: 30, height: 30, borderRadius: 1, color: 'text.secondary' }}>
          <HelpOutlineIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Tooltip>
    </Stack>
  );

  const tabStripAndWorkspace = (
    <Box data-testid="workspace-main" sx={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack direction="row" alignItems="center" sx={{ height: 32, bgcolor: themeDef.chromeBg, borderBottom: `1px solid ${themeDef.borderColor}`, px: 0.5, gap: 0.25, overflowX: 'auto', flexShrink: 0 }}>
        {tabs.map((tab, idx) => {
          const isAct = tab.id === activeTabId;
          return (
            <Stack
              key={tab.id}
              data-testid={`workbench-tab-${idx}`}
              data-tab-title={tab.title}
              draggable
              onDragStart={() => setDraggingTabIdx(idx)}
              onDragOver={(e) => { if (draggingTabIdx !== null && draggingTabIdx !== idx) e.preventDefault(); }}
              onDrop={() => { if (draggingTabIdx !== null && draggingTabIdx !== idx) setTabs((prev) => reorderArray(prev, draggingTabIdx, idx)); setDraggingTabIdx(null); }}
              onDragEnd={() => setDraggingTabIdx(null)}
              onClick={() => setActiveTabId(tab.id)}
              direction="row"
              alignItems="center"
              spacing={0.5}
              sx={{
                height: 27, px: 1, borderRadius: '5px 5px 0 0', cursor: 'pointer', flexShrink: 0,
                bgcolor: isAct ? themeDef.surfaceBg : 'transparent',
                border: isAct ? `1px solid ${themeDef.borderColor}` : '1px solid transparent',
                borderBottom: isAct ? `1px solid ${themeDef.surfaceBg}` : 'none',
                color: isAct ? 'text.primary' : 'text.secondary',
                '&:hover': { bgcolor: isAct ? themeDef.surfaceBg : 'action.hover' },
              }}
            >
              {tab.tabType === 'table' ? <TableChartOutlinedIcon sx={{ fontSize: 13, color: 'primary.main' }} /> :
               tab.tabType === 'view' ? <VisibilityOutlinedIcon sx={{ fontSize: 13, color: 'secondary.main' }} /> :
               tab.tabType === 'er' ? <HubOutlinedIcon sx={{ fontSize: 13, color: 'info.main' }} /> :
               tab.tabType === 'mcp' ? <ExtensionOutlinedIcon sx={{ fontSize: 13, color: 'primary.main' }} /> :
               <CodeIcon sx={{ fontSize: 13, color: 'text.secondary' }} />}
              <Typography variant="caption" fontWeight={isAct ? 600 : 500} noWrap sx={{ maxWidth: 150, fontSize: '11.5px' }}>{tab.title}</Typography>
              {tabs.length > 1 && (
                <IconButton data-testid={`close-tab-${idx}`} size="small" sx={{ p: 0.15, opacity: 0.6, '&:hover': { opacity: 1 } }} onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }}>
                  <CloseIcon sx={{ fontSize: 12 }} />
                </IconButton>
              )}
            </Stack>
          );
        })}
        <Tooltip title="New SQL Query Tab">
          <IconButton data-testid="new-query-tab-btn" size="small" onClick={() => openNewQueryTab()} sx={{ ml: 0.5 }}>
            <AddIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </Stack>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative' }}>{renderMainTabBody()}</Box>
    </Box>
  );

  return (
    <ThemeProvider theme={muiTheme}>
      <CssBaseline />
      <Box
        data-testid="workbench-root"
        data-theme-id={themeId}
        data-explorer-position={layout.explorerPosition}
        data-split-direction={layout.splitDirection}
        sx={{ width: '100vw', height: '100vh', display: 'flex', flexDirection: 'column', bgcolor: themeDef.canvasBg, overflow: 'hidden' }}
      >
        <Stack component="header" direction="row" alignItems="center" justifyContent="space-between" sx={{ height: 40, px: 1.25, bgcolor: themeDef.chromeBg, borderBottom: `1px solid ${themeDef.borderColor}`, flexShrink: 0 }}>
          <Stack direction="row" alignItems="center" spacing={1.25}>
            <Stack direction="row" alignItems="center" spacing={0.75}>
              <Box sx={{ width: 22, height: 22, borderRadius: 1, bgcolor: themeDef.primary, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0b0f14', fontWeight: 800, fontSize: 12, fontFamily: '"JetBrains Mono", monospace' }}>Pg</Box>
              <Typography component="h1" sx={{ fontSize: '13.5px', fontWeight: 700, letterSpacing: '-0.01em' }}>PgDeck</Typography>
            </Stack>
            <Divider orientation="vertical" flexItem sx={{ my: 1 }} />
            <Select data-testid="active-connection-select" size="small" displayEmpty value={activeConnId ?? ''} onChange={(e) => setActiveConnId(e.target.value)} sx={{ height: 27, minWidth: 195, fontSize: '12px', '& .MuiSelect-select': { display: 'flex', alignItems: 'center', gap: 0.75, py: 0.25 } }}>
              {connections.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  <Stack direction="row" alignItems="center" spacing={0.75}>
                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c.colorTag }} />
                    <span>{c.name}</span>
                    {c.isReadOnly && <LockOutlinedIcon sx={{ fontSize: 12, color: 'warning.main' }} />}
                  </Stack>
                </MenuItem>
              ))}
              {connections.length === 0 && <MenuItem value="">No connection</MenuItem>}
            </Select>
            <Button data-testid="open-connections-btn" variant="outlined" size="small" onClick={() => setConnectionsOpen(true)}>Connections</Button>
          </Stack>

          <Stack direction="row" alignItems="center" spacing={0.75}>
            <Button data-testid="command-palette-trigger" variant="outlined" startIcon={<SearchIcon sx={{ fontSize: 14 }} />} onClick={() => setPaletteOpen(true)} sx={{ color: 'text.secondary', borderColor: themeDef.borderColor, minWidth: 180, justifyContent: 'space-between', px: 1, fontWeight: 500 }}>
              <Typography component="span" variant="caption">Search...</Typography>
              <Chip label="Ctrl+K" size="small" sx={{ height: 16, fontSize: '9.5px' }} />
            </Button>
            <Tooltip title="Draggable Layout & Presets">
              <Button data-testid="layout-menu-btn" variant="text" startIcon={<DashboardCustomizeOutlinedIcon sx={{ fontSize: 16 }} />} onClick={(e) => setLayoutAnchor(e.currentTarget)} sx={{ color: 'text.secondary' }}>Layout</Button>
            </Tooltip>
            <Menu anchorEl={layoutAnchor} open={Boolean(layoutAnchor)} onClose={() => setLayoutAnchor(null)}>
              {LAYOUT_PRESETS.map((preset) => (
                <MenuItem key={preset.id} data-testid={`layout-preset-${preset.id}`} onClick={() => applyPreset(preset)}>
                  <Box><Typography variant="body2" fontWeight={600}>{preset.label}</Typography><Typography variant="caption" color="text.secondary">{preset.description}</Typography></Box>
                </MenuItem>
              ))}
              <Divider />
              <MenuItem data-testid="layout-toggle-split" onClick={() => { persistLayout({ splitDirection: layout.splitDirection === 'vertical' ? 'horizontal' : 'vertical' }); setLayoutAnchor(null); }}>
                Toggle Split ({layout.splitDirection === 'vertical' ? 'Horizontal' : 'Vertical'})
              </MenuItem>
              <MenuItem data-testid="layout-swap-explorer" onClick={() => { persistLayout({ explorerPosition: layout.explorerPosition === 'left' ? 'right' : 'left' }); setLayoutAnchor(null); }}>
                Move Explorer to {layout.explorerPosition === 'left' ? 'Right' : 'Left'}
              </MenuItem>
              <MenuItem data-testid="layout-reset" onClick={() => { persistLayout(DEFAULT_LAYOUT); setLayoutAnchor(null); }}>Reset Default Layout</MenuItem>
            </Menu>

            <Tooltip title="Switch Material Theme">
              <Button data-testid="theme-menu-btn" variant="text" startIcon={<PaletteOutlinedIcon sx={{ fontSize: 16 }} />} onClick={(e) => setThemeAnchor(e.currentTarget)} sx={{ color: 'text.secondary' }}>{themeDef.label}</Button>
            </Tooltip>
            <Menu anchorEl={themeAnchor} open={Boolean(themeAnchor)} onClose={() => setThemeAnchor(null)}>
              {WORKBENCH_THEMES.map((t) => (
                <MenuItem key={t.id} data-testid={`theme-option-${t.id}`} selected={t.id === themeId} onClick={() => { persistPreferences({ themeId: t.id }); setThemeAnchor(null); }}>
                  <Stack direction="row" spacing={1} alignItems="center" width="100%">
                    <Stack direction="row" spacing={0.25}>{t.swatch.map((col, idx) => <Box key={idx} sx={{ width: 11, height: 11, borderRadius: '2px', bgcolor: col, border: '1px solid rgba(128,128,128,0.3)' }} />)}</Stack>
                    <Typography variant="body2" sx={{ flex: 1 }}>{t.label}</Typography>
                    <Chip label={t.mode} size="small" sx={{ height: 16, fontSize: '9.5px' }} />
                  </Stack>
                </MenuItem>
              ))}
            </Menu>

            <Tooltip title="Switch or Manage User Profile">
              <Button data-testid="profile-menu-btn" onClick={() => setProfilesOpen(true)} sx={{ gap: 0.75, pl: 0.5, pr: 1, color: 'text.primary', border: `1px solid ${themeDef.borderColor}`, borderRadius: 5 }}>
                <Avatar sx={{ width: 20, height: 20, fontSize: 10, fontWeight: 700, bgcolor: activeProfile?.avatarColor ?? themeDef.primary }}>{activeProfile?.name.slice(0, 2).toUpperCase()}</Avatar>
                <Typography variant="caption" fontWeight={600} noWrap sx={{ maxWidth: 110 }}>{activeProfile?.name}</Typography>
              </Button>
            </Tooltip>
          </Stack>
        </Stack>

        <Box sx={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative', overflow: 'hidden' }}>
          {activityRail}
          {draggingPanel === 'sidebar' && (
            <>
              <Box data-testid="drop-zone-left" onDragOver={(e) => { e.preventDefault(); setDropZoneHighlight('left'); }} onDrop={() => { persistLayout({ explorerPosition: 'left', explorerVisible: true }); setDraggingPanel(null); setDropZoneHighlight(null); }} sx={{ position: 'absolute', left: 40, top: 0, bottom: 0, width: 90, zIndex: 50, bgcolor: dropZoneHighlight === 'left' ? 'rgba(56,189,248,0.25)' : 'rgba(56,189,248,0.08)', border: `2px dashed ${themeDef.primary}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Typography variant="caption" fontWeight={700} color="primary">Dock Left</Typography>
              </Box>
              <Box data-testid="drop-zone-right" onDragOver={(e) => { e.preventDefault(); setDropZoneHighlight('right'); }} onDrop={() => { persistLayout({ explorerPosition: 'right', explorerVisible: true }); setDraggingPanel(null); setDropZoneHighlight(null); }} sx={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 90, zIndex: 50, bgcolor: dropZoneHighlight === 'right' ? 'rgba(56,189,248,0.25)' : 'rgba(56,189,248,0.08)', border: `2px dashed ${themeDef.primary}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Typography variant="caption" fontWeight={700} color="primary">Dock Right</Typography>
              </Box>
            </>
          )}
          <Box sx={{ flex: 1, minWidth: 0, height: '100%' }}>
            <PanelGroup key={layout.explorerPosition} direction="horizontal">
              {layout.explorerVisible && layout.explorerPosition === 'left' && (
                <>
                  <Panel id="sidebar-left" order={1} defaultSize={19} minSize={12} maxSize={38}>{sidebarContent}</Panel>
                  <PanelResizeHandle className="resize-handle resize-handle-horizontal" />
                </>
              )}
              <Panel id="workspace-center" order={2} minSize={40}>{tabStripAndWorkspace}</Panel>
              {layout.explorerVisible && layout.explorerPosition === 'right' && (
                <>
                  <PanelResizeHandle className="resize-handle resize-handle-horizontal" />
                  <Panel id="sidebar-right" order={3} defaultSize={19} minSize={12} maxSize={38}>{sidebarContent}</Panel>
                </>
              )}
            </PanelGroup>
          </Box>
        </Box>

        <Stack component="footer" data-testid="status-bar" direction="row" alignItems="center" justifyContent="space-between" sx={{ height: 26, px: 1.25, bgcolor: themeDef.chromeBg, borderTop: `1px solid ${themeDef.borderColor}`, fontSize: '11px', color: 'text.secondary', flexShrink: 0 }}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: activeConn ? 'success.main' : 'error.main' }} />
              <Typography variant="caption" sx={{ fontSize: '11px' }}>{activeConn ? `${activeConn.name} (${activeConn.database})` : 'Disconnected'}</Typography>
            </Stack>
            {activeConn?.isReadOnly && <Chip label="READ-ONLY" size="small" color="warning" sx={{ height: 15, fontSize: '9.5px' }} />}
            <Typography variant="caption" sx={{ fontSize: '11px', fontFamily: '"JetBrains Mono", monospace' }}>{activeSchema}</Typography>
            {autocompleteMeta && <Typography variant="caption" sx={{ fontSize: '10.5px', opacity: 0.75 }}>{autocompleteMeta.relations.length} objects indexed</Typography>}
          </Stack>
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Typography variant="caption" sx={{ fontSize: '10.5px' }}>Layout: {layout.explorerPosition} / {layout.splitDirection}</Typography>
            <Tooltip title={isSyncing ? 'Syncing workspace to SQLite...' : 'All workspace state synced to SQLite'}>
              <Stack direction="row" spacing={0.5} alignItems="center" data-testid="persistence-status">
                <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: isSyncing ? 'warning.main' : 'success.main' }} />
                <Typography variant="caption" sx={{ fontSize: '10.5px' }}>Synced</Typography>
              </Stack>
            </Tooltip>
          </Stack>
        </Stack>

        <Suspense fallback={null}>
          {activeProfile && connectionsOpen && (
            <ConnectionsDialog open={connectionsOpen} onClose={() => setConnectionsOpen(false)} profileId={activeProfile.id} connections={connections} activeConnectionId={activeConnId} onConnectionsChanged={(conns, selectId) => { setConnections(conns); if (selectId !== undefined) setActiveConnId(selectId); }} onNotify={notify} />
          )}
          {activeProfile && profilesOpen && (
            <ProfilesDialog open={profilesOpen} onClose={() => setProfilesOpen(false)} profiles={profiles} activeProfileId={activeProfile.id} onSwitchProfile={hydrateProfile} onProfilesChanged={setProfiles} onNotify={notify} />
          )}
          {paletteOpen && (
            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} autocompleteMeta={autocompleteMeta} savedQueries={savedQueries} onOpenTable={openTableTab} onOpenSavedQuery={(sq) => openNewQueryTab(sq.name, sq.sqlText)} onNewQueryTab={() => openNewQueryTab()} onSelectTheme={(id) => persistPreferences({ themeId: id })} onApplyPreset={applyPreset} />
          )}
        </Suspense>

        {/* Parameterized Query Prompt ({{param}}) */}
        <Dialog data-testid="query-params-dialog" open={Boolean(paramPrompt)} onClose={() => setParamPrompt(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Query Parameters</DialogTitle>
          <DialogContent>
            <Stack spacing={1.5} mt={0.5}>
              {paramPrompt?.keys.map((k) => (
                <TextField
                  key={k}
                  data-testid={`param-input-${k}`}
                  label={k}
                  fullWidth
                  value={paramPrompt.values[k] ?? ''}
                  onChange={(e) => setParamPrompt((p) => (p ? { ...p, values: { ...p.values, [k]: e.target.value } } : null))}
                  InputProps={{ style: { fontFamily: '"JetBrains Mono", monospace' } }}
                />
              ))}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setParamPrompt(null)}>Cancel</Button>
            <Button
              data-testid="param-run-submit"
              variant="contained"
              onClick={() => {
                if (!paramPrompt) return;
                const finalSql = interpolateQueryParams(paramPrompt.sql, paramPrompt.values);
                if (activeProfile) {
                  setSavedQueryParams((p) => ({ ...p, ...paramPrompt.values }));
                  api.saveQueryParams(activeProfile.id, paramPrompt.values).catch(() => {});
                }
                const tid = paramPrompt.tabId;
                setParamPrompt(null);
                proceedWithPreflight(tid, finalSql);
              }}
            >
              Run Query
            </Button>
          </DialogActions>
        </Dialog>

        {/* Keyboard Shortcut Cheat Sheet (F1) */}
        <Dialog data-testid="shortcuts-dialog" open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} maxWidth="xs" fullWidth>
          <DialogTitle>Keyboard Shortcuts</DialogTitle>
          <DialogContent dividers>
            <Table size="small">
              <TableBody>
                {SHORTCUTS.map(([keys, desc]) => (
                  <TableRow key={keys}>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>{keys}</TableCell>
                    <TableCell>{desc}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setShortcutsOpen(false)}>Close</Button>
          </DialogActions>
        </Dialog>

        <Dialog open={saveQueryOpen} onClose={() => setSaveQueryOpen(false)} maxWidth="xs" fullWidth>
          <DialogTitle>Save Query to Profile Library</DialogTitle>
          <DialogContent>
            <Stack spacing={1.5} mt={0.5}>
              <TextField data-testid="save-query-name-input" autoFocus label="Query Name" fullWidth value={saveQueryDraft.name} onChange={(e) => setSaveQueryDraft((p) => ({ ...p, name: e.target.value }))} />
              <TextField label="Folder" fullWidth value={saveQueryDraft.folder} onChange={(e) => setSaveQueryDraft((p) => ({ ...p, folder: e.target.value }))} />
              <TextField label="Description" fullWidth value={saveQueryDraft.description} onChange={(e) => setSaveQueryDraft((p) => ({ ...p, description: e.target.value }))} />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSaveQueryOpen(false)}>Cancel</Button>
            <Button data-testid="save-query-submit" variant="contained" onClick={handleSaveQuery}>Save Query</Button>
          </DialogActions>
        </Dialog>

        <Dialog open={Boolean(destructivePrompt)} onClose={() => setDestructivePrompt(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Confirm Potentially Destructive SQL</DialogTitle>
          <DialogContent>
            <Alert severity="warning" sx={{ mb: 1 }}>Detected: {destructivePrompt?.reasons.join(', ')}</Alert>
            <Box component="pre" sx={{ m: 0, p: 1, bgcolor: 'action.hover', borderRadius: 1, fontSize: 11.5, overflow: 'auto', maxHeight: 160 }}>{destructivePrompt?.sql}</Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDestructivePrompt(null)}>Cancel</Button>
            <Button data-testid="confirm-destructive-sql-btn" variant="contained" color="error" onClick={() => { if (destructivePrompt) executeQueryConfirmed(destructivePrompt.tabId, destructivePrompt.sql); setDestructivePrompt(null); }}>
              Execute Anyway
            </Button>
          </DialogActions>
        </Dialog>

        <Snackbar open={toast.open} autoHideDuration={3200} onClose={() => setToast((p) => ({ ...p, open: false }))} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
          <Alert severity={toast.severity} onClose={() => setToast((p) => ({ ...p, open: false }))} variant="filled" sx={{ py: 0.25 }}>{toast.msg}</Alert>
        </Snackbar>
      </Box>
    </ThemeProvider>
  );
};
