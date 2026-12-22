import "./load-env";
import * as db from "./init/db";
import jobs from "./jobs";
import {
  getLiveConfiguration,
  updateFromConfigurationFile,
} from "./init/configuration";
import app from "./app";
import { Server } from "http";
import { version } from "./version";
import { recordServerVersion } from "./utils/prometheus";
import * as RedisClient from "./init/redis";
import queues from "./queues";
import workers from "./workers";
import Logger from "./utils/logger";
import * as EmailClient from "./init/email-client";
import { attachContestWebSocket } from "./contest/websocket";
import * as FirebaseAdmin from "./init/firebase-admin";
import { createIndicies as leaderboardDbSetup } from "./dal/leaderboards";
import { createIndicies as blocklistDbSetup } from "./dal/blocklist";
import { createIndicies as connectionsDbSetup } from "./dal/connections";
import { createIndicies as contestRegistrationDbSetup } from "./dal/contest-registration";
import { getErrorMessage } from "./utils/error";

async function bootServer(port: number): Promise<Server> {
  try {
    Logger.info(`Starting server version ${version}`);
    Logger.info(`Starting server in ${process.env["MODE"]} mode`);
    FirebaseAdmin.init();
    Logger.info(`Connecting to database ${process.env["DB_NAME"]}...`);
    await db.connect();
    Logger.success("Connected to database");

    Logger.info("Fetching live configuration...");
    await getLiveConfiguration();
    Logger.success("Live configuration fetched");
    await updateFromConfigurationFile();

    Logger.info("Initializing email client...");
    await EmailClient.init();

    Logger.info("Connecting to redis...");
    await RedisClient.connect();

    if (RedisClient.isConnected()) {
      Logger.success("Connected to redis");
      const connection = RedisClient.getConnection();

      Logger.info("Initializing queues...");
      queues.forEach((queue) => {
        queue.init(connection ?? undefined);
      });
      Logger.success(
        `Queues initialized: ${queues
          .map((queue) => queue.queueName)
          .join(", ")}`,
      );

      Logger.info("Initializing workers...");
      workers.forEach(async (worker) => {
        await worker(connection ?? undefined).run();
      });
      Logger.success(
        `Workers initialized: ${workers
          .map((worker) => worker(connection ?? undefined).name)
          .join(", ")}`,
      );
    }

    Logger.info("Starting cron jobs...");
    jobs.forEach((job) => job.start());
    Logger.success("Cron jobs started");

    Logger.info("Setting up leaderboard indicies...");
    await leaderboardDbSetup();

    Logger.info("Setting up blocklist indicies...");
    await blocklistDbSetup();

    Logger.info("Setting up connections indicies...");
    await connectionsDbSetup();

    Logger.info("Setting up contest registration indicies...");
    await contestRegistrationDbSetup();

    recordServerVersion(version);
  } catch (error) {
    Logger.error("Failed to boot server");
    const message = getErrorMessage(error);
    Logger.error(message ?? "Unknown error");
    console.error(error);
    return process.exit(1);
  }

  const server = app.listen(PORT, () => {
    Logger.success(`API server listening on port ${port}`);
  });
  attachContestWebSocket(server);
  closeOnShutdown(server);
  return server;
}

/**
 * On a pm2 reload the old process gets SIGINT once the new one listens: stop
 * taking connections, let open requests finish, then exit. Long-lived
 * connections (the contest websocket) are cut after a few seconds; pm2 kills
 * the process at kill_timeout if it is still around.
 */
function closeOnShutdown(server: Server): void {
  let closing = false;
  const close = (signal: string): void => {
    if (closing) return;
    closing = true;
    Logger.info(`${signal} received: finishing open requests, then exiting`);
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on("SIGINT", () => close("SIGINT"));
  process.on("SIGTERM", () => close("SIGTERM"));
}

const PORT = parseInt(process.env["PORT"] ?? "5005", 10);

void bootServer(PORT);
