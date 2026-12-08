// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { SettlementView } from '../../../../shared/settlement';
import {
  clearRatingDraft,
  getRatingDraft,
  getSettlementBadgeStatus,
  hasActiveDraftForView,
  isDraftDifferentFromRating,
  loadSettlementHistory,
  saveRatingDraft,
  updateHistoryRating,
  upsertSettlementHistory
} from '../settlementCache';

function makeView(overrides: Partial<SettlementView> = {}): SettlementView {
  return {
    key: 'game-1',
    championId: 497,
    championVerified: true,
    championName: '洛',
    usedSkin: {
      riotSkinId: 497009,
      displayName: 'Battle Academia Rakan',
      source: 'gameflow-selection'
    },
    live: null,
    match: null,
    endedAt: 1700000000000,
    skin: {
      id: 101,
      skinId: 497009,
      name: '战斗学院 洛',
      nameEn: 'Battle Academia Rakan',
      rarity: '普通',
      iconUrl: 'https://cdn/rakan.jpg',
      splashUrl: null
    },
    skinFallback: false,
    stats: null,
    myRating: null,
    loggedIn: true,
    ...overrides
  };
}

describe('settlementCache', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('保存、读取并清除单款皮肤的未提交草稿', () => {
    expect(getRatingDraft(101)).toBeNull();

    saveRatingDraft({
      skinId: 101,
      handFeel: 4,
      artwork: 5,
      model: 4,
      mockery: 5,
      content: '配色清爽干净，技能特效带感'
    });

    const loaded = getRatingDraft(101);
    expect(loaded).not.toBeNull();
    expect(loaded?.handFeel).toBe(4);
    expect(loaded?.content).toBe('配色清爽干净，技能特效带感');

    clearRatingDraft(101);
    expect(getRatingDraft(101)).toBeNull();
  });

  it('判断草稿是否与服务端已有评分不同', () => {
    const serverRating = {
      handFeel: 4,
      artwork: 4,
      model: 4,
      mockery: 5,
      content: '原来的评价'
    };

    expect(
      isDraftDifferentFromRating(
        { handFeel: 4, artwork: 4, model: 4, mockery: 5, content: '原来的评价' },
        serverRating
      )
    ).toBe(false);

    expect(
      isDraftDifferentFromRating(
        { handFeel: 4, artwork: 4, model: 4, mockery: 5, content: '补充的新评价' },
        serverRating
      )
    ).toBe(true);

    expect(
      isDraftDifferentFromRating(
        { handFeel: 0, artwork: 0, model: 0, mockery: 0, content: '   ' },
        null
      )
    ).toBe(false);
  });

  it('根据草稿、打星与文字评价返回正确的头像标记状态', () => {
    const unrated = makeView();
    expect(getSettlementBadgeStatus(unrated, false)).toBe('unrated');
    expect(getSettlementBadgeStatus(unrated, true)).toBe('draft');

    const starredOnly = makeView({
      myRating: { handFeel: 4, artwork: 4, model: 4, mockery: 4, content: null }
    });
    expect(getSettlementBadgeStatus(starredOnly, false)).toBe('starred');

    const reviewed = makeView({
      myRating: { handFeel: 4, artwork: 4, model: 4, mockery: 5, content: '非常好用' }
    });
    expect(getSettlementBadgeStatus(reviewed, false)).toBe('reviewed');
    expect(getSettlementBadgeStatus(reviewed, true)).toBe('draft');
  });

  it('upsertSettlementHistory 按 key 去重并持久化，提交评分后同步更新同款皮肤状态', () => {
    const v1 = makeView({ key: 'game-1' });
    const v2 = makeView({
      key: 'game-2',
      skin: {
        id: 202,
        skinId: 103007,
        name: '灵魂莲华 阿狸',
        nameEn: null,
        rarity: '传说',
        iconUrl: null,
        splashUrl: null
      }
    });

    let history = upsertSettlementHistory([], v1);
    history = upsertSettlementHistory(history, v2);
    expect(history.map((h) => h.key)).toEqual(['game-2', 'game-1']);
    expect(loadSettlementHistory().map((h) => h.key)).toEqual(['game-2', 'game-1']);

    saveRatingDraft({
      skinId: 101,
      handFeel: 5,
      artwork: 5,
      model: 5,
      mockery: 5,
      content: '草稿文字'
    });
    expect(hasActiveDraftForView(v1)).toBe(true);

    history = updateHistoryRating(
      history,
      101,
      { handFeel: 5, artwork: 5, model: 5, mockery: 5, content: '提交后的锐评' },
      null
    );
    const updatedV1 = history.find((h) => h.key === 'game-1');
    expect(updatedV1?.myRating?.content).toBe('提交后的锐评');
  });
});
