import {
  BadgeIdParams,
  CreateBadgeRequest,
  CreateBadgeResponse,
  GetBadgeHoldersResponse,
  GetBadgesResponse,
  GrantBadgeRequest,
  RevokeBadgeParams,
  UpdateBadgeRequest,
} from "@monkeytype/contracts/badges";
import * as BadgesDAL from "../../dal/badges";
import * as UserDAL from "../../dal/user";
import { addImportantLog } from "../../dal/logs";
import { MonkeyResponse } from "../../utils/monkey-response";
import { MonkeyRequest } from "../types";

export async function getBadges(
  _req: MonkeyRequest,
): Promise<GetBadgesResponse> {
  const data = await BadgesDAL.getBadges();
  return new MonkeyResponse("Badges retrieved", data);
}

export async function createBadge(
  req: MonkeyRequest<undefined, CreateBadgeRequest>,
): Promise<CreateBadgeResponse> {
  const badge = await BadgesDAL.createBadge(req.body);
  return new MonkeyResponse("Badge created", badge);
}

export async function updateBadge(
  req: MonkeyRequest<undefined, UpdateBadgeRequest, BadgeIdParams>,
): Promise<MonkeyResponse> {
  const { removeCustomStyle, ...input } = req.body;
  await BadgesDAL.updateBadge(
    Number(req.params.badgeId),
    input,
    removeCustomStyle ?? false,
  );
  return new MonkeyResponse("Badge updated", null);
}

export async function deleteBadge(
  req: MonkeyRequest<undefined, undefined, BadgeIdParams>,
): Promise<MonkeyResponse> {
  const badgeId = Number(req.params.badgeId);
  await BadgesDAL.deleteBadge(badgeId);
  await UserDAL.removeBadgeFromAllUsers(badgeId);
  return new MonkeyResponse("Badge deleted", null);
}

export async function getBadgeHolders(
  req: MonkeyRequest<undefined, undefined, BadgeIdParams>,
): Promise<GetBadgeHoldersResponse> {
  const badgeId = Number(req.params.badgeId);
  await BadgesDAL.requireBadge(badgeId);
  const data = await UserDAL.getBadgeHolders(badgeId);
  return new MonkeyResponse("Badge holders retrieved", data);
}

export async function grantBadge(
  req: MonkeyRequest<undefined, GrantBadgeRequest, BadgeIdParams>,
): Promise<MonkeyResponse> {
  const badgeId = Number(req.params.badgeId);
  const { uid } = req.body;
  await BadgesDAL.requireBadge(badgeId);
  const granted = await UserDAL.grantBadge(uid, badgeId);
  if (granted) {
    void addImportantLog(
      "badge_granted",
      { badgeId, by: req.ctx.decodedToken.uid },
      uid,
    );
  }
  return new MonkeyResponse(
    granted ? "Badge granted" : "User already has this badge",
    null,
  );
}

export async function revokeBadge(
  req: MonkeyRequest<undefined, undefined, RevokeBadgeParams>,
): Promise<MonkeyResponse> {
  const badgeId = Number(req.params.badgeId);
  const { uid } = req.params;
  const revoked = await UserDAL.revokeBadge(uid, badgeId);
  if (revoked) {
    void addImportantLog(
      "badge_revoked",
      { badgeId, by: req.ctx.decodedToken.uid },
      uid,
    );
  }
  return new MonkeyResponse(
    revoked ? "Badge removed" : "User did not have this badge",
    null,
  );
}
