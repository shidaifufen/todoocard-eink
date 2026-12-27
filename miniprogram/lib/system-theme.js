const DEFAULT_THEME = 'dark';
export const themeName = value => value === 'dark' || value === 'light' ? value : DEFAULT_THEME;

export function currentTheme(api) {
  return themeName(api.getAppBaseInfo?.()?.theme ?? api.getSystemSetting?.()?.theme);
}

export function watchTheme(api, onTheme) {
  if (typeof api.onThemeChange !== 'function') return () => {};
  const listener = ({theme}) => onTheme(themeName(theme));
  api.onThemeChange(listener);
  return () => api.offThemeChange?.(listener);
}
