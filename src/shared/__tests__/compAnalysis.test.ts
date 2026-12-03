import { describe, expect, it } from 'vitest';
import {
  buildCompKey,
  classifyCompTrend,
  extractCompWinRates,
  parseCompAnalysis,
  validateCompAnalysis
} from '../compAnalysis';

const SAMPLE_MD = `## 胜率波动
前期(0-15m)：44% | 中期(15-25m)：52% | 后期(25m+)：62%
敌方前期野辅节奏更凶，我方 25 分钟后大核接管团战。

## 前期思路
- 下路稳住补刀不给泰坦先手角度，打野优先控巢虫避免强接 3v3。
- 中路推线配合打野守住野区视野，防止佛耶戈入侵滚雪球。

## 中期思路
- 围绕金克丝两件套与小龙听牌团发力，优先清线抢河道视野。
- 奥恩先手开团或反手打断敌方进场，避免被辛德拉远距离消耗。

## 后期思路
- 大龙视野拉满打正面 5v5，全员保护金克丝拉扯触发罪恶快感收割。
- 逼敌方先交位移后再由奥恩与娜美大招衔接控场。

## 胜负手
- 重点防备泰坦闪现 R 强开与佛耶戈捡魂连斩。
- 你使用娜美，团战大招尽量留作反手打断敌方冲阵并保好 AD。`;

describe('compAnalysis shared parser', () => {
  it('builds order-independent normalized compKey for same teams', () => {
    const k1 = buildCompKey({
      gameMode: '5v5 单双排',
      allyChampions: ['金克丝', '奥恩', '盲僧', '阿狸', '娜美'],
      enemyChampions: ['剑魔', '泰坦', '卡莎', '辛德拉', '佛耶戈'],
      myChampion: '娜美'
    });
    const k2 = buildCompKey({
      gameMode: '5v5 单双排',
      allyChampions: ['娜美', '阿狸', '盲僧', '奥恩', '金克丝'],
      enemyChampions: ['佛耶戈', '辛德拉', '卡莎', '泰坦', '剑魔'],
      myChampion: '娜美'
    });
    expect(k1).toBe(k2);
  });

  it('extracts winRates from standard and variant formats and clamps outliers', () => {
    expect(extractCompWinRates('前期(0-15m)：44% | 中期(15-25m)：52% | 后期(25m+)：62%')).toEqual({
      early: 44,
      mid: 52,
      late: 62
    });

    expect(
      extractCompWinRates('- 前期：我方 95% vs 敌方 5%\n- 中期：我方 50% vs 敌方 50%\n- 后期：我方 5% vs 敌方 95%')
    ).toEqual({
      early: 85,
      mid: 50,
      late: 15
    });
  });

  it('classifies early / mid / late / balanced power trends', () => {
    expect(classifyCompTrend({ early: 44, mid: 52, late: 62 })).toBe('late');
    expect(classifyCompTrend({ early: 61, mid: 53, late: 45 })).toBe('early');
    expect(classifyCompTrend({ early: 47, mid: 58, late: 50 })).toBe('mid');
    expect(classifyCompTrend({ early: 49, mid: 51, late: 52 })).toBe('balanced');
  });

  it('parses full 5-section markdown cleanly and validates true', () => {
    const parsed = parseCompAnalysis(SAMPLE_MD);
    expect(parsed.winRates).toEqual({ early: 44, mid: 52, late: 62 });
    expect(parsed.trend).toBe('late');
    expect(parsed.summary).toContain('大核接管团战');
    expect(parsed.stages.map((s) => s.points.length)).toEqual([2, 2, 2]);
    expect(parsed.keyPoints).toHaveLength(2);
    expect(validateCompAnalysis(parsed)).toBe(true);
  });
});
