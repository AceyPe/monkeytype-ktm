import { XpLeaderboardEntry } from "@monkeytype/schemas/leaderboards";
import { getCachedConfiguration } from "../init/configuration";
import { isDevEnvironment } from "../utils/misc";
import {
  applyRankScopeToEntries,
  getRegionCodeFromGeocode,
  normalizeGeocode,
  RankFilterTarget,
  RankSortOptions,
} from "../utils/geocode-rank-scope";
import { getSelectedBadgeId, getUsersCollection } from "./user";

const CACHE_TTL_MS = 60 * 1000;

let cache: { entries: XpLeaderboardEntry[]; expiresAt: number } | null = null;

/**
 * Everyone ranked by the xp they have earned in total, built from the users
 * collection and cached for a minute.
 */
async function getRankedEntries(): Promise<XpLeaderboardEntry[]> {
  if (cache !== null && cache.expiresAt > Date.now()) return cache.entries;

  const minTimeTyping = (await getCachedConfiguration(true)).leaderboards
    .minTimeTyping;

  const users = await getUsersCollection()
    .find(
      {
        xp: { $gt: 0 },
        banned: { $ne: true },
        lbOptOut: { $ne: true },
        needsToChangeName: { $ne: true },
        timeTyping: { $gt: isDevEnvironment() ? 0 : minTimeTyping },
      },
      {
        projection: {
          uid: 1,
          name: 1,
          firstName: 1,
          lastName: 1,
          geocode: 1,
          xp: 1,
          timeTyping: 1,
          discordId: 1,
          discordAvatar: 1,
          "streak.lastResultTimestamp": 1,
          "inventory.badges": 1,
        },
      },
    )
    .sort({ xp: -1, timeTyping: 1 })
    .toArray();

  const regionCounter = new Map<string, number>();
  const sectionCounter = new Map<string, number>();

  const entries = users.map((user, index): XpLeaderboardEntry => {
    const regionCode = getRegionCodeFromGeocode(user.geocode);
    let regionRank: number | undefined;
    if (regionCode !== null) {
      regionRank = (regionCounter.get(regionCode) ?? 0) + 1;
      regionCounter.set(regionCode, regionRank);
    }

    const sectionCode = normalizeGeocode(user.geocode);
    let sectionRank: number | undefined;
    if (sectionCode !== null) {
      sectionRank = (sectionCounter.get(sectionCode) ?? 0) + 1;
      sectionCounter.set(sectionCode, sectionRank);
    }

    const entry: XpLeaderboardEntry = {
      uid: user.uid,
      name: user.name,
      mongoId: user._id.toHexString(),
      firstName: user.firstName,
      lastName: user.lastName,
      geocode: user.geocode,
      totalXp: user.xp ?? 0,
      timeTypedSeconds: user.timeTyping ?? 0,
      lastActivityTimestamp: user.streak?.lastResultTimestamp ?? 0,
      discordId: user.discordId,
      discordAvatar: user.discordAvatar,
      badgeId: getSelectedBadgeId(user),
      rank: index + 1,
      regionRank,
      sectionRank,
    };

    // drop the empty optionals so the response stays small
    return Object.fromEntries(
      Object.entries(entry).filter(([, value]) => value !== undefined),
    ) as XpLeaderboardEntry;
  });

  cache = { entries, expiresAt: Date.now() + CACHE_TTL_MS };
  return entries;
}

function onlyFriends(
  entries: XpLeaderboardEntry[],
  friendUids: string[] | undefined,
): XpLeaderboardEntry[] {
  if (friendUids === undefined) return entries;
  const friends = new Set(friendUids);
  return entries
    .filter((entry) => friends.has(entry.uid))
    .map((entry, index) => ({ ...entry, friendsRank: index + 1 }));
}

export async function getAllTimeXp(
  page: number,
  pageSize: number,
  friendUids: string[] | undefined,
  rankFilter: RankFilterTarget,
  rankSort: RankSortOptions,
): Promise<{ entries: XpLeaderboardEntry[]; count: number }> {
  const entries = onlyFriends(await getRankedEntries(), friendUids);
  return applyRankScopeToEntries(entries, page, pageSize, rankFilter, rankSort);
}

export async function getAllTimeXpRank(
  uid: string,
  friendUids: string[] | undefined,
): Promise<XpLeaderboardEntry | null> {
  const entries = onlyFriends(await getRankedEntries(), friendUids);
  return entries.find((entry) => entry.uid === uid) ?? null;
}
