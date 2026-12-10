import { faqContract } from "@monkeytype/contracts/faq";
import { initServer } from "@ts-rest/express";
import * as FaqController from "../controllers/faq";
import { callController } from "../ts-rest-adapter";

const s = initServer();
export default s.router(faqContract, {
  get: {
    handler: async (r) => callController(FaqController.getFaq)(r),
  },
  update: {
    handler: async (r) => callController(FaqController.updateFaq)(r),
  },
});
