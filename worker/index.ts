import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import type { ApiError } from "../shared/types";
import { accountRoutes, authRoutes, clientIp, deleteUsers, requireUser } from "./auth";
import { type AppEnv, AppError, log, notFound } from "./http";
import { meetingRoutes } from "./meetings";
import { taskRoutes } from "./tasks";
import { requireMember, teamRoutes, workspaceRoutes } from "./team";

export { LoginGuard } from "./guard";

/** Browsers always send Origin on writes, so a page on another site cannot act for a signed-in user. */
const sameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (!["GET", "HEAD"].includes(c.req.method) && c.req.header("origin") !== new URL(c.req.url).origin) {
    throw new AppError(403, "bad_origin", "This request came from another site.");
  }
  await next();
});

const limitBody = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new AppError(413, "too_large", "That is too much for one request.");
    },
  });

export const app = new Hono<AppEnv>()
  .basePath("/api")
  .use(async (c, next) => {
    const started = Date.now();
    c.set("requestId", crypto.randomUUID());
    await next();
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Request-Id", c.get("requestId"));
    log("info", "request", {
      id: c.get("requestId"),
      method: c.req.method,
      route: c.req.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id"),
      status: c.res.status,
      ms: Date.now() - started,
    });
  })
  .use(sameOrigin)
  .use(async (c, next) => {
    const { success } = await c.env.API_LIMIT.limit({ key: clientIp(c) });
    if (!success) throw new AppError(429, "slow_down", "Too many requests. Wait a minute and try again.");
    await next();
  })
  // About a minute of 16 kHz sound is 2 MB. Everything else is text.
  .use("/workspaces/:workspace/transcribe", limitBody(2.5 * 1024 * 1024))
  .use((c, next) => (c.req.path.endsWith("/transcribe") ? next() : limitBody(256 * 1024)(c, next)))
  .get("/health", async (c) => {
    await c.env.DB.prepare("SELECT 1 FROM users LIMIT 1").first();
    return c.json({ ok: true });
  })
  .route("/auth", authRoutes)
  .route("/", accountRoutes)
  .use("/workspaces/*", requireUser)
  .use("/workspaces", requireUser)
  .use("/invites/*", requireUser)
  .route("/", workspaceRoutes)
  .use("/workspaces/:workspace/*", requireMember)
  .route("/workspaces/:workspace", teamRoutes)
  .route("/workspaces/:workspace", meetingRoutes)
  .route("/workspaces/:workspace", taskRoutes)
  .notFound(() => {
    throw notFound("This address");
  })
  .onError((error, c) => {
    const known = error instanceof AppError;
    if (!known) log("error", "crash", { id: c.get("requestId"), message: error.message, stack: error.stack });
    const body: ApiError = {
      error: {
        code: known ? error.code : "internal",
        message: known ? error.message : "Something went wrong on our side. Please try again.",
        ...(known && error.fields ? { fields: error.fields } : {}),
        requestId: c.get("requestId"),
      },
    };
    return c.json(body, known ? error.status : 500);
  });

/** Runs once a day: expired sessions, invites, demo workspaces and old usage counters. */
export async function cleanUp(db: D1Database, now = Date.now()) {
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM invites WHERE expires_at < ?").bind(now),
    db
      .prepare("DELETE FROM ai_usage WHERE day < ?")
      .bind(new Date(now - 30 * 86_400_000).toISOString().slice(0, 10)),
  ]);
  await deleteUsers(db, "demo_expires_at < ?", now);
}

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    await cleanUp(env.DB);
    log("info", "cleaned_up", {});
  },
} satisfies ExportedHandler<Env>;
