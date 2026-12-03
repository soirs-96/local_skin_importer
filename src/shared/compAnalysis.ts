import type { AiRecommendErrorCode, AiStatus, RecommendationSource } from './match';

/**
 * 对局阶段「AI 双方阵容与节奏分析」的共享数据结构与纯解析器。
 *
 * 后端官方网关 (`POST /api/ai/comp-analysis`) 与本地自定义 Key 兜底共用同一套
 * Markdown 模板与解析口径，保证前端渲染出的胜率波动曲线与前/中/后期思路一致。
 */

export interface CompAnalysisRequest {
  /** 模式标签（如 5v5 单双排 / 极地大乱斗 / 峡谷匹配） */
  gameMode: string;
  /** 我方英雄中文名列表（1~5 人） */
  allyChampions: string[];
  /** 敌方英雄中文名列表（1~5 人） */
  enemyChampions: string[];
  /** 我当前使用的英雄中文名（可选） */
  myChampion?: string;
  /** 精简战力提示（可选，最多保留 2 条以控制 Token） */
  rosterHighlights?: string[];
}

export interface CompWinRates {
  /** 前期 (0-15m) 我方预估胜率 (15~85) */
  early: number;
  /** 中期 (15-25m) 我方预估胜率 (15~85) */
  mid: number;
  /** 后期 (25m+) 我方预估胜率 (15~85) */
  late: number;
}

export type CompPowerTrend = 'early' | 'mid' | 'late' | 'balanced';

export interface CompStageAdvice {
  id: 'early' | 'mid' | 'late';
  label: string;
  windowLabel: string;
  points: string[];
}

export interface ParsedCompAnalysis {
  winRates: CompWinRates | null;
  trend: CompPowerTrend;
  /** 胜率曲线下方的一句话定性总结 */
  summary: string;
  stages: CompStageAdvice[];
  /** 胜负手 / 关键防备点 / 个人提示 */
  keyPoints: string[];
}

export interface CompTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface CompAnalysisState {
  /** 当前分析结果对应的阵容规范化签名，用于在同局中命中本地缓存 */
  compKey: string | null;
  markdown: string | null;
  parsed: ParsedCompAnalysis | null;
  error: string | null;
  inflight: boolean;
  /** epoch ms */
  generatedAt: number | null;
  errorCode?: AiRecommendErrorCode | 'ENDPOINT_NOT_READY' | string | null;
  cacheHit?: boolean;
  source?: RecommendationSource;
  aiStatus?: AiStatus | null;
  usage?: CompTokenUsage | null;
}

export const COMP_ANALYSIS_HEADERS = [
  '## 胜率波动',
  '## 前期思路',
  '## 中期思路',
  '## 后期思路',
  '## 胜负手'
] as const;

export function emptyCompAnalysisState(): CompAnalysisState {
  return {
    compKey: null,
    markdown: null,
    parsed: null,
    error: null,
    inflight: false,
    generatedAt: null,
    errorCode: null,
    cacheHit: false,
    usage: null
  };
}

function cleanName(raw: string): string {
  return (raw ?? '').trim();
}

/**
 * 计算一套 10 人阵容的规范化签名键（忽略同阵营排列顺序）：
 * 同一场对局中切 Tab、刷新十人列表不会重复触发 AI 计费。
 */
export function buildCompKey(req: CompAnalysisRequest): string {
  const mode = cleanName(req.gameMode || 'CLASSIC').toUpperCase();
  const allies = (req.allyChampions ?? []).map(cleanName).filter(Boolean).sort();
  const enemies = (req.enemyChampions ?? []).map(cleanName).filter(Boolean).sort();
  const mine = cleanName(req.myChampion ?? '');
  return `${mode}|A:${allies.join(',')}|E:${enemies.join(',')}|M:${mine}`;
}

function clampWinRate(val: number): number {
  if (!Number.isFinite(val)) return 50;
  return Math.max(15, Math.min(85, Math.round(val)));
}

function cleanMarkdownLine(text: string): string {
  return text
    .replace(/\*\*/g, '')
    .replace(/__/g, '')
    .replace(/`/g, '')
    .trim();
}

function parseStagePercent(text: string, stageRegex: RegExp): number | null {
  const m = text.match(stageRegex);
  if (!m) return null;
  const num = Number(m[1]);
  return Number.isFinite(num) ? clampWinRate(num) : null;
}

/**
 * 从「胜率波动」段文本中容错提取前/中/后期我方胜率数值。
 * 兼容写法示例：
 * - `前期(0-15m)：44% | 中期(15-25m)：52% | 后期(25m+)：61%`
 * - `- 前期：我方 46% vs 敌方 54%`
 * - `前期48%，中期53%，后期59%`
 */
export function extractCompWinRates(blockText: string): CompWinRates | null {
  if (!blockText.trim()) return null;

  const early = parseStagePercent(
    blockText,
    /前期[^%\n\r：:]*?(?:[：:]\s*)?(?:我方\s*)?(\d{1,2})\s*%/
  );
  const mid = parseStagePercent(
    blockText,
    /中期[^%\n\r：:]*?(?:[：:]\s*)?(?:我方\s*)?(\d{1,2})\s*%/
  );
  const late = parseStagePercent(
    blockText,
    /后期[^%\n\r：:]*?(?:[：:]\s*)?(?:我方\s*)?(\d{1,2})\s*%/
  );

  if (early !== null && mid !== null && late !== null) {
    return { early, mid, late };
  }

  // 兜底：若按行或逗号直接写了三个百分数（且不含 vs 对称重复），按顺序读取前三个
  const lines = blockText.split(/\r?\n/).filter((l) => /%/.test(l));
  const picked: number[] = [];
  for (const line of lines) {
    const firstPct = line.match(/(\d{1,2})\s*%/);
    if (firstPct) picked.push(clampWinRate(Number(firstPct[1])));
  }
  if (picked.length >= 3) {
    return { early: picked[0], mid: picked[1], late: picked[2] };
  }
  return null;
}

/** 根据前/中/后期胜率走向判断阵容发力类型。 */
export function classifyCompTrend(winRates: CompWinRates | null): CompPowerTrend {
  if (!winRates) return 'balanced';
  const { early, mid, late } = winRates;
  const max = Math.max(early, mid, late);
  const min = Math.min(early, mid, late);
  if (max - min <= 5) return 'balanced';
  if (late >= early + 6 && late >= mid) return 'late';
  if (early >= late + 6 && early >= mid) return 'early';
  if (mid >= early + 4 && mid >= late + 4) return 'mid';
  return late > early ? 'late' : 'early';
}

type SectionBucket = 'winrate' | 'early' | 'mid' | 'late' | 'key';

function detectBucket(heading: string): SectionBucket | null {
  if (heading.includes('胜率') || heading.includes('波动') || heading.includes('曲线')) {
    return 'winrate';
  }
  if (heading.includes('前期')) return 'early';
  if (heading.includes('中期')) return 'mid';
  if (heading.includes('后期')) return 'late';
  if (
    heading.includes('胜负手') ||
    heading.includes('团战') ||
    heading.includes('关键') ||
    heading.includes('防备') ||
    heading.includes('注意')
  ) {
    return 'key';
  }
  return null;
}

/**
 * 解析 AI 输出的阵容分析 Markdown。
 * 对标题层级（## / ###）、无序/有序列表、以及多行正文都做了容错。
 */
export function parseCompAnalysis(markdown: string): ParsedCompAnalysis {
  const lines = (markdown ?? '').split(/\r?\n/);
  const buckets: Record<SectionBucket, string[]> = {
    winrate: [],
    early: [],
    mid: [],
    late: [],
    key: []
  };

  let current: SectionBucket | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      const bucket = detectBucket(heading[1].trim());
      if (bucket) {
        current = bucket;
        continue;
      }
    }

    // 兼容部分模型不写 ##，直接用 **前期思路** 或 【前期思路】 分段
    const boldHeading = line.match(/^(?:\*\*|【)([^】*]{2,14})(?:\*\*|】)[:：]?$/);
    if (boldHeading) {
      const bucket = detectBucket(boldHeading[1].trim());
      if (bucket) {
        current = bucket;
        continue;
      }
    }

    if (!current) {
      // 头部未标标题但含胜率百分比时归入 winrate
      if (/%/.test(line) && /(前期|中期|后期)/.test(line)) {
        buckets.winrate.push(line);
      }
      continue;
    }

    buckets[current].push(line);
  }

  const winrateBlock = buckets.winrate.join('\n');
  const winRates = extractCompWinRates(winrateBlock);
  const trend = classifyCompTrend(winRates);

  // 从 winrate 段里挑一句不纯是数字占比的定性总结
  let summary = '';
  for (const line of buckets.winrate) {
    const stripped = cleanMarkdownLine(line.replace(/^(?:[-*+•]|\d+[.)、])\s*/, ''));
    const withoutPrefix = stripped.replace(/^(?:走势定性|定性|结论|简评|总结)[：:]\s*/, '');
    if (!withoutPrefix) continue;
    // 跳过只列三段百分比的数据行
    if (/(?:前期.*%.*中期|^\s*(?:前期|中期|后期)[^。！？]*\d{1,2}\s*%)/.test(withoutPrefix) && !/结论|定性|总结/.test(stripped)) {
      continue;
    }
    summary = withoutPrefix;
    break;
  }

  const toPoints = (rawLines: string[]): string[] =>
    rawLines
      .map((l) => cleanMarkdownLine(l.replace(/^(?:[-*+•]|\d+[.)、])\s*/, '')))
      .filter(Boolean);

  const stages: CompStageAdvice[] = [
    { id: 'early', label: '前期', windowLabel: '0-15m', points: toPoints(buckets.early) },
    { id: 'mid', label: '中期', windowLabel: '15-25m', points: toPoints(buckets.mid) },
    { id: 'late', label: '后期', windowLabel: '25m+', points: toPoints(buckets.late) }
  ];

  const keyPoints = toPoints(buckets.key);

  return {
    winRates,
    trend,
    summary,
    stages,
    keyPoints
  };
}

/** 校验 AI 阵容分析响应是否包含核心三阶段内容（宽松容错，避免误杀有效回答）。 */
export function validateCompAnalysis(parsed: ParsedCompAnalysis): boolean {
  const nonEmptyStages = parsed.stages.filter((s) => s.points.length > 0).length;
  return nonEmptyStages >= 2 || (parsed.winRates !== null && nonEmptyStages >= 1);
}
