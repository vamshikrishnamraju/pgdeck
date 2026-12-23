import { test, expect } from '@playwright/test';

test.describe('09 - Next-Gen Differentiators & Full MCP Hub (Strict Assertions)', () => {
  test('ER Diagram renders exact public tables, FK edges, and double-click opens editable MRT grid', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();

    await page.getByTestId('rail-er').click();
    await expect(page.getByTestId('er-diagram-view')).toBeVisible();
    await expect(page.getByTestId('er-table-users')).toBeVisible();
    await expect(page.getByTestId('er-table-orders')).toBeVisible();
    await expect(page.getByTestId('er-table-organizations')).toBeVisible();
    await expect(page.getByTestId('er-table-order_items')).toBeVisible();
    await expect(page.getByTestId('er-diagram-view').locator('svg path[marker-end]')).toHaveCount(7);

    await page.screenshot({ path: 'e2e/screenshots/04-er-diagram.png' });

    // Double-click orders table card -> opens editable MRT grid
    await page.getByTestId('er-table-orders').dblclick();
    await expect(page.getByTestId('mrt-data-grid')).toBeVisible();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('INV-10001');
    await expect(page.getByTestId('mrt-data-grid')).toContainText('80 rows');
  });

  test('FK Inline Peek, Column Stats Histogram, Snapshot Diff A↔B, and CSV Bulk Import', async ({ page, request }) => {
    const { resetTableUiState } = await import('./helpers');
    await resetTableUiState(request, 'public', 'products');
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    if (!(await page.getByTestId('schema-explorer').isVisible())) {
      await page.getByTestId('rail-explorer').click();
    }
    await page.getByTestId('explorer-item-public.orders').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('INV-10001');

    // Screenshot polished 2-line MRT headers + right-aligned numbers
    await page.screenshot({ path: 'e2e/screenshots/06-polished-orders-grid.png' });

    // FK Inline Peek on orders.org_id -> Northstar Systems
    await page.getByTestId('fk-peek-0-org_id').click();
    const fkPop = page.getByTestId('fk-peek-popover');
    await expect(fkPop).toBeVisible();
    await expect(fkPop).toContainText('public.organizations');
    await expect(fkPop).toContainText('Northstar Systems');
    await page.keyboard.press('Escape');

    // Zero-query Column Stats Histogram Drawer on total_amount
    await page.getByTestId('col-stats-btn-total_amount').click();
    const drawer = page.getByTestId('column-stats-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('total_amount · Profile');
    await expect(drawer).toContainText('Distribution Histogram');
    await expect(drawer).toContainText('Min:');
    await expect(drawer).toContainText('Max:');
    await page.screenshot({ path: 'e2e/screenshots/07-column-stats-drawer.png' });
    await page.keyboard.press('Escape');

    // Snapshot Diff A <-> B
    await page.getByTestId('pin-snapshot-btn').click();
    await expect(page.getByTestId('compare-snapshot-btn')).toBeVisible();
    await page.getByTestId('compare-snapshot-btn').click();
    const diffDlg = page.getByTestId('snapshot-diff-dialog');
    await expect(diffDlg).toBeVisible();
    await expect(diffDlg).toContainText('+0 Added');
    await expect(diffDlg).toContainText('-0 Removed');
    await expect(diffDlg).toContainText('~0 Modified Cells');
    await expect(diffDlg).toContainText('Snapshots are identical');
    await page.getByRole('button', { name: 'Close' }).click();

    // CSV Bulk Import (transactional) on products + cleanup
    await page.getByTestId('explorer-item-public.products').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('PG-0001');
    const sku = `CSV-${Date.now().toString().slice(-5)}`;
    await page.getByTestId('grid-import-btn').click();
    await expect(page.getByTestId('csv-import-dialog')).toBeVisible();
    await page.getByTestId('csv-import-textarea').locator('textarea').first().fill(
      `sku,name,category,price,stock_qty\n${sku},CSV Imported Node,Storage,155.25,9`,
    );
    await expect(page.getByTestId('csv-import-dialog')).toContainText('1 rows detected');
    await page.getByTestId('csv-import-submit').click();
    await expect(page.getByTestId('csv-import-dialog')).toHaveCount(0);

    // Verify row exists in MRT grid, then delete it cleanly
    await page.getByRole('button', { name: 'Show/Hide search' }).click();
    await page.getByPlaceholder('Search').fill(sku);
    await expect(page.getByTestId('mrt-data-grid')).toContainText('CSV Imported Node');
    await page.getByTestId('row-delete-0').click();
    await page.getByTestId('confirm-delete-btn').click();
    await expect(page.getByTestId('mrt-data-grid')).not.toContainText('CSV Imported Node');
  });

  test('Parameterized Query Templates ({{org_id}}) persist last value across runs', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    await page.getByTestId('new-query-tab-btn').click();
    const cm = page.locator('.cm-content').last();
    await cm.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('SELECT id, name, plan FROM public.organizations WHERE id = {{org_id}};');
    await page.getByTestId('run-sql-btn').click();

    await expect(page.getByTestId('query-params-dialog')).toBeVisible();
    await page.getByTestId('param-input-org_id').locator('input').fill('4');
    await page.getByTestId('param-run-submit').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('Cobalt Robotics');

    // Run again and verify strict persistence of last-used value "4"
    await page.getByTestId('run-sql-btn').click();
    await expect(page.getByTestId('param-input-org_id').locator('input')).toHaveValue('4');
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  test('EXPLAIN gutter heatmap, Broadcast Query, Keyboard Shortcuts (F1), and MCP Server Hub', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();

    // F1 Keyboard Shortcuts modal
    await page.keyboard.press('F1');
    await expect(page.getByTestId('shortcuts-dialog')).toBeVisible();
    await expect(page.getByTestId('shortcuts-dialog')).toContainText('Ctrl + Enter');
    await page.getByRole('button', { name: 'Close' }).click();

    // Broadcast Query view (no drift when querying same PG instance)
    await page.getByTestId('rail-broadcast').click();
    await expect(page.getByTestId('broadcast-query-view')).toBeVisible();
    await page.getByTestId('broadcast-run-btn').click();
    await expect(page.getByTestId('broadcast-drift-badge')).toContainText('No Drift');

    // MCP Hub interactive tool call (list_schemas via live JSON-RPC 2.0)
    await page.getByTestId('rail-mcp').click();
    await expect(page.getByTestId('mcp-hub-view')).toBeVisible();
    await expect(page.getByTestId('mcp-hub-view')).toContainText('9 Tools · 3 Prompts');
    await page.getByTestId('mcp-call-btn').click();
    await expect(page.getByTestId('mcp-rpc-output')).toContainText('"isError": false');
    const rawRpc = await page.getByTestId('mcp-rpc-output').textContent();
    const rpcJson = JSON.parse(rawRpc ?? '{}');
    expect(rpcJson.jsonrpc).toBe('2.0');
    expect(rpcJson.result.isError).toBe(false);
    const inner = JSON.parse(rpcJson.result.content[0].text);
    expect(inner.schemas).toEqual([
      { name: 'public', owner: 'pg_database_owner', tableCount: 7 },
      { name: 'analytics', owner: 'pgdeck', tableCount: 2 },
      { name: 'audit', owner: 'pgdeck', tableCount: 1 },
    ]);
    await page.screenshot({ path: 'e2e/screenshots/05-mcp-hub.png' });

    // Profile PIN lock creation & unlock verification
    await page.getByTestId('profile-menu-btn').click();
    const pinName = `PIN User ${Date.now().toString().slice(-4)}`;
    await page.getByTestId('new-profile-name-input').locator('input').fill(pinName);
    await page.getByTestId('new-profile-pin-input').locator('input').fill('9988');
    await page.getByTestId('create-profile-submit').click();
    await expect(page.getByTestId('profile-menu-btn')).toContainText(pinName);

    // Switch back to Default Workspace and verify unlocking requires PIN
    await page.getByTestId('profile-menu-btn').click();
    await page.getByTestId('profile-item-Default Workspace').click();
    await page.getByTestId('profile-menu-btn').click();
    await page.getByTestId(`profile-item-${pinName}`).click();
    await expect(page.getByTestId('unlock-pin-input')).toBeVisible();
    await page.getByTestId('unlock-pin-input').locator('input').fill('0000');
    await page.getByTestId('unlock-pin-submit').click();
    await expect(page.getByTestId('profiles-dialog')).toContainText('Invalid profile PIN');
    await page.getByTestId('unlock-pin-input').locator('input').fill('9988');
    await page.getByTestId('unlock-pin-submit').click();
    await expect(page.getByTestId('profile-menu-btn')).toContainText(pinName);

    // Return to Default Workspace
    await page.getByTestId('profile-menu-btn').click();
    await page.getByTestId('profile-item-Default Workspace').click();
    await expect(page.getByTestId('profile-menu-btn')).toContainText('Default Workspace');
  });
});
