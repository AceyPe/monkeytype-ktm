import { Collection, ObjectId } from "mongodb";
import * as db from "../init/db";

/** A note an admin left on a user's profile. Only admins ever see notes. */
export type DBAdminNote = {
  _id: ObjectId;
  /** the user the note is about */
  uid: string;
  text: string;
  authorUid: string;
  /** the author's name when the note was written */
  authorName: string;
  createdAt: number;
};

const getCollection = (): Collection<DBAdminNote> =>
  db.collection<DBAdminNote>("admin-notes");

let indexesEnsured = false;
async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return;
  indexesEnsured = true;
  await getCollection().createIndex({ uid: 1, createdAt: -1 });
}

/** The user's notes, newest first. */
export async function getNotes(uid: string): Promise<DBAdminNote[]> {
  await ensureIndexes();
  return await getCollection()
    .find({ uid })
    .sort({ createdAt: -1 })
    .limit(500)
    .toArray();
}

export async function addNote(
  note: Omit<DBAdminNote, "_id" | "createdAt">,
): Promise<DBAdminNote> {
  await ensureIndexes();
  const doc: DBAdminNote = {
    ...note,
    _id: new ObjectId(),
    createdAt: Date.now(),
  };
  await getCollection().insertOne(doc);
  return doc;
}

/** Returns false when the user has no such note. */
export async function deleteNote(
  uid: string,
  noteId: string,
): Promise<boolean> {
  const result = await getCollection().deleteOne({
    _id: new ObjectId(noteId),
    uid,
  });
  return result.deletedCount === 1;
}
