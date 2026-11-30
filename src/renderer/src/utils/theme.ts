/**
 * 主题模式的纯逻辑 —— 不碰 DOM,好测。
 */

export type ThemeMode = 'light' | 'dark';

/** 用户上次手动选的模式存在哪儿。 */
export const THEME_STORAGE_KEY = 'hx-theme';

/** 首次打开未手动选择时的默认主题 —— 与微信小程序暗黑海克斯风格保持一致。 */
export const DEFAULT_THEME_MODE: ThemeMode = 'dark';

/** 把存下来的值解析成模式;认不出来就返回 null(退回默认暗色主题)。 */
export function parseThemeMode(raw: string | null | undefined): ThemeMode | null {
  if (raw === 'light' || raw === 'dark') return raw;
  return null;
}

/**
 * 定下当前该用哪个模式。
 *
 * 用户手动选过就听用户的 —— 用户明确表达过的偏好,别覆盖它。
 * 没选过默认启用海克斯深海黑金暗色主题(`dark`)。
 */
export function resolveThemeMode(
  saved: string | null | undefined,
  _prefersDark?: boolean
): ThemeMode {
  return parseThemeMode(saved) ?? DEFAULT_THEME_MODE;
}
