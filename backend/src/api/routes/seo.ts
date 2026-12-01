import { seoContract } from "@monkeytype/contracts/seo";
import { initServer } from "@ts-rest/express";
import * as SeoController from "../controllers/seo";
import { callController } from "../ts-rest-adapter";

const s = initServer();
export default s.router(seoContract, {
  get: {
    handler: async (r) => callController(SeoController.getSeo)(r),
  },
  update: {
    handler: async (r) => callController(SeoController.updateSeo)(r),
  },
});
