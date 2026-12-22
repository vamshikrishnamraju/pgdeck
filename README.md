# PgDeck — PostgreSQL Workbench (Web + Electron Desktop + MCP Server)

> A lightweight, lightning-fast, high-real-estate PostgreSQL workbench built with **Material UI v6**, **Material React Table (MRT v3)**, **CodeMirror 6**, **Fastify**, **PostgreSQL (`pg`)**, **SQLite (WAL metadata store)**, **Electron**, and a built-in **JSON-RPC 2.0 MCP Server** (`stdio` + `HTTP`).

> *Vibe coded along with **Google Antigravity**.*

---

## Live Demos — Differentiating Features

### 1. Interactive ER Diagram → Drag/Highlight → FK Inline Peek
Click any table to illuminate bezier foreign-key edges, drag cards freely, double-click to jump straight into the editable MRT grid, and click any FK cell value to peek at the referenced row inline.

![ER Diagram and FK Inline Peek Demo](./docs/gifs/01-er-diagram-and-fk-peek.gif)

### 2. Zero-Query Column Stats SVG Histogram + Inline Edit + Snapshot Diff (`A ↔ B`)
Profile any numeric or categorical column instantaneously with zero SQL, edit cells inline on double-click, and compare pinned **Snapshot A** vs live edits cell-by-cell.

![Column Stats and Snapshot Diff Demo](./docs/gifs/02-column-stats-and-diff.gif)

### 3. Full Column DDL Editor (`ADD` → `ALTER` w/ Live SQL Preview → `DDL`)
Add, rename, alter types (with optional `USING`), toggle `NOT NULL`, set/drop defaults, edit comments, and inspect the updated DDL atomically inside PostgreSQL transactions.

![Full Column DDL Editor Demo](./docs/gifs/03-full-column-ddl-editor.gif)

### 4. In-App MCP Server Hub + Multi-Env Broadcast Query + Material Themes + `Ctrl+K`
Invoke live JSON-RPC 2.0 MCP tools, broadcast read-only SQL across environments with drift detection, cycle Material themes (*Midnight Teal*, *Obsidian Amber*, *Crisp Light*, *Slate Dark*), and jump anywhere via `Ctrl+K`.

![MCP Hub, Broadcast Query and Themes Demo](./docs/gifs/04-mcp-hub-and-themes.gif)

---

## Screenshots

### SQL Workbench & Results Grid (`Slate Dark`)
![PgDeck SQL Workbench in Slate Dark](./docs/screenshots/01-workbench-slate-dark.png)

### Editable MRT v3 Table Grid (`Crisp Light`)
![PgDeck MRT v3 Grid in Crisp Light](./docs/screenshots/02-mrt-grid-crisp-light.png)

### Interactive Schema ER Diagram (`6 tables · 7 relationships`)
![PgDeck Interactive ER Diagram](./docs/screenshots/04-er-diagram.png)

### Zero-Query Column Stats Profiler (SVG Histogram + Top Values)
![PgDeck Column Stats Drawer](./docs/screenshots/07-column-stats-drawer.png)

### Polished `public.orders` Grid (2-line Headers, FK Peek, Auto-Refresh 5s, Import, Pin A)
![PgDeck Polished Orders Grid](./docs/screenshots/06-polished-orders-grid.png)

### In-App MCP Server Hub (JSON-RPC 2.0 Tool Tester & Configs)
![PgDeck MCP Server Hub](./docs/screenshots/05-mcp-hub.png)

### Full Column DDL Editor (`ALTER TABLE` w/ Live SQL Preview)
![PgDeck Column DDL Editor](./docs/screenshots/08-column-editor.png)

### Live Server Activity Monitor (`pg_stat_activity`)
![PgDeck Server Activity Monitor](./docs/screenshots/03-server-monitor.png)

---

## Architecture

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                 PgDeck Desktop (Electron 33) / Web Workbench                 │
│  React 18 · MUI v6 (6 Themes) · MRT v3 Grid · CodeMirror 6 + Schema AC       │
│  ER Diagram · Snapshot Diff A↔B · Broadcast Query · Column Stats · MCP Hub   │
│  Draggable/Dockable Panels · Reorderable Tabs · ErrorBoundary · Lazy Chunks  │
└────────────────────────────────────┬─────────────────────────────────────────┘
                                     │ REST / JSON + MCP JSON-RPC 2.0
┌────────────────────────────────────▼─────────────────────────────────────────┐
│                         Fastify API & MCP Server (Node 22)                   │
│  • Auto-generated 0600 .pgdeck.key    • AES-256-GCM Password Encryption      │
│  • Configurable PG Pool (4–50)        • Single-Query COUNT(*) OVER() Paging  │
│  • Transactional CSV/JSON Bulk Import • Multi-Env Broadcast + Drift Detect   │
│  • FK Lookup & ER Diagram Introspect  • MCP Server (9 Tools, Resources,      │
│  • Preflight Destructive SQL Guard      Prompts over HTTP + stdio)           │
└───────────────┬─────────────────────────────────────────┬────────────────────┘
                │                                         │
┌───────────────▼────────────────┐        ┌───────────────▼────────────────────┐
│  Embedded SQLite (WAL mode)    │        │    Target PostgreSQL Server(s)     │
│  • Profiles & Scrypt PIN Locks │        │  • Pooled connections (read-only)  │
│  • Themes, Density, Refresh    │        │  • Schemas, Tables, Views, MatView │
│  • Draggable Layout JSON       │        │  • Functions, Seq, Index, Triggers │
│  • Open Tabs & MRT UI State    │        │  • Enums, Constraints, DDL         │
│  • Saved Queries & {{params}}  │        │  • EXPLAIN (ANALYZE, BUFFERS)      │
│  • History & Pinned Favorites  │        │  • pg_stat_activity Cancel/Kill    │
└────────────────────────────────┘        └────────────────────────────────────┘
```

---

## Feature Matrix

### Core Workbench
- **User Profiles & Local Metadata DB**: Create, switch, edit, delete, and **PIN-lock (salted scrypt)** isolated profiles; every profile persists its own connections, open tabs, theme, draggable layout, saved queries, query parameters, query history, pinned favorites, and MRT column states in SQLite WAL mode.
- **Connections Management**: Create/edit/duplicate/delete/test connections (live latency ms + PG version), SSL modes (`disable`, `prefer`, `require`), environment color tags (`local`, `dev`, `staging`, `prod`), **configurable pool size (4–50)**, AES-256-GCM encrypted credentials using an auto-generated `0600` `.pgdeck.key`, and **read-only safety mode**.
- **CodeMirror 6 SQL Editor + Schema-Aware Autocomplete**: Live suggestions for schemas, tables, views, materialized views, columns (with PK/type badges), table dot-notation (`users.`), alias resolution (`u.`), functions, enums, snippets, and keywords.
- **6 Curated Material Themes** (UI + SQL syntax synced): *Slate Dark*, *Midnight Teal*, *Obsidian Amber*, *Nord Frost*, *Crisp Light*, and *Warm Paper*.
- **Material React Table (MRT v3) Data Grid**: 2-line non-truncating headers (`name` + `type`), smart trailing-zero numeric display trimming, right-aligned numbers, server-side sorting (multi-sort), column filtering (`>100`, `<=20`, `=foo`, `is null`), global search, single-query `COUNT(*) OVER()` pagination, column resizing/ordering/pinning/visibility, density toggle, cell JSON inspector drawer, and CSV/JSON/SQL `INSERT` export.
- **Full Row CRUD & Full Column Editing**: Type-aware row insertion modal (boolean switch, enum select, JSON validation, NULL toggle), **inline double-click cell editing**, **bulk column update** across selected rows, PK-safe row editing, single & bulk row deletion, and **full `ALTER TABLE` column DDL editing** in Structure Inspector (add, rename, alter type w/ optional `USING` cast, toggle `NOT NULL`, set/drop `DEFAULT`, edit/clear comments, drop w/ `CASCADE`, live SQL preview, cache invalidation, and read-only `403` guard).
- **Schema Explorer & Structure/DDL Inspector**: Multi-schema navigator for tables, views, materialized views, functions, sequences, indexes, triggers, and enums with live search, column expansion, pinned favorites, and full Structure/DDL inspection.
- **Auto-Refresh (`Off`, `5s`, `10s`, `20s`, `25s`)**: Live countdown bar, **automatic pause while editing**, and **live cell diff heatmap** pulsing added/modified cells on refresh.
- **Draggable Panels & Layout**: Drag the sidebar header to dock Left/Right, drag Editor/Results pane headers to swap, drag tabs to reorder, drag split dividers to resize, plus presets (*Classic IDE*, *Side-by-Side*, *Focus Grid*, *Focus SQL*).

### Differentiators Built from Rubber-Duck Review
- **Interactive Schema ER Diagram**: Draggable table cards with SVG bezier foreign-key curves, PK/FK badges, search highlight, zoom, auto-layout, and double-click to open the editable MRT grid.
- **Result-Set Snapshot Diff (`A ↔ B`)**: Pin any result as Snapshot A and compare cell-by-cell against current rows (`+Added`, `-Removed`, `~Modified Cells`, `Unchanged`).
- **Zero-Query Column Stats Profiler**: Click the chart icon in any MRT column header for instant null %, distinct count, min/max/avg, SVG distribution histogram, and top values frequency bars.
- **Foreign-Key Inline Peek & Jump**: Click any FK cell value to pop open the referenced row inline with a one-click **Open** button.
- **Multi-Environment Broadcast Query**: Execute read-only SQL simultaneously across multiple connections side-by-side with automatic **schema drift** and **row-count drift** detection.
- **Inline `EXPLAIN` Gutter Heatmap**: Displays `Seq Scan` / `Nested Loop` cost warnings and auto-suggested `CREATE INDEX` statements directly under the SQL editor after running Explain.
- **Drag-and-Drop CSV / JSON Importer**: Drop `.csv` or `.json` files onto a table, auto-map columns, preview rows, coerce types, and bulk-insert atomically inside a single PostgreSQL transaction.
- **Parameterized Query Templates (`{{param}}`)**: Automatically detects `{{name}}` placeholders and prompts with the profile's persisted last-used values.
- **Keyboard Shortcut Cheat Sheet (`F1`)** + **Command Palette (`Ctrl+K`)** + **React `ErrorBoundary` isolation** on every pane.

---

## Full MCP Server Support (HTTP + stdio)

PgDeck ships a JSON-RPC 2.0 **Model Context Protocol (MCP)** server (`protocolVersion: 2024-11-05`) with:
- **9 Tools**: `list_profiles`, `list_connections`, `list_schemas`, `list_objects`, `describe_table`, `get_er_diagram`, `run_query` (destructive-SQL guarded), `explain_query`, `get_server_stats`.
- **Resources**: `pgdeck://profiles`, `pgdeck://connections`, `pgdeck://schema/{connectionId}/{schema}`.
- **Prompts**: `analyze_slow_query`, `design_index`, `audit_schema`.
- **Interactive MCP Hub Tab** inside the UI to test-call tools and copy configs.

### HTTP Transport (`POST http://127.0.0.1:3456/api/mcp`)
```json
{
  "mcpServers": {
    "pgdeck": {
      "url": "http://127.0.0.1:3456/api/mcp",
      "transport": "http"
    }
  }
}
```

### Stdio Transport (Claude Desktop / Cursor / VS Code / Antigravity)
```json
{
  "mcpServers": {
    "pgdeck": {
      "command": "node",
      "args": ["server/dist/mcp/stdio.js"]
    }
  }
}
```

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start demo PostgreSQL 16 database (optional — seeded multi-schema DB)
npm run pg:up

# 3. Build backend & frontend
npm run build

# 4. Run production server (API + UI + HTTP MCP at http://127.0.0.1:3456)
npm run start

# 5. Launch Electron Desktop App
npm run electron:dev

# 6. Build standalone Electron Executable
npm run electron:pack   # unpacked binary at release/linux-unpacked/pgdeck
npm run electron:dist   # Linux AppImage (win/mac configured in electron-builder.yml)
```

### macOS Desktop Install Note
Release `.dmg` / `.zip` builds are **ad-hoc signed inside-out** (verified with `codesign --verify --deep --strict`) so Apple Silicon accepts the bundle signature. Because open-source CI releases are not Apple-notarized, macOS Gatekeeper may still show an "unverified developer" prompt on first launch — approve it via **System Settings → Privacy & Security → Open Anyway**, or clear the browser quarantine attribute:

```bash
xattr -cr /Applications/PgDeck.app
```

> Adding Apple Developer secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) in GitHub Actions automatically enables full Developer ID signing and notarization with no code changes.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + Enter` | Execute SQL query or selection |
| `Ctrl + Space` | Trigger schema-aware autocomplete |
| `Ctrl + Shift + F` | Format PostgreSQL SQL |
| `Ctrl + Shift + E` | Run `EXPLAIN ANALYZE` + inline gutter heatmap |
| `Ctrl + S` | Save query to profile library |
| `Ctrl + K` | Open Command Palette |
| `F1` | Toggle Keyboard Shortcuts cheat sheet |

## Verification & Quality Gates

```bash
# Unit & live PostgreSQL 16 integration tests (Vitest)
npm test

# Full Playwright UI automation suite (all features)
npm run test:e2e

# Automated PSR (Performance, Scalability, Reliability) suite + report
npm run test:psr
```

See [psr/PSR_REQUIREMENTS.md](./psr/PSR_REQUIREMENTS.md) for SLO definitions and `psr/reports/latest-psr-report.md` for live benchmark results.

## Security Notes
- Connection passwords are encrypted at rest with **AES-256-GCM** using a random 32-byte key auto-generated into `.pgdeck.key` (`0600` permissions) or `PGDECK_SECRET`.
- Profile PINs are hashed with salted **scrypt** and verified via `crypto.timingSafeEqual`.
- All table grid queries, sorts, filters, and CRUD operations use strict **identifier quoting** and **parameterized placeholders (`$1`, `$2`, ...)**.
- Read-only connections enforce `SET default_transaction_read_only = on` and reject mutations at the API layer (`403`).
- Broadcast queries run strictly in read-only mode.

## License

Released under the [MIT License](./LICENSE).

