import { test, expect } from '@playwright/test';

test.describe('03 - Schema Explorer & DDL Structure Inspector', () => {
  test('browses schemas, tables, views, matviews, searches objects, pins favorites, and inspects DDL', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('schema-explorer')).toBeVisible();
    await expect(page.getByTestId('explorer-item-public.users')).toBeVisible();
    await expect(page.getByTestId('explorer-item-public.v_active_users')).toBeVisible();

    // Switch schema to analytics and check materialized view
    await page.getByTestId('schema-select').click();
    await page.getByTestId('schema-opt-analytics').click();
    await expect(page.getByTestId('explorer-item-analytics.mv_daily_revenue')).toBeVisible();

    // Switch back to public and filter
    await page.getByTestId('schema-select').click();
    await page.getByTestId('schema-opt-public').click();
    await page.getByTestId('explorer-search-input').locator('input').fill('prod');
    await expect(page.getByTestId('explorer-item-public.products')).toBeVisible();
    await expect(page.getByTestId('explorer-item-public.users')).toHaveCount(0);
    await page.getByTestId('explorer-search-input').locator('input').fill('');

    // Expand columns of public.users
    await page.getByRole('button', { name: 'Toggle columns for users' }).click();
    await expect(page.getByTestId('schema-explorer')).toContainText('email');

    // Pin public.users and verify in Pinned group
    await page.getByTestId('explorer-item-public.users').hover();
    await page.getByTestId('pin-btn-public.users').click();
    await expect(page.getByTestId('pinned-item-public.users')).toBeVisible();

    // Unpin to keep state tidy
    await page.getByTestId('pin-btn-public.users').click();

    // Open Structure & DDL Inspector
    await page.getByTestId('explorer-item-public.users').hover();
    await page.getByTestId('structure-btn-public.users').click();
    await expect(page.getByTestId('structure-view')).toBeVisible();
    await page.getByRole('tab', { name: 'DDL' }).click();
    await expect(page.getByTestId('ddl-code-block')).toContainText('CREATE TABLE "public"."users"');
  });
});
