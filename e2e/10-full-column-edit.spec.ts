import { test, expect } from '@playwright/test';

test.describe('10 - Full Column Edit (DDL ALTER TABLE, Inline Cell Edit & Bulk Column Update)', () => {
  test('adds, alters (rename/type/default/comment), inspects DDL, screenshots, and drops a column', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    if (!(await page.getByTestId('schema-explorer').isVisible())) {
      await page.getByTestId('rail-explorer').click();
    }

    // Open Structure Inspector for public.support_tickets
    await page.getByTestId('explorer-item-public.support_tickets').hover();
    await page.getByTestId('structure-btn-public.support_tickets').click();
    await expect(page.getByTestId('structure-view')).toBeVisible();

    // 1. Add Column
    await page.getByTestId('add-column-btn').click();
    await expect(page.getByTestId('add-column-dialog')).toBeVisible();
    await page.getByTestId('add-col-name-input').locator('input').fill('e2e_score');
    await page.getByTestId('add-col-type-input').locator('input').fill('integer');
    await page.keyboard.press('Escape');
    await page.getByTestId('add-col-nullable-switch').click(); // NOT NULL
    await page.getByTestId('add-col-default-input').locator('input').fill('7');
    await page.getByTestId('add-col-comment-input').locator('input').fill('e2e initial');
    await expect(page.getByTestId('add-col-sql-preview')).toContainText(
      'ALTER TABLE "public"."support_tickets" ADD COLUMN "e2e_score" integer NOT NULL DEFAULT 7;',
    );
    await page.getByTestId('add-col-submit').click();
    await expect(page.getByTestId('add-column-dialog')).toHaveCount(0);
    await expect(page.getByTestId('struct-col-row-e2e_score')).toContainText('integer');
    await expect(page.getByTestId('struct-col-row-e2e_score')).toContainText('e2e initial');

    // 2. Alter Column (rename + type + nullable + default + comment)
    await page.getByTestId('edit-col-btn-e2e_score').click();
    await expect(page.getByTestId('edit-column-dialog')).toBeVisible();
    await page.getByTestId('edit-col-name-input').locator('input').fill('e2e_priority');
    await page.getByTestId('edit-col-type-input').locator('input').fill('bigint');
    await page.keyboard.press('Escape');
    await page.getByTestId('edit-col-default-input').locator('input').fill('19');
    await page.getByTestId('edit-col-comment-input').locator('input').fill('e2e updated');
    await expect(page.getByTestId('edit-col-sql-preview')).toContainText(
      'RENAME COLUMN "e2e_score" TO "e2e_priority"',
    );
    await expect(page.getByTestId('edit-col-sql-preview')).toContainText('TYPE bigint');
    await page.screenshot({ path: 'docs/screenshots/08-column-editor.png' });
    await page.getByTestId('edit-col-submit').click();
    await expect(page.getByTestId('edit-column-dialog')).toHaveCount(0);

    await expect(page.getByTestId('struct-col-row-e2e_priority')).toContainText('bigint');
    await expect(page.getByTestId('struct-col-row-e2e_priority')).toContainText('19');
    await expect(page.getByTestId('struct-col-row-e2e_priority')).toContainText('e2e updated');

    // Verify DDL tab updated
    await page.getByRole('tab', { name: 'DDL' }).click();
    await expect(page.getByTestId('ddl-code-block')).toContainText('"e2e_priority" bigint NOT NULL DEFAULT 19');
    await page.getByRole('tab', { name: /Columns/ }).click();

    // 3. Drop Column cleanly
    await page.getByTestId('drop-col-btn-e2e_priority').click();
    await expect(page.getByTestId('drop-column-dialog')).toBeVisible();
    await page.getByTestId('drop-col-submit').click();
    await expect(page.getByTestId('drop-column-dialog')).toHaveCount(0);
    await expect(page.getByTestId('struct-col-row-e2e_priority')).toHaveCount(0);
  });

  test('edits a cell inline on double-click and bulk-updates a column across selected rows', async ({ page, request }) => {
    const { resetTableUiState } = await import('./helpers');
    await resetTableUiState(request, 'public', 'products');
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    if (!(await page.getByTestId('schema-explorer').isVisible())) {
      await page.getByTestId('rail-explorer').click();
    }
    await page.getByTestId('explorer-item-public.products').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('PG-0001');

    // Capture original row 0 name
    const origName = (await page.getByTestId('cell-0-name').textContent())?.trim() ?? '';
    expect(origName.length).toBeGreaterThan(0);

    // Inline double-click edit on row 0 name
    await page.getByTestId('cell-0-name').dblclick();
    const input = page.getByTestId('inline-cell-input').locator('input');
    await expect(input).toBeVisible();
    await input.fill('Inline Edited Node');
    await input.press('Enter');
    await expect(page.getByTestId('cell-0-name')).toHaveText('Inline Edited Node');

    // Restore original name inline
    await page.getByTestId('cell-0-name').dblclick();
    const restore = page.getByTestId('inline-cell-input').locator('input');
    await restore.fill(origName);
    await restore.press('Enter');
    await expect(page.getByTestId('cell-0-name')).toHaveText(origName);

    // Bulk Edit Column across 2 selected rows
    const origCat0 = (await page.getByTestId('cell-0-category').textContent())?.trim() ?? '';
    const origCat1 = (await page.getByTestId('cell-1-category').textContent())?.trim() ?? '';

    const checkboxes = page.getByRole('checkbox', { name: 'Toggle select row' });
    await checkboxes.nth(0).check();
    await checkboxes.nth(1).check();
    await expect(page.getByTestId('grid-bulk-edit-btn')).toHaveText('Bulk Edit (2)');
    await page.getByTestId('grid-bulk-edit-btn').click();
    await expect(page.getByTestId('bulk-edit-dialog')).toBeVisible();
    await page.getByTestId('bulk-edit-column-select').click();
    await page.getByRole('option', { name: /category/ }).click();
    await page.getByTestId('bulk-edit-value-input').locator('input').fill('CloudBulk');
    await page.getByTestId('bulk-edit-submit').click();

    await expect(page.getByTestId('cell-0-category')).toHaveText('CloudBulk');
    await expect(page.getByTestId('cell-1-category')).toHaveText('CloudBulk');

    // Restore original categories cleanly
    await page.getByTestId('cell-0-category').dblclick();
    await page.getByTestId('inline-cell-input').locator('input').fill(origCat0);
    await page.getByTestId('inline-cell-input').locator('input').press('Enter');
    await expect(page.getByTestId('cell-0-category')).toHaveText(origCat0);

    await page.getByTestId('cell-1-category').dblclick();
    await page.getByTestId('inline-cell-input').locator('input').fill(origCat1);
    await page.getByTestId('inline-cell-input').locator('input').press('Enter');
    await expect(page.getByTestId('cell-1-category')).toHaveText(origCat1);
  });
});
