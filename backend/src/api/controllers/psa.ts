import {
  CreatePsaResponse,
  GetPsaResponse,
  PsaIdParams,
} from "@monkeytype/contracts/psas";
import { CreatePSARequest } from "@monkeytype/schemas/psas";
import * as PsaDAL from "../../dal/psa";
import { MonkeyResponse } from "../../utils/monkey-response";
import { replaceObjectIds } from "../../utils/misc";
import { MonkeyRequest } from "../types";

export async function getPsas(_req: MonkeyRequest): Promise<GetPsaResponse> {
  const data = await PsaDAL.get();
  return new MonkeyResponse("PSAs retrieved", replaceObjectIds(data));
}

export async function createPsa(
  req: MonkeyRequest<undefined, CreatePSARequest>,
): Promise<CreatePsaResponse> {
  const psaId = await PsaDAL.add(req.body);
  return new MonkeyResponse("PSA created", { psaId });
}

export async function deletePsa(
  req: MonkeyRequest<undefined, undefined, PsaIdParams>,
): Promise<MonkeyResponse> {
  await PsaDAL.remove(req.params.psaId);
  return new MonkeyResponse("PSA deleted", null);
}
