import { batchNotesContract } from "@monkeytype/contracts/batch-notes";
import { initServer } from "@ts-rest/express";
import * as BatchNotesController from "../controllers/batch-notes";
import { callController } from "../ts-rest-adapter";

const s = initServer();
export default s.router(batchNotesContract, {
  get: {
    handler: async (r) => callController(BatchNotesController.getBatchNotes)(r),
  },
  create: {
    handler: async (r) =>
      callController(BatchNotesController.createBatchNote)(r),
  },
  update: {
    handler: async (r) =>
      callController(BatchNotesController.updateBatchNote)(r),
  },
  delete: {
    handler: async (r) =>
      callController(BatchNotesController.deleteBatchNote)(r),
  },
});
