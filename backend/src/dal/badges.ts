import { type Collection, type UpdateResult, type WithId } from "mongodb";
import {
  BadgeDefinition,
  BadgeInput,
  DEFAULT_BADGES,
} from "@monkeytype/schemas/badges";
import * as db from "../init/db";
import MonkeyError from "../utils/error";

/**
 * All badges are kept in a single document. `nextId` only ever grows so a
 * deleted badge id is never handed out again.
 */
type DBBadges = {
  key: "badges";
  items: BadgeDefinition[];
  nextId: number;
  version: number;
  updatedAt: number;
};

type BadgesState = Pick<DBBadges, "items" | "nextId" | "version">;

const getBadgesCollection = (): Collection<WithId<DBBadges>> =>
  db.collection<DBBadges>("badges");

async function getState(): Promise<BadgesState> {
  const doc = await getBadgesCollection().findOne({ key: "badges" });
  if (doc !== null) {
    return { items: doc.items, nextId: doc.nextId, version: doc.version };
  }
  return {
    items: structuredClone(DEFAULT_BADGES),
    nextId: Math.max(0, ...DEFAULT_BADGES.map((it) => it.id)) + 1,
    version: 0,
  };
}

async function saveState(
  previousVersion: number,
  items: BadgeDefinition[],
  nextId: number,
): Promise<void> {
  const firstSave = previousVersion === 0;
  if (firstSave) {
    // two admins saving at the same time must not create two documents
    await getBadgesCollection().createIndex({ key: 1 }, { unique: true });
  }

  let result: UpdateResult<WithId<DBBadges>>;
  try {
    result = await getBadgesCollection().updateOne(
      { key: "badges", version: previousVersion },
      {
        $set: {
          items,
          nextId,
          version: previousVersion + 1,
          updatedAt: Date.now(),
        },
      },
      // the first save creates the document from the defaults
      { upsert: firstSave },
    );
  } catch (e) {
    if ((e as { code?: number }).code === 11000) {
      throw new MonkeyError(409, "Badges were changed by someone else, retry");
    }
    throw e;
  }
  if (result.matchedCount === 0 && result.upsertedCount === 0) {
    throw new MonkeyError(409, "Badges were changed by someone else, retry");
  }
}

export async function getBadges(): Promise<BadgeDefinition[]> {
  return (await getState()).items;
}

export async function requireBadge(badgeId: number): Promise<BadgeDefinition> {
  const badge = (await getBadges()).find((it) => it.id === badgeId);
  if (badge === undefined) {
    throw new MonkeyError(404, "Badge not found");
  }
  return badge;
}

export async function createBadge(input: BadgeInput): Promise<BadgeDefinition> {
  const state = await getState();
  const badge: BadgeDefinition = { ...input, id: state.nextId };
  await saveState(state.version, [...state.items, badge], state.nextId + 1);
  return badge;
}

export async function updateBadge(
  badgeId: number,
  input: BadgeInput,
  removeCustomStyle: boolean,
): Promise<void> {
  const state = await getState();
  const index = state.items.findIndex((it) => it.id === badgeId);
  const existing = state.items[index];
  if (existing === undefined) {
    throw new MonkeyError(404, "Badge not found");
  }

  const updated: BadgeDefinition = { ...input, id: badgeId };
  if (existing.customStyle !== undefined && !removeCustomStyle) {
    updated.customStyle = existing.customStyle;
  }

  const items = [...state.items];
  items[index] = updated;
  await saveState(state.version, items, state.nextId);
}

export async function deleteBadge(badgeId: number): Promise<void> {
  const state = await getState();
  const items = state.items.filter((it) => it.id !== badgeId);
  if (items.length === state.items.length) {
    throw new MonkeyError(404, "Badge not found");
  }
  await saveState(state.version, items, state.nextId);
}
