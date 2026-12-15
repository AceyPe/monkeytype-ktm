import cors from "cors";
import helmet from "helmet";
import { addApiRoutes } from "./api/routes";
import express, { urlencoded, json } from "express";
import contextMiddleware from "./middlewares/context";
import errorHandlingMiddleware from "./middlewares/error";
import { badAuthRateLimiterHandler } from "./middlewares/rate-limit";
import { compatibilityCheckMiddleware } from "./middlewares/compatibilityCheck";
import { COMPATIBILITY_CHECK_HEADER } from "@monkeytype/contracts";
import { createETagGenerator } from "./utils/etag";
import { v4RequestBody } from "./middlewares/utility";

const etagFn = createETagGenerator({ weak: true });

function buildApp(): express.Application {
  const app = express();
  app.use(urlencoded({ extended: true }));
  app.use(json());
  app.use(
    cors({
      exposedHeaders: [COMPATIBILITY_CHECK_HEADER],
      credentials: true,
      origin: true,
    }),
  );
  app.use(helmet());

  app.set("trust proxy", 1);

  app.use(compatibilityCheckMiddleware);
  app.use(contextMiddleware);

  app.use(badAuthRateLimiterHandler);
  // TEMP: root rate limiter disabled — users behind shared NAT IPs (event venue)
  // were hitting the 1000 req/hour per-IP limit. Re-enable once keyed per user.
  // app.use(rootRateLimiter);
  app.use(v4RequestBody);

  app.set("etag", etagFn);

  addApiRoutes(app);

  app.use(errorHandlingMiddleware);

  return app;
}

export default buildApp();
