import { resultsContract } from "@monkeytype/contracts/results";
import { initServer } from "@ts-rest/express";
import * as ResultController from "../controllers/result";
import { callController } from "../ts-rest-adapter";

const s = initServer();
export default s.router(resultsContract, {
  get: {
    handler: async (r) => callController(ResultController.getResults)(r),
  },
  getForUserAsAdmin: {
    handler: async (r) =>
      callController(ResultController.getResultsForUserAsAdmin)(r),
  },
  getByIdForUserAsAdmin: {
    handler: async (r) =>
      callController(ResultController.getResultByIdForUserAsAdmin)(r),
  },
  setHiddenAsAdmin: {
    handler: async (r) =>
      callController(ResultController.setResultHiddenAsAdmin)(r),
  },
  setManyHiddenAsAdmin: {
    handler: async (r) =>
      callController(ResultController.setResultsHiddenAsAdmin)(r),
  },
  getById: {
    handler: async (r) => callController(ResultController.getResultById)(r),
  },
  add: {
    handler: async (r) => callController(ResultController.addResult)(r),
  },
  updateTags: {
    handler: async (r) => callController(ResultController.updateTags)(r),
  },
  deleteAll: {
    handler: async (r) => callController(ResultController.deleteAll)(r),
  },
  getLast: {
    handler: async (r) => callController(ResultController.getLastResult)(r),
  },
});
