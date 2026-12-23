import type {
  AutocompletePayload,
  BroadcastQueryResult,
  ColumnInfo,
  ConnectionInput,
  ConnectionSummary,
  ErDiagramData,
  OpenTabRecord,
  PinnedObject,
  ProfileStatePayload,
  QueryHistoryEntry,
  QueryStatementResult,
  SavedQuery,
  SchemaObjects,
  ServerStats,
  UserPreferences,
  UserProfile,
  WorkspaceLayout,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...((init?.headers as Record<string, string>) ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const errMsg = (data as { error?: string })?.error ?? `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  // Profiles
  listProfiles: () => request<{ profiles: UserProfile[] }>('/api/profiles'),
  createProfile: (payload: { name: string; email?: string; avatarColor?: string; role?: string; pin?: string }) =>
    request<{ profile: UserProfile }>('/api/profiles', { method: 'POST', body: JSON.stringify(payload) }),
  updateProfile: (
    id: string,
    payload: { name?: string; email?: string; avatarColor?: string; role?: string; pin?: string | null },
  ) => request<{ profile: UserProfile }>(`/api/profiles/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteProfile: (id: string) => request<{ ok: boolean }>(`/api/profiles/${id}`, { method: 'DELETE' }),
  activateProfile: (id: string, pin?: string) =>
    request<ProfileStatePayload>(`/api/profiles/${id}/activate`, {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),
  getProfileState: (id: string) => request<ProfileStatePayload>(`/api/profiles/${id}/state`),
  updatePreferences: (id: string, prefs: Partial<UserPreferences>) =>
    request<{ preferences: UserPreferences }>(`/api/profiles/${id}/preferences`, {
      method: 'PUT',
      body: JSON.stringify(prefs),
    }),
  updateLayout: (id: string, layout: Partial<WorkspaceLayout>) =>
    request<{ layout: WorkspaceLayout }>(`/api/profiles/${id}/layout`, {
      method: 'PUT',
      body: JSON.stringify(layout),
    }),
  saveTabs: (id: string, tabs: OpenTabRecord[]) =>
    request<{ tabs: OpenTabRecord[] }>(`/api/profiles/${id}/tabs`, {
      method: 'PUT',
      body: JSON.stringify({ tabs }),
    }),
  saveTableState: (
    profileId: string,
    connectionId: string,
    schemaName: string,
    objectName: string,
    state: Record<string, unknown>,
  ) =>
    request<{ ok: boolean }>(`/api/profiles/${profileId}/table-state`, {
      method: 'PUT',
      body: JSON.stringify({ connectionId, schemaName, objectName, state }),
    }),

  // Connections
  createConnection: (profileId: string, payload: ConnectionInput) =>
    request<{ connection: ConnectionSummary }>(`/api/connections?profileId=${encodeURIComponent(profileId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateConnection: (id: string, payload: Partial<ConnectionInput>) =>
    request<{ connection: ConnectionSummary }>(`/api/connections/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteConnection: (id: string) => request<{ ok: boolean }>(`/api/connections/${id}`, { method: 'DELETE' }),
  testNewConnection: (payload: ConnectionInput) =>
    request<{ ok: boolean; latencyMs: number; version?: string; database?: string; error?: string }>(
      '/api/connections/test',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  testConnection: (id: string) =>
    request<{ ok: boolean; latencyMs: number; version?: string; database?: string; error?: string }>(
      `/api/connections/${id}/test`,
      { method: 'POST' },
    ),

  // Introspection & Autocomplete
  listSchemas: (connId: string) =>
    request<{ schemas: Array<{ name: string; owner: string; tableCount: number }> }>(`/api/db/${connId}/schemas`),
  listObjects: (connId: string, schema: string) =>
    request<SchemaObjects>(`/api/db/${connId}/objects?schema=${encodeURIComponent(schema)}`),
  getAutocomplete: (connId: string, refresh = false) =>
    request<AutocompletePayload>(`/api/db/${connId}/autocomplete${refresh ? '?refresh=1' : ''}`),
  getTableStructure: (connId: string, schema: string, name: string) =>
    request<{
      schema: string;
      name: string;
      kind: string;
      columns: ColumnInfo[];
      primaryKeys: string[];
      foreignKeys: Array<{
        name: string;
        column_name: string;
        foreign_schema: string;
        foreign_table: string;
        foreign_column: string;
      }>;
      constraints: Array<{ name: string; type: string; definition: string }>;
      indexes: Array<{ name: string; isUnique: boolean; isPrimary: boolean; definition: string; size: string }>;
      triggers: Array<{ name: string; definition: string }>;
      stats: { tableSize: string; indexSize: string; totalSize: string; estimatedRows: number; comment: string | null } | null;
      ddl: string;
    }>(`/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(name)}/structure`),
  getObjectDdl: (connId: string, schema: string, name: string, type: string) =>
    request<{ ddl: string }>(
      `/api/db/${connId}/object/${encodeURIComponent(schema)}/${encodeURIComponent(name)}/ddl?type=${encodeURIComponent(type)}`,
    ),

  // Data Grid CRUD
  fetchRows: (
    connId: string,
    schema: string,
    table: string,
    payload: {
      page: number;
      pageSize: number;
      sorting: Array<{ id: string; desc: boolean }>;
      filters: Array<{ id: string; value: unknown }>;
      globalFilter?: string;
      exactCount?: boolean;
    },
  ) =>
    request<{
      schema: string;
      table: string;
      columns: ColumnInfo[];
      primaryKeys: string[];
      rows: Record<string, unknown>[];
      totalCount: number;
      isEstimatedCount?: boolean;
      page: number;
      pageSize: number;
      executionMs: number;
      generatedSql: string;
      isEditable: boolean;
    }>(`/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  insertRow: (connId: string, schema: string, table: string, data: Record<string, unknown>) =>
    request<{ row: Record<string, unknown>; sql: string }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/row`,
      { method: 'POST', body: JSON.stringify({ data }) },
    ),
  updateRow: (
    connId: string,
    schema: string,
    table: string,
    primaryKey: Record<string, unknown>,
    changes: Record<string, unknown>,
  ) =>
    request<{ row: Record<string, unknown>; sql: string }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/row`,
      { method: 'PATCH', body: JSON.stringify({ primaryKey, changes }) },
    ),
  deleteRows: (connId: string, schema: string, table: string, primaryKeys: Record<string, unknown>[]) =>
    request<{ deletedCount: number; sql: string }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/rows`,
      { method: 'DELETE', body: JSON.stringify({ primaryKeys }) },
    ),

  // SQL execution & Explain
  executeSql: (connId: string, profileId: string, sql: string, queryId?: string) =>
    request<{
      results: QueryStatementResult[];
      totalExecutionMs: number;
      totalRows: number;
      pid: number;
      statementCount: number;
      safety: { destructive: boolean; reasons: string[] };
    }>(`/api/db/${connId}/query`, { method: 'POST', body: JSON.stringify({ profileId, sql, queryId }) }),
  cancelQuery: (connId: string, queryId: string) =>
    request<{ cancelled: boolean }>(`/api/db/${connId}/query/cancel`, {
      method: 'POST',
      body: JSON.stringify({ queryId }),
    }),
  explainQuery: (connId: string, sql: string, analyze = true) =>
    request<{ plan: Record<string, unknown>; analyze: boolean; sql: string }>(`/api/db/${connId}/explain`, {
      method: 'POST',
      body: JSON.stringify({ sql, analyze }),
    }),

  // Monitor
  getServerStats: (connId: string) => request<ServerStats>(`/api/db/${connId}/server-stats`),
  terminateBackend: (connId: string, pid: number, cancelOnly = true) =>
    request<{ ok: boolean }>(`/api/db/${connId}/terminate/${pid}`, {
      method: 'POST',
      body: JSON.stringify({ cancelOnly }),
    }),

  // Saved Queries, History, Pins
  createSavedQuery: (payload: {
    profileId: string;
    connectionId?: string | null;
    folder?: string;
    name: string;
    sqlText: string;
    description?: string;
    tags?: string[];
    isFavorite?: boolean;
  }) => request<{ savedQuery: SavedQuery }>('/api/saved-queries', { method: 'POST', body: JSON.stringify(payload) }),
  updateSavedQuery: (id: string, payload: Partial<SavedQuery>) =>
    request<{ savedQuery: SavedQuery }>(`/api/saved-queries/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteSavedQuery: (id: string) => request<{ ok: boolean }>(`/api/saved-queries/${id}`, { method: 'DELETE' }),
  listHistory: (profileId: string, search = '', limit = 100) =>
    request<{ history: QueryHistoryEntry[] }>(
      `/api/history?profileId=${encodeURIComponent(profileId)}&search=${encodeURIComponent(search)}&limit=${limit}`,
    ),
  clearHistory: (profileId: string) =>
    request<{ ok: boolean }>(`/api/history?profileId=${encodeURIComponent(profileId)}`, { method: 'DELETE' }),
  pinObject: (payload: {
    profileId: string;
    connectionId: string;
    schemaName: string;
    objectName: string;
    objectType: string;
  }) => request<{ pinnedObjects: PinnedObject[] }>('/api/pins', { method: 'POST', body: JSON.stringify(payload) }),
  unpinObject: (payload: { profileId: string; connectionId: string; schemaName: string; objectName: string }) =>
    request<{ pinnedObjects: PinnedObject[] }>('/api/pins', { method: 'DELETE', body: JSON.stringify(payload) }),

  // Enhancements: Params, Preflight, ER, FK Peek, Bulk Import, Broadcast, MCP
  saveQueryParams: (profileId: string, params: Record<string, string>) =>
    request<{ savedQueryParams: Record<string, string> }>(`/api/profiles/${profileId}/query-params`, {
      method: 'PUT',
      body: JSON.stringify({ params }),
    }),
  preflightSql: (connId: string, sql: string) =>
    request<{ destructive: boolean; reasons: string[] }>(`/api/db/${connId}/preflight`, {
      method: 'POST',
      body: JSON.stringify({ sql }),
    }),
  getErDiagram: (connId: string, schema: string) =>
    request<ErDiagramData>(`/api/db/${connId}/er-diagram?schema=${encodeURIComponent(schema)}`),
  lookupFkRow: (connId: string, schema: string, table: string, column: string, value: unknown) =>
    request<{ targetSchema: string; targetTable: string; targetColumn: string; row: Record<string, unknown> | null }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/fk-lookup`,
      { method: 'POST', body: JSON.stringify({ column, value }) },
    ),
  importRows: (connId: string, schema: string, table: string, rows: Record<string, unknown>[]) =>
    request<{ insertedCount: number }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/import`,
      { method: 'POST', body: JSON.stringify({ rows }) },
    ),
  broadcastQuery: (connectionIds: string[], sql: string) =>
    request<BroadcastQueryResult>('/api/db/broadcast-query', {
      method: 'POST',
      body: JSON.stringify({ connectionIds, sql }),
    }),
  getMcpInfo: () =>
    request<{
      server: { name: string; version: string; protocolVersion: string };
      tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
      resources: Array<{ uri: string; name: string; description: string; mimeType: string }>;
      prompts: Array<{ name: string; description: string }>;
      configs: { http: Record<string, unknown>; stdio: Record<string, unknown> };
    }>('/api/mcp/info'),
  callMcpRpc: (payload: { jsonrpc: '2.0'; id: number | string; method: string; params?: Record<string, unknown> }) =>
    request<{ jsonrpc: '2.0'; id: number | string | null; result?: unknown; error?: { code: number; message: string } }>(
      '/api/mcp',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  // Full Column DDL Editing & Bulk Column Update
  addColumn: (
    connId: string,
    schema: string,
    table: string,
    spec: { name: string; dataType: string; isNullable: boolean; defaultValue?: string | null; comment?: string | null },
  ) =>
    request<{ statements: string[] }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/columns`,
      { method: 'POST', body: JSON.stringify(spec) },
    ),
  alterColumn: (
    connId: string,
    schema: string,
    table: string,
    column: string,
    spec: {
      name?: string;
      dataType?: string;
      usingExpression?: string | null;
      isNullable?: boolean;
      defaultValue?: string | null;
      comment?: string | null;
    },
  ) =>
    request<{ statements: string[] }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}`,
      { method: 'PATCH', body: JSON.stringify(spec) },
    ),
  dropColumn: (connId: string, schema: string, table: string, column: string, cascade = false) =>
    request<{ sql: string }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/columns/${encodeURIComponent(column)}${cascade ? '?cascade=true' : ''}`,
      { method: 'DELETE' },
    ),
  bulkUpdateColumn: (
    connId: string,
    schema: string,
    table: string,
    primaryKeys: Record<string, unknown>[],
    column: string,
    value: unknown,
  ) =>
    request<{ updatedCount: number; rows: Record<string, unknown>[]; sql: string }>(
      `/api/db/${connId}/table/${encodeURIComponent(schema)}/${encodeURIComponent(table)}/bulk-update`,
      { method: 'PATCH', body: JSON.stringify({ primaryKeys, column, value }) },
    ),
};
