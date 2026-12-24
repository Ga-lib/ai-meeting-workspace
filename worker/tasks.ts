import { Hono } from "hono";
import { z } from "zod";
import type { Task } from "../shared/types";
import { type AppEnv, AppError, notFound, readBody } from "./http";
import { canEdit } from "./team";

export const taskColumns = `t.id, t.meeting_id AS meetingId, m.title AS meetingTitle, t.line_no AS line, t.title,
  t.owner_name AS owner, t.due_on AS dueOn, t.due_text AS dueText, t.status, t.version
  FROM tasks t LEFT JOIN meetings m ON m.id = t.meeting_id`;

const fields = {
  title: z.string().trim().min(1, "Describe the task.").max(400),
  owner: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .transform((v) => v || null),
  dueOn: z.iso.date("Enter a valid date.").nullable(),
};

export const taskRoutes = new Hono<AppEnv>()
  .get("/tasks", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT ${taskColumns} WHERE t.workspace_id = ?
       ORDER BY t.status = 'done', t.due_on IS NULL, t.due_on, t.created_at DESC, t.id LIMIT 500`,
    )
      .bind(c.get("workspaceId"))
      .all<Task>();
    return c.json({ tasks: results });
  })

  .post("/tasks", canEdit, async (c) => {
    const body = await readBody(c, z.object(fields));
    const id = crypto.randomUUID();
    const now = Date.now();
    await c.env.DB.prepare(
      `INSERT INTO tasks (id, workspace_id, title, owner_name, due_on, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
    )
      .bind(id, c.get("workspaceId"), body.title, body.owner, body.dueOn, now)
      .run();
    return c.json({ id }, 201);
  })

  .patch("/tasks/:task", canEdit, async (c) => {
    const body = await readBody(
      c,
      z.object({
        version: z.number().int(),
        title: fields.title.optional(),
        owner: fields.owner.optional(),
        dueOn: fields.dueOn.optional(),
        status: z.enum(["open", "doing", "done"]).optional(),
      }),
    );
    // The version stops one person from silently overwriting another person's change.
    const row = await c.env.DB.prepare(
      `UPDATE tasks SET
         title = COALESCE(?1, title), status = COALESCE(?2, status),
         owner_name = CASE WHEN ?3 THEN ?4 ELSE owner_name END,
         due_on = CASE WHEN ?5 THEN ?6 ELSE due_on END,
         version = version + 1, updated_at = ?7
       WHERE id = ?8 AND workspace_id = ?9 AND version = ?10 RETURNING version`,
    )
      .bind(
        body.title ?? null,
        body.status ?? null,
        body.owner === undefined ? 0 : 1,
        body.owner ?? null,
        body.dueOn === undefined ? 0 : 1,
        body.dueOn ?? null,
        Date.now(),
        c.req.param("task"),
        c.get("workspaceId"),
        body.version,
      )
      .first<{ version: number }>();
    if (row) return c.json(row);
    const exists = await c.env.DB.prepare("SELECT 1 FROM tasks WHERE id = ? AND workspace_id = ?")
      .bind(c.req.param("task"), c.get("workspaceId"))
      .first();
    if (!exists) throw notFound("This task");
    throw new AppError(409, "changed", "Someone else just changed this task. Here is the latest version.");
  })

  .delete("/tasks/:task", canEdit, async (c) => {
    const row = await c.env.DB.prepare("DELETE FROM tasks WHERE id = ? AND workspace_id = ? RETURNING id")
      .bind(c.req.param("task"), c.get("workspaceId"))
      .first();
    if (!row) throw notFound("This task");
    return c.body(null, 204);
  });
