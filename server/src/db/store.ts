import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AutoRefreshInterval,
  ConnectionInput,
  ConnectionSummary,
  ConnectionWithSecret,
  DensityMode,
  OpenTabRecord,
  PinnedObject,
  ProfileStatePayload,
  QueryHistoryEntry,
  SavedQuery,
  ThemeId,
  UserPreferences,
  UserProfile,
  WorkspaceLayout,
} from '../types.js';
import { decryptSecret, deriveKey, encryptSecret, hashSecret, verifySecret } from '../utils/crypto.js';

export const DEFAULT_LAYOUT: WorkspaceLayout = {
  explorerPosition: 'left',
  explorerVisible: true,
  explorerWidth: 256,
  splitDirection: 'vertical',
  editorFirst: true,
  editorSizePct: 44,
  activePanel: 'explorer',
};

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS user_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  avatar_color TEXT NOT NULL DEFAULT '#38bdf8',
  role TEXT NOT NULL DEFAULT 'architect',
  pin_hash TEXT,
  created_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_preferences (
  profile_id TEXT PRIMARY KEY,
  theme_id TEXT NOT NULL DEFAULT 'slate-dark',
  font_size INTEGER NOT NULL DEFAULT 13,
  editor_tab_size INTEGER NOT NULL DEFAULT 2,
  auto_refresh_seconds INTEGER NOT NULL DEFAULT 0,
  default_row_limit INTEGER NOT NULL DEFAULT 50,
  density TEXT NOT NULL DEFAULT 'compact',
  sidebar_collapsed INTEGER NOT NULL DEFAULT 0,
  confirm_destructive_sql INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workspace_layouts (
  profile_id TEXT PRIMARY KEY,
  layout_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 5432,
  database TEXT NOT NULL,
  username TEXT NOT NULL,
  password_encrypted TEXT NOT NULL DEFAULT '',
  ssl_mode TEXT NOT NULL DEFAULT 'disable',
  color_tag TEXT NOT NULL DEFAULT '#38bdf8',
  environment TEXT NOT NULL DEFAULT 'local',
  is_read_only INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_connections_profile ON connections(profile_id);

CREATE TABLE IF NOT EXISTS open_tabs (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  connection_id TEXT,
  tab_type TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  schema_name TEXT,
  object_name TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 0,
  auto_refresh_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tabs_profile ON open_tabs(profile_id, sort_order);

CREATE TABLE IF NOT EXISTS saved_queries (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  connection_id TEXT,
  folder TEXT NOT NULL DEFAULT 'General',
  name TEXT NOT NULL,
  sql_text TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_saved_queries_profile ON saved_queries(profile_id);

CREATE TABLE IF NOT EXISTS query_history (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  connection_id TEXT,
  sql_text TEXT NOT NULL,
  execution_ms REAL NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',
  error_message TEXT,
  executed_at TEXT NOT NULL,
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_history_profile_time ON query_history(profile_id, executed_at DESC);

CREATE TABLE IF NOT EXISTS pinned_objects (
  profile_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  schema_name TEXT NOT NULL,
  object_name TEXT NOT NULL,
  object_type TEXT NOT NULL,
  pinned_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, connection_id, schema_name, object_name),
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS table_ui_state (
  profile_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  schema_name TEXT NOT NULL,
  object_name TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, connection_id, schema_name, object_name),
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS query_param_history (
  profile_id TEXT NOT NULL,
  param_name TEXT NOT NULL,
  last_value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (profile_id, param_name),
  FOREIGN KEY (profile_id) REFERENCES user_profiles(id) ON DELETE CASCADE
);
`;

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

function mapProfile(row: Record<string, unknown>): UserProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email ?? ''),
    avatarColor: String(row.avatar_color ?? '#38bdf8'),
    role: String(row.role ?? 'architect'),
    hasPin: Boolean(row.pin_hash),
    createdAt: String(row.created_at),
    lastActiveAt: String(row.last_active_at),
  };
}

function mapPreferences(row: Record<string, unknown>): UserPreferences {
  return {
    profileId: String(row.profile_id),
    themeId: String(row.theme_id) as ThemeId,
    fontSize: Number(row.font_size),
    editorTabSize: Number(row.editor_tab_size),
    autoRefreshSeconds: Number(row.auto_refresh_seconds) as AutoRefreshInterval,
    defaultRowLimit: Number(row.default_row_limit),
    density: String(row.density) as DensityMode,
    sidebarCollapsed: Boolean(row.sidebar_collapsed),
    confirmDestructiveSql: Boolean(row.confirm_destructive_sql),
    updatedAt: String(row.updated_at),
  };
}

function mapConnectionSummary(row: Record<string, unknown>): ConnectionSummary {
  return {
    id: String(row.id),
    profileId: String(row.profile_id),
    name: String(row.name),
    host: String(row.host),
    port: Number(row.port),
    database: String(row.database),
    username: String(row.username),
    sslMode: String(row.ssl_mode) as ConnectionSummary['sslMode'],
    colorTag: String(row.color_tag),
    environment: String(row.environment) as ConnectionSummary['environment'],
    isReadOnly: Boolean(row.is_read_only),
    poolSize: Number(row.pool_size ?? 20),
    hasPassword: Boolean(row.password_encrypted),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapSavedQuery(row: Record<string, unknown>): SavedQuery {
  let tags: string[] = [];
  try {
    tags = JSON.parse(String(row.tags_json ?? '[]'));
  } catch {
    tags = [];
  }
  return {
    id: String(row.id),
    profileId: String(row.profile_id),
    connectionId: row.connection_id ? String(row.connection_id) : null,
    folder: String(row.folder),
    name: String(row.name),
    sqlText: String(row.sql_text),
    description: String(row.description ?? ''),
    tags,
    isFavorite: Boolean(row.is_favorite),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export class MetadataStore {
  private readonly db: Database.Database;
  private readonly encKey: Buffer;
  private historyWriteCounter = 0;

  constructor(dbPath: string, encryptionSecret: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.encKey = deriveKey(encryptionSecret);

    this.db.exec(SCHEMA_SQL);
    // Safe migration for pre-existing DBs without pool_size column
    const cols = this.db.prepare("PRAGMA table_info('connections')").all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'pool_size')) {
      this.db.exec('ALTER TABLE connections ADD COLUMN pool_size INTEGER NOT NULL DEFAULT 20;');
    }
    this.ensureDefaultProfile();
  }

  close(): void {
    this.db.close();
  }

  private ensureDefaultProfile(): void {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM user_profiles').get() as { cnt: number };
    if (countRow.cnt === 0) {
      this.createProfile({
        name: 'Default Workspace',
        email: 'local@pgdeck.dev',
        avatarColor: '#38bdf8',
        role: 'architect',
      });
    }
  }

  listProfiles(): UserProfile[] {
    const rows = this.db
      .prepare('SELECT * FROM user_profiles ORDER BY last_active_at DESC, created_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map(mapProfile);
  }

  getProfile(id: string): UserProfile | null {
    const row = this.db.prepare('SELECT * FROM user_profiles WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? mapProfile(row) : null;
  }

  createProfile(input: {
    name: string;
    email?: string;
    avatarColor?: string;
    role?: string;
    pin?: string;
  }): UserProfile {
    const id = newId();
    const ts = nowIso();
    const pinHash = input.pin ? hashSecret(input.pin) : null;

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO user_profiles (id, name, email, avatar_color, role, pin_hash, created_at, last_active_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.name.trim(),
          (input.email ?? '').trim(),
          input.avatarColor ?? '#38bdf8',
          input.role ?? 'architect',
          pinHash,
          ts,
          ts,
        );

      this.db
        .prepare(
          `INSERT INTO user_preferences (profile_id, updated_at) VALUES (?, ?)`,
        )
        .run(id, ts);

      this.db
        .prepare(
          `INSERT INTO workspace_layouts (profile_id, layout_json, updated_at) VALUES (?, ?, ?)`,
        )
        .run(id, JSON.stringify(DEFAULT_LAYOUT), ts);
    });
    tx();

    return this.getProfile(id)!;
  }

  updateProfile(
    id: string,
    patch: { name?: string; email?: string; avatarColor?: string; role?: string; pin?: string | null },
  ): UserProfile | null {
    const existing = this.getProfile(id);
    if (!existing) return null;

    const fields: string[] = [];
    const values: unknown[] = [];

    if (patch.name !== undefined) {
      fields.push('name = ?');
      values.push(patch.name.trim());
    }
    if (patch.email !== undefined) {
      fields.push('email = ?');
      values.push(patch.email.trim());
    }
    if (patch.avatarColor !== undefined) {
      fields.push('avatar_color = ?');
      values.push(patch.avatarColor);
    }
    if (patch.role !== undefined) {
      fields.push('role = ?');
      values.push(patch.role);
    }
    if (patch.pin !== undefined) {
      fields.push('pin_hash = ?');
      values.push(patch.pin ? hashSecret(patch.pin) : null);
    }

    if (fields.length > 0) {
      values.push(id);
      this.db.prepare(`UPDATE user_profiles SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    }
    return this.getProfile(id);
  }

  deleteProfile(id: string): boolean {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM user_profiles').get() as { cnt: number };
    if (countRow.cnt <= 1) {
      throw new Error('Cannot delete the last remaining user profile');
    }
    const info = this.db.prepare('DELETE FROM user_profiles WHERE id = ?').run(id);
    return info.changes > 0;
  }

  verifyAndActivateProfile(id: string, pin?: string): UserProfile | null {
    const row = this.db.prepare('SELECT * FROM user_profiles WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;

    if (row.pin_hash) {
      if (!pin || !verifySecret(pin, String(row.pin_hash))) {
        throw new Error('Invalid profile PIN');
      }
    }

    this.db.prepare('UPDATE user_profiles SET last_active_at = ? WHERE id = ?').run(nowIso(), id);
    return this.getProfile(id);
  }

  getPreferences(profileId: string): UserPreferences {
    const row = this.db.prepare('SELECT * FROM user_preferences WHERE profile_id = ?').get(profileId) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      const ts = nowIso();
      this.db.prepare('INSERT INTO user_preferences (profile_id, updated_at) VALUES (?, ?)').run(profileId, ts);
      return this.getPreferences(profileId);
    }
    return mapPreferences(row);
  }

  updatePreferences(
    profileId: string,
    patch: Partial<Omit<UserPreferences, 'profileId' | 'updatedAt'>>,
  ): UserPreferences {
    this.getPreferences(profileId); // ensure row exists
    const fields: string[] = ['updated_at = ?'];
    const values: unknown[] = [nowIso()];

    if (patch.themeId !== undefined) {
      fields.push('theme_id = ?');
      values.push(patch.themeId);
    }
    if (patch.fontSize !== undefined) {
      fields.push('font_size = ?');
      values.push(patch.fontSize);
    }
    if (patch.editorTabSize !== undefined) {
      fields.push('editor_tab_size = ?');
      values.push(patch.editorTabSize);
    }
    if (patch.autoRefreshSeconds !== undefined) {
      fields.push('auto_refresh_seconds = ?');
      values.push(patch.autoRefreshSeconds);
    }
    if (patch.defaultRowLimit !== undefined) {
      fields.push('default_row_limit = ?');
      values.push(patch.defaultRowLimit);
    }
    if (patch.density !== undefined) {
      fields.push('density = ?');
      values.push(patch.density);
    }
    if (patch.sidebarCollapsed !== undefined) {
      fields.push('sidebar_collapsed = ?');
      values.push(patch.sidebarCollapsed ? 1 : 0);
    }
    if (patch.confirmDestructiveSql !== undefined) {
      fields.push('confirm_destructive_sql = ?');
      values.push(patch.confirmDestructiveSql ? 1 : 0);
    }

    values.push(profileId);
    this.db.prepare(`UPDATE user_preferences SET ${fields.join(', ')} WHERE profile_id = ?`).run(...values);
    return this.getPreferences(profileId);
  }

  getLayout(profileId: string): WorkspaceLayout {
    const row = this.db.prepare('SELECT layout_json FROM workspace_layouts WHERE profile_id = ?').get(profileId) as
      | { layout_json: string }
      | undefined;
    if (!row) return { ...DEFAULT_LAYOUT };
    try {
      return { ...DEFAULT_LAYOUT, ...JSON.parse(row.layout_json) };
    } catch {
      return { ...DEFAULT_LAYOUT };
    }
  }

  updateLayout(profileId: string, layout: Partial<WorkspaceLayout>): WorkspaceLayout {
    const merged: WorkspaceLayout = { ...this.getLayout(profileId), ...layout };
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO workspace_layouts (profile_id, layout_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(profile_id) DO UPDATE SET layout_json = excluded.layout_json, updated_at = excluded.updated_at`,
      )
      .run(profileId, JSON.stringify(merged), ts);
    return merged;
  }

  listConnections(profileId?: string): ConnectionSummary[] {
    const rows = profileId
      ? (this.db
          .prepare('SELECT * FROM connections WHERE profile_id = ? ORDER BY environment ASC, name ASC')
          .all(profileId) as Record<string, unknown>[])
      : (this.db.prepare('SELECT * FROM connections ORDER BY name ASC').all() as Record<string, unknown>[]);
    return rows.map(mapConnectionSummary);
  }

  getConnectionWithSecret(id: string): ConnectionWithSecret | null {
    const row = this.db.prepare('SELECT * FROM connections WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const summary = mapConnectionSummary(row);
    const enc = String(row.password_encrypted ?? '');
    const password = enc ? decryptSecret(enc, this.encKey) : '';
    return { ...summary, password };
  }

  createConnection(profileId: string, input: ConnectionInput): ConnectionSummary {
    const id = newId();
    const ts = nowIso();
    const passwordEncrypted = input.password ? encryptSecret(input.password, this.encKey) : '';
    const poolSize = Math.min(50, Math.max(4, input.poolSize ?? 20));
    this.db
      .prepare(
        `INSERT INTO connections (
           id, profile_id, name, host, port, database, username,
           password_encrypted, ssl_mode, color_tag, environment, is_read_only, pool_size, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        profileId,
        input.name.trim(),
        input.host.trim(),
        input.port,
        input.database.trim(),
        input.username.trim(),
        passwordEncrypted,
        input.sslMode,
        input.colorTag,
        input.environment,
        input.isReadOnly ? 1 : 0,
        poolSize,
        ts,
        ts,
      );
    const row = this.db.prepare('SELECT * FROM connections WHERE id = ?').get(id) as Record<string, unknown>;
    return mapConnectionSummary(row);
  }

  updateConnection(id: string, input: Partial<ConnectionInput>): ConnectionSummary | null {
    const existing = this.getConnectionWithSecret(id);
    if (!existing) return null;

    const fields: string[] = ['updated_at = ?'];
    const values: unknown[] = [nowIso()];

    if (input.name !== undefined) {
      fields.push('name = ?');
      values.push(input.name.trim());
    }
    if (input.host !== undefined) {
      fields.push('host = ?');
      values.push(input.host.trim());
    }
    if (input.port !== undefined) {
      fields.push('port = ?');
      values.push(input.port);
    }
    if (input.database !== undefined) {
      fields.push('database = ?');
      values.push(input.database.trim());
    }
    if (input.username !== undefined) {
      fields.push('username = ?');
      values.push(input.username.trim());
    }
    if (input.password !== undefined) {
      fields.push('password_encrypted = ?');
      values.push(input.password ? encryptSecret(input.password, this.encKey) : '');
    }
    if (input.sslMode !== undefined) {
      fields.push('ssl_mode = ?');
      values.push(input.sslMode);
    }
    if (input.colorTag !== undefined) {
      fields.push('color_tag = ?');
      values.push(input.colorTag);
    }
    if (input.environment !== undefined) {
      fields.push('environment = ?');
      values.push(input.environment);
    }
    if (input.isReadOnly !== undefined) {
      fields.push('is_read_only = ?');
      values.push(input.isReadOnly ? 1 : 0);
    }
    if (input.poolSize !== undefined) {
      fields.push('pool_size = ?');
      values.push(Math.min(50, Math.max(4, input.poolSize)));
    }

    values.push(id);
    this.db.prepare(`UPDATE connections SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    const row = this.db.prepare('SELECT * FROM connections WHERE id = ?').get(id) as Record<string, unknown>;
    return mapConnectionSummary(row);
  }

  deleteConnection(id: string): boolean {
    const info = this.db.prepare('DELETE FROM connections WHERE id = ?').run(id);
    return info.changes > 0;
  }

  listTabs(profileId: string): OpenTabRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM open_tabs WHERE profile_id = ? ORDER BY sort_order ASC')
      .all(profileId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id),
      connectionId: row.connection_id ? String(row.connection_id) : null,
      tabType: String(row.tab_type) as OpenTabRecord['tabType'],
      title: String(row.title),
      content: String(row.content ?? ''),
      schemaName: row.schema_name ? String(row.schema_name) : undefined,
      objectName: row.object_name ? String(row.object_name) : undefined,
      sortOrder: Number(row.sort_order),
      isActive: Boolean(row.is_active),
      autoRefreshSeconds: Number(row.auto_refresh_seconds ?? 0) as AutoRefreshInterval,
    }));
  }

  replaceTabs(profileId: string, tabs: OpenTabRecord[]): OpenTabRecord[] {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM open_tabs WHERE profile_id = ?').run(profileId);
      const stmt = this.db.prepare(
        `INSERT INTO open_tabs (
          id, profile_id, connection_id, tab_type, title, content,
          schema_name, object_name, sort_order, is_active, auto_refresh_seconds, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      tabs.forEach((tab, index) => {
        stmt.run(
          tab.id || newId(),
          profileId,
          tab.connectionId ?? null,
          tab.tabType,
          tab.title,
          tab.content ?? '',
          tab.schemaName ?? null,
          tab.objectName ?? null,
          tab.sortOrder ?? index,
          tab.isActive ? 1 : 0,
          tab.autoRefreshSeconds ?? 0,
          ts,
        );
      });
    });
    tx();
    return this.listTabs(profileId);
  }

  listSavedQueries(profileId: string): SavedQuery[] {
    const rows = this.db
      .prepare('SELECT * FROM saved_queries WHERE profile_id = ? ORDER BY is_favorite DESC, updated_at DESC')
      .all(profileId) as Record<string, unknown>[];
    return rows.map(mapSavedQuery);
  }

  createSavedQuery(
    profileId: string,
    input: {
      connectionId?: string | null;
      folder?: string;
      name: string;
      sqlText: string;
      description?: string;
      tags?: string[];
      isFavorite?: boolean;
    },
  ): SavedQuery {
    const id = newId();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO saved_queries (
          id, profile_id, connection_id, folder, name, sql_text, description, tags_json, is_favorite, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        profileId,
        input.connectionId ?? null,
        (input.folder ?? 'General').trim() || 'General',
        input.name.trim(),
        input.sqlText,
        input.description ?? '',
        JSON.stringify(input.tags ?? []),
        input.isFavorite ? 1 : 0,
        ts,
        ts,
      );
    const row = this.db.prepare('SELECT * FROM saved_queries WHERE id = ?').get(id) as Record<string, unknown>;
    return mapSavedQuery(row);
  }

  updateSavedQuery(
    id: string,
    patch: {
      name?: string;
      folder?: string;
      sqlText?: string;
      description?: string;
      tags?: string[];
      isFavorite?: boolean;
    },
  ): SavedQuery | null {
    const existing = this.db.prepare('SELECT * FROM saved_queries WHERE id = ?').get(id);
    if (!existing) return null;

    const fields: string[] = ['updated_at = ?'];
    const values: unknown[] = [nowIso()];

    if (patch.name !== undefined) {
      fields.push('name = ?');
      values.push(patch.name.trim());
    }
    if (patch.folder !== undefined) {
      fields.push('folder = ?');
      values.push(patch.folder.trim() || 'General');
    }
    if (patch.sqlText !== undefined) {
      fields.push('sql_text = ?');
      values.push(patch.sqlText);
    }
    if (patch.description !== undefined) {
      fields.push('description = ?');
      values.push(patch.description);
    }
    if (patch.tags !== undefined) {
      fields.push('tags_json = ?');
      values.push(JSON.stringify(patch.tags));
    }
    if (patch.isFavorite !== undefined) {
      fields.push('is_favorite = ?');
      values.push(patch.isFavorite ? 1 : 0);
    }

    values.push(id);
    this.db.prepare(`UPDATE saved_queries SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    const row = this.db.prepare('SELECT * FROM saved_queries WHERE id = ?').get(id) as Record<string, unknown>;
    return mapSavedQuery(row);
  }

  deleteSavedQuery(id: string): boolean {
    const info = this.db.prepare('DELETE FROM saved_queries WHERE id = ?').run(id);
    return info.changes > 0;
  }

  recordHistory(entry: {
    profileId: string;
    connectionId?: string | null;
    sqlText: string;
    executionMs: number;
    rowCount: number;
    status: 'ok' | 'error';
    errorMessage?: string;
  }): QueryHistoryEntry {
    const id = newId();
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO query_history (id, profile_id, connection_id, sql_text, execution_ms, row_count, status, error_message, executed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.profileId,
        entry.connectionId ?? null,
        entry.sqlText,
        entry.executionMs,
        entry.rowCount,
        entry.status,
        entry.errorMessage ?? null,
        ts,
      );

    // Probabilistic prune every 50 writes to eliminate per-query soak latency spikes
    this.historyWriteCounter++;
    if (this.historyWriteCounter % 50 === 0) {
      this.db
        .prepare(
          `DELETE FROM query_history
           WHERE profile_id = ? AND id NOT IN (
             SELECT id FROM query_history WHERE profile_id = ? ORDER BY executed_at DESC LIMIT 500
           )`,
        )
        .run(entry.profileId, entry.profileId);
    }

    return {
      id,
      profileId: entry.profileId,
      connectionId: entry.connectionId ?? null,
      sqlText: entry.sqlText,
      executionMs: entry.executionMs,
      rowCount: entry.rowCount,
      status: entry.status,
      errorMessage: entry.errorMessage,
      executedAt: ts,
    };
  }

  listHistory(profileId: string, limit = 100, search = ''): QueryHistoryEntry[] {
    const safeLimit = Math.min(500, Math.max(1, limit));
    const q = search.trim();
    const rows = q
      ? (this.db
          .prepare(
            'SELECT * FROM query_history WHERE profile_id = ? AND sql_text LIKE ? ORDER BY executed_at DESC LIMIT ?',
          )
          .all(profileId, `%${q}%`, safeLimit) as Record<string, unknown>[])
      : (this.db
          .prepare('SELECT * FROM query_history WHERE profile_id = ? ORDER BY executed_at DESC LIMIT ?')
          .all(profileId, safeLimit) as Record<string, unknown>[]);

    return rows.map((row) => ({
      id: String(row.id),
      profileId: String(row.profile_id),
      connectionId: row.connection_id ? String(row.connection_id) : null,
      sqlText: String(row.sql_text),
      executionMs: Number(row.execution_ms),
      rowCount: Number(row.row_count),
      status: String(row.status) as 'ok' | 'error',
      errorMessage: row.error_message ? String(row.error_message) : undefined,
      executedAt: String(row.executed_at),
    }));
  }

  clearHistory(profileId: string): void {
    this.db.prepare('DELETE FROM query_history WHERE profile_id = ?').run(profileId);
  }

  listPins(profileId: string): PinnedObject[] {
    const rows = this.db
      .prepare('SELECT * FROM pinned_objects WHERE profile_id = ? ORDER BY pinned_at DESC')
      .all(profileId) as Record<string, unknown>[];
    return rows.map((row) => ({
      profileId: String(row.profile_id),
      connectionId: String(row.connection_id),
      schemaName: String(row.schema_name),
      objectName: String(row.object_name),
      objectType: String(row.object_type),
      pinnedAt: String(row.pinned_at),
    }));
  }

  pinObject(
    profileId: string,
    connectionId: string,
    schemaName: string,
    objectName: string,
    objectType: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO pinned_objects (profile_id, connection_id, schema_name, object_name, object_type, pinned_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, connection_id, schema_name, object_name) DO UPDATE SET object_type = excluded.object_type`,
      )
      .run(profileId, connectionId, schemaName, objectName, objectType, nowIso());
  }

  unpinObject(profileId: string, connectionId: string, schemaName: string, objectName: string): void {
    this.db
      .prepare(
        'DELETE FROM pinned_objects WHERE profile_id = ? AND connection_id = ? AND schema_name = ? AND object_name = ?',
      )
      .run(profileId, connectionId, schemaName, objectName);
  }

  saveTableUiState(
    profileId: string,
    connectionId: string,
    schemaName: string,
    objectName: string,
    state: Record<string, unknown>,
  ): void {
    this.db
      .prepare(
        `INSERT INTO table_ui_state (profile_id, connection_id, schema_name, object_name, state_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, connection_id, schema_name, object_name)
         DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at`,
      )
      .run(profileId, connectionId, schemaName, objectName, JSON.stringify(state), nowIso());
  }

  getTableUiStates(profileId: string): Record<string, Record<string, unknown>> {
    const rows = this.db
      .prepare('SELECT connection_id, schema_name, object_name, state_json FROM table_ui_state WHERE profile_id = ?')
      .all(profileId) as Array<{
      connection_id: string;
      schema_name: string;
      object_name: string;
      state_json: string;
    }>;

    const map: Record<string, Record<string, unknown>> = {};
    for (const row of rows) {
      try {
        map[`${row.connection_id}:${row.schema_name}.${row.object_name}`] = JSON.parse(row.state_json);
      } catch {
        // ignore malformed json
      }
    }
    return map;
  }

  saveQueryParams(profileId: string, params: Record<string, string>): Record<string, string> {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      const stmt = this.db.prepare(
        `INSERT INTO query_param_history (profile_id, param_name, last_value, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(profile_id, param_name) DO UPDATE SET last_value = excluded.last_value, updated_at = excluded.updated_at`,
      );
      for (const [key, val] of Object.entries(params)) {
        if (key.trim()) {
          stmt.run(profileId, key.trim(), String(val), ts);
        }
      }
    });
    tx();
    return this.getQueryParams(profileId);
  }

  getQueryParams(profileId: string): Record<string, string> {
    const rows = this.db
      .prepare('SELECT param_name, last_value FROM query_param_history WHERE profile_id = ?')
      .all(profileId) as Array<{ param_name: string; last_value: string }>;
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.param_name] = r.last_value;
    }
    return map;
  }

  getProfileState(profileId: string): ProfileStatePayload {
    const profile = this.getProfile(profileId);
    if (!profile) {
      throw new Error(`Profile not found: ${profileId}`);
    }
    const historyCountRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM query_history WHERE profile_id = ?')
      .get(profileId) as { cnt: number };

    return {
      profile,
      preferences: this.getPreferences(profileId),
      layout: this.getLayout(profileId),
      connections: this.listConnections(profileId),
      tabs: this.listTabs(profileId),
      savedQueries: this.listSavedQueries(profileId),
      pinnedObjects: this.listPins(profileId),
      tableStates: this.getTableUiStates(profileId),
      savedQueryParams: this.getQueryParams(profileId),
      historyCount: historyCountRow.cnt,
    };
  }

  seedDemoConnectionIfEmpty(demoUrl?: string): void {
    if (!demoUrl) return;
    const profiles = this.listProfiles();
    if (profiles.length === 0) return;
    const defaultProfile = profiles[0];
    const existing = this.listConnections(defaultProfile.id);
    if (existing.length > 0) return;

    try {
      const parsed = new URL(demoUrl);
      this.createConnection(defaultProfile.id, {
        name: 'PgDeck Demo (PG 16)',
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 5432,
        database: parsed.pathname.replace(/^\//, '') || 'pgdeck_demo',
        username: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        sslMode: 'disable',
        colorTag: '#38bdf8',
        environment: 'local',
        isReadOnly: false,
      });
    } catch {
      // Ignore malformed optional demo URL
    }
  }
}
