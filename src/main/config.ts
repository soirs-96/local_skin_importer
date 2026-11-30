/**
 * 主进程集中配置。
 *
 * 后端地址按以下优先级解析，均未配置时回落至默认线上地址：
 *   1. `process.env.BACKEND_BASE_URL`
 *   2. `process.env.LOL_SKIN_BACKEND_URL`
 *   3. `import.meta.env.MAIN_VITE_BACKEND_BASE_URL` / `import.meta.env.VITE_BACKEND_BASE_URL`
 */

export const DEFAULT_BACKEND_BASE_URL = 'http://101.34.210.254';

function normalizeBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : null;
}

export function resolveBackendBaseUrl(
  env: Record<string, string | undefined> = process.env,
  metaEnv?: Record<string, unknown>
): string {
  const candidates: unknown[] = [
    env.BACKEND_BASE_URL,
    env.LOL_SKIN_BACKEND_URL,
    metaEnv?.MAIN_VITE_BACKEND_BASE_URL,
    metaEnv?.VITE_BACKEND_BASE_URL
  ];
  for (const candidate of candidates) {
    const normalized = normalizeBaseUrl(candidate);
    if (normalized) return normalized;
  }
  return DEFAULT_BACKEND_BASE_URL;
}

const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;

export const BACKEND_BASE_URL: string = resolveBackendBaseUrl(process.env, metaEnv);
