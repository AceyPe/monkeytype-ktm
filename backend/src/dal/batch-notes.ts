import { ObjectId, type Collection, type WithId } from "mongodb";
import { BatchNote, BatchNoteRequest } from "@monkeytype/schemas/batch-notes";
import * as db from "../init/db";
import { WithObjectId } from "../utils/misc";
import MonkeyError from "../utils/error";

export type DBBatchNote = WithObjectId<BatchNote>;

const getBatchNotesCollection = (): Collection<WithId<DBBatchNote>> =>
  db.collection<DBBatchNote>("batch-notes");

/** Empty lists are not stored, so clients only see sections with entries. */
function withoutEmptyLists(note: BatchNoteRequest): BatchNoteRequest {
  const result: BatchNoteRequest = { version: note.version, name: note.name };
  if (note.features !== undefined && note.features.length > 0) {
    result.features = note.features;
  }
  if (note.fixes !== undefined && note.fixes.length > 0) {
    result.fixes = note.fixes;
  }
  if (note.majorUpdates !== undefined && note.majorUpdates.length > 0) {
    result.majorUpdates = note.majorUpdates;
  }
  return result;
}

export async function get(): Promise<DBBatchNote[]> {
  return await getBatchNotesCollection().find().sort({ date: -1 }).toArray();
}

export async function add(note: BatchNoteRequest): Promise<string> {
  const result = await getBatchNotesCollection().insertOne({
    ...withoutEmptyLists(note),
    _id: new ObjectId(),
    date: Date.now(),
  });
  return result.insertedId.toHexString();
}

const LIST_KEYS = ["features", "fixes", "majorUpdates"] as const;

export async function update(
  batchNoteId: string,
  note: BatchNoteRequest,
): Promise<void> {
  const $set = withoutEmptyLists(note);
  // lists left empty are removed from the stored note
  const $unset: Partial<Record<(typeof LIST_KEYS)[number], "">> = {};
  for (const key of LIST_KEYS) {
    if ($set[key] === undefined) $unset[key] = "";
  }
  const result = await getBatchNotesCollection().updateOne(
    { _id: new ObjectId(batchNoteId) },
    Object.keys($unset).length > 0 ? { $set, $unset } : { $set },
  );
  if (result.matchedCount === 0) {
    throw new MonkeyError(404, "Batch note not found");
  }
}

export async function remove(batchNoteId: string): Promise<void> {
  const result = await getBatchNotesCollection().deleteOne({
    _id: new ObjectId(batchNoteId),
  });
  if (result.deletedCount === 0) {
    throw new MonkeyError(404, "Batch note not found");
  }
}
