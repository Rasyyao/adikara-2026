import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { Config } from "./config/index.js";
import { errorHandler, notFoundHandler } from "./http/middleware/error-handler.js";
import { createObjectStorage, type ObjectStorage } from "./lib/storage.js";
import { createTokenService } from "./lib/token.js";
import type { Repositories } from "./repositories/index.js";
import { API_PREFIX, createApiRouter, createLimits, createRouteGroups } from "./routes/index.js";
import { createServices, type ServiceOptions } from "./services/index.js";
import { buildOpenApi } from "./docs/openapi.js";
import { createDocsRouter } from "./docs/ui.js";

/** For routes that carry a whiteboard scene or an edited AI reply. */
const LARGE_BODY_LIMIT = "2mb";
const BLOCK_BODY_LIMIT = "256kb";

export interface AppDeps {
  config: Config;
  /** Resolves when the database answers; rejects otherwise. */
  pingDb: () => Promise<void>;
  /** Every repository, grouped by role. In production these are the Prisma ones; tests pass in-memory versions. */
  repositories: Repositories;
  /** Overrides for the session rules (clock, PIN generator, ...). Tests only. */
  sessionOptions?: ServiceOptions["session"];
  /** Where materials are stored. Defaults to R2 from `config.storage`. Tests pass an in-memory one. */
  storage?: ObjectStorage;
}

export async function createApp({ config, pingDb, repositories, sessionOptions, storage }: AppDeps) {
  const tokens = createTokenService({ secret: config.jwtSecret, ttlSeconds: config.jwtTtlMinutes * 60 });
  const resolvedStorage = storage ?? createObjectStorage(config.storage);
  const services = await createServices(repositories, tokens, {
    bcryptCost: config.bcryptCost,
    storage: resolvedStorage,
    session: {
      ttlMs: config.sessionTtlMinutes * 60 * 1000,
      presenceGraceMs: config.sessionPresenceGraceSeconds * 1000,
      ...sessionOptions,
    },
  });

  const groups = createRouteGroups(services, createLimits(config), resolvedStorage);

  const app = express();

  if (config.docsEnabled) app.use("/docs", createDocsRouter(buildOpenApi(groups)));

  app.use(helmet());
  app.use(cors({ origin: config.corsOrigins }));
  // Most bodies are tiny, so the default is strict. These two carry a drawing or an edited AI reply (a mindmap, a test)
  // and get a larger limit; the first parser that matches reads the body and the strict one then skips it.
  app.use(
    [
      new RegExp(`^${API_PREFIX}/sessions/[^/]+/board$`),
      new RegExp(`^${API_PREFIX}/sessions/[^/]+/live$`),
      new RegExp(`^${API_PREFIX}/chats/[^/]+/messages/[^/]+$`),
    ],
    express.json({ limit: LARGE_BODY_LIMIT }),
  );
  // A Soal Blok answer is a whole Blockly workspace (a modest program is 5–15 KB of JSON), and a problem can carry the
  // teacher's block answer key: room for a large program, just above the validators' own 200 000-character cap.
  app.use(
    [
      new RegExp(`^${API_PREFIX}/sessions/[^/]+/problems/[^/]+/check$`),
      new RegExp(`^${API_PREFIX}/problems/[^/]+/check$`),
      new RegExp(`^${API_PREFIX}/problems(/[^/]+)?$`),
    ],
    express.json({ limit: BLOCK_BODY_LIMIT }),
  );
  app.use(express.json({ limit: "10kb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/readyz", async (_req, res) => {
    try {
      await pingDb();
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ error: { code: "db_unavailable", message: "Database is not reachable" } });
    }
  });

  app.use(API_PREFIX, createApiRouter(groups, tokens));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
