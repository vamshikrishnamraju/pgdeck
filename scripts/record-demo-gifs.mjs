import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'http://127.0.0.1:3456';
const FRAME_ROOT = path.resolve(process.cwd(), 'test-results', 'gif-frames');

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

async function capture(page, dir, idxRef, holdMs = 900) {
  const filename = path.join(dir, `${String(idxRef.n++).padStart(3, '0')}.png`);
  await page.screenshot({ path: filename });
  const metaPath = path.join(dir, 'durations.json');
  const durations = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : [];
  durations.push(holdMs);
  fs.writeFileSync(metaPath, JSON.stringify(durations));
}

async function ensureExplorer(page) {
  if (!(await page.getByTestId('schema-explorer').isVisible())) {
    await page.getByTestId('rail-explorer').click();
    await page.getByTestId('schema-explorer').waitFor({ state: 'visible' });
  }
}

async function run() {
  resetDir(FRAME_ROOT);
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 760 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  // Helper to reset clean Slate Dark + Classic IDE layout before each reel
  async function resetView() {
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.getByTestId('workbench-root').waitFor({ state: 'visible' });
    const root = page.getByTestId('workbench-root');
    if ((await root.getAttribute('data-theme-id')) !== 'slate-dark') {
      await page.getByTestId('theme-menu-btn').click();
      await page.getByTestId('theme-option-slate-dark').click();
    }
    if ((await root.getAttribute('data-explorer-position')) !== 'left') {
      await page.getByTestId('layout-menu-btn').click();
      await page.getByTestId('layout-reset').click();
    }
    await ensureExplorer(page);
    await page.waitForTimeout(250);
  }

  // ── GIF 1: Interactive ER Diagram → Double-Click Table → FK Inline Peek ──
  console.log('Recording 01-er-diagram-and-fk-peek...');
  const d1 = path.join(FRAME_ROOT, '01-er-diagram-and-fk-peek');
  fs.mkdirSync(d1, { recursive: true });
  const i1 = { n: 0 };
  await resetView();
  await capture(page, d1, i1, 700);

  await page.getByTestId('rail-er').click();
  await page.getByTestId('er-table-orders').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await capture(page, d1, i1, 1300);

  // Highlight "orders" in search & select card to illuminate FK edges
  const erSearch = page.getByPlaceholder('Highlight table...');
  await erSearch.fill('ord');
  await page.waitForTimeout(250);
  await capture(page, d1, i1, 1100);
  await erSearch.fill('');

  // Click orders card to illuminate bezier relationships
  const ordersBox = await page.getByTestId('er-table-orders').boundingBox();
  if (ordersBox) {
    await page.mouse.move(ordersBox.x + 80, ordersBox.y + 18);
    await page.mouse.down();
    await page.mouse.move(ordersBox.x + 115, ordersBox.y + 42, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    await capture(page, d1, i1, 1200);
  }

  // Double-click orders -> jumps directly into editable MRT v3 grid
  await page.getByTestId('er-table-orders').dblclick();
  await page.getByTestId('mrt-data-grid').waitFor({ state: 'visible' });
  await page.waitForTimeout(450);
  await capture(page, d1, i1, 1200);

  // Click FK value on row 0 org_id -> FK Inline Peek popover!
  await page.getByTestId('fk-peek-0-org_id').click();
  await page.getByTestId('fk-peek-popover').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
  await capture(page, d1, i1, 1800);
  await page.keyboard.press('Escape');

  // ── GIF 2: Zero-Query Column Stats + Inline Edit + Snapshot Diff A↔B ─────
  console.log('Recording 02-column-stats-and-diff...');
  const d2 = path.join(FRAME_ROOT, '02-column-stats-and-diff');
  fs.mkdirSync(d2, { recursive: true });
  const i2 = { n: 0 };
  await resetView();
  await page.getByTestId('explorer-item-public.orders').click();
  await page.getByTestId('mrt-data-grid').waitFor({ state: 'visible' });
  await page.getByTestId('col-stats-btn-total_amount').waitFor({ state: 'visible' });
  await page.waitForTimeout(350);
  await capture(page, d2, i2, 900);

  // Open Column Stats Histogram for numeric column
  await page.getByTestId('col-stats-btn-total_amount').click();
  await page.getByTestId('column-stats-drawer').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await capture(page, d2, i2, 1600);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Open Column Stats for categorical column `status`
  await page.getByTestId('col-stats-btn-status').click();
  await page.getByTestId('column-stats-drawer').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await capture(page, d2, i2, 1400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // Pin Snapshot A, inline-edit a row value, compare A <-> B diff!
  await page.getByTestId('pin-snapshot-btn').click();
  await page.getByTestId('compare-snapshot-btn').waitFor({ state: 'visible' });
  await capture(page, d2, i2, 900);

  const origCurrency = (await page.getByTestId('cell-0-currency').textContent())?.trim() || 'USD';
  await page.getByTestId('cell-0-currency').dblclick();
  await page.getByTestId('inline-cell-input').locator('input').fill('EUR');
  await capture(page, d2, i2, 900);
  await page.getByTestId('inline-cell-input').locator('input').press('Enter');
  await page.waitForTimeout(450);
  await capture(page, d2, i2, 900);

  await page.getByTestId('compare-snapshot-btn').click();
  await page.getByTestId('snapshot-diff-dialog').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
  await capture(page, d2, i2, 1800);
  await page.getByRole('button', { name: 'Close' }).click();

  // Restore original currency cleanly
  await page.getByTestId('cell-0-currency').dblclick();
  await page.getByTestId('inline-cell-input').locator('input').fill(origCurrency);
  await page.getByTestId('inline-cell-input').locator('input').press('Enter');
  await page.waitForTimeout(300);

  // ── GIF 3: Full Column DDL Editor (ADD → ALTER w/ SQL Preview → DDL) ─────
  console.log('Recording 03-full-column-ddl-editor...');
  const d3 = path.join(FRAME_ROOT, '03-full-column-ddl-editor');
  fs.mkdirSync(d3, { recursive: true });
  const i3 = { n: 0 };
  await resetView();
  await page.getByTestId('explorer-item-public.support_tickets').hover();
  await page.getByTestId('structure-btn-public.support_tickets').click();
  await page.getByTestId('structure-view').waitFor({ state: 'visible' });
  await page.waitForTimeout(350);
  await capture(page, d3, i3, 1000);

  // Add Column modal w/ live SQL preview
  await page.getByTestId('add-column-btn').click();
  await page.getByTestId('add-column-dialog').waitFor({ state: 'visible' });
  await page.getByTestId('add-col-name-input').locator('input').fill('sla_hours');
  await page.getByTestId('add-col-type-input').locator('input').fill('integer');
  await page.keyboard.press('Escape');
  await page.getByTestId('add-col-nullable-switch').click();
  await page.getByTestId('add-col-default-input').locator('input').fill('24');
  await page.getByTestId('add-col-comment-input').locator('input').fill('SLA response window');
  await page.waitForTimeout(200);
  await capture(page, d3, i3, 1500);
  await page.getByTestId('add-col-submit').click();
  await page.getByTestId('struct-col-row-sla_hours').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
  await capture(page, d3, i3, 1000);

  // Alter Column modal w/ live multi-statement ALTER SQL preview
  await page.getByTestId('edit-col-btn-sla_hours').click();
  await page.getByTestId('edit-column-dialog').waitFor({ state: 'visible' });
  await page.getByTestId('edit-col-name-input').locator('input').fill('sla_target_hrs');
  await page.getByTestId('edit-col-type-input').locator('input').fill('bigint');
  await page.keyboard.press('Escape');
  await page.getByTestId('edit-col-default-input').locator('input').fill('12');
  await page.getByTestId('edit-col-comment-input').locator('input').fill('Updated SLA target');
  await page.waitForTimeout(200);
  await capture(page, d3, i3, 1700);
  await page.getByTestId('edit-col-submit').click();
  await page.getByTestId('struct-col-row-sla_target_hrs').waitFor({ state: 'visible' });
  await capture(page, d3, i3, 1000);

  // Inspect updated DDL tab
  await page.getByRole('tab', { name: 'DDL' }).click();
  await page.getByTestId('ddl-code-block').waitFor({ state: 'visible' });
  await page.waitForTimeout(200);
  await capture(page, d3, i3, 1400);

  // Clean up temporary column
  await page.getByRole('tab', { name: /Columns/ }).click();
  await page.getByTestId('drop-col-btn-sla_target_hrs').click();
  await page.getByTestId('drop-col-submit').click();
  await page.waitForTimeout(250);

  // ── GIF 4: MCP Server Hub, Broadcast Query, Ctrl+K & Material Themes ─────
  console.log('Recording 04-mcp-hub-and-themes...');
  const d4 = path.join(FRAME_ROOT, '04-mcp-hub-and-themes');
  fs.mkdirSync(d4, { recursive: true });
  const i4 = { n: 0 };
  await resetView();

  // Open MCP Hub & invoke live JSON-RPC 2.0 tool
  await page.getByTestId('rail-mcp').click();
  await page.getByTestId('mcp-hub-view').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await capture(page, d4, i4, 900);
  await page.getByTestId('mcp-call-btn').click();
  await page.getByTestId('mcp-rpc-output').waitFor({ state: 'visible' });
  await page.waitForTimeout(450);
  await capture(page, d4, i4, 1500);

  // Client Config tab (HTTP & stdio)
  await page.getByRole('tab', { name: /Client Config/ }).click();
  await page.waitForTimeout(250);
  await capture(page, d4, i4, 1300);

  // Broadcast Query view w/ No Drift badge
  await page.getByTestId('rail-broadcast').click();
  await page.getByTestId('broadcast-query-view').waitFor({ state: 'visible' });
  await page.getByTestId('broadcast-run-btn').click();
  await page.getByTestId('broadcast-drift-badge').waitFor({ state: 'visible' });
  await page.waitForTimeout(300);
  await capture(page, d4, i4, 1500);

  // Cycle curated Material Themes (Midnight Teal -> Obsidian Amber -> Crisp Light -> Slate Dark)
  for (const themeId of ['midnight-teal', 'obsidian-amber', 'crisp-light', 'slate-dark']) {
    await page.getByTestId('theme-menu-btn').click();
    await page.getByTestId(`theme-option-${themeId}`).click();
    await page.waitForTimeout(300);
    await capture(page, d4, i4, 900);
  }

  // Ctrl+K Command Palette finale
  await page.keyboard.press('Control+k');
  await page.getByTestId('command-palette').waitFor({ state: 'visible' });
  await page.getByTestId('command-palette-input').locator('input').fill('orders');
  await page.waitForTimeout(200);
  await capture(page, d4, i4, 1200);
  await page.keyboard.press('Escape');

  await browser.close();
  console.log('All demo frames captured cleanly.');
}

run().catch((err) => {
  console.error('GIF recording failed:', err);
  process.exit(1);
});
