import { describe, expect, it } from 'vitest';
import { buildPregameStrategy } from '../pregameStrategy';

describe('buildPregameStrategy', () => {
  it('下路分数最高时，建议辅助选保护型并围绕下路打团', () => {
    const res = buildPregameStrategy(
      [
        { name: '上单哥#1', roleLabel: '上单', scoreNumeric: 4.5, isCarry: false, isSelf: false },
        { name: '野王#2', roleLabel: '打野', scoreNumeric: 4.6, isCarry: false, isSelf: false },
        { name: '中单#3', roleLabel: '中单', scoreNumeric: 4.4, isCarry: false, isSelf: false },
        { name: 'Uzi#888', roleLabel: '射手', scoreNumeric: 6.4, isCarry: true, isSelf: false, winStreak: 4 },
        { name: '我#001', roleLabel: '辅助', scoreNumeric: 4.7, isCarry: false, isSelf: true }
      ],
      4.9
    );

    expect(res.hasData).toBe(true);
    expect(res.headline).toBe('保下路大核');
    expect(res.message).toContain('Uzi');
    expect(res.message).toContain('4连胜');
    expect(res.message).toContain('保护型软辅');
  });

  it('打野分数最高时，建议中上拿线权支援、辅助跟野做视野控资源', () => {
    const res = buildPregameStrategy(
      [
        { name: '上单#1', roleLabel: '上单', scoreNumeric: 4.4, isCarry: false, isSelf: false },
        { name: 'IGTheShy#1', roleLabel: '打野', scoreNumeric: 5.8, isCarry: false, isSelf: false },
        { name: '中单#3', roleLabel: '中单', scoreNumeric: 4.6, isCarry: false, isSelf: false },
        { name: '下路#4', roleLabel: '射手', scoreNumeric: 4.5, isCarry: false, isSelf: false },
        { name: '辅助#5', roleLabel: '辅助', scoreNumeric: 4.3, isCarry: false, isSelf: true }
      ],
      4.7
    );

    expect(res.headline).toBe('帮打野做节奏');
    expect(res.message).toContain('IGTheShy');
    expect(res.message).toContain('线权');
    expect(res.message).toContain('支援');
  });

  it('中野双核都高分时生成中野联动建议', () => {
    const res = buildPregameStrategy(
      [
        { name: '上单#1', roleLabel: '上单', scoreNumeric: 4.3, isCarry: false, isSelf: false },
        { name: '野核#2', roleLabel: '打野', scoreNumeric: 6.2, isCarry: false, isSelf: false },
        { name: '中核#3', roleLabel: '中单', scoreNumeric: 6.0, isCarry: false, isSelf: false },
        { name: '下路#4', roleLabel: '射手', scoreNumeric: 4.5, isCarry: false, isSelf: false },
        { name: '辅助#5', roleLabel: '辅助', scoreNumeric: 4.4, isCarry: false, isSelf: true }
      ],
      5.1
    );

    expect(res.headline).toBe('中野双核带节奏');
    expect(res.message).toContain('野核');
    expect(res.message).toContain('中核');
  });

  it('全队分数接近时给出均衡协作建议，且不点名低分或连败', () => {
    const res = buildPregameStrategy(
      [
        { name: 'A#1', roleLabel: '上单', scoreNumeric: 4.6, isCarry: false, isSelf: false },
        { name: 'B#2', roleLabel: '打野', scoreNumeric: 4.5, isCarry: false, isSelf: false },
        { name: 'C#3', roleLabel: '中单', scoreNumeric: 4.7, isCarry: false, isSelf: false },
        { name: 'D#4', roleLabel: '射手', scoreNumeric: 4.5, isCarry: false, isSelf: false },
        { name: 'E#5', roleLabel: '辅助', scoreNumeric: 4.6, isCarry: false, isSelf: true }
      ],
      4.6
    );

    expect(res.headline).toBe('全队均衡协作');
    expect(res.message).toContain('均分 4.6');
    expect(res.message).not.toContain('连败');
  });

  it('没有有效战绩数据时返回通用赢法建议且 hasData=false', () => {
    const res = buildPregameStrategy(
      [{ name: 'A#1', roleLabel: '中单', scoreNumeric: null, isCarry: false, isSelf: true }],
      null
    );

    expect(res.hasData).toBe(false);
    expect(res.message).toContain('【战前思路】');
  });
});
