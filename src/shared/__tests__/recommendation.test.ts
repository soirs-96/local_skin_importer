import { describe, expect, it } from 'vitest';
import {
  buildChampionIndex,
  buildItemIndex,
  extractChampionEntries,
  matchChampion,
  matchItem,
  normalizeChampionName,
  parseRecommendation,
  parseRuneGroups
} from '../recommendation';

/** AI 正常返回的那份 —— 五个固定小节。 */
const SAMPLE = [
  '## 主推英雄',
  '- 千珏',
  '- 佛耶戈',
  '',
  '## 备选英雄',
  '- 盲僧',
  '',
  '## 核心天赋',
  '- 强攻系',
  '- 致命节奏',
  '',
  '## 出装思路',
  '- 风暴聚合',
  '- 中娅沙漏',
  '',
  '## 思路说明',
  '对方有阿卡丽,需要位移或者稳定控制。'
].join('\n');

describe('parseRecommendation', () => {
  it('五个小节各占一块', () => {
    const parsed = parseRecommendation(SAMPLE);
    expect(parsed.sections.map((s) => s.title)).toEqual([
      '主推英雄',
      '备选英雄',
      '核心天赋',
      '出装思路',
      '思路说明'
    ]);
  });

  it('英雄段和清单段分开记', () => {
    const parsed = parseRecommendation(SAMPLE);
    expect(parsed.sections[0].kind).toBe('champions');
    expect(parsed.sections[0].items).toEqual(['千珏', '佛耶戈']);
    expect(parsed.sections[2].kind).toBe('items');
    expect(parsed.sections[2].items).toEqual(['强攻系', '致命节奏']);
  });

  it('正文段落归到文字里', () => {
    const parsed = parseRecommendation(SAMPLE);
    expect(parsed.sections[4].kind).toBe('text');
    expect(parsed.sections[4].text).toContain('阿卡丽');
  });

  it('列表项里的 markdown 强调去掉 —— 面板上摆的是纯文本', () => {
    const parsed = parseRecommendation('## 主推英雄\n- **千珏**\n- `佛耶戈`');
    expect(parsed.sections[0].items).toEqual(['千珏', '佛耶戈']);
  });

  it('降级模式也拆得开 —— 认不出的标题按结构定类型', () => {
    const parsed = parseRecommendation(
      ['# 推荐(降级模式)', '⚠️ LLM 响应不完整', '', '## 我方', '- 安妮 (位置:中单)'].join('\n')
    );
    expect(parsed.title).toBe('推荐(降级模式)');
    expect(parsed.preamble).toContain('LLM 响应不完整');
    expect(parsed.sections[0].title).toBe('我方');
    expect(parsed.sections[0].kind).toBe('items');
    expect(parsed.sections[0].items).toEqual(['安妮 (位置:中单)']);
  });

  it('空输入不炸', () => {
    const parsed = parseRecommendation('');
    expect(parsed.sections).toEqual([]);
    expect(parsed.title).toBe('');
  });

  it('标题多两个字也认得 —— AI 常写成「主推英雄推荐」', () => {
    const parsed = parseRecommendation('## 主推英雄推荐\n- 千珏');
    expect(parsed.sections[0].kind).toBe('champions');
  });

  it('段标题写成三级标题也认得', () => {
    const parsed = parseRecommendation('### 备选英雄\n- 蔚');
    expect(parsed.sections[0].title).toBe('备选英雄');
    expect(parsed.sections[0].kind).toBe('champions');
  });
});

describe('normalizeChampionName', () => {
  it('撇号和空格都不算数 —— 同一个英雄归到同一个键', () => {
    expect(normalizeChampionName("Kai'Sa")).toBe('kaisa');
    expect(normalizeChampionName('Kai Sa')).toBe('kaisa');
    expect(normalizeChampionName('凯南')).toBe('凯南');
  });
});

describe('buildChampionIndex / matchChampion', () => {
  const index = buildChampionIndex([
    { id: 222, name: '千珏' },
    { id: 111, name: '蔚', nameEn: 'Nautilus' },
    { id: 266, name: '虚空恐惧', nameEn: "Vel'Koz" }
  ]);

  it('中文名认得', () => {
    expect(matchChampion('千珏', index)).toEqual({ id: 222, name: '千珏', note: '' });
  });

  it('英文名也认 —— AI 偶尔写英文', () => {
    expect(matchChampion('Nautilus', index)?.id).toBe(111);
    expect(matchChampion('velkoz', index)?.id).toBe(266);
  });

  it('名字后面带说明时,说明摘出来', () => {
    const hit = matchChampion('千珏(主攻)', index);
    expect(hit?.name).toBe('千珏');
    expect(hit?.note).toBe('(主攻)');
  });

  it('认不出来就 null —— 不硬套一个头像', () => {
    expect(matchChampion('盲僧', index)).toBeNull();
  });

  it('对照表是空的时候也认不出来', () => {
    expect(matchChampion('千珏', new Map())).toBeNull();
  });
});

describe('buildItemIndex / matchItem', () => {
  const index = buildItemIndex([
    { id: 3157, name: '中娅沙漏' },
    { id: 3089, name: '灭世者的死亡之帽' },
    { id: 3118, name: '残疫' },
    { id: 6655, name: '卢登的配枪' },
    // 重名装备保留更小 ID（标准召唤师峡谷件优先于特殊模式副本）
    { id: 93157, name: '中娅沙漏' }
  ]);

  it('精确匹配中文装备名并保留最小 ID', () => {
    expect(matchItem('中娅沙漏', index)).toEqual({
      id: 3157,
      name: '中娅沙漏'
    });
  });

  it('带前缀说明或括号备注时仍能识别出装备', () => {
    expect(matchItem('核心装：中娅沙漏（保命）', index)?.id).toBe(3157);
    expect(matchItem('第二件 - 灭世者的死亡之帽', index)?.id).toBe(3089);
  });

  it('子串兜底时优先匹配更长的装备名', () => {
    expect(matchItem('前期先出残疫补蓝和冷却', index)?.id).toBe(3118);
  });

  it('认不出来或索引为空时返回 null', () => {
    expect(matchItem('不存在的神话装备', index)).toBeNull();
    expect(matchItem('中娅沙漏', new Map())).toBeNull();
  });
});

describe('extractChampionEntries', () => {
  const index = buildChampionIndex([
    { id: 89, name: '蕾欧娜' },
    { id: 497, name: '洛' },
    { id: 104, name: '格雷福斯' },
    { id: 22, name: '艾希' },
    { id: 245, name: '艾克' },
    { id: 222, name: '千珏' },
    { id: 234, name: '佛耶戈' }
  ]);

  it('带推荐理由的长句不会把敌方英雄或半句话拆成多个推荐英雄', () => {
    const parsed = parseRecommendation(
      [
        '## 主推英雄',
        '**蕾欧娜**。敌方四人中，格雷福斯、艾希均依赖普攻与突进输出，蕾欧娜的多重硬控（Q晕、E定身）克制明显。',
        '',
        '## 备选英雄',
        '- 洛：敌方突进多，我方需要机动开团与保护，R闪魅惑可反打艾克、格雷福斯'
      ].join('\n')
    );

    const primary = extractChampionEntries(parsed.sections[0], index);
    expect(primary).toHaveLength(1);
    expect(primary[0]).toEqual({
      name: '蕾欧娜',
      note: '敌方四人中，格雷福斯、艾希均依赖普攻与突进输出，蕾欧娜的多重硬控（Q晕、E定身）克制明显。',
      championId: 89
    });

    const backup = extractChampionEntries(parsed.sections[1], index);
    expect(backup).toHaveLength(1);
    expect(backup[0]).toEqual({
      name: '洛',
      note: '敌方突进多，我方需要机动开团与保护，R闪魅惑可反打艾克、格雷福斯',
      championId: 497
    });
  });

  it('纯英雄名顿号/斜杠并列行依然拆成多个英雄', () => {
    const parsed = parseRecommendation('## 主推英雄\n千珏、佛耶戈');
    const entries = extractChampionEntries(parsed.sections[0], index);
    expect(entries.map((e) => e.name)).toEqual(['千珏', '佛耶戈']);
    expect(entries.map((e) => e.championId)).toEqual([222, 234]);
  });
});

describe('parseRuneGroups', () => {
  it('将分号拼接且带 markdown 星号的天赋拆成主系 / 副系 / 属性碎片三组', () => {
    const parsed = parseRecommendation(
      '## 核心天赋\n主系**坚决**: 余震（基石）、生命源泉、骸骨镀层、坚定; 副系**启迪**: 饼干配送、星界洞悉; 属性碎片: 适应之力、护甲、护甲'
    );
    expect(parseRuneGroups(parsed.sections[0])).toEqual([
      {
        label: '主系 · 坚决',
        isPrimary: true,
        runes: ['余震（基石）', '生命源泉', '骸骨镀层', '坚定']
      },
      {
        label: '副系 · 启迪',
        isPrimary: false,
        runes: ['饼干配送', '星界洞悉']
      },
      {
        label: '属性碎片',
        isPrimary: false,
        runes: ['适应之力', '护甲', '护甲']
      }
    ]);
  });

  it('句号分隔的副系与属性碎片也能正确拆开', () => {
    const parsed = parseRecommendation(
      '## 核心天赋\n主系坚决：余震、生命源泉、骸骨镀层、坚定。副系启迪：海克斯科技闪现罗网、星界洞悉。属性碎片：冷却缩减、护甲、生命值。'
    );
    expect(parseRuneGroups(parsed.sections[0])).toEqual([
      {
        label: '主系 · 坚决',
        isPrimary: true,
        runes: ['余震', '生命源泉', '骸骨镀层', '坚定']
      },
      {
        label: '副系 · 启迪',
        isPrimary: false,
        runes: ['海克斯科技闪现罗网', '星界洞悉']
      },
      {
        label: '属性碎片',
        isPrimary: false,
        runes: ['冷却缩减', '护甲', '生命值']
      }
    ]);
  });

  it('简单平铺列表退回单组展示', () => {
    const parsed = parseRecommendation('## 核心天赋\n- 强攻系\n- 致命节奏');
    expect(parseRuneGroups(parsed.sections[0])).toEqual([
      {
        label: '',
        isPrimary: true,
        runes: ['强攻系', '致命节奏']
      }
    ]);
  });
});
