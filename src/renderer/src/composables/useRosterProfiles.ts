import { ref, watch, type Ref } from 'vue';
import type { PlayerLookup } from '../../../shared/match';
import type { RosterPlayer } from '../../../shared/roster';

/**
 * 为「团队战绩透视板」按需补齐每位玩家的完整资料（单双排/灵活排位段位与胜点、等级、头像）。
 *
 * 复用现有 `window.api.lookupPlayer(String(summonerId))`，无需新增 IPC 通道：
 *   - 串行拉取（并发 = 1），避免同时冲击 LCU 本地回环口；
 *   - 模块级 10 分钟缓存，切换页面或轮询刷新快照时不重复请求；
 *   - 跳过无效或格位号级的小 summonerId（< 100_000）。
 */

const MIN_SUMMONER_ID = 100_000;
const CACHE_TTL_MS = 10 * 60_000;

const cache = new Map<string, { lookup: PlayerLookup; fetchedAt: number }>();

export function clearRosterProfileCache(): void {
  cache.clear();
}

export interface RosterProfiles {
  /** key(puuid || sid) → 完整资料 */
  profiles: Ref<Record<string, PlayerLookup>>;
  refresh: () => void;
}

export function profileKeyOf(player: Pick<RosterPlayer, 'puuid' | 'summonerId'>): string {
  return player.puuid || (player.summonerId > 0 ? `sid:${player.summonerId}` : '');
}

export function useRosterProfiles(players: () => RosterPlayer[]): RosterProfiles {
  const profiles = ref<Record<string, PlayerLookup>>({});

  const queue: Array<{ key: string; summonerId: number }> = [];
  const queued = new Set<string>();
  const inflight = new Set<string>();
  let running = false;

  async function runQueue(): Promise<void> {
    if (running) return;
    running = true;
    try {
      while (queue.length > 0) {
        const task = queue.shift()!;
        queued.delete(task.key);
        if (inflight.has(task.key)) continue;
        inflight.add(task.key);
        try {
          if (typeof window.api?.lookupPlayer !== 'function') continue;
          const lookup = await window.api.lookupPlayer(String(task.summonerId));
          if (lookup && lookup.found) {
            cache.set(task.key, { lookup, fetchedAt: Date.now() });
            profiles.value = { ...profiles.value, [task.key]: lookup };
          }
        } catch {
          // 单人查不到不影响其他队友/对手展示
        } finally {
          inflight.delete(task.key);
        }
      }
    } finally {
      running = false;
    }
  }

  function ensure(player: RosterPlayer): void {
    if (player.summonerId < MIN_SUMMONER_ID) return;
    const key = profileKeyOf(player);
    if (!key) return;

    const hit = cache.get(key);
    if (hit && Date.now() - hit.fetchedAt < CACHE_TTL_MS) {
      if (profiles.value[key] !== hit.lookup) {
        profiles.value = { ...profiles.value, [key]: hit.lookup };
      }
      return;
    }

    if (queued.has(key) || inflight.has(key)) return;
    queued.add(key);
    queue.push({ key, summonerId: player.summonerId });
    void runQueue();
  }

  watch(
    () =>
      players()
        .map((p) => `${profileKeyOf(p)}:${p.summonerId}`)
        .join('|'),
    () => {
      for (const p of players()) ensure(p);
    },
    { immediate: true }
  );

  function refresh(): void {
    clearRosterProfileCache();
    profiles.value = {};
    for (const p of players()) ensure(p);
  }

  return { profiles, refresh };
}
