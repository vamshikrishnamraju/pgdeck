import { test, expect } from '@playwright/test';

test.describe('01 - User Profiles & Persistent State', () => {
  test('creates a new profile, isolates preferences/theme, and persists across reload', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('workbench-root')).toBeVisible();

    const uniqueName = `E2E Profile ${Date.now().toString().slice(-4)}`;
    await page.getByTestId('profile-menu-btn').click();
    await expect(page.getByTestId('profiles-dialog')).toBeVisible();

    await page.getByTestId('new-profile-name-input').locator('input').fill(uniqueName);
    await page.getByTestId('new-profile-email-input').locator('input').fill('e2e@pgdeck.dev');
    await page.getByTestId('create-profile-submit').click();

    await expect(page.getByTestId('profile-menu-btn')).toContainText(uniqueName);

    // Switch theme to Crisp Light for this profile
    await page.getByTestId('theme-menu-btn').click();
    await page.getByTestId('theme-option-crisp-light').click();
    await expect(page.getByTestId('workbench-root')).toHaveAttribute('data-theme-id', 'crisp-light');

    // Reload and verify SQLite persistence restored both active profile and theme
    await page.reload();
    await expect(page.getByTestId('workbench-root')).toHaveAttribute('data-theme-id', 'crisp-light');
    await expect(page.getByTestId('profile-menu-btn')).toContainText(uniqueName);

    // Switch back to Default Workspace and confirm its theme remained slate-dark
    await page.getByTestId('profile-menu-btn').click();
    await page.getByTestId('profile-item-Default Workspace').click();
    await expect(page.getByTestId('workbench-root')).toHaveAttribute('data-theme-id', 'slate-dark');
    await expect(page.getByTestId('profile-menu-btn')).toContainText('Default Workspace');
  });
});
