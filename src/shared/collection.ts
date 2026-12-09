/**
 * 个人海克斯藏品价值鉴定报告（对应 GET /api/user/collection/report）。
 */
export interface CollectionReport {
  userId: number;
  nickname?: string | null;
  avatarUrl?: string | null;
  gameZone?: string | null;
  ownedSkinCount: number;
  topRarityCount: number;
  avgQuality10: number;
  collectionValueScore: number;
  rankNo: number;
  beatPercent: number;
  zoneRankNo: number;
  collectionTitle: string;
  qualityTag: string;
}
