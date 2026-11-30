import { ref, watch } from 'vue';
import { parseThemeMode, resolveThemeMode, THEME_STORAGE_KEY } from '../utils/theme';
import type { ThemeMode } from '../utils/theme';

/**
 * 日间 / 夜间主题。
 *
 * - 首次打开默认启用海克斯深海黑金暗色主题(`dark`),与微信小程序视觉对齐;
 *   用户手动切过一次之后就记住他的选择(`localStorage['hx-theme']`)。
 * - 主题是**类名**在 `<html>` 上:Element Plus 自带的暗色主题认 `html.dark`,
 *   我们自己的配色变量认 `html.dark` / `html.light`。
 */

/** 存主题 —— 存不了也不能让应用起不来。 */
function readSaved(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveTheme(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 存不了就算了 —— 本次运行照样能切
  }
}

/** 用户手动选过的模式;null = 还没选过,走默认暗色主题。 */
const override = ref<ThemeMode | null>(parseThemeMode(readSaved()));

/** 当前生效的模式。 */
const mode = ref<ThemeMode>(resolveThemeMode(override.value));

function apply(next: ThemeMode): void {
  const root = document.documentElement;
  root.classList.toggle('dark', next === 'dark');
  root.classList.toggle('light', next === 'light');
}

apply(mode.value);

// 主窗口和副窗口共用一份 localStorage —— 另一边切主题时这里实时跟着切。
window.addEventListener('storage', (event) => {
  if (event.key !== THEME_STORAGE_KEY) return;
  const parsed = parseThemeMode(event.newValue);
  override.value = parsed;
  mode.value = resolveThemeMode(parsed);
});

watch(mode, apply);

/** 切到另一个模式 —— 切过之后就记住。 */
function toggleTheme(): void {
  const next: ThemeMode = mode.value === 'dark' ? 'light' : 'dark';
  override.value = next;
  mode.value = next;
  saveTheme(next);
}

export function useTheme(): { mode: typeof mode; toggleTheme: () => void } {
  return { mode, toggleTheme };
}
