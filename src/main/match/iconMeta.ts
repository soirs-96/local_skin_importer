/**
 * 图标代理用到的静态元数据（Data Dragon + 腾讯 gtimg 国内 CDN）。
 *
 * 客户端自带的图标是首选，但万一客户端未运行或某些资源客户端不提供（物品 / 符文等），
 * 图标代理会走国内 CDN 或 Data Dragon 兜底。
 *
 * 独立于静态数据与攻略模块，避免相互引用循环。
 */

export interface IconMeta {
  /** Data Dragon 版本号;null = 没拿到 */
  version: string | null;
  /** 英雄 id → Data Dragon 上的图片文件名(Aatrox.png) */
  championFiles: Map<number, string>;
  /** 英雄 id → 英文 alias(如 Annie / Ezreal)，用于腾讯 gtimg 头像兜底 */
  championAliases: Map<number, string>;
  /** 符文 / 符文系 / 属性碎片 id → 腾讯 gtimg PNG 地址 */
  perkIconUrls: Map<number, string>;
}

const EMPTY: IconMeta = {
  version: null,
  championFiles: new Map(),
  championAliases: new Map(),
  perkIconUrls: new Map()
};

let current: IconMeta = EMPTY;

/** 登记版本号。英雄文件名要等 champion.json 拿到之后单独登记。 */
export function setIconVersion(version: string): void {
  current = { ...current, version };
}

/** 登记英雄 id → Data Dragon 图片文件名的对照表。 */
export function setChampionFiles(files: Map<number, string>): void {
  current = { ...current, championFiles: files };
}

/** 登记英雄 id → 英文 alias（供 gtimg 英雄头像兜底）。 */
export function setChampionAliases(aliases: Map<number, string>): void {
  const merged = new Map(current.championAliases);
  for (const [id, alias] of aliases) {
    if (alias) merged.set(id, alias);
  }
  current = { ...current, championAliases: merged };
}

/** 登记符文 / 符文系 / 属性碎片 id → 国内 gtimg PNG 图标地址。 */
export function setPerkIconUrls(urls: Map<number, string>): void {
  const merged = new Map(current.perkIconUrls);
  for (const [id, url] of urls) {
    if (url) merged.set(id, url);
  }
  current = { ...current, perkIconUrls: merged };
}

export function getIconMeta(): IconMeta {
  return current;
}
