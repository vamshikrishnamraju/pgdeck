import { test, expect } from '@playwright/test';

test.describe('07 - Draggable Panels, Layout Presets & Material Themes', () => {
  test('swaps sidebar left/right, toggles split direction, reorders tabs via drag, switches themes, and persists', async ({ page }) => {
    await page.goto('/');
    const root = page.getByTestId('workbench-root');
    await expect(root).toBeVisible();
    if (!(await page.getByTestId('sidebar-panel').isVisible())) {
      await page.getByTestId('rail-explorer').click();
    }
    await expect(root).toHaveAttribute('data-explorer-position', 'left');
    await expect(root).toHaveAttribute('data-split-direction', 'vertical');

    // Drag sidebar handle onto Right dock drop zone (or use swap button for reliability)
    await page.getByTestId('swap-sidebar-btn').click();
    await expect(root).toHaveAttribute('data-explorer-position', 'right');

    // Toggle split direction to horizontal via Layout menu
    await page.getByTestId('layout-menu-btn').click();
    await page.getByTestId('layout-toggle-split').click();
    await expect(root).toHaveAttribute('data-split-direction', 'horizontal');

    // Open a second tab and drag to reorder tabs
    await page.getByTestId('new-query-tab-btn').click();
    const firstBefore = await page.getByTestId('workbench-tab-0').getAttribute('data-tab-title');
    const secondBefore = await page.getByTestId('workbench-tab-1').getAttribute('data-tab-title');
    await page.getByTestId('workbench-tab-1').dragTo(page.getByTestId('workbench-tab-0'));
    await expect(page.getByTestId('workbench-tab-0')).toHaveAttribute('data-tab-title', secondBefore!);
    await expect(page.getByTestId('workbench-tab-1')).toHaveAttribute('data-tab-title', firstBefore!);

    // Switch Material theme to Obsidian Amber
    await page.getByTestId('theme-menu-btn').click();
    await page.getByTestId('theme-option-obsidian-amber').click();
    await expect(root).toHaveAttribute('data-theme-id', 'obsidian-amber');

    // Reload and verify layout + theme persisted in SQLite!
    await page.reload();
    await expect(root).toHaveAttribute('data-explorer-position', 'right');
    await expect(root).toHaveAttribute('data-split-direction', 'horizontal');
    await expect(root).toHaveAttribute('data-theme-id', 'obsidian-amber');

    // Reset back to crisp defaults (slate-dark + classic left/vertical)
    await page.getByTestId('layout-menu-btn').click();
    await page.getByTestId('layout-reset').click();
    await page.getByTestId('theme-menu-btn').click();
    await page.getByTestId('theme-option-slate-dark').click();
    await expect(root).toHaveAttribute('data-explorer-position', 'left');
    await expect(root).toHaveAttribute('data-split-direction', 'vertical');
    await expect(root).toHaveAttribute('data-theme-id', 'slate-dark');
  });
});
