import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { Invite, Member, Role } from "../shared/types";
import { type AppEnv, AppError, type Ctx, notFound, randomToken, readBody, sha256 } from "./http";

const INVITE_MS = 7 * 86_400_000;
const MAX_WORKSPACES = 10;
const name = z.string().trim().min(1, "Enter a name.").max(80);

/** Every workspace route passes here first. Outsiders get "not found", not "forbidden". */
export const requireMember = createMiddleware<AppEnv>(async (c, next) => {
  const workspaceId = c.req.param("workspace") ?? "";
  const row = await c.env.DB.prepare("SELECT role FROM memberships WHERE workspace_id = ? AND user_id = ?")
    .bind(workspaceId, c.get("user").id)
    .first<{ role: Role }>();
  if (!row) throw notFound("This workspace");
  c.set("workspaceId", workspaceId);
  c.set("role", row.role);
  await next();
});

export const canEdit = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("role") === "viewer")
    throw new AppError(403, "read_only", "You can view this workspace but not change it.");
  await next();
});

const isOwner = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get("role") !== "owner") throw new AppError(403, "owners_only", "Only an owner can do this.");
  await next();
});

const noDemo = (c: Ctx) => {
  if (c.get("user").isDemo) throw new AppError(403, "demo", "Create a free account to work with a team.");
};

/** Changes a membership only if the workspace still has an owner afterwards. */
async function changeMember(c: Ctx, sql: string, values: unknown[], userId: string, losesOwner: boolean) {
  const workspaceId = c.get("workspaceId");
  const safe = losesOwner
    ? ` AND (role <> 'owner' OR (SELECT COUNT(*) FROM memberships o
         WHERE o.workspace_id = memberships.workspace_id AND o.role = 'owner') > 1)`
    : "";
  const row = await c.env.DB.prepare(`${sql} WHERE workspace_id = ? AND user_id = ?${safe} RETURNING user_id`)
    .bind(...values, workspaceId, userId)
    .first();
  if (row) return;
  const exists = await c.env.DB.prepare("SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ?")
    .bind(workspaceId, userId)
    .first();
  if (!exists) throw notFound("This member");
  throw new AppError(
    409,
    "last_owner",
    "A workspace needs at least one owner. Make someone else an owner first.",
  );
}

export const workspaceRoutes = new Hono<AppEnv>()
  .post("/workspaces", async (c) => {
    noDemo(c);
    const body = await readBody(c, z.object({ name }));
    const id = crypto.randomUUID();
    const now = Date.now();
    const user = c.get("user").id;
    const made = await c.env.DB.prepare(
      `INSERT INTO workspaces (id, name, created_by, created_at)
       SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM workspaces WHERE created_by = ?3) < ${MAX_WORKSPACES}
       RETURNING id`,
    )
      .bind(id, body.name, user, now)
      .first();
    if (!made) throw new AppError(409, "too_many", `You can create up to ${MAX_WORKSPACES} workspaces.`);
    await c.env.DB.prepare(
      "INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)",
    )
      .bind(id, user, now)
      .run();
    return c.json({ id }, 201);
  })

  .post("/invites/preview", async (c) => {
    const invite = await findInvite(c);
    return c.json({ workspace: invite.workspace, role: invite.role });
  })

  .post("/invites/accept", async (c) => {
    noDemo(c);
    const invite = await findInvite(c);
    // Someone who is already a member keeps the role they have.
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO memberships (workspace_id, user_id, role, created_at)
         SELECT workspace_id, ?1, role, ?2 FROM invites WHERE id = ?3 ON CONFLICT DO NOTHING`,
      ).bind(c.get("user").id, Date.now(), invite.id),
      c.env.DB.prepare("DELETE FROM invites WHERE id = ?").bind(invite.id),
    ]);
    return c.json({ id: invite.workspaceId });
  });

async function findInvite(c: Ctx) {
  const { token } = await readBody(c, z.object({ token: z.string().min(20).max(100) }));
  const invite = await c.env.DB.prepare(
    `SELECT i.id, i.role, i.workspace_id AS workspaceId, w.name AS workspace
     FROM invites i JOIN workspaces w ON w.id = i.workspace_id WHERE i.token_hash = ? AND i.expires_at > ?`,
  )
    .bind(await sha256(token), Date.now())
    .first<{ id: string; role: Role; workspaceId: string; workspace: string }>();
  if (!invite) throw new AppError(404, "bad_invite", "This invite link has expired or was already used.");
  return invite;
}

export const teamRoutes = new Hono<AppEnv>()
  .patch("/", isOwner, async (c) => {
    const body = await readBody(c, z.object({ name }));
    await c.env.DB.prepare("UPDATE workspaces SET name = ? WHERE id = ?")
      .bind(body.name, c.get("workspaceId"))
      .run();
    return c.body(null, 204);
  })

  .delete("/", isOwner, async (c) => {
    await c.env.DB.prepare("DELETE FROM workspaces WHERE id = ?").bind(c.get("workspaceId")).run();
    return c.body(null, 204);
  })

  .get("/members", async (c) => {
    const db = c.env.DB;
    const [members, invites] = await Promise.all([
      db
        .prepare(
          `SELECT u.id, u.name, u.email, m.role FROM memberships m JOIN users u ON u.id = m.user_id
           WHERE m.workspace_id = ? ORDER BY m.created_at, u.id`,
        )
        .bind(c.get("workspaceId"))
        .all<Member>(),
      db
        .prepare(
          "SELECT id, role, expires_at AS expiresAt FROM invites WHERE workspace_id = ? AND expires_at > ? ORDER BY created_at",
        )
        .bind(c.get("workspaceId"), Date.now())
        .all<Invite>(),
    ]);
    return c.json({ members: members.results, invites: c.get("role") === "owner" ? invites.results : [] });
  })

  .patch("/members/:member", isOwner, async (c) => {
    const { role } = await readBody(c, z.object({ role: z.enum(["owner", "editor", "viewer"]) }));
    await changeMember(c, "UPDATE memberships SET role = ?", [role], c.req.param("member"), role !== "owner");
    return c.body(null, 204);
  })

  .delete("/members/:member", async (c) => {
    const member = c.req.param("member");
    if (member !== c.get("user").id && c.get("role") !== "owner") {
      throw new AppError(403, "owners_only", "Only an owner can remove other people.");
    }
    await changeMember(c, "DELETE FROM memberships", [], member, true);
    return c.body(null, 204);
  })

  .post("/invites", isOwner, async (c) => {
    noDemo(c);
    const { role } = await readBody(c, z.object({ role: z.enum(["editor", "viewer"]) }));
    const token = randomToken();
    const now = Date.now();
    const made = await c.env.DB.prepare(
      `INSERT INTO invites (id, workspace_id, token_hash, role, created_by, created_at, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
       WHERE (SELECT COUNT(*) FROM invites WHERE workspace_id = ?2 AND expires_at > ?6) < 20 RETURNING id`,
    )
      .bind(
        crypto.randomUUID(),
        c.get("workspaceId"),
        await sha256(token),
        role,
        c.get("user").id,
        now,
        now + INVITE_MS,
      )
      .first();
    if (!made) throw new AppError(409, "too_many", "Remove an old invite first. A workspace can have 20.");
    // The token goes after the # so it never reaches server logs.
    return c.json({ url: `${new URL(c.req.url).origin}/join#${token}` }, 201);
  })

  .delete("/invites/:invite", isOwner, async (c) => {
    await c.env.DB.prepare("DELETE FROM invites WHERE id = ? AND workspace_id = ?")
      .bind(c.req.param("invite"), c.get("workspaceId"))
      .run();
    return c.body(null, 204);
  });
