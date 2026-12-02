import {
  BatchNoteIdParams,
  CreateBatchNoteResponse,
  GetBatchNotesResponse,
} from "@monkeytype/contracts/batch-notes";
import { BatchNoteRequest } from "@monkeytype/schemas/batch-notes";
import * as BatchNotesDAL from "../../dal/batch-notes";
import { MonkeyResponse } from "../../utils/monkey-response";
import { replaceObjectIds } from "../../utils/misc";
import { MonkeyRequest } from "../types";

export async function getBatchNotes(
  _req: MonkeyRequest,
): Promise<GetBatchNotesResponse> {
  const data = await BatchNotesDAL.get();
  return new MonkeyResponse("Batch notes retrieved", replaceObjectIds(data));
}

export async function createBatchNote(
  req: MonkeyRequest<undefined, BatchNoteRequest>,
): Promise<CreateBatchNoteResponse> {
  const batchNoteId = await BatchNotesDAL.add(req.body);
  return new MonkeyResponse("Batch note created", { batchNoteId });
}

export async function updateBatchNote(
  req: MonkeyRequest<undefined, BatchNoteRequest, BatchNoteIdParams>,
): Promise<MonkeyResponse> {
  await BatchNotesDAL.update(req.params.batchNoteId, req.body);
  return new MonkeyResponse("Batch note updated", null);
}

export async function deleteBatchNote(
  req: MonkeyRequest<undefined, undefined, BatchNoteIdParams>,
): Promise<MonkeyResponse> {
  await BatchNotesDAL.remove(req.params.batchNoteId);
  return new MonkeyResponse("Batch note deleted", null);
}
