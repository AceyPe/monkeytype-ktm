import { GetSeoResponse, UpdateSeoRequest } from "@monkeytype/contracts/seo";
import * as SeoDAL from "../../dal/seo";
import { MonkeyResponse } from "../../utils/monkey-response";
import { MonkeyRequest } from "../types";

export async function getSeo(_req: MonkeyRequest): Promise<GetSeoResponse> {
  const data = await SeoDAL.getSeo();
  return new MonkeyResponse("SEO retrieved", data);
}

export async function updateSeo(
  req: MonkeyRequest<undefined, UpdateSeoRequest>,
): Promise<MonkeyResponse> {
  await SeoDAL.updateSeo(req.body);
  return new MonkeyResponse("SEO updated", null);
}
