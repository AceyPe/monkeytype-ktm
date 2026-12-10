import { badgesContract } from "@monkeytype/contracts/badges";
import { initServer } from "@ts-rest/express";
import * as BadgesController from "../controllers/badges";
import { callController } from "../ts-rest-adapter";

const s = initServer();
export default s.router(badgesContract, {
  get: {
    handler: async (r) => callController(BadgesController.getBadges)(r),
  },
  create: {
    handler: async (r) => callController(BadgesController.createBadge)(r),
  },
  update: {
    handler: async (r) => callController(BadgesController.updateBadge)(r),
  },
  delete: {
    handler: async (r) => callController(BadgesController.deleteBadge)(r),
  },
  getHolders: {
    handler: async (r) => callController(BadgesController.getBadgeHolders)(r),
  },
  grant: {
    handler: async (r) => callController(BadgesController.grantBadge)(r),
  },
  revoke: {
    handler: async (r) => callController(BadgesController.revokeBadge)(r),
  },
});
