import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { LIMITS, type Me, type User, type Workspace } from "../shared/types";
import { seedDemo } from "./demo";
import { type AppEnv, AppError, type Ctx, randomToken, readBody, sha256 } from "./http";

const COOKIE = "session";
const DAY = 86_400_000;
export const SESSION_MS = 14 * DAY;
export const DEMO_MS = DAY;

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address."));
const newPassword = z
  .string()
  .min(LIMITS.passwordMin, `Use at least ${LIMITS.passwordMin} characters.`)
  .max(128, "Use at most 128 characters.")
  .refine((p) => new Set(p).size >= 5, "Use a less repetitive password.");
const personName = z.string().trim().min(1, "Enter your name.").max(80);

async function startSession(c: Ctx, userId: string, lifetime: number) {
  const token = randomToken();
  const now = Date.now();
  await c.env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  )
    .bind(await sha256(token), userId, now, now + lifetime)
    .run();
  setCookie(c, COOKIE, token, {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
    maxAge: lifetime / 1000,
  });
}

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, COOKIE, "host");
  const row = token
    ? await c.env.DB.prepare(
        `SELECT u.id, u.name, u.email, u.demo_expires_at AS demo
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
        .bind(await sha256(token), Date.now())
        .first<{ id: string; name: string; email: string; demo: number | null }>()
    : null;
  if (!row) throw new AppError(401, "signed_out", "Please sign in.");
  c.set("user", { id: row.id, name: row.name, email: row.email, isDemo: row.demo !== null });
  await next();
});

const authLimit = createMiddleware<AppEnv>(async (c, next) => {
  const { success } = await c.env.AUTH_LIMIT.limit({ key: clientIp(c) });
  if (!success) throw new AppError(429, "slow_down", "Too many attempts. Wait a minute and try again.");
  await next();
});

export const clientIp = (c: Ctx) => c.req.header("cf-connecting-ip") ?? "local";
const guard = (c: Ctx, name: string) => c.env.GUARD.get(c.env.GUARD.idFromName(name));

async function verifyPassword(c: Ctx, name: string, password: string, stored: string | null) {
  const result = await guard(c, name).check(password, stored);
  if (result === "locked") {
    throw new AppError(429, "locked", "Too many wrong passwords. Try again in 15 minutes.");
  }
  return result === "ok";
}

async function describe(c: Ctx, user: User): Promise<Me> {
  const { results } = await c.env.DB.prepare(
    `SELECT w.id, w.name, m.role FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = ? ORDER BY w.created_at, w.id`,
  )
    .bind(user.id)
    .all<Workspace>();
  return { user, workspaces: results };
}

export const authRoutes = new Hono<AppEnv>()
  .post("/register", authLimit, async (c) => {
    const body = await readBody(c, z.object({ name: personName, email, password: newPassword }));
    const id = crypto.randomUUID();
    const workspace = crypto.randomUUID();
    const now = Date.now();
    const hash = await guard(c, `new:${id}`).createHash(body.password);
    const db = c.env.DB;
    try {
      await db.batch([
        db
          .prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(id, body.email, body.name, hash, now),
        db
          .prepare("INSERT INTO workspaces (id, name, created_by, created_at) VALUES (?, ?, ?, ?)")
          .bind(workspace, `${body.name}'s workspace`, id, now),
        db
          .prepare(
            "INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)",
          )
          .bind(workspace, id, now),
      ]);
    } catch (error) {
      if (String(error).includes("UNIQUE constraint failed: users.email")) {
        const message = "This email already has an account. Sign in instead.";
        throw new AppError(409, "email_taken", message, { email: message });
      }
      throw error;
    }
    await startSession(c, id, SESSION_MS);
    return c.json(await describe(c, { id, name: body.name, email: body.email, isDemo: false }), 201);
  })

  .post("/login", authLimit, async (c) => {
    const body = await readBody(
      c,
      z.object({ email, password: z.string().min(1, "Enter your password.").max(128) }),
    );
    const row = await c.env.DB.prepare(
      "SELECT id, name, email, password_hash AS hash FROM users WHERE email = ?",
    )
      .bind(body.email)
      .first<{ id: string; name: string; email: string; hash: string | null }>();
    const ok = await verifyPassword(
      c,
      `login:${body.email}|${clientIp(c)}`,
      body.password,
      row?.hash ?? null,
    );
    if (!ok || !row) throw new AppError(401, "wrong_login", "The email or password is wrong.");
    await startSession(c, row.id, SESSION_MS);
    return c.json(await describe(c, { id: row.id, name: row.name, email: row.email, isDemo: false }));
  })

  .post("/demo", authLimit, async (c) => {
    const user = await seedDemo(c.env.DB, Date.now() + DEMO_MS);
    await startSession(c, user.id, DEMO_MS);
    return c.json(await describe(c, user), 201);
  })

  .post("/logout", async (c) => {
    const token = getCookie(c, COOKIE, "host");
    if (token) {
      await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await sha256(token))
        .run();
    }
    deleteCookie(c, COOKIE, { prefix: "host", path: "/", secure: true });
    return c.body(null, 204);
  });

export const accountRoutes = new Hono<AppEnv>()
  .get("/me", requireUser, async (c) => c.json(await describe(c, c.get("user"))))

  .post("/account/password", authLimit, requireUser, async (c) => {
    const body = await readBody(c, z.object({ current: z.string().min(1).max(128), next: newPassword }));
    const user = c.get("user");
    await confirmPassword(c, body.current, "current");
    const hash = await guard(c, `new:${user.id}`).createHash(body.next);
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(hash, user.id),
      // A new password signs out every device.
      c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    ]);
    await startSession(c, user.id, SESSION_MS);
    return c.body(null, 204);
  })

  .post("/account/delete", authLimit, requireUser, async (c) => {
    const body = await readBody(c, z.object({ password: z.string().min(1).max(128) }));
    const user = c.get("user");
    await confirmPassword(c, body.password, "password");
    const stranded = await c.env.DB.prepare(
      `SELECT w.name FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
       WHERE m.user_id = ?1 AND m.role = 'owner'
         AND EXISTS (SELECT 1 FROM memberships o WHERE o.workspace_id = m.workspace_id AND o.user_id <> ?1)
         AND NOT EXISTS (SELECT 1 FROM memberships o
                         WHERE o.workspace_id = m.workspace_id AND o.user_id <> ?1 AND o.role = 'owner')
       LIMIT 1`,
    )
      .bind(user.id)
      .first<{ name: string }>();
    if (stranded) {
      throw new AppError(409, "last_owner", `Make someone else an owner of “${stranded.name}” first.`);
    }
    await deleteUsers(c.env.DB, "id = ?", user.id);
    deleteCookie(c, COOKIE, { prefix: "host", path: "/", secure: true });
    return c.body(null, 204);
  });

async function confirmPassword(c: Ctx, password: string, field: string) {
  const user = c.get("user");
  if (user.isDemo) throw new AppError(403, "demo", "The demo has no password. It is deleted after a day.");
  const row = await c.env.DB.prepare("SELECT password_hash AS hash FROM users WHERE id = ?")
    .bind(user.id)
    .first<{ hash: string | null }>();
  if (!(await verifyPassword(c, `confirm:${user.id}`, password, row?.hash ?? null))) {
    throw new AppError(403, "wrong_password", "That password is wrong.", {
      [field]: "That password is wrong.",
    });
  }
}

/** Removes users together with the workspaces nobody else belongs to. */
export async function deleteUsers(
  db: D1Database,
  where: "id = ?" | "demo_expires_at < ?",
  value: string | number,
) {
  const users = `SELECT id FROM users WHERE ${where.replace("?", "?1")}`;
  await db.batch([
    db
      .prepare(
        `DELETE FROM workspaces WHERE id IN (SELECT workspace_id FROM memberships WHERE user_id IN (${users}))
         AND NOT EXISTS (SELECT 1 FROM memberships o
                         WHERE o.workspace_id = workspaces.id AND o.user_id NOT IN (${users}))`,
      )
      .bind(value),
    db.prepare(`DELETE FROM users WHERE ${where}`).bind(value),
  ]);
}
