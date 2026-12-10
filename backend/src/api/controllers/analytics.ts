import {
  GetAnalyticsQuery,
  GetAnalyticsRealtimeResponse,
  GetAnalyticsResponse,
  GetSiteStatsResponse,
} from "@monkeytype/contracts/analytics";
import { MonkeyResponse } from "../../utils/monkey-response";
import { MonkeyRequest } from "../types";
import * as GoogleAnalytics from "../../services/google-analytics";
import * as SiteStatsDAL from "../../dal/site-stats";

export async function getAnalytics(
  req: MonkeyRequest<GetAnalyticsQuery>,
): Promise<GetAnalyticsResponse> {
  const data = await GoogleAnalytics.getAnalyticsDashboard(req.query);
  return new MonkeyResponse("Analytics retrieved", data);
}

export async function getRealtimeUsers(
  _req: MonkeyRequest,
): Promise<GetAnalyticsRealtimeResponse> {
  const users = await GoogleAnalytics.getActiveUsersRightNow();
  return new MonkeyResponse("Realtime users retrieved", { users });
}

export async function getSiteStats(
  _req: MonkeyRequest,
): Promise<GetSiteStatsResponse> {
  const stats = await SiteStatsDAL.getSiteStats();
  return new MonkeyResponse("Site stats retrieved", stats);
}
