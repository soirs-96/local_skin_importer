import { describe, expect, it } from 'vitest';
import {
  addQuickPhrase,
  createDefaultRoleQuickPhrases,
  MAX_PHRASES_PER_ROLE,
  normalizeStoredQuickPhrases,
  QUICK_PHRASE_ROLES,
  removeQuickPhrase,
  resetRoleQuickPhrases,
  updateQuickPhrase
} from '../pregameQuickPhrases';

describe('pregameQuickPhrases', () => {
  it('五个位置都具备内置默认话术，且包含射手激进/平稳与辅助游走沟通', () => {
    const defaults = createDefaultRoleQuickPhrases();
    for (const meta of QUICK_PHRASE_ROLES) {
      expect(defaults[meta.role].length).toBeGreaterThanOrEqual(4);
    }
    expect(defaults.ADC.some((p) => p.text.includes('激进'))).toBe(true);
    expect(defaults.ADC.some((p) => p.text.includes('平稳发育'))).toBe(true);
    expect(defaults.SUPPORT.some((p) => p.text.includes('支援打野') && p.text.includes('自保'))).toBe(true);
  });

  it('支持按位置增、改、删与恢复默认', () => {
    let map = createDefaultRoleQuickPhrases();
    const initialCount = map.ADC.length;

    map = addQuickPhrase(map, 'ADC', '卡莎绝活', '【射手沟通】这把拿卡莎，辅助有硬控更好打！', 'adc-kaisa');
    expect(map.ADC).toHaveLength(initialCount + 1);
    expect(map.ADC.at(-1)?.label).toBe('卡莎绝活');

    map = updateQuickPhrase(map, 'ADC', 'adc-kaisa', '卡莎稳发育', '【射手沟通】卡莎前期稳发育，6级配合开团！');
    expect(map.ADC.find((p) => p.id === 'adc-kaisa')?.label).toBe('卡莎稳发育');

    map = removeQuickPhrase(map, 'ADC', 'adc-kaisa');
    expect(map.ADC).toHaveLength(initialCount);

    map = removeQuickPhrase(map, 'ADC', map.ADC[0].id);
    expect(map.ADC).toHaveLength(initialCount - 1);

    map = resetRoleQuickPhrases(map, 'ADC');
    expect(map.ADC).toHaveLength(initialCount);
  });

  it('反序列化损坏数据时回退默认，且尊重单位置数量上限', () => {
    const bad = normalizeStoredQuickPhrases('not-an-object');
    expect(bad.SUPPORT.length).toBeGreaterThanOrEqual(4);

    const many = Array.from({ length: MAX_PHRASES_PER_ROLE + 5 }, (_, i) => ({
      id: `p-${i}`,
      label: `标签${i}`,
      text: `发言内容${i}`
    }));
    const normalized = normalizeStoredQuickPhrases({ TOP: many });
    expect(normalized.TOP).toHaveLength(MAX_PHRASES_PER_ROLE);
    expect(normalized.MID.length).toBeGreaterThanOrEqual(4);
  });
});
