/**
 * 选人房「各位置自主快捷发言」内置话术与纯函数管理逻辑。
 *
 * 每个位置内置 4 条贴近实战的话术，同时支持用户自由增删改、恢复默认并持久化到本地存储。
 */

export type QuickPhraseRole = 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUPPORT';

export interface QuickPhraseItem {
  id: string;
  /** 按钮上显示的短标签（如「激进打线」「游走跟野」） */
  label: string;
  /** 点击后实际发送到选人房队聊的完整话术 */
  text: string;
  /** 是否内置默认项 */
  builtIn?: boolean;
}

export type RoleQuickPhraseMap = Record<QuickPhraseRole, QuickPhraseItem[]>;

export interface QuickPhraseRoleMeta {
  role: QuickPhraseRole;
  label: string;
  short: string;
}

export const QUICK_PHRASE_ROLES: readonly QuickPhraseRoleMeta[] = [
  { role: 'TOP', label: '上单', short: '上' },
  { role: 'JUNGLE', label: '打野', short: '野' },
  { role: 'MID', label: '中单', short: '中' },
  { role: 'ADC', label: '射手', short: '射' },
  { role: 'SUPPORT', label: '辅助', short: '辅' }
] as const;

export const MAX_PHRASES_PER_ROLE = 10;

export const DEFAULT_ROLE_QUICK_PHRASES: Readonly<RoleQuickPhraseMap> = {
  ADC: [
    {
      id: 'adc-aggressive',
      label: '打法激进压线',
      text: '【射手沟通】我打法比较激进，喜欢抢线找机会对拼压制，辅助可以拿硬辅或强势消耗跟我一起打压线！',
      builtIn: true
    },
    {
      id: 'adc-steady',
      label: '平稳发育打团',
      text: '【射手沟通】我比较喜欢平稳发育等装备打团，对线稳住补刀少硬拼，辅助保我发育或去游走都可以~',
      builtIn: true
    },
    {
      id: 'adc-protect',
      label: '大核求保排',
      text: '【射手沟通】这把准备拿后期大核，辅助有软辅或保排硬辅的话团战输出拉满，前期稳住就行！',
      builtIn: true
    },
    {
      id: 'adc-self-peel',
      label: '有自保可放养',
      text: '【射手沟通】我会拿带位移/自保能力的射手，辅助前期可以放心跟打野去游走控资源，我下路能抗压！',
      builtIn: true
    }
  ],
  SUPPORT: [
    {
      id: 'sup-roam',
      label: '游走跟野拿资源',
      text: '【辅助沟通】我喜欢支援打野做视野和游走拿资源，射手最好选有自保或抗压能力的英雄，放心我也会看下路！',
      builtIn: true
    },
    {
      id: 'sup-peel',
      label: '贴身保排打团',
      text: '【辅助沟通】这把我会重点保下路对线和团战输出，射手放心拿后期大核打伤害就行！',
      builtIn: true
    },
    {
      id: 'sup-engage',
      label: '硬辅激进开团',
      text: '【辅助沟通】我习惯拿硬辅找机会先手开团，对线抢2级就能打，队友看我先手直接跟输出！',
      builtIn: true
    },
    {
      id: 'sup-vision',
      label: '控图优先视野',
      text: '【辅助沟通】前期我会优先做好河道和小龙区视野，中野想入侵或控龙提前打信号，我第一时间靠！',
      builtIn: true
    }
  ],
  JUNGLE: [
    {
      id: 'jg-objective',
      label: '控巢虫小龙节奏',
      text: '【打野沟通】我前期主打控巢虫和小龙节奏，线上尽量保持血量和线权，河道打架第一时间支援！',
      builtIn: true
    },
    {
      id: 'jg-bot',
      label: '主抓下半区',
      text: '【打野沟通】这把我会多往下半区刷帮下路建立优势控小龙，上路稳住抗压防对面抓就行！',
      builtIn: true
    },
    {
      id: 'jg-top',
      label: '主抓上半区',
      text: '【打野沟通】这把重点照顾上中打上半区控巢虫先锋，下路稳住补刀防越塔！',
      builtIn: true
    },
    {
      id: 'jg-farm6',
      label: '刷野到6发力',
      text: '【打野沟通】我前6级偏重刷野发育，线上前期稳住别压太深，6级带大招马上来帮大家打开局面！',
      builtIn: true
    }
  ],
  MID: [
    {
      id: 'mid-roam',
      label: '推线支援游走',
      text: '【中单沟通】我喜欢拿推线快好支援的英雄，打野控河蟹/巢虫随时叫我，我第一时间靠河道！',
      builtIn: true
    },
    {
      id: 'mid-scale',
      label: '稳健发育打团',
      text: '【中单沟通】这把偏发育打中后期团战，前期先稳住对线少硬拼，打野注意反蹲就行~',
      builtIn: true
    },
    {
      id: 'mid-aggro',
      label: '对线压制单杀',
      text: '【中单沟通】我对线打法偏激进会抢线压制，打野可以多来看中路反蹲或越塔，容易打出突破口！',
      builtIn: true
    },
    {
      id: 'mid-utility',
      label: '功能控制兜底',
      text: '【中单沟通】这把可以补带控制的功能性中单，对线打赢血赚劣势不亏，打团给控制帮队友打输出！',
      builtIn: true
    }
  ],
  TOP: [
    {
      id: 'top-tank',
      label: '抗压功能开团',
      text: '【上单沟通】我可以选抗压/开团功能前排，对线打赢血赚劣势不亏，打野放心多帮中下控小龙！',
      builtIn: true
    },
    {
      id: 'top-aggro',
      label: '强势压线对拼',
      text: '【上单沟通】我上路打法偏激进会抢线压制，打野可以多来看上半区控巢虫和反蹲！',
      builtIn: true
    },
    {
      id: 'top-split',
      label: '单带边线牵制',
      text: '【上单沟通】这把准备拿单带战士，中期我带边线牵制，队友注意看我位置顺势控大小龙！',
      builtIn: true
    },
    {
      id: 'top-tp',
      label: '留TP支援下路',
      text: '【上单沟通】我会留好传送关注下路和河道团，下路可以提前在草丛放眼方便我绕后支援！',
      builtIn: true
    }
  ]
};

export function createDefaultRoleQuickPhrases(): RoleQuickPhraseMap {
  return {
    TOP: DEFAULT_ROLE_QUICK_PHRASES.TOP.map((x) => ({ ...x })),
    JUNGLE: DEFAULT_ROLE_QUICK_PHRASES.JUNGLE.map((x) => ({ ...x })),
    MID: DEFAULT_ROLE_QUICK_PHRASES.MID.map((x) => ({ ...x })),
    ADC: DEFAULT_ROLE_QUICK_PHRASES.ADC.map((x) => ({ ...x })),
    SUPPORT: DEFAULT_ROLE_QUICK_PHRASES.SUPPORT.map((x) => ({ ...x }))
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizePhraseList(rawList: unknown): QuickPhraseItem[] | null {
  if (!Array.isArray(rawList)) return null;
  const out: QuickPhraseItem[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 14) : '';
    const text = typeof item.text === 'string' ? item.text.trim().slice(0, 180) : '';
    if (!id || !label || !text || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label,
      text,
      ...(item.builtIn === true ? { builtIn: true } : {})
    });
    if (out.length >= MAX_PHRASES_PER_ROLE) break;
  }
  return out;
}

/**
 * 容错反序列化本地持久化的话术配置。
 * 若某个位置缺失或损坏，自动回退为该位置的内置默认话术（若用户主动清空则允许为空数组）。
 */
export function normalizeStoredQuickPhrases(raw: unknown): RoleQuickPhraseMap {
  const defaults = createDefaultRoleQuickPhrases();
  if (!isRecord(raw)) return defaults;

  for (const meta of QUICK_PHRASE_ROLES) {
    const parsed = sanitizePhraseList(raw[meta.role]);
    if (parsed !== null) {
      defaults[meta.role] = parsed;
    }
  }
  return defaults;
}

export function addQuickPhrase(
  map: RoleQuickPhraseMap,
  role: QuickPhraseRole,
  label: string,
  text: string,
  id?: string
): RoleQuickPhraseMap {
  const cleanLabel = label.trim().slice(0, 14);
  const cleanText = text.trim().slice(0, 180);
  if (!cleanLabel || !cleanText) return map;
  const current = map[role] ?? [];
  if (current.length >= MAX_PHRASES_PER_ROLE) return map;
  const nextItem: QuickPhraseItem = {
    id: id?.trim() || `custom-${role.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: cleanLabel,
    text: cleanText
  };
  return {
    ...map,
    [role]: [...current, nextItem]
  };
}

export function updateQuickPhrase(
  map: RoleQuickPhraseMap,
  role: QuickPhraseRole,
  id: string,
  label: string,
  text: string
): RoleQuickPhraseMap {
  const cleanLabel = label.trim().slice(0, 14);
  const cleanText = text.trim().slice(0, 180);
  if (!cleanLabel || !cleanText) return map;
  return {
    ...map,
    [role]: (map[role] ?? []).map((item) =>
      item.id === id ? { ...item, label: cleanLabel, text: cleanText } : item
    )
  };
}

export function removeQuickPhrase(
  map: RoleQuickPhraseMap,
  role: QuickPhraseRole,
  id: string
): RoleQuickPhraseMap {
  return {
    ...map,
    [role]: (map[role] ?? []).filter((item) => item.id !== id)
  };
}

export function resetRoleQuickPhrases(
  map: RoleQuickPhraseMap,
  role: QuickPhraseRole
): RoleQuickPhraseMap {
  return {
    ...map,
    [role]: DEFAULT_ROLE_QUICK_PHRASES[role].map((x) => ({ ...x }))
  };
}
