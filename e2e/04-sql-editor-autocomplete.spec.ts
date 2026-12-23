import { test, expect } from '@playwright/test';

test.describe('04 - SQL Editor, Autocomplete, Save, History & Explain', () => {
  test('executes query, triggers schema-aware autocomplete, formats SQL, explains plan, saves query & logs history', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    if (!(await page.getByTestId('sql-editor').isVisible().catch(() => false))) {
      await page.getByTestId('new-query-tab-btn').click();
    }
    await expect(page.getByTestId('sql-editor')).toBeVisible();

    // Run deterministic SQL query
    const starterEditor = page.locator('.cm-content').last();
    await starterEditor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('SELECT id, name FROM public.organizations ORDER BY id;');
    await page.getByTestId('run-sql-btn').click();
    await expect(page.getByTestId('mrt-data-grid')).toBeVisible();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('Northstar Systems');

    // Open EXPLAIN ANALYZE plan tab
    await page.getByTestId('explain-sql-btn').click();
    await expect(page.getByTestId('explain-view')).toBeVisible();
    await expect(page.getByTestId('explain-view')).toContainText('EXPLAIN ANALYZE');

    // Open new SQL tab to test autocomplete + formatting + save
    await page.getByTestId('new-query-tab-btn').click();
    const cmContent = page.locator('.cm-content').last();
    await cmContent.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('SELECT users.');

    // Trigger autocomplete explicitly (also activates on typing)
    await page.keyboard.press('Control+Space');
    const acTooltip = page.locator('.cm-tooltip-autocomplete');
    await expect(acTooltip).toBeVisible();
    await expect(acTooltip).toContainText('email');
    await page.keyboard.press('Escape');

    // Replace with unformatted SQL -> Format -> Run
    await cmContent.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('select id,email from public.users order by id asc limit 5;');
    await page.getByTestId('format-sql-btn').click();
    await expect(cmContent).toContainText('SELECT');

    await page.getByTestId('run-sql-btn').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('user1@');

    // Save Query to library
    const savedName = `E2E Saved ${Date.now().toString().slice(-4)}`;
    await page.getByTestId('save-sql-btn').click();
    await page.getByTestId('save-query-name-input').locator('input').fill(savedName);
    await page.getByTestId('save-query-submit').click();

    await page.getByTestId('rail-queries').click();
    await expect(page.getByTestId(`saved-query-${savedName}`)).toBeVisible();

    // Check History panel recorded the query
    await page.getByTestId('rail-history').click();
    await expect(page.getByTestId('history-panel')).toContainText('public.users');
  });

  test('guards destructive SQL with confirmation modal', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('new-query-tab-btn').click();
    const cmContent = page.locator('.cm-content').last();
    await cmContent.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('DELETE FROM public.support_tickets;');
    await page.getByTestId('run-sql-btn').click();
    await expect(page.getByTestId('confirm-destructive-sql-btn')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
  });
});
