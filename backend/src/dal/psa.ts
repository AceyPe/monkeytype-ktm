import { ObjectId, type Collection, type WithId } from "mongodb";
import { CreatePSARequest, PSA } from "@monkeytype/schemas/psas";
import * as db from "../init/db";
import { WithObjectId } from "../utils/misc";
import MonkeyError from "../utils/error";

export type DBPSA = WithObjectId<PSA>;

const getPsaCollection = (): Collection<WithId<DBPSA>> =>
  db.collection<DBPSA>("psa");

export async function get(): Promise<DBPSA[]> {
  return await getPsaCollection().find().toArray();
}

export async function add(psa: CreatePSARequest): Promise<string> {
  const result = await getPsaCollection().insertOne({
    ...psa,
    _id: new ObjectId(),
    date: Date.now(),
  });
  return result.insertedId.toHexString();
}

export async function remove(psaId: string): Promise<void> {
  const result = await getPsaCollection().deleteOne({
    _id: new ObjectId(psaId),
  });
  if (result.deletedCount === 0) {
    throw new MonkeyError(404, "Announcement not found");
  }
}
