import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/test-user-data' }
}));

import {
  buildGuideTierList,
  buildRunePageName,
  extractJsObjectJson,
  parseLcuPerkStyles,
  parseTencentChampionDetail,
  parseTencentChampionRank,
  parseTencentHeroList,
  parseTencentItems,
  parseTencentRuneList
} from '../championGuide';
import { DEFAULT_RUNE_TREES } from '../../../shared/championGuide';
import { parseLcuItems } from '../staticData';

describe('Tencent champion guide parsers', () => {
  it('extractJsObjectJson 可从带尾注的腾讯 JS 文件中提取 JSON', () => {
    const raw = 'var CHAMPION_DETAIL_81={"status":"0","gameVer":"16.23"};/* |xGv00|abc */';
    expect(extractJsObjectJson(raw)).toEqual({ status: '0', gameVer: '16.23' });
  });

  it('完整解析 EZ(81) 下路符文/技能/加点/出装/克制', () => {
    const rank = parseTencentChampionRank({
      gameVer: '16.23',
      date: '2026-12-01 08:15:13',
      list: {
        '81': {
          championid: '81',
          winrate: '4693',
          showrate: '1828',
          banrate: '243',
          lanes: 'bottom,mid',
          bottom: { lanewinrate: '4770', lanshowrate: '1614', champlanorder: '15' }
        }
      }
    });

    const items = parseTencentItems({
      items: [
        { itemId: '1086', name: '萃取', total: '450', item_desc: '攻击力' },
        { itemId: '2003', name: '生命药水', total: '50', item_desc: '回复生命' },
        { itemId: '3158', name: '明朗之靴', total: '900', item_desc: '技能急速' },
        { itemId: '3078', name: '三相之力', total: '3333', item_desc: '耀光' },
        { itemId: '3004', name: '魔宗', total: '2900', item_desc: '法力值' },
        { itemId: '3161', name: '朔极之矛', total: '3100', item_desc: '基础技能急速' }
      ]
    });

    const heroes = parseTencentHeroList({
      hero: [
        { heroId: '81', name: '探险家', title: '伊泽瑞尔', alias: 'Ezreal' },
        { heroId: '51', name: '皮城女警', title: '凯特琳', alias: 'Caitlyn' },
        { heroId: '136', name: '铸星龙王', title: '奥瑞利安·索尔', alias: 'AurelionSol' }
      ]
    });

    const detail = parseTencentChampionDetail(
      81,
      {
        gameVer: '16.23',
        date: '2026-12-01 08:15:13',
        list: {
          championLane: {
            bottom: {
              igamecnt: '158079',
              wincnt: '75409',
              lanrate: '8391',
              lanewinrate: '4770',
              lanshowrate: '1614',
              champlanorder: '15',
              hold1: '3',
              mainviceperk: JSON.stringify({
                '1': { mainname: '精密', mainperk: '8008', viceperk: '启迪', winrate: 4796, showrate: 7995 }
              }),
              perkdetail: JSON.stringify({
                '1': {
                  '1': {
                    perk: '8008&8009&9103&8014&8304&8345&5005&5008&5001',
                    igamecnt: 197327,
                    winrate: 4726,
                    showrate: 4281
                  }
                }
              }),
              spellidjson: JSON.stringify({
                '1': { spellid: '4&21', igamecnt: 359571, winrate: 4762, showrate: 7801 }
              }),
              itemoutjson: JSON.stringify({
                '1': { itemid: '1086&2003', igamecnt: 309096, winrate: 4777, showrate: 6833 }
              }),
              shoesjson: JSON.stringify({
                '1': { itemid: '3158', igamecnt: 360443, winrate: 4781, showrate: 7973 }
              }),
              core3itemjson: JSON.stringify({
                '1': { itemid: '3078&3004&3161', igamecnt: 156265, winrate: 5349, showrate: 4284 }
              }),
              hold3: [{ itemid: '3161', igamecnt: 50000, showrate: 2000 }],
              skilljson: JSON.stringify({
                '1': {
                  qwe: '1&3&2',
                  qwe_s: '4664',
                  qwe_w: '4789',
                  sks: {
                    '1': { sk: '1&3&2&1&1&4&1&3&1&3&4&3&3&2&2', sk_s: '1688', sk_w: '4907' }
                  }
                }
              })
            }
          },
          championFight: {
            bottom: [
              { championid2: '51', igamecnt: '22839', winrate: '5120', easy_order: '1', hard_order: '' },
              { championid2: '136', igamecnt: '1016', winrate: '4272', easy_order: '', hard_order: '1' }
            ]
          }
        }
      },
      rank,
      items,
      heroes,
      DEFAULT_RUNE_TREES
    );

    expect(detail.championName).toBe('伊泽瑞尔');
    expect(detail.championTitle).toBe('探险家');
    expect(detail.gameVersion).toBe('16.23');
    expect(detail.defaultLane).toBe('bottom');

    const bot = detail.lanes.bottom!;
    expect(bot.tier).toBe(3);
    expect(bot.banRate).toBe(2.43);
    expect(bot.spells[0].spellIds).toEqual([4, 21]);
    expect(bot.runePages[0].primaryStyleId).toBe(8000);
    expect(bot.runePages[0].subStyleId).toBe(8300);
    expect(bot.runePages[0].selectedPerkIds).toHaveLength(9);
    expect(bot.skillOrders[0].priority).toEqual(['Q', 'E', 'W']);
    expect(bot.skillOrders[0].levels).toHaveLength(15);
    expect(bot.coreBuilds[0].items.map((i) => i.name)).toEqual(['三相之力', '魔宗', '朔极之矛']);
    expect(bot.favorableMatchups[0].championName).toBe('凯特琳');
    expect(bot.unfavorableMatchups[0].championName).toBe('奥瑞利安·索尔');
  });

  it('parseTencentRuneList 清洗描述并收集图标 URL', () => {
    const res = parseTencentRuneList({
      rune: {
        '8008': {
          name: '致命节奏',
          icon: 'https://game.gtimg.cn/images/lol/act/img/rune/LethalTempoTemp.png',
          shortdesc: '叠满提供<b>攻速</b>'
        }
      }
    });
    expect(res.runes[8008].name).toBe('致命节奏');
    expect(res.runes[8008].shortDesc).toBe('叠满提供攻速');
    expect(res.iconUrls.get(8008)).toContain('LethalTempoTemp.png');
  });

  it('parseLcuPerkStyles 过滤 kStatMod 槽并按 5 系顺序排序', () => {
    const trees = parseLcuPerkStyles({
      styles: [
        {
          id: 8300,
          name: '启迪',
          slots: [
            { type: 'kKeyStone', perks: [8351] },
            { type: 'kMixedRegularSplashable', perks: [8304] },
            { type: 'kMixedRegularSplashable', perks: [8345] },
            { type: 'kMixedRegularSplashable', perks: [8347] },
            { type: 'kStatMod', perks: [5008] }
          ]
        },
        {
          id: 8000,
          name: '精密',
          slots: [
            { type: 'kKeyStone', perks: [8008] },
            { type: 'kMixedRegularSplashable', perks: [8009] },
            { type: 'kMixedRegularSplashable', perks: [9103] },
            { type: 'kMixedRegularSplashable', perks: [8014] }
          ]
        }
      ]
    });
    expect(trees.map((t) => t.id)).toEqual([8000, 8300]);
    expect(trees[1].slots).toHaveLength(4);
  });

  it('parseLcuItems 自动过滤 inStore=false 的已下架旧神话装备', () => {
    const map = parseLcuItems({
      '6671': { id: 6671, name: '狂风之力', inStore: false },
      '3078': { id: 3078, name: '三相之力', inStore: true }
    });
    expect(map.has(6671)).toBe(false);
    expect(map.get(3078)?.name).toBe('三相之力');
  });

  it('buildGuideTierList 按分路强度排序并计算梯队与排名变化', () => {
    const rank = parseTencentChampionRank({
      gameVer: '16.23',
      date: '2026-12-01 10:15:15',
      list: {
        '145': {
          championid: '145',
          winrate: '5001',
          showrate: '2692',
          banrate: '1500',
          lanes: 'bottom',
          bottom: { lanewinrate: '5001', lanshowrate: '2692', champlanorder: '1', hold2: '2' }
        },
        '81': {
          championid: '81',
          winrate: '4770',
          showrate: '1828',
          banrate: '243',
          lanes: 'bottom',
          bottom: { lanewinrate: '4770', lanshowrate: '1614', champlanorder: '15', hold2: '-9' }
        }
      }
    });
    const heroes = parseTencentHeroList({
      hero: [
        { heroId: '145', name: '虚空之女', title: '卡莎', alias: 'Kaisa' },
        { heroId: '81', name: '探险家', title: '伊泽瑞尔', alias: 'Ezreal' }
      ]
    });

    const board = buildGuideTierList(rank, heroes);
    expect(board.gameVersion).toBe('16.23');
    expect(board.lanes.bottom).toHaveLength(2);
    expect(board.lanes.bottom[0]).toMatchObject({
      championId: 145,
      championName: '卡莎',
      rank: 1,
      rankDelta: 2,
      winRate: 50.01,
      pickRate: 26.92,
      banRate: 15
    });
    expect(board.lanes.bottom[1]).toMatchObject({
      championId: 81,
      championName: '伊泽瑞尔',
      rank: 2,
      rankDelta: -9
    });
  });

  it('buildRunePageName 优先使用基石符文名与英雄名，缺省时回退到主系名', () => {
    expect(
      buildRunePageName({ keystoneName: '余震', primaryStyleId: 8400, championName: '蕾欧娜' })
    ).toBe('余震 · 蕾欧娜');
    expect(
      buildRunePageName({ keystoneName: '符文 #8439', primaryStyleId: 8400, championName: '加里奥' })
    ).toBe('坚决 · 加里奥');
    expect(buildRunePageName({ keystoneName: '致命节奏', primaryStyleId: 8000 })).toBe('致命节奏');
  });
});
