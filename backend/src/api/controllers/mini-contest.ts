import {
  AddContestResultRequest,
  AddContestResultResponse,
  GetContestBestResultResponse,
  GetContestLeaderboardParams,
  GetContestLeaderboardQuery,
  GetContestLeaderboardResponse,
  SetContestLeaderboardPublicRequest,
  UpdateContestParams,
} from "@monkeytype/contracts/contests";
import {
  CreateMiniContestResponse,
  GetMiniContestResponse,
  GetMiniContestsResponse,
  GetPublicMiniContestsResponse,
  MiniContestSlugParams,
} from "@monkeytype/contracts/mini-contests";
import {
  CreateMiniContestRequest,
  UpdateMiniContestRequest,
} from "@monkeytype/schemas/contests";
import * as MiniContestDAL from "../../dal/mini-contest";
import { canManageMiniContests } from "../../dal/admin-uids";
import { MonkeyResponse } from "../../utils/monkey-response";
import { omit, replaceObjectId, replaceObjectIds } from "../../utils/misc";
import { MonkeyRequest } from "../types";
import {
  getBestResultForContest,
  getLeaderboardForContest,
  saveContestResult,
} from "./contest-result";

export async function getMiniContests(
  _req: MonkeyRequest,
): Promise<GetMiniContestsResponse> {
  const data = await MiniContestDAL.getMiniContests();
  return new MonkeyResponse("Mini-contests retrieved", replaceObjectIds(data));
}

export async function getPublicMiniContests(
  _req: MonkeyRequest,
): Promise<GetPublicMiniContestsResponse> {
  const data = (await MiniContestDAL.getPublicMiniContests()).map((contest) =>
    // public listings must not reveal the link, the rest is only for running it
    omit(replaceObjectId(contest), [
      "slug",
      "startMode",
      "durationMinutes",
      "startedAt",
    ]),
  );
  return new MonkeyResponse("Public mini-contests retrieved", data);
}

export async function getMiniContestBySlug(
  req: MonkeyRequest<undefined, undefined, MiniContestSlugParams>,
): Promise<GetMiniContestResponse> {
  const data = await MiniContestDAL.requireMiniContestBySlug(req.params.slug);
  return new MonkeyResponse("Mini-contest retrieved", replaceObjectId(data));
}

export async function createMiniContest(
  req: MonkeyRequest<undefined, CreateMiniContestRequest>,
): Promise<CreateMiniContestResponse> {
  const data = await MiniContestDAL.createMiniContest(req.body);
  return new MonkeyResponse("Mini-contest created", data);
}

export async function updateMiniContest(
  req: MonkeyRequest<undefined, UpdateMiniContestRequest, UpdateContestParams>,
): Promise<MonkeyResponse> {
  await MiniContestDAL.updateMiniContest(req.params.contestId, req.body);
  return new MonkeyResponse("Mini-contest updated", null);
}

export async function startMiniContest(
  req: MonkeyRequest<undefined, undefined, UpdateContestParams>,
): Promise<MonkeyResponse> {
  await MiniContestDAL.startMiniContest(req.params.contestId);
  return new MonkeyResponse("Mini-contest started", null);
}

export async function setMiniContestLeaderboardPublic(
  req: MonkeyRequest<
    undefined,
    SetContestLeaderboardPublicRequest,
    UpdateContestParams
  >,
): Promise<MonkeyResponse> {
  await MiniContestDAL.setMiniContestLeaderboardPublic(
    req.params.contestId,
    req.body.leaderboardPublic,
  );
  return new MonkeyResponse(
    "Mini-contest leaderboard visibility updated",
    null,
  );
}

export async function deleteMiniContest(
  req: MonkeyRequest<undefined, undefined, UpdateContestParams>,
): Promise<MonkeyResponse> {
  await MiniContestDAL.deleteMiniContest(req.params.contestId);
  return new MonkeyResponse("Mini-contest deleted", null);
}

export async function addMiniContestResult(
  req: MonkeyRequest<undefined, AddContestResultRequest, MiniContestSlugParams>,
): Promise<AddContestResultResponse> {
  const contest = await MiniContestDAL.requireActiveMiniContest(
    req.params.slug,
  );
  return await saveContestResult(req, {
    kind: "miniContest",
    id: contest._id.toHexString(),
    title: contest.title,
  });
}

export async function getMiniContestBestResult(
  req: MonkeyRequest<undefined, undefined, MiniContestSlugParams>,
): Promise<GetContestBestResultResponse> {
  const contest = await MiniContestDAL.requireMiniContestBySlug(
    req.params.slug,
  );
  return await getBestResultForContest(
    req.ctx.decodedToken.uid,
    contest._id.toHexString(),
  );
}

export async function getMiniContestLeaderboard(
  req: MonkeyRequest<
    GetContestLeaderboardQuery,
    undefined,
    GetContestLeaderboardParams
  >,
): Promise<GetContestLeaderboardResponse> {
  const contest = await MiniContestDAL.requireMiniContest(req.params.contestId);
  return await getLeaderboardForContest(req, contest, canManageMiniContests);
}
