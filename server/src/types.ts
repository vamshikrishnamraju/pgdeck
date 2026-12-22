export type ThemeId =
  | 'slate-dark'
  | 'midnight-teal'
  | 'obsidian-amber'
  | 'crisp-light'
  | 'nord-frost'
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

export interface ConnectionWithSecret extends ConnectionSummary {
  password: string;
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
  savedQueryParams: Record<string, string>;
  historyCount: number;
}
