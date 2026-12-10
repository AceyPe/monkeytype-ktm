import { type Collection, type WithId } from "mongodb";
import {
  DEFAULT_SEO,
  SeoSettings,
  SeoSettingsSchema,
} from "@monkeytype/schemas/seo";
import * as db from "../init/db";

/** All of the SEO text is kept in a single document. */
type DBSeo = {
  key: "seo";
  settings: SeoSettings;
  updatedAt: number;
};

const CACHE_TTL_MS = 60 * 1000;

let cache: { settings: SeoSettings; expiresAt: number } | null = null;

const getSeoCollection = (): Collection<WithId<DBSeo>> =>
  db.collection<DBSeo>("seo");

/**
 * Saved pages over the defaults, so pages added later still get theirs
 * and a stored page that no longer validates falls back on its own.
 */
function withDefaults(saved: Partial<SeoSettings> | undefined): SeoSettings {
  const merged: SeoSettings = {
    keywords: saved?.keywords ?? DEFAULT_SEO.keywords,
    pages: { ...DEFAULT_SEO.pages, ...saved?.pages },
  };
  const parsed = SeoSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SEO;
}

export async function getSeo(): Promise<SeoSettings> {
  if (cache !== null && cache.expiresAt > Date.now()) return cache.settings;

  const doc = await getSeoCollection().findOne({ key: "seo" });
  const settings = withDefaults(doc?.settings);
  cache = { settings, expiresAt: Date.now() + CACHE_TTL_MS };
  return settings;
}

export async function updateSeo(settings: SeoSettings): Promise<void> {
  await getSeoCollection().updateOne(
    { key: "seo" },
    { $set: { settings, updatedAt: Date.now() } },
    { upsert: true },
  );
  cache = null;
}
