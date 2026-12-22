import { test, expect } from '@playwright/test';

test.describe('02 - Connections Management', () => {
  test('tests valid/invalid connections, creates, verifies read-only tag, and deletes', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('open-connections-btn').click();
    await expect(page.getByTestId('connections-dialog')).toBeVisible();

    // Test invalid connection
    const connName = `E2E Conn ${Date.now().toString().slice(-4)}`;
    await page.getByTestId('conn-name-input').locator('input').fill(connName);
    await page.getByTestId('conn-port-input').locator('input').fill('1');
    await page.getByTestId('conn-test-btn').click();
    await expect(page.getByTestId('conn-test-result')).toBeVisible();
    await expect(page.getByTestId('conn-test-result')).toContainText(/connect|refused|fail|error/i);

    // Fix port & credentials -> test succeeds
    await page.getByTestId('conn-port-input').locator('input').fill('5432');
    await page.getByTestId('conn-password-input').locator('input').fill('pgdeck_dev_password');
    await page.getByTestId('conn-readonly-switch').click();
    await page.getByTestId('conn-test-btn').click();
    await expect(page.getByTestId('conn-test-result')).toContainText(/Connected in .* ms/);

    // Save connection
    await page.getByTestId('conn-save-btn').click();
    await expect(page.getByTestId(`conn-list-item-${connName}`)).toBeVisible();

    // Close dialog & verify READ-ONLY badge shows in status bar
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('status-bar')).toContainText('READ-ONLY');

    // Re-open & delete the temporary connection
    await page.getByTestId('open-connections-btn').click();
    await page.getByTestId(`conn-delete-${connName}`).click();
    await expect(page.getByTestId(`conn-list-item-${connName}`)).toHaveCount(0);
    await page.getByRole('button', { name: 'Close' }).click();
  });
});
