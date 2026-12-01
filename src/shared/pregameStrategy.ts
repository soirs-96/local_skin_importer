/**
 * 选人房「战前赢法思路」生成器（纯函数，零副作用）。
 *
 * 目标：基于我方 5 名队友的分配位置、近期表现分与连胜状态，输出一句积极、
 * 可落地的 BP / 打法建议发到选人房队聊 —— 绝不点名连败或低分队友，避免开局炸心态。
 */

export type StrategyRole = 'TOP' | 'JUNGLE' | 'MID' | 'ADC' | 'SUPPORT' | '';

export interface StrategyAllyInput {
  name: string;
  roleLabel?: string;
  scoreNumeric: number | null;
  isCarry: boolean;
  isSelf: boolean;
  /** 正向连胜场次（>= 3 才展示；不纳入连败信息） */
  winStreak?: number;
}

export interface PregameStrategyResult {
  /** 本局核心定位摘要（UI 胶囊展示用，如「保下路大核」「帮打野控节奏」） */
  headline: string;
  /** 可直接发到选人房队聊的单条精简建议（约 60~95 字） */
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

interface ScoredAlly {
  name: string;
  role: StrategyRole;
  score: number;
  isCarry: boolean;
  winStreak: number;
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

/**
 * 生成面向队友的积极「战前赢法建议」。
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
      winStreak: a.winStreak ?? 0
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

  const top1 = scored[0];
  const top2 = scored[1] ?? null;

  // 双核判定：前两名都显著高于均分（或都是大腿/连胜）且分差很小
  const top1Strong =
    top1.isCarry || top1.winStreak >= 3 || top1.score - avg >= 0.35 || (top2 !== null && top1.score - top2.score >= 0.45);
  const top2Strong =
    top2 !== null &&
    (top2.isCarry || top2.winStreak >= 3 || top2.score - avg >= 0.3) &&
    top1.score - top2.score <= 0.35;

  if (top1Strong && top2Strong && top2 && top1.role && top2.role && top1.role !== top2.role) {
    const key = pairKey(top1.role, top2.role);
    const pairDesc = `${ROLE_SHORT_LABEL[top1.role]}${formatHighlightTag(top1)}、${ROLE_SHORT_LABEL[top2.role]}${formatHighlightTag(top2)}`;

    if (key === 'JUNGLE+MID') {
      return {
        headline: '中野双核带节奏',
        message: `【战前思路】本局中野状态拉满（${pairDesc}），上下路尽量稳住线权随时支援河道，前期围绕巢虫和先锋打联动节奏！`,
        hasData: true
      };
    }
    if (key === 'ADC+SUPPORT') {
      return {
        headline: '下路双人组发力',
        message: `【战前思路】本局下路双人组火力很强（${pairDesc}），打野可以多往下半区靠控小龙，上中补前排和控制，打正面团非常稳！`,
        hasData: true
      };
    }
    if (key === 'JUNGLE+TOP') {
      return {
        headline: '上野联动控资源',
        message: `【战前思路】本局上野压制力很足（${pairDesc}），可以围绕上半区控巢虫/先锋撕开缺口，中下稳健发育补足团战输出！`,
        hasData: true
      };
    }
    if (key === 'ADC+JUNGLE') {
      return {
        headline: '野核控龙保下路',
        message: `【战前思路】本局野射双核状态在线（${pairDesc}），辅助优先选保护或强开保排，中上多看河道支援，控好小龙打团稳赢！`,
        hasData: true
      };
    }
    return {
      headline: '双核发力打团',
      message: `【战前思路】本局双核状态很在线（${pairDesc}），其余位置多补点前排开团和控制保护，团战围绕双核打非常舒服！`,
      hasData: true
    };
  }

  // 单核判定：按最强位置给出针对性 BP 与协作思路
  if (top1Strong) {
    const tag = formatHighlightTag(top1);
    switch (top1.role) {
      case 'ADC':
        return {
          headline: '保下路大核',
          message: `【战前思路】本局下路大腿状态很火（${tag}），辅助可以优先选保护型软辅或保排硬辅，中上野多帮下路控小龙、团战保AD输出就能赢！`,
          hasData: true
        };
      case 'JUNGLE':
        return {
          headline: '帮打野做节奏',
          message: `【战前思路】本局打野节奏核心很强（${tag}），中上可以多拿有线权/好支援的英雄，辅助多跟打野做河道视野和入侵控资源，帮打野把节奏滚起来！`,
          hasData: true
        };
      case 'MID':
        return {
          headline: '围绕中核联动',
          message: `【战前思路】本局中路核心状态在线（${tag}），打野可以多帮中路抢线权、一起游走控巢虫和小龙，边路稳住发育等中野辐射节奏！`,
          hasData: true
        };
      case 'TOP':
        return {
          headline: '养上路打边线',
          message: `【战前思路】本局上路压制力很强（${tag}），打野上半区多反蹲帮拿巢虫建立边线优势，中下稳健拿线权防越塔，中期打单带或先锋推进！`,
          hasData: true
        };
      case 'SUPPORT':
        return {
          headline: '跟辅助打控图',
          message: `【战前思路】本局辅助开团与游走意识很强（${tag}），AD 可以拿好配合打线权的英雄，中野多跟辅助联动做视野抓人，靠节奏控图赢团！`,
          hasData: true
        };
      default:
        return {
          headline: '围绕核心打团',
          message: `【战前思路】本局 ${tag} 近期状态很在线，大家 BP 可以多补点控制和前排保护，团战围绕核心打正面非常稳！`,
          hasData: true
        };
    }
  }

  // 全队分数接近：给稳健协作建议
  return {
    headline: '全队均衡协作',
    message: `【战前思路】我方整体状态很均衡（均分 ${avg.toFixed(1)}），大家正常拿熟练英雄，补齐前排开团与持续输出，稳住前期对线、中期围绕资源打团就能赢！`,
    hasData: true
  };
}
