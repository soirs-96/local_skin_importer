import { describe, expect, it } from 'vitest';
import {
  bpToPercent,
  formatGamesCount,
  formatGuidePercent,
  guideLaneLabel,
  inferStyleIdFromPerkId,
  normalizeRoleToGuideLane,
  resolveFlashOrder,
  skillNumToKey,
  stripLolHtml
} from '../championGuide';
import { parseLcuIconUrl, lcuIconUrl } from '../icons';
import { parseRuneGroups } from '../recommendation';

describe('championGuide shared helpers', () => {
  it('正确归一化各种位置别名到攻略分路', () => {
    expect(normalizeRoleToGuideLane('TOP')).toBe('top');
    expect(normalizeRoleToGuideLane('JUNGLE')).toBe('jungle');
    expect(normalizeRoleToGuideLane('MIDDLE')).toBe('mid');
    expect(normalizeRoleToGuideLane('BOTTOM')).toBe('bottom');
    expect(normalizeRoleToGuideLane('adc')).toBe('bottom');
    expect(normalizeRoleToGuideLane('UTILITY')).toBe('support');
    expect(normalizeRoleToGuideLane('辅助')).toBe('support');
    expect(normalizeRoleToGuideLane('')).toBeNull();
  });

  it('分路中文标签与万分比格式化', () => {
    expect(guideLaneLabel('bottom')).toBe('下路');
    expect(guideLaneLabel('support')).toBe('辅助');
    expect(bpToPercent('4762')).toBe(47.62);
    expect(formatGuidePercent(47.62)).toBe('47.62%');
    expect(formatGuidePercent(0)).toBe('—');
    expect(formatGamesCount(108843)).toBe('108,843 局');
  });

  it('resolveFlashOrder 保留玩家闪现 D/F 习惯', () => {
    // 玩家当前 F 键是闪现(4) → 换屏障(21)+闪现(4) 时保持闪现在 F(第2位)
    expect(resolveFlashOrder([4, 21], 14, 4)).toEqual([21, 4]);
    // 玩家当前 D 键是闪现(4) → 换虚弱(3)+闪现(4) 时保持闪现在 D(第1位)
    expect(resolveFlashOrder([3, 4], 4, 7)).toEqual([4, 3]);
    // 目标组合不含闪现时保持原序
    expect(resolveFlashOrder([12, 14], 4, 14)).toEqual([12, 14]);
  });

  it('从符文 ID 反推所属主/副系 ID', () => {
    expect(inferStyleIdFromPerkId(8008)).toBe(8000); // 致命节奏 -> 精密
    expect(inferStyleIdFromPerkId(8304)).toBe(8300); // 神奇之鞋 -> 启迪
    expect(inferStyleIdFromPerkId(8437)).toBe(8400); // 不灭之握 -> 坚决
    expect(inferStyleIdFromPerkId(8112)).toBe(8100); // 电刑 -> 主宰
    expect(inferStyleIdFromPerkId(8214)).toBe(8200); // 艾黎 -> 巫术
  });

  it('清洗 Riot/腾讯 HTML 富文本标签', () => {
    const raw =
      "攻击附带 <lol-uikit-tooltipped-keyword key='x'><font color='#48C4B7'>额外自适应伤害</font></lol-uikit-tooltipped-keyword>%i:scaleAS%<br>第二行";
    expect(stripLolHtml(raw)).toBe('攻击附带 额外自适应伤害\n第二行');
  });

  it('技能编号 1-4 映射 Q/W/E/R', () => {
    expect(skillNumToKey('1')).toBe('Q');
    expect(skillNumToKey('2')).toBe('W');
    expect(skillNumToKey('3')).toBe('E');
    expect(skillNumToKey('4')).toBe('R');
    expect(skillNumToKey('9')).toBeNull();
  });

  it('lcuicon 协议支持 perk 与 spell 图标', () => {
    expect(lcuIconUrl('perk', 8008)).toBe('lcuicon://perk/8008.png');
    expect(lcuIconUrl('spell', 4)).toBe('lcuicon://spell/4.png');
    expect(parseLcuIconUrl('lcuicon://perk/8008.png')).toEqual({ kind: 'perk', id: 8008 });
    expect(parseLcuIconUrl('lcuicon://spell/4.png')).toEqual({ kind: 'spell', id: 4 });
  });

  it('parseRuneGroups 正确拆分「主系·精密-强攻：凯旋、传说：欢欣」', () => {
    const groups = parseRuneGroups({
      title: '核心天赋',
      kind: 'items',
      items: ['主系精密-强攻：凯旋、传说：欢欣、致命一击；副系启迪：神奇之鞋、饼干配送'],
      text: ''
    });
    expect(groups[0]).toEqual({
      label: '主系 · 精密',
      isPrimary: true,
      runes: ['强攻', '凯旋', '传说：欢欣', '致命一击']
    });
    expect(groups[1]).toEqual({
      label: '副系 · 启迪',
      isPrimary: false,
      runes: ['神奇之鞋', '饼干配送']
    });
  });
});
