import {
  ContestRegistrationParams,
  CreateContestResponse,
  GetContestRegisteredUsersResponse,
  GetContestRegistrationResponse,
  GetContestsResponse,
  SetContestLeaderboardPublicRequest,
  UpdateContestParams,
} from "@monkeytype/contracts/contests";
import {
  ACTIVE_IEEE_MEMBER_STATUS,
  ContestRegisteredUser,
  CreateContestRequest,
  UpdateContestRequest,
} from "@monkeytype/schemas/contests";
import * as ContestDAL from "../../dal/contest";
import * as ContestRegistrationDAL from "../../dal/contest-registration";
import * as UserDAL from "../../dal/user";
import MonkeyError from "../../utils/error";
import { MonkeyResponse } from "../../utils/monkey-response";
import { replaceObjectId } from "../../utils/misc";
import { MonkeyRequest } from "../types";

export async function getContests(
  _req: MonkeyRequest,
): Promise<GetContestsResponse> {
  const data = (await ContestDAL.getContests()).map((contest) => ({
    ...replaceObjectId(contest),
    leaderboardPublic: contest.leaderboardPublic ?? false,
  }));

  return new MonkeyResponse("Contests retrieved", data);
}

export async function createContest(
  req: MonkeyRequest<undefined, CreateContestRequest>,
): Promise<CreateContestResponse> {
  const data = await ContestDAL.createContest(req.body);

  return new MonkeyResponse("Contest created", data);
}

export async function updateContest(
  req: MonkeyRequest<undefined, UpdateContestRequest, UpdateContestParams>,
): Promise<MonkeyResponse> {
  await ContestDAL.updateContest(req.params.contestId, req.body);

  return new MonkeyResponse("Contest updated", null);
}

export async function setContestLeaderboardPublic(
  req: MonkeyRequest<
    undefined,
    SetContestLeaderboardPublicRequest,
    UpdateContestParams
  >,
): Promise<MonkeyResponse> {
  await ContestDAL.setContestLeaderboardPublic(
    req.params.contestId,
    req.body.leaderboardPublic,
  );

  return new MonkeyResponse("Contest leaderboard visibility updated", null);
}

export async function deleteContest(
  req: MonkeyRequest<undefined, undefined, UpdateContestParams>,
): Promise<MonkeyResponse> {
  await ContestDAL.deleteContest(req.params.contestId);
  await ContestRegistrationDAL.deleteForContest(req.params.contestId);

  return new MonkeyResponse("Contest deleted", null);
}

export async function getContestRegistration(
  req: MonkeyRequest<undefined, undefined, ContestRegistrationParams>,
): Promise<GetContestRegistrationResponse> {
  const { contestId } = req.params;
  await ContestDAL.requireContest(contestId);
  const registered = await ContestRegistrationDAL.isRegistered(
    contestId,
    req.ctx.decodedToken.uid,
  );

  return new MonkeyResponse("Contest registration retrieved", { registered });
}

export async function registerForContest(
  req: MonkeyRequest<undefined, undefined, ContestRegistrationParams>,
): Promise<MonkeyResponse> {
  const { contestId } = req.params;
  const { uid } = req.ctx.decodedToken;

  const contest = await ContestDAL.requireContest(contestId);
  if (contest.date <= Date.now()) {
    throw new MonkeyError(409, "Registration is closed, the contest started");
  }

  // the status saved from the IEEE SSO on sign in, not the client's claim
  const { status } = await UserDAL.getPartialUser(uid, "contest register", [
    "status",
  ]);
  if (status?.trim().toUpperCase() !== ACTIVE_IEEE_MEMBER_STATUS) {
    throw new MonkeyError(
      403,
      "You need an active IEEE membership to register for the contest",
    );
  }

  await ContestRegistrationDAL.register(contestId, uid);

  return new MonkeyResponse("Registered for the contest", null);
}

export async function getContestRegisteredUsers(
  req: MonkeyRequest<undefined, undefined, ContestRegistrationParams>,
): Promise<GetContestRegisteredUsersResponse> {
  const { contestId } = req.params;
  await ContestDAL.requireContest(contestId);

  const registrations =
    await ContestRegistrationDAL.getRegistrations(contestId);
  const users = await UserDAL.getUsersForAdminByUids(
    registrations.map((it) => it.uid),
  );

  const data: ContestRegisteredUser[] = registrations.map(
    ({ uid, registeredAt }) => {
      const user = users.get(uid);
      return {
        uid,
        displayName: user?.displayName ?? "",
        email: user?.email,
        geocode: user?.geocode,
        grade: user?.grade,
        status: user?.status,
        registeredAt,
        userFound: user !== undefined,
      };
    },
  );

  return new MonkeyResponse("Contest registered users retrieved", data);
}
