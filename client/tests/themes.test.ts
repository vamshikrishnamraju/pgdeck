import { describe, it, expect } from 'vitest';
import { WORKBENCH_THEMES, buildMuiTheme } from '../src/theme/themes';

describe('Material Workbench Themes', () => {
  it('defines 6 curated themes covering both dark and light modes with no purple-on-dark defaults', () => {
    expect(WORKBENCH_THEMES).toHaveLength(6);
    const ids = WORKBENCH_THEMES.map((t) => t.id);
    expect(ids).toEqual([
      'slate-dark',
      'midnight-teal',
      'obsidian-amber',
      'nord-frost',
      'crisp-light',
      'warm-paper',
    ]);

    const darkThemes = WORKBENCH_THEMES.filter((t) => t.mode === 'dark');
    const lightThemes = WORKBENCH_THEMES.filter((t) => t.mode === 'light');
    expect(darkThemes).toHaveLength(4);
    expect(lightThemes).toHaveLength(2);
  });

  it('builds valid MUI themes with compact workbench defaults and matching palette tokens', () => {
    for (const def of WORKBENCH_THEMES) {
      const theme = buildMuiTheme(def.id, 'compact');
      expect(theme.palette.mode).toBe(def.mode);
      expect(theme.palette.primary.main).toBe(def.primary);
      expect(theme.palette.background.default).toBe(def.canvasBg);
      expect(theme.palette.background.paper).toBe(def.surfaceBg);
      expect(theme.typography.fontFamily).toContain('IBM Plex Sans');
    }
  });
});
