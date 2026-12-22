import { createTheme, type Theme } from '@mui/material/styles';
import type { DensityMode, ThemeId } from '../types';

export interface WorkbenchThemeDef {
  id: ThemeId;
  label: string;
  mode: 'dark' | 'light';
  canvasBg: string;
  surfaceBg: string;
  elevatedBg: string;
  chromeBg: string;
  borderColor: string;
  primary: string;
  secondary: string;
  textPrimary: string;
  textSecondary: string;
  sqlKeyword: string;
  sqlString: string;
  sqlNumber: string;
  sqlComment: string;
  sqlType: string;
  swatch: string[];
}

export const WORKBENCH_THEMES: WorkbenchThemeDef[] = [
  {
    id: 'slate-dark',
    label: 'Slate Dark',
    mode: 'dark',
    canvasBg: '#0f141a',
    surfaceBg: '#161c24',
    elevatedBg: '#1c242e',
    chromeBg: '#0b0f14',
    borderColor: '#25303d',
    primary: '#38bdf8',
    secondary: '#2dd4bf',
    textPrimary: '#e6edf3',
    textSecondary: '#8b98a8',
    sqlKeyword: '#7cc4fa',
    sqlString: '#7ee787',
    sqlNumber: '#f5b971',
    sqlComment: '#64748b',
    sqlType: '#2dd4bf',
    swatch: ['#0f141a', '#161c24', '#38bdf8', '#2dd4bf'],
  },
  {
    id: 'midnight-teal',
    label: 'Midnight Teal',
    mode: 'dark',
    canvasBg: '#0b1215',
    surfaceBg: '#111c21',
    elevatedBg: '#18272d',
    chromeBg: '#080e11',
    borderColor: '#20333b',
    primary: '#14b8a6',
    secondary: '#38bdf8',
    textPrimary: '#e2f1f0',
    textSecondary: '#83a3a0',
    sqlKeyword: '#5eead4',
    sqlString: '#a7f3d0',
    sqlNumber: '#fbbf24',
    sqlComment: '#567375',
    sqlType: '#38bdf8',
    swatch: ['#0b1215', '#111c21', '#14b8a6', '#fbbf24'],
  },
  {
    id: 'obsidian-amber',
    label: 'Obsidian Amber',
    mode: 'dark',
    canvasBg: '#121212',
    surfaceBg: '#1a1a1c',
    elevatedBg: '#232326',
    chromeBg: '#0c0c0d',
    borderColor: '#2f2f34',
    primary: '#f59e0b',
    secondary: '#38bdf8',
    textPrimary: '#f2f1ed',
    textSecondary: '#9c9a92',
    sqlKeyword: '#fbbf24',
    sqlString: '#86efac',
    sqlNumber: '#fb923c',
    sqlComment: '#6e6c66',
    sqlType: '#67e8f9',
    swatch: ['#121212', '#1a1a1c', '#f59e0b', '#86efac'],
  },
  {
    id: 'nord-frost',
    label: 'Nord Frost',
    mode: 'dark',
    canvasBg: '#242933',
    surfaceBg: '#2e3440',
    elevatedBg: '#3b4252',
    chromeBg: '#1d2129',
    borderColor: '#434c5e',
    primary: '#88c0d0',
    secondary: '#a3be8c',
    textPrimary: '#eceff4',
    textSecondary: '#aeb7c6',
    sqlKeyword: '#81a1c1',
    sqlString: '#a3be8c',
    sqlNumber: '#ebcb8b',
    sqlComment: '#69748a',
    sqlType: '#88c0d0',
    swatch: ['#2e3440', '#3b4252', '#88c0d0', '#a3be8c'],
  },
  {
    id: 'crisp-light',
    label: 'Crisp Light',
    mode: 'light',
    canvasBg: '#f3f5f8',
    surfaceBg: '#ffffff',
    elevatedBg: '#f8fafc',
    chromeBg: '#e9eef4',
    borderColor: '#d5dde7',
    primary: '#0369a1',
    secondary: '#0f766e',
    textPrimary: '#0f172a',
    textSecondary: '#475569',
    sqlKeyword: '#0369a1',
    sqlString: '#15803d',
    sqlNumber: '#b45309',
    sqlComment: '#64748b',
    sqlType: '#0f766e',
    swatch: ['#f3f5f8', '#ffffff', '#0369a1', '#0f766e'],
  },
  {
    id: 'warm-paper',
    label: 'Warm Paper',
    mode: 'light',
    canvasBg: '#f6f3ed',
    surfaceBg: '#fffdf8',
    elevatedBg: '#f1ece2',
    chromeBg: '#eae4d8',
    borderColor: '#d8d0c1',
    primary: '#b45309',
    secondary: '#0f766e',
    textPrimary: '#1f1d1a',
    textSecondary: '#5d574f',
    sqlKeyword: '#9a3412',
    sqlString: '#166534',
    sqlNumber: '#0369a1',
    sqlComment: '#78716c',
    sqlType: '#0f766e',
    swatch: ['#f6f3ed', '#fffdf8', '#b45309', '#0f766e'],
  },
];

export function getThemeDef(themeId: ThemeId): WorkbenchThemeDef {
  return WORKBENCH_THEMES.find((t) => t.id === themeId) ?? WORKBENCH_THEMES[0];
}

export function buildMuiTheme(themeId: ThemeId, density: DensityMode = 'compact'): Theme {
  const def = getThemeDef(themeId);
  const dense = density === 'compact';

  return createTheme({
    palette: {
      mode: def.mode,
      primary: { main: def.primary },
      secondary: { main: def.secondary },
      background: {
        default: def.canvasBg,
        paper: def.surfaceBg,
      },
      divider: def.borderColor,
      text: {
        primary: def.textPrimary,
        secondary: def.textSecondary,
      },
      success: { main: def.mode === 'dark' ? '#34d399' : '#15803d' },
      warning: { main: def.mode === 'dark' ? '#fbbf24' : '#b45309' },
      error: { main: def.mode === 'dark' ? '#f87171' : '#dc2626' },
      info: { main: def.primary },
    },
    shape: {
      borderRadius: 6,
    },
    typography: {
      fontFamily: '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: dense ? 12.5 : 13.5,
      button: {
        textTransform: 'none',
        fontWeight: 600,
        letterSpacing: '0.01em',
      },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            backgroundColor: def.canvasBg,
            color: def.textPrimary,
            overflow: 'hidden',
            margin: 0,
            padding: 0,
          },
          '*::-webkit-scrollbar': {
            width: '7px',
            height: '7px',
          },
          '*::-webkit-scrollbar-track': {
            background: 'transparent',
          },
          '*::-webkit-scrollbar-thumb': {
            backgroundColor: def.mode === 'dark' ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.28)',
            borderRadius: '4px',
          },
          '*::-webkit-scrollbar-thumb:hover': {
            backgroundColor: def.mode === 'dark' ? 'rgba(148,163,184,0.48)' : 'rgba(71,85,105,0.48)',
          },
        },
      },
      MuiButton: {
        defaultProps: {
          size: 'small',
          disableElevation: true,
        },
        styleOverrides: {
          root: {
            minHeight: dense ? 26 : 30,
            padding: dense ? '2px 9px' : '4px 12px',
          },
        },
      },
      MuiIconButton: {
        defaultProps: {
          size: 'small',
        },
      },
      MuiTextField: {
        defaultProps: {
          size: 'small',
        },
      },
      MuiTooltip: {
        defaultProps: {
          arrow: true,
          enterDelay: 350,
        },
      },
      MuiPaper: {
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            borderColor: def.borderColor,
            padding: dense ? '3px 8px' : '6px 12px',
            fontSize: dense ? '12px' : '13px',
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            border: `1px solid ${def.borderColor}`,
          },
        },
      },
    },
  });
}
