import { describe, expect, it } from 'vitest';
import { findChampSelectConversationId, splitChatMessages } from '../champSelectChat';

describe('champSelectChat helpers', () => {
  it('优先按 multiUserChatId 定位选人房会话，其次按 type=championSelect', () => {
    const conversations = [
      { id: 'lobby-1@champ-select.pvp.net', type: 'championSelect' },
      { id: 'room-abc@sec.pvp.net', type: 'customGame' },
      { id: 'friend-1@pvp.net', type: 'chat' }
    ];

    expect(findChampSelectConversationId(conversations, 'room-abc')).toBe('room-abc@sec.pvp.net');
    expect(findChampSelectConversationId(conversations, '')).toBe('lobby-1@champ-select.pvp.net');
    expect(findChampSelectConversationId([{ id: 'friend@pvp.net', type: 'chat' }], '')).toBeNull();
  });

  it('splitChatMessages 按行与最大长度切分并优先在标点处断开', () => {
    expect(splitChatMessages('  第一行  \n\n  第二行  ')).toEqual(['第一行', '第二行']);

    const longText = '【战前思路】本局打野很强，中上多拿线权支援，辅助多跟打野做视野控资源！';
    const parts = splitChatMessages(longText, 22, 4);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 22)).toBe(true);
    expect(parts.join('')).toBe(longText);
  });
});
