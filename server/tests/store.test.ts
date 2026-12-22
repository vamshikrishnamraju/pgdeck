import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { MetadataStore } from '../src/db/store.js';

describe('MetadataStore (SQLite persistence)', () => {
  let store: MetadataStore;

  beforeEach(() => {
    store = new MetadataStore(':memory:', 'test-secret-key-1234567890');
  });

  afterEach(() => {
    store.close();
  });

  it('auto-seeds a default profile on first boot with preferences and layout', () => {
    const profiles = store.listProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0].name).toBe('Default Workspace');
    const active = profiles[0];
    const state = store.getProfileState(active.id);
    expect(state.profile.id).toBe(active.id);
    expect(state.preferences.themeId).toBe('slate-dark');
    expect(state.preferences.autoRefreshSeconds).toBe(0);
    expect(state.layout.explorerPosition).toBe('left');
    expect(state.layout.splitDirection).toBe('vertical');
  });

  it('isolates connections, tabs, saved queries, history, pins, and layout per user profile', () => {
    const p1 = store.createProfile({ name: 'Alice', email: 'alice@pg.dev', avatarColor: '#38bdf8' });
    const p2 = store.createProfile({ name: 'Bob', email: 'bob@pg.dev', avatarColor: '#14b8a6' });

    store.createConnection(p1.id, {
      name: 'Alice Prod',
      host: 'db1.local',
      port: 5432,
      database: 'app',
      username: 'alice',
      password: 'alice-password',
      sslMode: 'disable',
      colorTag: '#ef4444',
      environment: 'prod',
      isReadOnly: true,
    });

    store.createConnection(p2.id, {
      name: 'Bob Dev',
      host: 'localhost',
      port: 5432,
      database: 'dev',
      username: 'bob',
      password: 'bob-password',
      sslMode: 'disable',
      colorTag: '#22c55e',
      environment: 'dev',
      isReadOnly: false,
    });

    expect(store.listConnections(p1.id)).toHaveLength(1);
    expect(store.listConnections(p1.id)[0].name).toBe('Alice Prod');
    expect(store.listConnections(p1.id)[0].isReadOnly).toBe(true);
    // Password must NOT leak in public listing
    expect((store.listConnections(p1.id)[0] as Record<string, unknown>).password).toBeUndefined();
    expect((store.listConnections(p1.id)[0] as Record<string, unknown>).passwordEncrypted).toBeUndefined();

    // Full credentials retrieved only internally
    const internal = store.getConnectionWithSecret(store.listConnections(p1.id)[0].id);
    expect(internal?.password).toBe('alice-password');

    // Update preferences & layout for Alice only
    store.updatePreferences(p1.id, { themeId: 'crisp-light', autoRefreshSeconds: 10, density: 'compact' });
    store.updateLayout(p1.id, {
      explorerPosition: 'right',
      explorerVisible: true,
      explorerWidth: 300,
      splitDirection: 'horizontal',
      editorFirst: false,
      editorSizePct: 40,
      activePanel: 'queries',
    });

    const p1State = store.getProfileState(p1.id);
    const p2State = store.getProfileState(p2.id);

    expect(p1State.preferences.themeId).toBe('crisp-light');
    expect(p1State.preferences.autoRefreshSeconds).toBe(10);
    expect(p1State.layout.explorerPosition).toBe('right');
    expect(p1State.layout.splitDirection).toBe('horizontal');

    // Bob remains untouched
    expect(p2State.preferences.themeId).toBe('slate-dark');
    expect(p2State.preferences.autoRefreshSeconds).toBe(0);
    expect(p2State.layout.explorerPosition).toBe('left');
  });

  it('persists tabs, saved queries, query history, pinned objects, and MRT table UI state', () => {
    const profile = store.createProfile({ name: 'Architect', email: 'arch@pg.dev', avatarColor: '#f59e0b' });
    const conn = store.createConnection(profile.id, {
      name: 'Main PG',
      host: '127.0.0.1',
      port: 5432,
      database: 'pgdeck_demo',
      username: 'pgdeck',
      password: 'secret',
      sslMode: 'disable',
      colorTag: '#38bdf8',
      environment: 'local',
      isReadOnly: false,
    });

    // Save open tabs
    store.replaceTabs(profile.id, [
      {
        id: 'tab-1',
        connectionId: conn.id,
        tabType: 'query',
        title: 'Users Report',
        content: 'SELECT * FROM public.users LIMIT 10;',
        sortOrder: 0,
        isActive: true,
        autoRefreshSeconds: 5,
      },
      {
        id: 'tab-2',
        connectionId: conn.id,
        tabType: 'table',
        title: 'public.orders',
        content: '',
        schemaName: 'public',
        objectName: 'orders',
        sortOrder: 1,
        isActive: false,
        autoRefreshSeconds: 10,
      },
    ]);

    const saved = store.createSavedQuery(profile.id, {
      connectionId: conn.id,
      folder: 'Analytics',
      name: 'Active Users',
      sqlText: 'SELECT * FROM public.v_active_users;',
      description: 'Active tenants',
      tags: ['users', 'kpi'],
      isFavorite: true,
    });

    store.recordHistory({
      profileId: profile.id,
      connectionId: conn.id,
      sqlText: 'SELECT 1;',
      executionMs: 3.4,
      rowCount: 1,
      status: 'ok',
    });

    store.pinObject(profile.id, conn.id, 'public', 'users', 'table');
    store.saveTableUiState(profile.id, conn.id, 'public', 'users', {
      sorting: [{ id: 'email', desc: false }],
      columnVisibility: { metadata: false },
      density: 'compact',
      pageSize: 25,
    });

    const state = store.getProfileState(profile.id);
    expect(state.tabs).toHaveLength(2);
    expect(state.tabs[0].autoRefreshSeconds).toBe(5);
    expect(state.savedQueries).toHaveLength(1);
    expect(state.savedQueries[0].id).toBe(saved.id);
    expect(state.savedQueries[0].tags).toEqual(['users', 'kpi']);
    expect(state.pinnedObjects).toHaveLength(1);
    expect(state.tableStates[`${conn.id}:public.users`]).toMatchObject({ pageSize: 25 });

    const history = store.listHistory(profile.id, 10);
    expect(history).toHaveLength(1);
    expect(history[0].executionMs).toBe(3.4);

    // Unpin and delete saved query
    store.unpinObject(profile.id, conn.id, 'public', 'users');
    store.deleteSavedQuery(saved.id);
    expect(store.getProfileState(profile.id).pinnedObjects).toHaveLength(0);
    expect(store.getProfileState(profile.id).savedQueries).toHaveLength(0);
  });
});
