import axios from 'axios';
import type { AiStatus, ChampSelectSession, RecommendationState } from '../../shared/match';
import { clearStoredToken, getStoredToken } from '../auth';
import { BACKEND_BASE_URL } from '../config';
import { complete, getLlmApiKey, LlmError } from '../llm';

/**
 * 选人阶段的 AI 推荐(英雄 / 天赋 / 出装)。
 *
 * 默认走自建后端官方 AI 代理网关(`POST /api/ai/recommend`,零 Key、带桌面端 JWT 与
 * 防重放时间戳 `X-Timestamp`);若用户本地历史仍配置了自定义 DeepSeek Key 且后端返回
 * 未达标 / 限额 / 服务不可用时,可无缝降级到本地自定义 Key 作为高级备选兜底。
 */

const AI_STATUS_TIMEOUT_MS = 10_000;
const AI_RECOMMEND_TIMEOUT_MS = 50_000;

export const REQUIRED_HEADERS = [
  '## 主推英雄',
  '## 备选英雄',
  '## 核心天赋',
  '## 出装思路',
  '## 思路说明'
] as const;

interface BackendEnvelope<T> {
  code: number;
  message?: string;
  data?: T | null;
}

interface GatewayRecommendPayload {
  content?: string | null;
  lane?: string;
  model?: string;
  cacheHit?: boolean;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs?: number;
  errorCode?: string | null;
  status?: AiStatus | null;
}

const FALLBACK_ELIGIBLE_ERROR_CODES = new Set([
  'NOT_VIP',
  'QUOTA_EXCEEDED',
  'SERVICE_DISABLED',
  'KEY_NOT_CONFIGURED'
]);

export function buildSystemPrompt(myRole: string): string {
  return (
    '你是一位英雄联盟(League of Legends)教练(当前赛季 S16，已移除神话装备与旧护甲/魔抗碎片)。\n' +
    `玩家当前担任位置:${myRole}。\n` +
    '根据当前已选阵容,给出最合适的英雄选择、主推英雄、备选英雄、核心天赋以及出装思路。\n' +
    '严禁推荐已下架装备(如狂风之力/神圣分离者/渴血战斧/永霜等)及旧护甲/魔抗碎片。\n' +
    '你的输出必须是严格的 Markdown,使用以下5个二级标题(顺序固定):\n' +
    `${REQUIRED_HEADERS.join('\n')}\n` +
    '不要输出其它标题或前言。只给出英雄名、天赋名、装备名。不要解释每段为什么。'
  );
}

export function buildUserPrompt(session: ChampSelectSession): string {
  const members = (team: ChampSelectSession['myTeam'], side: string) =>
    team.map((m) => ({
      side,
      champion: m.championName,
      assignedPosition: m.assignedPosition,
      summonerId: m.summonerId
    }));

  const payload = {
    myTeam: members(session.myTeam, 'ally'),
    theirTeam: members(session.theirTeam, 'enemy'),
    bannedChampions: session.bannedChampions.map((c) => c.championName),
    fetchedAt: new Date().toISOString()
  };
  return JSON.stringify(payload, null, 2);
}

export function extractTeamChampions(team: ChampSelectSession['myTeam']): string[] {
  return (team ?? [])
    .filter((m) => m.championId > 0 && typeof m.championName === 'string' && m.championName.trim().length > 0)
    .map((m) => m.championName.trim());
}

export function validateMarkdown(markdown: string): boolean {
  return REQUIRED_HEADERS.every((h) => markdown.includes(h));
}

/** LLM 不可用 / 响应不合规时的降级内容:把阵容老实列出来。 */
export function buildFallback(session: ChampSelectSession, reason: string): string {
  const lines = ['# 推荐(降级模式)', `⚠️ ${reason}`, ''];
  for (const [label, team] of [
    ['我方', session.myTeam],
    ['敌方', session.theirTeam]
  ] as const) {
    lines.push(`## ${label}`);
    for (const m of team) {
      lines.push(`- ${m.championName} (位置:${m.assignedPosition || '?'})`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function emptyRecommendation(): RecommendationState {
  return {
    markdown: null,
    usedFallback: false,
    error: null,
    inflight: false,
    generatedAt: null
  };
}

/**
 * 查询当前登录用户的 AI 权限、今日剩余次数以及 VIP 自动解锁进度。
 * 未登录时返回 null;token 失效(401)时清理本地 token 并抛错。
 */
export async function fetchAiStatus(): Promise<AiStatus | null> {
  const token = getStoredToken();
  if (!token) return null;

  const url = `${BACKEND_BASE_URL}/api/ai/status`;
  const resp = await axios.get<BackendEnvelope<AiStatus>>(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json'
    },
    timeout: AI_STATUS_TIMEOUT_MS,
    validateStatus: () => true
  });

  if (resp.status === 401 || resp.data?.code === 401) {
    clearStoredToken();
    throw new Error('登录已过期，请用同步码重新登录');
  }
  if (resp.status >= 400 || resp.data?.code !== 200 || !resp.data.data) {
    throw new Error(resp.data?.message || `获取 AI 状态失败 (${resp.status})`);
  }
  return resp.data.data;
}

/** 高级兜底:使用用户本地自定义的 DeepSeek API Key 生成推荐。 */
async function recommendWithCustomKey(
  session: ChampSelectSession,
  role: string,
  aiStatus: AiStatus | null
): Promise<RecommendationState> {
  try {
    const markdown = await complete(buildSystemPrompt(role), buildUserPrompt(session));
    if (validateMarkdown(markdown)) {
      return {
        markdown,
        usedFallback: false,
        error: null,
        inflight: false,
        generatedAt: Date.now(),
        errorCode: null,
        cacheHit: false,
        source: 'custom_key',
        aiStatus
      };
    }
    return {
      markdown: buildFallback(session, 'LLM 响应不符合模板,已展示基础阵容信息'),
      usedFallback: true,
      error: '响应未通过模板校验',
      inflight: false,
      generatedAt: Date.now(),
      source: 'custom_key',
      aiStatus
    };
  } catch (e: unknown) {
    if (e instanceof LlmError) {
      return { ...emptyRecommendation(), error: e.message, source: 'custom_key', aiStatus };
    }
    return {
      ...emptyRecommendation(),
      error: e instanceof Error ? e.message : String(e),
      source: 'custom_key',
      aiStatus
    };
  }
}

/**
 * 生成推荐。
 *
 * 「我还没选位置」直接失败 —— 没有位置的推荐没有意义。
 * 已登录时优先走官方后端代理网关(`POST /api/ai/recommend`,零 Key);
 * 若后端返回未达标/配额用尽/停服且用户本地配置了自定义 Key,则使用自定义 Key 兜底。
 */
export async function recommend(
  session: ChampSelectSession,
  myRole: string
): Promise<RecommendationState> {
  const role = (myRole ?? '').trim();
  if (!role) {
    return { ...emptyRecommendation(), error: '尚未选择位置,无法生成推荐' };
  }

  const token = getStoredToken();
  const hasCustomKey = getLlmApiKey() !== null;

  // 未登录时:如有本地自定义 Key 则走兜底,否则提示登录免费体验官方网关
  if (!token) {
    if (hasCustomKey) {
      return recommendWithCustomKey(session, role, null);
    }
    return {
      ...emptyRecommendation(),
      error: '请先在主窗口使用同步码登录，即可免费体验官方 AI 阵容推荐',
      errorCode: 'UNAUTHORIZED',
      source: 'gateway'
    };
  }

  const url = `${BACKEND_BASE_URL}/api/ai/recommend`;
  const requestBody = {
    lane: role,
    allyChampions: extractTeamChampions(session.myTeam),
    enemyChampions: extractTeamChampions(session.theirTeam)
  };

  let resp;
  try {
    resp = await axios.post<BackendEnvelope<GatewayRecommendPayload>>(url, requestBody, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Timestamp': String(Date.now())
      },
      timeout: AI_RECOMMEND_TIMEOUT_MS,
      validateStatus: () => true
    });
  } catch (e: unknown) {
    if (hasCustomKey) {
      return recommendWithCustomKey(session, role, null);
    }
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ...emptyRecommendation(),
      error: `官方 AI 推荐服务暂不可达:${msg}`,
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
      return recommendWithCustomKey(session, role, null);
    }
    return {
      ...emptyRecommendation(),
      error: '登录已过期，请用同步码重新登录后使用官方 AI 推荐',
      errorCode: 'UNAUTHORIZED',
      source: 'gateway'
    };
  }

  if (resp.status === 429 && envelope?.code !== 200) {
    const errCode = payload?.errorCode ?? 'QUOTA_EXCEEDED';
    if (hasCustomKey && FALLBACK_ELIGIBLE_ERROR_CODES.has(errCode)) {
      return recommendWithCustomKey(session, role, latestStatus);
    }
    return {
      ...emptyRecommendation(),
      error: envelope?.message || '请求过于频繁，请稍后再试',
      errorCode: errCode,
      aiStatus: latestStatus,
      source: 'gateway'
    };
  }

  if (resp.status < 400 && envelope?.code === 200 && typeof payload?.content === 'string' && payload.content.trim()) {
    const markdown = payload.content;
    if (validateMarkdown(markdown)) {
      return {
        markdown,
        usedFallback: false,
        error: null,
        inflight: false,
        generatedAt: Date.now(),
        errorCode: null,
        cacheHit: Boolean(payload.cacheHit),
        source: 'gateway',
        aiStatus: latestStatus
      };
    }
    return {
      markdown: buildFallback(session, 'AI 响应不符合模板,已展示基础阵容信息'),
      usedFallback: true,
      error: '响应未通过模板校验',
      inflight: false,
      generatedAt: Date.now(),
      errorCode: null,
      cacheHit: Boolean(payload.cacheHit),
      source: 'gateway',
      aiStatus: latestStatus
    };
  }

  const errorCode = payload?.errorCode ?? (envelope?.code === 403 ? 'NOT_VIP' : 'UPSTREAM_ERROR');
  if (hasCustomKey && FALLBACK_ELIGIBLE_ERROR_CODES.has(errorCode)) {
    return recommendWithCustomKey(session, role, latestStatus);
  }

  return {
    ...emptyRecommendation(),
    error: envelope?.message || `AI 推荐请求失败 (${resp.status})`,
    errorCode,
    aiStatus: latestStatus,
    source: 'gateway'
  };
}
