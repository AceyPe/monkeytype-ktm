import { GetFaqResponse, UpdateFaqRequest } from "@monkeytype/contracts/faq";
import * as FaqDAL from "../../dal/faq";
import { MonkeyResponse } from "../../utils/monkey-response";
import { MonkeyRequest } from "../types";

export async function getFaq(_req: MonkeyRequest): Promise<GetFaqResponse> {
  const data = await FaqDAL.getFaq();
  return new MonkeyResponse("FAQ retrieved", data);
}

export async function updateFaq(
  req: MonkeyRequest<undefined, UpdateFaqRequest>,
): Promise<MonkeyResponse> {
  await FaqDAL.updateFaq(req.body.items);
  return new MonkeyResponse("FAQ updated", null);
}
