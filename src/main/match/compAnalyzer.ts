import axios from 'axios';
import type { AiStatus } from '../../shared/match';
import {
  buildCompKey,
  COMP_ANALYSIS_HEADERS,
  emptyCompAnalysisState,
  parseCompAnalysis,
  validateCompAnalysis,
  type CompAnalysisRequest,
  type CompAnalysisState,
  type CompTokenUsage
} from '../../shared/compAnalysis';
import { clearStoredToken, getStoredToken } from '../auth';
import { BACKEND_BASE_URL } from '../config';
import { completeWithUsage, getLlmApiKey, LlmError } from '../llm';

/**
 * 对局阶段「AI 双方阵容与节奏分析」服务（方案 A）：
 *
 * - 默认优先走自建后端官方 AI 代理网关 (`POST /api/ai/comp-analysis`)，
 *   复用桌面端 JWT、防重放 `X-Timestamp`、VIP 与每日配额及同阵容缓存；
 * - 若后端尚未上线该路由 (404)、或返回未达标 / 配额用尽 / 暂停服务，且用户本地
 *   配置了自定义 DeepSeek Key，则无缝降级到本地自定义 Key 兜底；
 * - 主进程按 `compKey` 缓存本局分析结果并防并发连点重复扣费。
 */

const AI_COMP_ANALYSIS_TIMEOUT_MS = 50_000;
export const COMP_ANALYSIS_MAX_TOKENS = 650;

interface BackendEnvelope<T> {
  code: number;
  message?: string;
  data?: T | null;
}

interface GatewayCompAnalysisPayload {
  content?: string | null;
  model?: string;
  cacheHit?: boolean;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  latencyMs?: number;
  errorCode?: string | null;
  status?: AiStatus | null;
}

const FALLBACK_ELIGIBLE_ERROR_CODES = new Set([
  'NOT_VIP',
  'QUOTA_EXCEEDED',
  'SERVICE_DISABLED',
  'KEY_NOT_CONFIGURED',
  'ENDPOINT_NOT_READY'
]);

/** 精简高密度的 S16 战术分析 System Prompt（约 250~300 tokens，适合前缀缓存）。 */
export function buildCompSystemPrompt(): string {
  return (
    '你是英雄联盟 S16 赛季职业战术教练（已无神话装备）。根据敌我十人阵容输出精炼实战分析，总字数严格控制在 320~420 汉字内。\n' +
    '必须严格使用以下 5 个二级标题（顺序固定，不要写前言或其它标题）：\n' +
    `${COMP_ANALYSIS_HEADERS.join('\n')}\n` +
    '格式要求：\n' +
    '1.「胜率波动」第一行固定写：前期(0-15m)：XX% | 中期(15-25m)：XX% | 后期(25m+)：XX%（均为我方预估胜率，范围 25~75%）；第二行用一句话定性走势。\n' +
    '2.「前期思路」「中期思路」「后期思路」每段只写 2 条短句要点（用 `- ` 开头），明确对线/控图/资源/团战目标。\n' +
    '3.「胜负手」写 2 条要点：必须防备的敌方关键点 + 我方制胜团战方式（若提供玩家本局英雄，附 1 句专属提示）。'
  );
}

/** 极简纯文本 User Prompt（约 70~120 tokens），不传冗余 PUUID / 原始战绩 JSON。 */
export function buildCompUserPrompt(req: CompAnalysisRequest): string {
  const mode = (req.gameMode || '5v5 峡谷').trim();
  const allies = (req.allyChampions ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const enemies = (req.enemyChampions ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const mine = (req.myChampion ?? '').trim();
  const highlights = (req.rosterHighlights ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2);

  const lines = [
    `模式：${mode}`,
    `我方阵容：${allies.join('、')}`,
    `敌方阵容：${enemies.join('、')}`
  ];
  if (mine) lines.push(`我使用英雄：${mine}`);
  if (highlights.length > 0) lines.push(`近期状态参考：${highlights.join('；')}`);
  return lines.join('\n');
}

function normalizeUsage(payload?: GatewayCompAnalysisPayload | null): CompTokenUsage | null {
  if (!payload) return null;
  if (
    typeof payload.promptTokens === 'number' &&
    typeof payload.completionTokens === 'number'
  ) {
    return {
      promptTokens: payload.promptTokens,
      completionTokens: payload.completionTokens,
      totalTokens:
        typeof payload.totalTokens === 'number'
          ? payload.totalTokens
          : payload.promptTokens + payload.completionTokens
    };
  }
  return null;
}

/** 自定义 DeepSeek Key 兜底执行（硬限制 max_tokens = 650）。 */
async function analyzeWithCustomKey(
  req: CompAnalysisRequest,
  compKey: string,
  aiStatus: AiStatus | null
): Promise<CompAnalysisState> {
  try {
    const result = await completeWithUsage(buildCompSystemPrompt(), buildCompUserPrompt(req), {
      maxTokens: COMP_ANALYSIS_MAX_TOKENS,
      temperature: 0.55
    });
    const parsed = parseCompAnalysis(result.content);
    if (!validateCompAnalysis(parsed)) {
      return {
        compKey,
        markdown: result.content,
        parsed,
        error: 'AI 响应结构不完整，已展示原文',
        inflight: false,
        generatedAt: Date.now(),
        errorCode: null,
        cacheHit: false,
        source: 'custom_key',
        aiStatus,
        usage: result.usage
      };
    }
    return {
      compKey,
      markdown: result.content,
      parsed,
      error: null,
      inflight: false,
      generatedAt: Date.now(),
      errorCode: null,
      cacheHit: false,
      source: 'custom_key',
      aiStatus,
      usage: result.usage
    };
  } catch (e: unknown) {
    const message = e instanceof LlmError ? e.message : e instanceof Error ? e.message : String(e);
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: message,
      source: 'custom_key',
      aiStatus
    };
  }
}

/**
 * 调用后端官方网关 (`POST /api/ai/comp-analysis`) 或自定义 Key 执行双方阵容分析。
 */
export async function analyzeComp(req: CompAnalysisRequest): Promise<CompAnalysisState> {
  const allies = (req.allyChampions ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const enemies = (req.enemyChampions ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const normalizedReq: CompAnalysisRequest = {
    gameMode: (req.gameMode || '5v5 峡谷').trim(),
    allyChampions: allies,
    enemyChampions: enemies,
    myChampion: req.myChampion?.trim() || undefined,
    rosterHighlights: (req.rosterHighlights ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 2)
  };
  const compKey = buildCompKey(normalizedReq);

  if (allies.length === 0 || enemies.length === 0) {
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: '尚未读取到完整的敌我双方阵容，请先刷新十人战力列表'
    };
  }

  const token = getStoredToken();
  const hasCustomKey = getLlmApiKey() !== null;

  if (!token) {
    if (hasCustomKey) {
      return analyzeWithCustomKey(normalizedReq, compKey, null);
    }
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: '请先在主窗口使用同步码登录，即可体验官方 AI 双方阵容分析',
      errorCode: 'UNAUTHORIZED',
      source: 'gateway'
    };
  }

  const url = `${BACKEND_BASE_URL}/api/ai/comp-analysis`;
  const requestBody = {
    gameMode: normalizedReq.gameMode,
    allyChampions: normalizedReq.allyChampions,
    enemyChampions: normalizedReq.enemyChampions,
    myChampion: normalizedReq.myChampion ?? '',
    rosterHighlights: normalizedReq.rosterHighlights ?? []
  };

  let resp;
  try {
    resp = await axios.post<BackendEnvelope<GatewayCompAnalysisPayload>>(url, requestBody, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Timestamp': String(Date.now())
      },
      timeout: AI_COMP_ANALYSIS_TIMEOUT_MS,
      validateStatus: () => true
    });
  } catch (e: unknown) {
    if (hasCustomKey) {
      return analyzeWithCustomKey(normalizedReq, compKey, null);
    }
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: `官方 AI 阵容分析服务暂不可达:${msg}`,
      errorCode: 'UPSTREAM_ERROR',
      source: 'gateway'
    };
  }

  const envelope = resp.data;
  const payload = envelope?.data ?? null;
  const latestStatus = payload?.status ?? null;

  if (resp.status === 401 || envelope?.code === 401) {
    clearStoredToken();
    if (hasCustomKey) {
      return analyzeWithCustomKey(normalizedReq, compKey, null);
    }
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: '登录已过期，请用同步码重新登录后使用官方 AI 阵容分析',
      errorCode: 'UNAUTHORIZED',
      source: 'gateway'
    };
  }

  // 后端若尚未部署 /api/ai/comp-analysis 路由 (404 / 405)：优先走自定义 Key，否则给出清晰提示
  if (resp.status === 404 || resp.status === 405) {
    if (hasCustomKey) {
      return analyzeWithCustomKey(normalizedReq, compKey, latestStatus);
    }
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: '后端接口 /api/ai/comp-analysis 尚未上线；部署后即刻零配置可用，或暂在设置中填入自定义 DeepSeek Key 体验',
      errorCode: 'ENDPOINT_NOT_READY',
      aiStatus: latestStatus,
      source: 'gateway'
    };
  }

  if (resp.status === 429 && envelope?.code !== 200) {
    const errCode = payload?.errorCode ?? 'QUOTA_EXCEEDED';
    if (hasCustomKey && FALLBACK_ELIGIBLE_ERROR_CODES.has(errCode)) {
      return analyzeWithCustomKey(normalizedReq, compKey, latestStatus);
    }
    return {
      ...emptyCompAnalysisState(),
      compKey,
      error: envelope?.message || '今日 AI 次数已达上限或请求过于频繁，请稍后再试',
      errorCode: errCode,
      aiStatus: latestStatus,
      source: 'gateway'
    };
  }

  if (
    resp.status < 400 &&
    envelope?.code === 200 &&
    typeof payload?.content === 'string' &&
    payload.content.trim()
  ) {
    const markdown = payload.content;
    const parsed = parseCompAnalysis(markdown);
    return {
      compKey,
      markdown,
      parsed,
      error: validateCompAnalysis(parsed) ? null : 'AI 响应结构不完整，已展示原文',
      inflight: false,
      generatedAt: Date.now(),
      errorCode: null,
      cacheHit: Boolean(payload.cacheHit),
      source: 'gateway',
      aiStatus: latestStatus,
      usage: normalizeUsage(payload)
    };
  }

  const errorCode = payload?.errorCode ?? (envelope?.code === 403 ? 'NOT_VIP' : 'UPSTREAM_ERROR');
  if (hasCustomKey && FALLBACK_ELIGIBLE_ERROR_CODES.has(errorCode)) {
    return analyzeWithCustomKey(normalizedReq, compKey, latestStatus);
  }

  return {
    ...emptyCompAnalysisState(),
    compKey,
    error: envelope?.message || `AI 阵容分析请求失败 (${resp.status})`,
    errorCode,
    aiStatus: latestStatus,
    source: 'gateway'
  };
}

// ---- 主进程单例缓存（切 Tab / 关开浮窗不丢结果，同阵容不重复扣费） ------------

let cachedState: CompAnalysisState = emptyCompAnalysisState();
let inflight = false;

export function getCompAnalysisState(): CompAnalysisState {
  return cachedState;
}

export async function requestCompAnalysis(
  req: CompAnalysisRequest,
  options: { force?: boolean } = {}
): Promise<CompAnalysisState> {
  const targetKey = buildCompKey(req);

  // 同局阵容命中主进程缓存时直接复用，省 Token 且 0 延迟
  if (
    !options.force &&
    cachedState.compKey === targetKey &&
    cachedState.markdown &&
    !cachedState.error
  ) {
    return cachedState;
  }

  if (inflight) return cachedState;
  inflight = true;
  cachedState = {
    ...cachedState,
    compKey: targetKey,
    inflight: true,
    error: null,
    errorCode: null
  };

  try {
    const result = await analyzeComp(req);
    cachedState = result;
    return result;
  } catch (e: unknown) {
    cachedState = {
      ...cachedState,
      inflight: false,
      error: e instanceof Error ? e.message : String(e)
    };
    return cachedState;
  } finally {
    inflight = false;
  }
}

export function _resetCompAnalysisForTest(): void {
  cachedState = emptyCompAnalysisState();
  inflight = false;
}
