export type ThemeId =
  | 'slate-dark'
  | 'midnight-teal'
  | 'obsidian-amber'
  | 'nord-frost'
  | 'crisp-light'
  | 'warm-paper';

export type AutoRefreshInterval = 0 | 5 | 10 | 20 | 25;
export type DensityMode = 'compact' | 'comfortable' | 'spacious';
export type EnvironmentType = 'local' | 'dev' | 'staging' | 'prod';
export type SslMode = 'disable' | 'prefer' | 'require';
export type PanelId = 'explorer' | 'connections' | 'queries' | 'history' | 'monitor';
export type TabType = 'query' | 'table' | 'view' | 'structure' | 'explain' | 'monitor' | 'er' | 'broadcast' | 'mcp';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
  role: string;
  hasPin: boolean;
  createdAt: string;
  lastActiveAt: string;
}

export interface UserPreferences {
  profileId: string;
  themeId: ThemeId;
  fontSize: number;
  editorTabSize: number;
  autoRefreshSeconds: AutoRefreshInterval;
  defaultRowLimit: number;
  density: DensityMode;
  sidebarCollapsed: boolean;
  confirmDestructiveSql: boolean;
  updatedAt: string;
}

export interface WorkspaceLayout {
  explorerPosition: 'left' | 'right';
  explorerVisible: boolean;
  explorerWidth: number;
  splitDirection: 'vertical' | 'horizontal';
  editorFirst: boolean;
  editorSizePct: number;
  activePanel: PanelId;
}

export interface ConnectionSummary {
  id: string;
  profileId: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  sslMode: SslMode;
  colorTag: string;
  environment: EnvironmentType;
  isReadOnly: boolean;
  poolSize?: number;
  hasPassword: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionInput {
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password?: string;
  sslMode: SslMode;
  colorTag: string;
  environment: EnvironmentType;
  isReadOnly: boolean;
  poolSize?: number;
}

export interface OpenTabRecord {
  id: string;
  connectionId: string | null;
  tabType: TabType;
  title: string;
  content: string;
  schemaName?: string;
  objectName?: string;
  sortOrder: number;
  isActive: boolean;
  autoRefreshSeconds: AutoRefreshInterval;
}

export interface SavedQuery {
  id: string;
  profileId: string;
  connectionId: string | null;
  folder: string;
  name: string;
  sqlText: string;
  description: string;
  tags: string[];
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QueryHistoryEntry {
  id: string;
  profileId: string;
  connectionId: string | null;
  sqlText: string;
  executionMs: number;
  rowCount: number;
  status: 'ok' | 'error';
  errorMessage?: string;
  executedAt: string;
}

export interface PinnedObject {
  profileId: string;
  connectionId: string;
  schemaName: string;
  objectName: string;
  objectType: string;
  pinnedAt: string;
}

export interface ProfileStatePayload {
  profile: UserProfile;
  preferences: UserPreferences;
  layout: WorkspaceLayout;
  connections: ConnectionSummary[];
  tabs: OpenTabRecord[];
  savedQueries: SavedQuery[];
  pinnedObjects: PinnedObject[];
  tableStates: Record<string, Record<string, unknown>>;
  savedQueryParams?: Record<string, string>;
  historyCount: number;
}

export interface ErDiagramData {
  schema: string;
  tables: Array<{
    name: string;
    schema: string;
    estimatedRows: number;
    columns: Array<{ name: string; type: string; pk: boolean; fk: boolean }>;
  }>;
  edges: Array<{
    name: string;
    sourceTable: string;
    sourceColumn: string;
    targetSchema: string;
    targetTable: string;
    targetColumn: string;
  }>;
}

export interface BroadcastQueryResult {
  results: Array<{
    connectionId: string;
    connectionName: string;
    environment: EnvironmentType;
    colorTag: string;
    ok: boolean;
    executionMs: number;
    rowCount: number;
    columns: Array<{ name: string; dataTypeID: number }>;
    rows: Record<string, unknown>[];
    error?: string;
  }>;
  drift: {
    schemaMismatch: boolean;
    rowCountMismatch: boolean;
    anyError: boolean;
  };
}

export interface ColumnInfo {
  name: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  comment: string | null;
  enumValues?: string[];
  ordinalPosition: number;
}

export interface SchemaObjects {
  schema: string;
  tables: Array<{ name: string; kind: string; estimatedRows: number; totalSize: string; comment: string | null }>;
  views: Array<{ name: string; kind: string; estimatedRows: number; totalSize: string; comment: string | null }>;
  materializedViews: Array<{ name: string; kind: string; estimatedRows: number; totalSize: string; comment: string | null }>;
  functions: Array<{ name: string; args: string; returnType: string; language: string; kind: string; comment: string | null }>;
  sequences: Array<{ name: string; startValue: string; incrementBy: string; size: string }>;
  indexes: Array<{ name: string; tableName: string; method: string; isUnique: boolean; isPrimary: boolean; size: string }>;
  triggers: Array<{ name: string; tableName: string; functionName: string; definition: string }>;
  enums: Array<{ name: string; values: string[] }>;
}

export interface AutocompletePayload {
  schemas: string[];
  relations: Array<{
    schema: string;
    name: string;
    type: 'table' | 'view' | 'materialized_view';
    columns: Array<{ name: string; type: string; pk: boolean }>;
  }>;
  functions: Array<{ schema: string; name: string; args: string; returns: string }>;
  enums: Array<{ schema: string; name: string; values: string[] }>;
}

export interface QueryStatementResult {
  sql: string;
  command: string;
  rowCount: number;
  columns: Array<{ name: string; dataTypeID: number }>;
  rows: Record<string, unknown>[];
  executionMs: number;
}

export interface ServerStats {
  version: string;
  database: string;
  dbSize: string;
  dbSizeBytes: number;
  totalConnections: number;
  activeConnections: number;
  idleConnections: number;
  maxConnections: number;
  cacheHitRatio: number;
  startedAt: string;
  activeQueries: Array<{
    pid: number;
    user: string;
    clientAddr: string | null;
    application: string;
    state: string;
    waitEventType: string | null;
    waitEvent: string | null;
    durationSec: number | null;
    query: string;
  }>;
}
