import { contestsContract } from "@monkeytype/contracts/contests";
import { initServer } from "@ts-rest/express";
import * as ContestController from "../controllers/contest";
import * as ContestResultController from "../controllers/contest-result";
import { callController } from "../ts-rest-adapter";

const s = initServer();
export default s.router(contestsContract, {
  get: {
    handler: async (r) => callController(ContestController.getContests)(r),
  },
  create: {
    handler: async (r) => callController(ContestController.createContest)(r),
  },
  update: {
    handler: async (r) => callController(ContestController.updateContest)(r),
  },
  delete: {
    handler: async (r) => callController(ContestController.deleteContest)(r),
  },
  setLeaderboardPublic: {
    handler: async (r) =>
      callController(ContestController.setContestLeaderboardPublic)(r),
  },
  addTodayResult: {
    handler: async (r) =>
      callController(ContestResultController.addTodayContestResult)(r),
  },
  getTodayBestResult: {
    handler: async (r) =>
      callController(ContestResultController.getTodayContestBestResult)(r),
  },
  getLeaderboard: {
    handler: async (r) =>
      callController(ContestResultController.getContestLeaderboard)(r),
  },
  getRegistration: {
    handler: async (r) =>
      callController(ContestController.getContestRegistration)(r),
  },
  register: {
    handler: async (r) =>
      callController(ContestController.registerForContest)(r),
  },
  getRegisteredUsers: {
    handler: async (r) =>
      callController(ContestController.getContestRegisteredUsers)(r),
  },
});
