/**
 * 选人房「战前赢法思路」生成器（纯函数，零副作用）。
 *
 * 目标：基于我方 5 名队友的分配位置、近期表现分、连胜与低迷状态，输出一段建设性、
 * 可落地的 BP / 打法思路发到选人房队聊 —— 对强势路点出核心赢法，对状态低迷的分路
 * 仅以「位置」给功能性/抗压稳发育建议（绝不点名嘲讽或暴露具体连败场次），维护队内氛围。
 */

export type StrategyRole = 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUPPORT' | '';

export interface StrategyAllyInput {
  name: string;
  roleLabel?: string;
  scoreNumeric: number | null;
  isCarry: boolean;
  isSelf: boolean;
  /** 正向连胜场次（>= 3 才展示） */
  winStreak?: number;
  /** 连败场次（>= 3 视为近期状态偏低迷，用于提示该分路选功能性/抗压英雄，不直接暴露连败数字） */
  lossStreak?: number;
}

export interface PregameStrategyResult {
  /** 本局核心定位摘要（UI 胶囊展示用，如「保下路大核」「抗压功能打团」） */
  headline: string;
  /** 可直接发到选人房队聊的战术建议 */
  message: string;
  /** 是否已具备足够队友战绩样本（否则为通用均衡建议） */
  hasData: boolean;
}

export function normalizeStrategyRole(roleLabel?: string): StrategyRole {
  const key = (roleLabel ?? '').trim().toUpperCase();
  if (!key) return '';
  if (key === 'TOP' || key.includes('上')) return 'TOP';
  if (key === 'JUNGLE' || key === 'JG' || key.includes('野')) return 'JUNGLE';
  if (key === 'MID' || key === 'MIDDLE' || key.includes('中')) return 'MID';
  if (key === 'ADC' || key === 'BOT' || key === 'BOTTOM' || key.includes('射') || key.includes('下')) {
    return 'ADC';
  }
  if (key === 'SUPPORT' || key === 'UTILITY' || key.includes('辅')) return 'SUPPORT';
  return '';
}

const ROLE_SHORT_LABEL: Record<Exclude<StrategyRole, ''>, string> = {
  TOP: '上单',
  JUNGLE: '打野',
  MID: '中单',
  ADC: '下路',
  SUPPORT: '辅助'
};

const ROLE_LANE_LABEL: Record<Exclude<StrategyRole, ''>, string> = {
  TOP: '上路',
  JUNGLE: '打野',
  MID: '中路',
  ADC: '下路',
  SUPPORT: '辅助'
};

const ROLE_BRIEF_CHAR: Record<Exclude<StrategyRole, ''>, string> = {
  TOP: '上',
  JUNGLE: '野',
  MID: '中',
  ADC: '下',
  SUPPORT: '辅'
};

interface ScoredAlly {
  name: string;
  role: StrategyRole;
  score: number;
  isCarry: boolean;
  winStreak: number;
  lossStreak: number;
}

function formatHighlightTag(ally: ScoredAlly): string {
  const shortName = ally.name.split('#')[0].trim() || ally.name;
  if (ally.winStreak >= 3) {
    return `${shortName} ${ally.winStreak}连胜/${ally.score.toFixed(1)}分`;
  }
  return `${shortName} ${ally.score.toFixed(1)}分`;
}

function pairKey(a: StrategyRole, b: StrategyRole): string {
  return [a, b].sort().join('+');
}

function isSlumpingAlly(ally: ScoredAlly, avg: number, sampleCount: number): boolean {
  if (ally.isCarry || ally.winStreak >= 3) return false;
  if (ally.lossStreak >= 3) return true;
  if (ally.score <= 4.25) return true;
  if (sampleCount >= 3 && avg - ally.score >= 0.55 && ally.score < 4.7) return true;
  return false;
}

const ROLE_DISPLAY_ORDER: Record<Exclude<StrategyRole, ''>, number> = {
  TOP: 0,
  MID: 1,
  JUNGLE: 2,
  ADC: 3,
  SUPPORT: 4
};

function formatSlumpingLanes(slumping: ScoredAlly[]): string {
  const roles = Array.from(
    new Set(
      slumping
        .map((a) => a.role)
        .filter((r): r is Exclude<StrategyRole, ''> => r !== '')
    )
  ).sort((a, b) => ROLE_DISPLAY_ORDER[a] - ROLE_DISPLAY_ORDER[b]);
  if (roles.length === 0) return '部分位置';
  if (roles.length === 1) return ROLE_LANE_LABEL[roles[0]];
  if (roles.length === 2) return `${ROLE_BRIEF_CHAR[roles[0]]}${ROLE_BRIEF_CHAR[roles[1]]}`;
  return roles.slice(0, 3).map((r) => ROLE_BRIEF_CHAR[r]).join('') + '三路';
}

function buildSlumpAddendum(slumping: ScoredAlly[]): string {
  if (slumping.length === 0) return '';
  const lanes = formatSlumpingLanes(slumping);
  const onlySupport = slumping.length === 1 && slumping[0].role === 'SUPPORT';
  if (onlySupport) {
    return '；辅助近期状态稍低迷，优先拿保护软辅或反手功能硬辅稳住对线，打赢血赚、劣势不亏，团战保住核心就行！';
  }
  const onlyJungle = slumping.length === 1 && slumping[0].role === 'JUNGLE';
  if (onlyJungle) {
    return '；打野近期手感稍低迷，可优先拿开团/工具人节奏野稳刷控图，少硬拼多配合优势路打团！';
  }
  return `；${lanes}近期状态稍低迷，建议优先拿带控制的功能性/抗压英雄，对线打赢血赚、劣势稳住发育不亏，靠团战配合赢下比赛！`;
}

function replaceEndingExclamation(base: string, addendum: string): string {
  if (!addendum) return base;
  return base.replace(/[！!。]$/, '') + addendum;
}

function buildSingleSlumpStrategy(slump: ScoredAlly): PregameStrategyResult {
  switch (slump.role) {
    case 'TOP':
      return {
        headline: '上路抗压稳健局',
        message:
          '【战前思路】本局整体均势，上路近期状态稍低迷，可以优先选抗压开团或功能性前排，对线打赢血赚、劣势稳住发育不亏，中下野多围绕小龙打正面团很稳！',
        hasData: true
      };
    case 'MID':
      return {
        headline: '中路功能稳健局',
        message:
          '【战前思路】本局整体均势，中路近期状态稍低迷，建议优先拿清线快、带控制的功能性中单，对线打赢血赚、劣势稳住发育不亏，团战给控制帮队友打输出！',
        hasData: true
      };
    case 'JUNGLE':
      return {
        headline: '打野功能控图局',
        message:
          '【战前思路】本局整体均势，打野近期状态稍低迷，可以优先选带开团的功能型/工具人打野，前期稳刷控图少硬拼，线上多拿线权接应河道打团就很好赢！',
        hasData: true
      };
    case 'ADC':
      return {
        headline: '下路稳发育打团',
        message:
          '【战前思路】本局整体均势，下路近期状态稍低迷，射手可以优先选带自保或功能性开团的英雄稳住补刀，对线打赢血赚、劣势不亏，上中野多打节奏带起团战！',
        hasData: true
      };
    case 'SUPPORT':
      return {
        headline: '辅助保排稳健局',
        message:
          '【战前思路】本局整体均势，辅助近期状态稍低迷，可以优先选操作稳的保护软辅或反手保排硬辅，对线不强开稳住发育，打赢血赚、劣势不亏，团战保好C位就行！',
        hasData: true
      };
    default:
      return {
        headline: '稳健功能打团',
        message:
          '【战前思路】本局整体均势，部分位置近期状态稍低迷，建议优先拿带控制的功能性/抗压英雄，对线打赢血赚、劣势稳住发育不亏，中期抱团打好控制链就能赢！',
        hasData: true
      };
  }
}

/**
 * 生成面向队友的积极、多场景「战前赢法思路」。
 */
export function buildPregameStrategy(
  allies: StrategyAllyInput[],
  allyAvg: number | null
): PregameStrategyResult {
  const scored: ScoredAlly[] = allies
    .filter((a) => a.scoreNumeric !== null && Number.isFinite(a.scoreNumeric))
    .map((a) => ({
      name: a.name,
      role: normalizeStrategyRole(a.roleLabel),
      score: a.scoreNumeric as number,
      isCarry: a.isCarry,
      winStreak: a.winStreak ?? 0,
      lossStreak: a.lossStreak ?? 0
    }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.winStreak !== a.winStreak) return b.winStreak - a.winStreak;
      return Number(b.isCarry) - Number(a.isCarry);
    });

  if (scored.length === 0) {
    return {
      headline: '阵容均衡发育',
      message:
        '【战前思路】大家正常拿顺手英雄，尽量补齐前排开团、控制和持续输出，稳住前期对线、中期围绕巢虫和小龙打团就能赢！',
      hasData: false
    };
  }

  const avg =
    allyAvg !== null && Number.isFinite(allyAvg)
      ? allyAvg
      : Math.round((scored.reduce((s, x) => s + x.score, 0) / scored.length) * 10) / 10;

  const slumping = scored.filter((a) => isSlumpingAlly(a, avg, scored.length));
  const top1 = scored[0];
  const top2 = scored[1] ?? null;

  // 核心判定：自身不能处于低迷态，且显著高于均分/大腿/连胜
  const top1IsSlumping = slumping.includes(top1);
  const top1Strong =
    !top1IsSlumping &&
    (top1.isCarry ||
      top1.winStreak >= 3 ||
      top1.score - avg >= 0.35 ||
      (top2 !== null && top1.score - top2.score >= 0.45 && top1.score >= 4.8));

  const top2Strong =
    top2 !== null &&
    !slumping.includes(top2) &&
    (top2.isCarry || top2.winStreak >= 3 || top2.score - avg >= 0.3) &&
    top1.score - top2.score <= 0.35;

  // 场景 A：全线火热（无低迷路，且均分高或三人以上状态在线）
  const hotCount = scored.filter(
    (a) => a.isCarry || a.winStreak >= 3 || a.score >= 5.3
  ).length;
  if (scored.length >= 3 && slumping.length === 0 && (avg >= 5.4 || hotCount >= 3)) {
    return {
      headline: '全线强势推进',
      message: `【战前思路】我方全员近期状态都很在线（均分 ${avg.toFixed(1)}），三线放心拿熟练强势英雄抢线权，打野围绕巢虫和小龙滚雪球，前期把节奏打出来直接接管比赛！`,
      hasData: true
    };
  }

  // 场景 B：多路低迷且缺乏大腿核心 → 全队抗压功能团战思路
  if (!top1Strong && (slumping.length >= 2 || (scored.length >= 3 && avg <= 4.3))) {
    const slumpText = formatSlumpingLanes(slumping);
    return {
      headline: '抗压功能打团',
      message: `【战前思路】本局${slumpText}近期状态偏低迷，建议优先选带控制或保护的功能性/抗压英雄，前期稳住发育少硬拼，对线打赢血赚、劣势不亏，靠中期抱团开团稳赢团战！`,
      hasData: true
    };
  }

  // 场景 C：双核发力（覆盖全部 10 种位置组合，并兼顾其余低迷路的稳健提示）
  if (top1Strong && top2Strong && top2 && top1.role && top2.role && top1.role !== top2.role) {
    const key = pairKey(top1.role, top2.role);
    const pairDesc = `${ROLE_SHORT_LABEL[top1.role]}${formatHighlightTag(top1)}、${ROLE_SHORT_LABEL[top2.role]}${formatHighlightTag(top2)}`;
    const otherSlumping = slumping.filter((a) => a !== top1 && a !== top2);
    const addendum = buildSlumpAddendum(otherSlumping);

    let headline = '双核发力打团';
    let base = `【战前思路】本局双核状态很在线（${pairDesc}），其余位置多补点前排开团和控制保护，团战围绕双核打非常舒服！`;

    switch (key) {
      case 'JUNGLE+MID':
        headline = '中野双核带节奏';
        base = `【战前思路】本局中野状态拉满（${pairDesc}），上下路尽量稳住线权随时支援河道，前期围绕巢虫和先锋打联动节奏！`;
        break;
      case 'ADC+SUPPORT':
        headline = '下路双人组发力';
        base = `【战前思路】本局下路双人组火力很强（${pairDesc}），打野多往下半区靠控小龙，上中补前排和控制，打正面团非常稳！`;
        break;
      case 'JUNGLE+TOP':
        headline = '上野联动控资源';
        base = `【战前思路】本局上野压制力很足（${pairDesc}），可以围绕上半区控巢虫/先锋撕开缺口，中下稳健发育补足团战输出！`;
        break;
      case 'ADC+JUNGLE':
        headline = '野射双核控龙';
        base = `【战前思路】本局野射双核状态在线（${pairDesc}），辅助优先选保护或强开保排，中上多看河道支援，控好小龙打团稳赢！`;
        break;
      case 'MID+TOP':
        headline = '上中双核压制';
        base = `【战前思路】本局上中双核压制力很强（${pairDesc}），打野可以多围绕上半区控巢虫先锋滚雪球，下路稳住发育防越塔，打正面团非常轻松！`;
        break;
      case 'ADC+MID':
        headline = '双C火力拉满';
        base = `【战前思路】本局中下双C火力拉满（${pairDesc}），上野辅多补前排开团和反手保护，前排顶住给双C输出环境稳赢！`;
        break;
      case 'JUNGLE+SUPPORT':
        headline = '野辅联动控图';
        base = `【战前思路】本局野辅节奏核心很强（${pairDesc}），三线多拿好配合的英雄随时接应河道，靠视野和游走控死资源赢团！`;
        break;
      case 'MID+SUPPORT':
        headline = '中辅联动游走';
        base = `【战前思路】本局中辅联动状态在线（${pairDesc}），中路抢线权配合辅助控河道视野辐射上下路，打野顺势控龙滚节奏！`;
        break;
      case 'ADC+TOP':
        headline = '上下双核牵制';
        base = `【战前思路】本局上下两路核心火力很足（${pairDesc}），打野灵活帮优势路控资源，中辅补足开团和保排，分推和团战都好打！`;
        break;
      case 'SUPPORT+TOP':
        headline = '上辅开团控场';
        base = `【战前思路】本局上辅开团控场能力很强（${pairDesc}），中下放心拿高输出英雄，中期靠上辅先手控场打正面团稳赢！`;
        break;
    }

    return {
      headline,
      message: replaceEndingExclamation(base, addendum),
      hasData: true
    };
  }

  // 场景 D：单核发力（若同时有其他分路低迷，顺带给出功能性/抗压稳发育建议）
  if (top1Strong) {
    const tag = formatHighlightTag(top1);
    const otherSlumping = slumping.filter((a) => a !== top1);
    const addendum = buildSlumpAddendum(otherSlumping);

    let headline = '围绕核心打团';
    let base = `【战前思路】本局 ${tag} 近期状态很在线，大家 BP 可以多补点控制和前排保护，团战围绕核心打正面非常稳！`;

    switch (top1.role) {
      case 'ADC':
        headline = '保下路大核';
        base = `【战前思路】本局下路大腿状态很火（${tag}），辅助可以优先选保护型软辅或保排硬辅，中上野多帮下路控小龙、团战保AD输出就能赢！`;
        break;
      case 'JUNGLE':
        headline = '帮打野做节奏';
        base = `【战前思路】本局打野节奏核心很强（${tag}），中上可以多拿有线权/好支援的英雄，辅助多跟打野做河道视野和入侵控资源，帮打野把节奏滚起来！`;
        break;
      case 'MID':
        headline = '围绕中核联动';
        base = `【战前思路】本局中路核心状态在线（${tag}），打野可以多帮中路抢线权、一起游走控巢虫和小龙，边路稳住发育等中野辐射节奏！`;
        break;
      case 'TOP':
        headline = '养上路打边线';
        base = `【战前思路】本局上路压制力很强（${tag}），打野上半区多反蹲帮拿巢虫建立边线优势，中下稳健拿线权防越塔，中期打单带或先锋推进！`;
        break;
      case 'SUPPORT':
        headline = '跟辅助打控图';
        base = `【战前思路】本局辅助开团与游走意识很强（${tag}），AD 可以拿好配合打线权的英雄，中野多跟辅助联动做视野抓人，靠节奏控图赢团！`;
        break;
    }

    return {
      headline,
      message: replaceEndingExclamation(base, addendum),
      hasData: true
    };
  }

  // 场景 E：整体均势但单路状态偏低迷
  if (slumping.length === 1) {
    return buildSingleSlumpStrategy(slumping[0]);
  }

  // 场景 F：全队分数接近，无明显短板
  return {
    headline: '全队均衡协作',
    message: `【战前思路】我方整体状态很均衡（均分 ${avg.toFixed(1)}），大家正常拿熟练英雄，补齐前排开团与持续输出，稳住前期对线、中期围绕资源打团就能赢！`,
    hasData: true
  };
}
