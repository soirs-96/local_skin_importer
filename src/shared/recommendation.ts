/**
 * AI 推荐的内容拆段 + 英雄名对照。
 *
 * LLM 的输出被模板约束成「五个二级标题 + 若干列表项」(见
 * main/match/recommender.ts)。界面不该把这一整段当一条流往下拉 ——
 * 拆成块,每块自己一个面板,一眼扫得完。
 *
 * 纯函数,不碰 Electron —— 主进程和渲染进程共用一份。
 */

/** 一段的类型。 */
export type RecommendationSectionKind = 'champions' | 'items' | 'text';

/** 一段推荐。 */
export interface RecommendationSection {
  /** 段标题(去掉 `## ` 的原文) */
  title: string;
  kind: RecommendationSectionKind;
  /** 列表项(去掉 `- ` 后的正文,已去掉 markdown 强调);没有就是空数组 */
  items: string[];
  /** 正文段落;没有就是空串 */
  text: string;
}

/** 拆完的整份推荐。 */
export interface ParsedRecommendation {
  /** 文档标题(`# ` 那行);没有就空串 */
  title: string;
  /** 第一段标题之前的正文(降级模式那行 ⚠️ 提示) */
  preamble: string;
  sections: RecommendationSection[];
}

/**
 * 模板里那五段的类型。
 *
 * 标题认得出来就按它定 —— 认不出来的(降级模式的「我方」「敌方」)才看结构。
 */
const SECTION_KINDS: Record<string, RecommendationSectionKind> = {
  主推英雄: 'champions',
  备选英雄: 'champions',
  核心天赋: 'items',
  出装思路: 'items',
  思路说明: 'text'
};

/**
 * 标题认得出来是哪一段 —— 认不出返回 undefined。
 *
 * 先精确匹配,再退到「包含」—— AI 常写成「主推英雄推荐」「### 备选英雄」
 * 这种,死抠五个字就认不出来了。
 */
function knownSectionKind(title: string): RecommendationSectionKind | undefined {
  const exact = SECTION_KINDS[title];
  if (exact) return exact;
  for (const [key, kind] of Object.entries(SECTION_KINDS)) {
    if (title.includes(key)) return kind;
  }
  return undefined;
}

/** 一段是哪种类型。标题认不出来就看结构 —— 有条目就是清单,没条目就是正文。 */
function sectionKind(title: string, itemCount: number): RecommendationSectionKind {
  return knownSectionKind(title) ?? (itemCount > 0 ? 'items' : 'text');
}

/** 去掉文本里的 markdown 强调 —— 面板上是纯文本,不用再渲染一遍。 */
function cleanItem(text: string): string {
  return text.replace(/\*\*/g, '').replace(/__/g, '').replace(/`/g, '').trim();
}

/**
 * 把一份推荐拆成若干段。
 *
 * 认得的结构:`# 标题`、`## 段标题`、`- 列表项`、正文。
 * 认不出来的行当作正文 —— 宁可多显示一行,别把内容吞了。
 */
export function parseRecommendation(markdown: string): ParsedRecommendation {
  const lines = (markdown ?? '').split(/\r?\n/);
  let title = '';
  const preambleLines: string[] = [];
  const sections: RecommendationSection[] = [];
  let current: RecommendationSection | null = null;

  const pushCurrent = (): void => {
    if (!current) return;
    current.text = current.text.trim();
    current.kind = sectionKind(current.title, current.items.length);
    sections.push(current);
    current = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (level === 1) {
        // 文档标题 —— 降级模式那行是「# 推荐(降级模式)」
        if (!title) {
          title = text;
          continue;
        }
      } else if (level === 2 || knownSectionKind(text) !== undefined) {
        // 二级标题是段开头;三级标题认得出来是哪一段时也算 ——
        // AI 偶尔把段标题写成 h3。
        pushCurrent();
        current = { title: text, kind: 'items', items: [], text: '' };
        continue;
      }
      // 其它级别的标题当正文看
      if (current) current.text += `${text}\n`;
      else preambleLines.push(text);
      continue;
    }

    const listItem = line.match(/^(?:[-*+•]|\d+[.)、])\s+(.*)$/);
    if (listItem) {
      const item = cleanItem(listItem[1]);
      if (!item) continue;
      if (current) current.items.push(item);
      else preambleLines.push(item);
      continue;
    }

    const cleanedLine = cleanItem(line);
    if (!cleanedLine) continue;
    if (current) current.text += `${cleanedLine}\n`;
    else preambleLines.push(cleanedLine);
  }

  pushCurrent();

  return { title, preamble: preambleLines.join('\n').trim(), sections };
}

/* -------------------------------------------------------------------------- */
/*                                英雄名对照                                    */
/* -------------------------------------------------------------------------- */

/** 对照表里的一条英雄。 */
export interface ChampionIndexEntry {
  id: number;
  /** 中文名 */
  name: string;
  /** 英文名;没有就空 */
  nameEn?: string;
}

/** 名字 → 英雄。键是规范化过的名字。 */
export type ChampionIndex = Map<string, ChampionIndexEntry>;

/**
 * 名字规范化 —— 拿去当对照表的键。
 *
 * 只保留字母、数字和汉字,其余(空格、撇号、点、括号)全去掉:
 * `Kai'Sa` / `Kai Sa` / `kaisa` 得归到同一个键上。
 */
export function normalizeChampionName(name: string): string {
  return (name ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/** 建对照表 —— 中文名和英文名都收进去。 */
export function buildChampionIndex(entries: ChampionIndexEntry[]): ChampionIndex {
  const index: ChampionIndex = new Map();
  for (const entry of entries) {
    if (!Number.isInteger(entry.id) || entry.id <= 0) continue;
    for (const name of [entry.name, entry.nameEn]) {
      if (!name) continue;
      const key = normalizeChampionName(name);
      if (!key || index.has(key)) continue;
      index.set(key, entry);
    }
  }
  return index;
}

/** 认出来的英雄。 */
export interface ChampionMatch {
  id: number;
  /** 标签里认出来的那段英雄名(照抄 AI 写的,不换成库里的名字) */
  name: string;
  /** 名字之外的说明,比如「(主攻)」;没有就空串 */
  note: string;
}

/**
 * 分隔符 —— 名字和说明之间的那些东西。
 *
 * 括号、冒号、顿号、逗号、空格、斜杠这一类。**撇号不算** ——
 * `Kai'Sa` 是一个名字,不能从中间切开。
 */
const SEPARATORS = new Set([
  '(',
  ')',
  '（',
  '）',
  '[',
  ']',
  '【',
  '】',
  '{',
  '}',
  ':',
  '：',
  '。',
  ';',
  '；',
  '!',
  '！',
  '、',
  ',',
  '，',
  ' ',
  '\t',
  '/',
  '·',
  '—',
  '-',
  '~',
  '|'
]);

/** 去掉说明文本首尾残留的标点分隔符，但保留 `(...)` / `（...）` 等括号说明。 */
function trimNoteDelimiters(text: string): string {
  return text
    .replace(/^[:：。.,，、;；!！\-—~|\s]+/, '')
    .replace(/[:：,，、;；\-—~|\s]+$/, '')
    .trim();
}

const GENERIC_HERO_PREFIX = /^(主推|首选|推荐|备选|替补|次选|英雄)$/;

/**
 * 从一段文字里认出英雄。
 *
 * AI 给的通常是纯名字,但也常带一句说明 —— 「千珏(主攻)」「洛：敌方突进多」。
 * 先按整段试,不行就按分隔符切成几段,一段一段试;认出来的那段当英雄名,
 * 剩下的当说明。
 *
 * 认不出来就返回 null —— 界面退回纯文字,不硬套一个头像。
 */
export function matchChampion(label: string, index: ChampionIndex): ChampionMatch | null {
  const text = cleanItem(label);
  if (!text || index.size === 0) return null;

  const whole = index.get(normalizeChampionName(text));
  if (whole) return { id: whole.id, name: text, note: '' };

  const segments: Array<{ text: string; start: number; end: number }> = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (!SEPARATORS.has(text[i])) continue;
    if (i > start) segments.push({ text: text.slice(start, i), start, end: i });
    start = i + 1;
  }
  if (start < text.length) segments.push({ text: text.slice(start), start, end: text.length });

  for (const segment of segments) {
    const hit = index.get(normalizeChampionName(segment.text));
    if (!hit) continue;
    const rawBefore = trimNoteDelimiters(text.slice(0, segment.start));
    const before = GENERIC_HERO_PREFIX.test(rawBefore) ? '' : rawBefore;
    const after = trimNoteDelimiters(text.slice(segment.end));
    const note = [before, after].filter(Boolean).join(' ');
    return { id: hit.id, name: segment.text, note };
  }
  return null;
}

/** 面板上展示的一条推荐英雄（英雄名 + 推荐理由 + 匹配到的 ID）。 */
export interface ParsedChampionEntry {
  name: string;
  note: string;
  championId: number | null;
}

/**
 * 把「主推英雄 / 备选英雄」小节拆成英雄条目列表。
 *
 * 关键规则：**不要把带逗号/顿号的推荐理由句子砍成多个假英雄**。
 * 只有当整行不含句子标点（冒号/句号/分号）且拆出来的每段都是简短英雄名时，
 * 才按 `、 , ， / |` 拆成多条；否则整行视为「一位英雄 + 它的推荐理由」。
 */
export function extractChampionEntries(
  section: RecommendationSection | null,
  index: ChampionIndex,
  maxCount = 4
): ParsedChampionEntry[] {
  if (!section) return [];

  const rawLines = [
    ...section.items,
    ...(section.text ? section.text.split(/\r?\n/) : [])
  ]
    .map((line) => cleanItem(line).replace(/^(?:[-*+•]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean);

  const candidates: string[] = [];
  for (const line of rawLines) {
    const hasReasonPunctuation = /[:：。;；]/.test(line);
    if (!hasReasonPunctuation) {
      const parts = line
        .split(/[、,，/|→>+]/)
        .map((p) => p.replace(/^\d+[.)、]\s*/, '').trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        const looksLikeChampionList =
          index.size > 0
            ? parts.every((part) => {
                const hit = matchChampion(part, index);
                return hit !== null && hit.note.length <= 10;
              })
            : parts.every((part) => part.length <= 8);
        if (looksLikeChampionList) {
          candidates.push(...parts);
          continue;
        }
      }
    }
    candidates.push(line);
  }

  const seen = new Set<string>();
  const out: ParsedChampionEntry[] = [];
  for (const raw of candidates) {
    if (out.length >= maxCount) break;
    const hit = matchChampion(raw, index);
    const name = hit ? hit.name : raw;
    const note = hit ? hit.note : '';
    const key = hit ? `id:${hit.id}` : `raw:${normalizeChampionName(name) || name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      note,
      championId: hit ? hit.id : null
    });
  }
  return out;
}

/** 分组后的符文展示结构。 */
export interface RuneGroup {
  /** 分组标题，如「主系 · 坚决」「副系 · 启迪」「属性碎片」；平铺列表为空串 */
  label: string;
  /** 是否为主系 / 基石分组 */
  isPrimary: boolean;
  /** 该分组下的具体符文项 */
  runes: string[];
}

function splitRuneList(text: string, dedupe = true): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[、,，→>+/|]/)) {
    const cleaned = cleanItem(part)
      .replace(/^\d+[.)、]\s*/, '')
      .replace(/^[:：;；。\-—\s]+|[:：;；。\-—\s]+$/g, '')
      .trim();
    if (!cleaned) continue;
    if (dedupe && seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

/**
 * 把「核心天赋」小节解析成按「主系 / 副系 / 属性碎片」分组的清爽结构。
 *
 * 兼容：
 * - 单行分号拼接：`主系**坚决**: 余震（基石）、生命源泉...; 副系**启迪**: 饼干配送...; 属性碎片: 适应之力...`
 * - 多行列表：`- 主系坚决：余震、生命源泉...` / `- 副系启迪：...`
 * - 简单平铺：`- 强攻系` / `- 致命节奏`（归入一个无标签分组）
 */
export function parseRuneGroups(section: RecommendationSection | null): RuneGroup[] {
  if (!section) return [];

  const rawLines = [
    ...section.items,
    ...(section.text ? section.text.split(/\r?\n/) : [])
  ]
    .map((line) => cleanItem(line).replace(/^(?:[-*+•]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean);

  // 按分号拆段，同时处理用句号或空格连接「副系 / 属性碎片」的情况
  const chunks = rawLines
    .flatMap((line) =>
      line
        .replace(/[\s。]+(?=(?:主系|副系|属性碎片|小符文|符文碎片))/g, ';')
        .split(/[;；]/)
    )
    .map((c) => c.trim())
    .filter(Boolean);

  const grouped: RuneGroup[] = [];
  const flatTokens: string[] = [];

  for (const chunk of chunks) {
    // 0. 主系精密-强攻：凯旋、... / 主系（精密）-强攻：凯旋、...（把 `-基石` 拆出来当基石符文）
    const treeKeystoneMatch = chunk.match(
      /^(主系|副系)\s*[（(【\[]?\s*([^：:（()）【】\[\]\-—–\s]{1,6})\s*[）)】\]]?\s*[-—–]\s*([^：:]{1,12})\s*[:：]\s*(.+)$/
    );
    if (treeKeystoneMatch) {
      const firstRunes = splitRuneList(treeKeystoneMatch[3]);
      const restRunes = splitRuneList(treeKeystoneMatch[4]);
      const runes = [...firstRunes, ...restRunes.filter((r) => !firstRunes.includes(r))];
      if (runes.length > 0) {
        grouped.push({
          label: `${treeKeystoneMatch[1]} · ${treeKeystoneMatch[2]}`,
          isPrimary: treeKeystoneMatch[1] === '主系',
          runes
        });
      }
      continue;
    }

    // 1. 主系坚决：余震、... / 主系（坚决）：余震、...
    const treeMatch = chunk.match(
      /^(主系|副系)\s*[（(【\[]?\s*([^：:（()）【】\[\]\s]{1,8})\s*[）)】\]]?\s*[:：]\s*(.+)$/
    );
    if (treeMatch) {
      const runes = splitRuneList(treeMatch[3]);
      if (runes.length > 0) {
        grouped.push({
          label: `${treeMatch[1]} · ${treeMatch[2]}`,
          isPrimary: treeMatch[1] === '主系',
          runes
        });
      }
      continue;
    }

    // 2. 主系：坚决 - 余震、... / 副系：启迪（饼干配送、...）
    const colonTreeMatch = chunk.match(
      /^(主系|副系)\s*[:：]\s*([^、,，→>+/|：:\-—\s]{1,8})\s*[-—–]\s*(.+)$/
    );
    if (colonTreeMatch) {
      const runes = splitRuneList(colonTreeMatch[3]);
      if (runes.length > 0) {
        grouped.push({
          label: `${colonTreeMatch[1]} · ${colonTreeMatch[2]}`,
          isPrimary: colonTreeMatch[1] === '主系',
          runes
        });
      }
      continue;
    }

    // 3. 属性碎片 / 小符文 / 符文碎片：适应之力、护甲、生命值（允许重复，如双适应之力）
    const shardMatch = chunk.match(/^(属性碎片|小符文|符文碎片)\s*[:：]\s*(.+)$/);
    if (shardMatch) {
      const runes = splitRuneList(shardMatch[2], false);
      if (runes.length > 0) {
        grouped.push({
          label: '属性碎片',
          isPrimary: false,
          runes
        });
      }
      continue;
    }

    // 4. 其它短前缀分组，如「基石：余震」「主系：余震、生命源泉」
    const genericMatch = chunk.match(/^([^：:、,，→>+/|]{2,8})\s*[:：]\s*(.+)$/);
    if (genericMatch) {
      const label = genericMatch[1].trim();
      const runes = splitRuneList(genericMatch[2]);
      if (runes.length > 0) {
        grouped.push({
          label,
          isPrimary: label.includes('主系') || label.includes('基石'),
          runes
        });
      }
      continue;
    }

    flatTokens.push(...splitRuneList(chunk));
  }

  if (grouped.length === 0) {
    if (flatTokens.length === 0) return [];
    return [{ label: '', isPrimary: true, runes: flatTokens }];
  }

  if (flatTokens.length > 0) {
    grouped.push({ label: '', isPrimary: false, runes: flatTokens });
  }
  return grouped;
}

/* -------------------------------------------------------------------------- */
/*                                装备名对照                                    */
/* -------------------------------------------------------------------------- */

/** 对照表里的一条装备。 */
export interface ItemIndexEntry {
  id: number;
  name: string;
}

/** 规范化名字 → 装备条目。 */
export type ItemIndex = Map<string, ItemIndexEntry>;

/** 认出来的装备。 */
export interface ItemMatch {
  id: number;
  name: string;
}

/** 建装备对照表 —— 优先保留较小有效 id(召唤师峡谷常规装备通常优先于模式变体)。 */
export function buildItemIndex(entries: ItemIndexEntry[]): ItemIndex {
  const index: ItemIndex = new Map();
  const sorted = [...entries].sort((a, b) => a.id - b.id);
  for (const entry of sorted) {
    if (!Number.isInteger(entry.id) || entry.id <= 0 || !entry.name) continue;
    const key = normalizeChampionName(entry.name);
    if (!key || index.has(key)) continue;
    index.set(key, entry);
  }
  return index;
}

/**
 * 从一段文字里认出装备。
 *
 * 先整段精确匹配，再按常见分隔符拆段匹配，最后做最长包含匹配(如「核心装：中娅沙漏」→ 中娅沙漏)。
 */
export function matchItem(label: string, index: ItemIndex): ItemMatch | null {
  const text = cleanItem(label);
  if (!text || index.size === 0) return null;

  const normalizedWhole = normalizeChampionName(text);
  const whole = index.get(normalizedWhole);
  if (whole) return { id: whole.id, name: whole.name };

  const segments: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (!SEPARATORS.has(text[i])) continue;
    if (i > start) segments.push(text.slice(start, i));
    start = i + 1;
  }
  if (start < text.length) segments.push(text.slice(start));

  for (const seg of segments) {
    const hit = index.get(normalizeChampionName(seg));
    if (hit) return { id: hit.id, name: hit.name };
  }

  // 最长子串兜底(限定至少 2 个字符，避免单字误匹配)
  let best: ItemIndexEntry | null = null;
  let bestLen = 1;
  for (const [key, entry] of index) {
    if (key.length > bestLen && normalizedWhole.includes(key)) {
      best = entry;
      bestLen = key.length;
    }
  }
  return best ? { id: best.id, name: best.name } : null;
}
