import { type Collection, type WithId } from "mongodb";
import { DEFAULT_FAQ, FaqItems } from "@monkeytype/schemas/faq";
import * as db from "../init/db";

/** The whole FAQ is kept in a single document so its order is preserved. */
type DBFaq = {
  key: "faq";
  items: FaqItems;
  updatedAt: number;
};

const getFaqCollection = (): Collection<WithId<DBFaq>> =>
  db.collection<DBFaq>("faq");

export async function getFaq(): Promise<FaqItems> {
  const doc = await getFaqCollection().findOne({ key: "faq" });
  return doc?.items ?? DEFAULT_FAQ;
}

export async function updateFaq(items: FaqItems): Promise<void> {
  await getFaqCollection().updateOne(
    { key: "faq" },
    { $set: { items, updatedAt: Date.now() } },
    { upsert: true },
  );
}
