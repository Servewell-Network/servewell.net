import type { ShellApi } from './createShell';
import { readPref, writePref } from './sharedPrefs';

export type ThemeName = 'light' | 'dark';

export type ThemeApi = {
  set: (theme: ThemeName) => void;
  restore: () => void;
};

export function createTheme(shell: Pick<ShellApi, 'syncThemeInputs'>): ThemeApi {
  const themeStorageKey = 'servewell-theme';

  function set(theme: ThemeName) {
    document.documentElement.dataset.theme = theme;
    shell.syncThemeInputs(theme);

    // Also saved in a cookie shared with words.servewell.net (sharedPrefs).
    writePref(themeStorageKey, theme);
  }

  function restore() {
    const savedTheme = readPref(themeStorageKey);

    set(savedTheme === 'dark' ? 'dark' : 'light');
  }

  return { set, restore };
}