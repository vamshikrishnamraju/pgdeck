import { test, expect } from '@playwright/test';

test.describe('06 - Auto-Refresh (5, 10, 20, 25 seconds)', () => {
  test('offers exact 5s/10s/20s/25s options, shows countdown, pauses on edit, and persists', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    if (!(await page.getByTestId('schema-explorer').isVisible())) {
      await page.getByTestId('rail-explorer').click();
    }
    await page.getByTestId('explorer-item-public.organizations').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('Northstar Systems');

    // Open auto-refresh dropdown and assert all 4 required intervals exist
    await page.getByTestId('grid-auto-refresh-select').click();
    await expect(page.getByTestId('refresh-opt-0')).toBeVisible();
    await expect(page.getByTestId('refresh-opt-5')).toBeVisible();
    await expect(page.getByTestId('refresh-opt-10')).toBeVisible();
    await expect(page.getByTestId('refresh-opt-20')).toBeVisible();
    await expect(page.getByTestId('refresh-opt-25')).toBeVisible();

    // Pick 5s and confirm live countdown chip appears
    await page.getByTestId('refresh-opt-5').click();
    await expect(page.getByTestId('auto-refresh-indicator')).toContainText(/^[1-5]s$/);

    // Pause while editing a row!
    await page.getByTestId('row-edit-0').click();
    await expect(page.getByTestId('auto-refresh-indicator')).toContainText('Paused');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('auto-refresh-indicator')).toContainText(/^[1-5]s$/);

    // Reload and confirm 5s auto-refresh persisted in SQLite
    await page.reload();
    await expect(page.getByTestId('auto-refresh-indicator')).toBeVisible();

    // Switch back to Off for clean subsequent tests
    await page.getByTestId('grid-auto-refresh-select').click();
    await page.getByTestId('refresh-opt-0').click();
    await expect(page.getByTestId('auto-refresh-indicator')).toHaveCount(0);
  });
});
