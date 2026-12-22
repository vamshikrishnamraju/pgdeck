import { test, expect } from '@playwright/test';

test.describe('08 - Command Palette, Server Monitor, Real Estate & Visual Capture', () => {
  test('opens Ctrl+K command palette, jumps to table, opens server monitor, checks real estate ratio, and captures screenshots', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();

    // Check real-estate efficiency: header + footer combined must be <= 72px out of 900px (>= 92% height usable!)
    const headerBox = await page.locator('header').boundingBox();
    const footerBox = await page.locator('footer').boundingBox();
    expect((headerBox?.height ?? 0) + (footerBox?.height ?? 0)).toBeLessThanOrEqual(72);

    // Run organizations aggregation query & capture dark theme screenshot
    await page.getByTestId('new-query-tab-btn').click();
    const cm = page.locator('.cm-content').last();
    await cm.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(
      'SELECT o.name AS organization, o.plan, COUNT(u.id) AS users, o.mrr_cents/100.0 AS mrr_usd FROM public.organizations o LEFT JOIN public.users u ON u.org_id = o.id GROUP BY o.id, o.name, o.plan, o.mrr_cents ORDER BY mrr_usd DESC;'
    );
    await page.getByTestId('format-sql-btn').click();
    await page.getByTestId('run-sql-btn').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('Northstar Systems');
    await page.screenshot({ path: 'e2e/screenshots/01-workbench-slate-dark.png' });

    // Open Command Palette with Ctrl+K and jump to public.orders
    await page.keyboard.press('Control+k');
    await expect(page.getByTestId('command-palette')).toBeVisible();
    await page.getByTestId('command-palette-input').locator('input').fill('public.orders');
    await page.getByTestId('cmd-item-rel-public.orders').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('INV-');

    // Switch to Crisp Light theme for screenshot comparison
    await page.getByTestId('theme-menu-btn').click();
    await page.getByTestId('theme-option-crisp-light').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: 'e2e/screenshots/02-mrt-grid-crisp-light.png' });

    // Restore Slate Dark
    await page.getByTestId('theme-menu-btn').click();
    await page.getByTestId('theme-option-slate-dark').click();

    // Open Server Activity Monitor
    await page.getByTestId('rail-monitor').click();
    await expect(page.getByTestId('server-monitor')).toBeVisible();
    await expect(page.getByTestId('server-monitor')).toContainText('Cache Hit Ratio');
    await page.screenshot({ path: 'e2e/screenshots/03-server-monitor.png' });
  });
});
