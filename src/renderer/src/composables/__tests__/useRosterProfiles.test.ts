import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import type { PlayerLookup } from '../../../../shared/match';
import type { RosterPlayer } from '../../../../shared/roster';
import {
  clearRosterProfileCache,
  profileKeyOf,
  useRosterProfiles
} from '../useRosterProfiles';

const mockApi = {
  lookupPlayer: vi.fn()
};

beforeEach(() => {
  clearRosterProfileCache();
  (globalThis as unknown as { window: { api: typeof mockApi } }).window = { api: mockApi };
  mockApi.lookupPlayer.mockReset();
});

function makePlayer(overrides: Partial<RosterPlayer> = {}): RosterPlayer {
  return {
    key: 'ally-p1',
    side: 'ally',
    isSelf: false,
    name: '队友甲',
    championName: '阿狸',
    championIconUrl: null,
    avatarUrl: null,
    rankText: '',
    level: 0,
    summonerId: 17785561676,
    puuid: 'puuid-1',
    ...overrides
  };
}

function makeLookup(overrides: Partial<PlayerLookup> = {}): PlayerLookup {
  return {
    query: '17785561676',
    found: true,
    riotId: '队友甲#1234',
    displayName: '队友甲',
    tagLine: '1234',
    summonerId: 17785561676,
    puuid: 'puuid-1',
    summonerLevel: 320,
    profileIconId: 588,
    rankedDisplay: '流光翡翠 III',
    rankedTier: 'EMERALD',
    rankedDivision: 'III',
    ranked: [],
    isSelf: false,
    error: null,
    ...overrides
  };
}

describe('useRosterProfiles', () => {
  it('按 summonerId 串行补齐玩家完整资料并命中模块缓存', async () => {
    mockApi.lookupPlayer.mockResolvedValue(makeLookup());

    const players = ref<RosterPlayer[]>([makePlayer()]);
    const scope = effectScope();
    const { profiles } = scope.run(() => useRosterProfiles(() => players.value))!;

    const key = profileKeyOf(players.value[0]);
    await vi.waitFor(() => expect(profiles.value[key]?.summonerLevel).toBe(320));
    expect(mockApi.lookupPlayer).toHaveBeenCalledTimes(1);
    expect(mockApi.lookupPlayer).toHaveBeenCalledWith('17785561676');

    // 重新挂载同玩家应直接读缓存，不重发请求
    const scope2 = effectScope();
    const { profiles: profiles2 } = scope2.run(() => useRosterProfiles(() => players.value))!;
    expect(profiles2.value[key]?.summonerLevel).toBe(320);
    expect(mockApi.lookupPlayer).toHaveBeenCalledTimes(1);

    scope.stop();
    scope2.stop();
  });

  it('跳过过小的格位号或无效 summonerId', async () => {
    const players = ref<RosterPlayer[]>([
      makePlayer({ summonerId: 3, puuid: 'p-small' }),
      makePlayer({ summonerId: 0, puuid: 'p-zero' })
    ]);
    const scope = effectScope();
    scope.run(() => useRosterProfiles(() => players.value));

    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(mockApi.lookupPlayer).not.toHaveBeenCalled();
    scope.stop();
  });
});
