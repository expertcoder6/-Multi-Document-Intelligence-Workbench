import pino from "pino";
import { env } from "./config/env";
import { createApp } from "./app";
import { connectDatabase, disconnectDatabase } from "./db/prisma";

const logger = pino({ level: env.LOG_LEVEL });
const app = createApp();

async function start(): Promise<void> {
  await connectDatabase();
  const server = app.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT }, "API listening");
  });

  let isShuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info({ signal }, "Shutting down API");
    server.close(() => {
      void disconnectDatabase().finally(() => {
        process.exitCode = 0;
      });
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

void start().catch((error: unknown) => {
  logger.error({ errorName: error instanceof Error ? error.name : "UnknownError" }, "API startup failed");
  void disconnectDatabase().finally(() => {
    process.exitCode = 1;
  });
});
