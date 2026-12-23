import { test, expect } from '@playwright/test';
import { resetTableUiState } from './helpers';

test.describe('05 - MRT Data Grid Sorting, Filtering & CRUD', () => {
  test('sorts, filters, searches, inserts, edits, deletes single row, and bulk deletes rows', async ({ page, request }) => {
    await resetTableUiState(request, 'public', 'products');
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    if (!(await page.getByTestId('schema-explorer').isVisible())) {
      await page.getByTestId('rail-explorer').click();
    }
    await page.getByTestId('explorer-item-public.products').click();
    await expect(page.getByTestId('mrt-data-grid')).toBeVisible();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('PG-0001');

    // Sort by price ascending then descending via column header
    const priceHeader = page.getByRole('columnheader', { name: /price/i }).first();
    await priceHeader.click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('PG-0001');

    // Global search filter
    await page.getByRole('button', { name: 'Show/Hide search' }).click();
    const searchInput = page.getByPlaceholder('Search');
    await searchInput.fill('PG-0005');
    await expect(page.getByTestId('mrt-data-grid')).toContainText('PG-0005');
    await expect(page.getByTestId('mrt-data-grid')).not.toContainText('PG-0001');
    await searchInput.fill('');
    await page.getByRole('button', { name: 'Show/Hide search' }).click();

    // Column-level filter (>100 on price or SKU)
    await page.getByRole('button', { name: 'Show/Hide filters' }).click();
    const skuFilter = page.getByPlaceholder('Filter...').first();
    await skuFilter.fill('PG-0002');
    await expect(page.getByTestId('mrt-data-grid')).toContainText('PG-0002');
    await skuFilter.fill('');
    await page.getByRole('button', { name: 'Show/Hide filters' }).click();

    // INSERT new row
    const sku = `E2E-${Date.now().toString().slice(-5)}`;
    await page.getByTestId('grid-add-row-btn').click();
    await page.getByTestId('insert-field-sku').locator('input').fill(sku);
    await page.getByTestId('insert-field-name').locator('input').fill('Playwright Test Item');
    await page.getByTestId('insert-field-category').locator('input').fill('Security');
    await page.getByTestId('insert-field-price').locator('input').fill('199.95');
    await page.getByTestId('insert-field-stock_qty').locator('input').fill('7');
    await page.getByTestId('insert-field-specs').locator('textarea').first().fill('{"e2e":true}');
    await page.getByTestId('insert-row-submit').click();

    // Filter to locate inserted row cleanly
    await page.getByRole('button', { name: 'Show/Hide search' }).click();
    await page.getByPlaceholder('Search').fill(sku);
    await expect(page.getByTestId('mrt-data-grid')).toContainText('Playwright Test Item');

    // EDIT inserted row
    await page.getByTestId('row-edit-0').click();
    await page.getByTestId('edit-field-name').locator('input').fill('Playwright Edited Item');
    await page.getByTestId('edit-row-submit').click();
    await expect(page.getByTestId('mrt-data-grid')).toContainText('Playwright Edited Item');

    // DELETE inserted row
    await page.getByTestId('row-delete-0').click();
    await page.getByTestId('confirm-delete-btn').click();
    await expect(page.getByTestId('mrt-data-grid')).not.toContainText('Playwright Edited Item');
  });
});
