import { Hono } from "hono";
import { z } from "zod";
import {
  LIMITS,
  type Line,
  type Meeting,
  type MeetingRow,
  type Note,
  type Source,
  type Task,
} from "../shared/types";
import { answer, extract, relatedWords, transcribe } from "./ai";
import { type AppEnv, AppError, type Ctx, notFound, readBody } from "./http";
import { taskColumns } from "./tasks";
import { canEdit } from "./team";
import { keywords, parseTranscript } from "./transcript";
import { COSTS, metered } from "./usage";

const PAGE = 20;
/** With fewer lines than this, the question is searched again with related words. */
const ENOUGH_LINES = 6;
const OWN_NOTE = "meeting_id IN (SELECT id FROM meetings WHERE workspace_id = ?)";
const STALE_MS = 3 * 60_000;
export const isoDate = z.iso.date("Enter a valid date.");
export const scopeOf = (workspaceId: string) => `w${workspaceId.replaceAll("-", "")}`;

async function meetingInWorkspace(c: Ctx) {
  const row = await c.env.DB.prepare(
    "SELECT id, title, held_on AS heldOn, status, summary FROM meetings WHERE id = ? AND workspace_id = ?",
  )
    .bind(c.req.param("meeting") ?? "", c.get("workspaceId"))
    .first<Omit<Meeting, "lines" | "notes" | "tasks">>();
  if (!row) throw notFound("This meeting");
  return row;
}

async function readLines(db: D1Database, meetingId: string) {
  const { results } = await db
    .prepare(
      "SELECT line_no AS no, speaker, body AS text FROM transcript_lines WHERE meeting_id = ? ORDER BY line_no",
    )
    .bind(meetingId)
    .all<Line>();
  return results;
}

export const meetingRoutes = new Hono<AppEnv>()
  .get("/meetings", async (c) => {
    const [heldOn = "9999-99-99", id = "~"] = (c.req.query("after") ?? "").split("_").filter(Boolean);
    const { results } = await c.env.DB.prepare(
      `SELECT m.id, m.title, m.held_on AS heldOn, m.status, m.summary,
         (SELECT COUNT(*) FROM notes n WHERE n.meeting_id = m.id AND n.kind = 'decision') AS decisions,
         (SELECT COUNT(*) FROM tasks t WHERE t.meeting_id = m.id AND t.status <> 'done') AS openTasks
       FROM meetings m WHERE m.workspace_id = ?1 AND (m.held_on, m.id) < (?2, ?3)
       ORDER BY m.held_on DESC, m.id DESC LIMIT ${PAGE + 1}`,
    )
      .bind(c.get("workspaceId"), heldOn, id)
      .all<MeetingRow>();
    const meetings = results.slice(0, PAGE);
    const last = meetings.at(-1);
    return c.json({ meetings, next: results.length > PAGE && last ? `${last.heldOn}_${last.id}` : null });
  })

  .post("/meetings", canEdit, async (c) => {
    const body = await readBody(
      c,
      z.object({
        title: z.string().trim().min(1, "Give the meeting a title.").max(140),
        heldOn: isoDate,
        transcript: z
          .string()
          .trim()
          .min(40, "Paste a little more text, at least 40 characters.")
          .max(
            LIMITS.transcriptChars,
            `Keep it under ${LIMITS.transcriptChars.toLocaleString("en")} characters.`,
          ),
      }),
    );
    const lines = parseTranscript(body.transcript);
    if (!lines.length || lines.length > LIMITS.transcriptLines) {
      const message = lines.length
        ? `Keep it under ${LIMITS.transcriptLines} lines.`
        : "There is no readable text in this transcript.";
      throw new AppError(422, "invalid", message, { transcript: message });
    }
    const id = crypto.randomUUID();
    const now = Date.now();
    const db = c.env.DB;
    await db.batch([
      db
        .prepare(
          `INSERT INTO meetings (id, workspace_id, title, held_on, status, status_at, created_by, created_at)
           VALUES (?1, ?2, ?3, ?4, 'new', ?5, ?6, ?5)`,
        )
        .bind(id, c.get("workspaceId"), body.title, body.heldOn, now, c.get("user").id),
      insertLines(db, id, c.get("workspaceId"), lines),
    ]);
    return c.json({ id }, 201);
  })

  .get("/meetings/:meeting", async (c) => {
    const meeting = await meetingInWorkspace(c);
    const db = c.env.DB;
    const [lines, notes, tasks] = await Promise.all([
      readLines(db, meeting.id),
      db
        .prepare(
          "SELECT id, kind, body AS text, line_no AS line FROM notes WHERE meeting_id = ? ORDER BY line_no, id",
        )
        .bind(meeting.id)
        .all<Note>(),
      db
        .prepare(`SELECT ${taskColumns} WHERE t.meeting_id = ? ORDER BY t.line_no, t.id`)
        .bind(meeting.id)
        .all<Task>(),
    ]);
    return c.json<Meeting>({ ...meeting, lines, notes: notes.results, tasks: tasks.results });
  })

  .post("/meetings/:meeting/read", canEdit, async (c) => {
    const meeting = await meetingInWorkspace(c);
    const db = c.env.DB;
    const now = Date.now();
    // Only one request can move the meeting to "reading", so two clicks never create two sets of tasks.
    const claimed = await db
      .prepare(
        `UPDATE meetings SET status = 'reading', status_at = ?1
         WHERE id = ?2 AND (status IN ('new', 'failed') OR (status = 'reading' AND status_at < ?3)) RETURNING id`,
      )
      .bind(now, meeting.id, now - STALE_MS)
      .first();
    if (!claimed) throw new AppError(409, "already_read", "This meeting is already read or being read.");
    try {
      const found = await metered(c.env, c.get("user"), COSTS.extract, async () =>
        extract(c.env, meeting.title, meeting.heldOn, await readLines(db, meeting.id)),
      );
      const notes = [
        ...found.decisions.map((d) => ({ ...d, kind: "decision" })),
        ...found.questions.map((q) => ({ ...q, kind: "question" })),
      ].map((n) => ({ ...n, id: crypto.randomUUID() }));
      const tasks = found.tasks.map((t) => ({ ...t, id: crypto.randomUUID() }));
      await db.batch([
        db
          .prepare(
            `INSERT INTO notes (id, meeting_id, kind, body, line_no)
             SELECT value ->> 'id', ?1, value ->> 'kind', value ->> 'text', value ->> 'line' FROM json_each(?2)`,
          )
          .bind(meeting.id, JSON.stringify(notes)),
        db
          .prepare(
            `INSERT INTO tasks (id, workspace_id, meeting_id, line_no, title, owner_name, due_on, due_text, created_at, updated_at)
             SELECT value ->> 'id', ?1, ?2, value ->> 'line', value ->> 'text', value ->> 'owner',
                    value ->> 'dueOn', value ->> 'dueText', ?3, ?3 FROM json_each(?4)`,
          )
          .bind(c.get("workspaceId"), meeting.id, now, JSON.stringify(tasks)),
        db
          .prepare("UPDATE meetings SET status = 'ready', status_at = ?, summary = ? WHERE id = ?")
          .bind(Date.now(), found.summary, meeting.id),
      ]);
    } catch (error) {
      await db
        .prepare("UPDATE meetings SET status = 'failed', status_at = ? WHERE id = ?")
        .bind(Date.now(), meeting.id)
        .run();
      throw error;
    }
    return c.body(null, 204);
  })

  .delete("/meetings/:meeting", canEdit, async (c) => {
    const meeting = await meetingInWorkspace(c);
    await c.env.DB.prepare("DELETE FROM meetings WHERE id = ?").bind(meeting.id).run();
    return c.body(null, 204);
  })

  .post("/ask", async (c) => {
    const { question } = await readBody(
      c,
      z.object({
        question: z.string().trim().min(3, "Type a question.").max(300, "Keep it under 300 characters."),
      }),
    );
    const db = c.env.DB;
    const workspaceId = c.get("workspaceId");
    const reply = await metered(c.env, c.get("user"), COSTS.ask, async () => {
      let sources = await search(db, workspaceId, keywords(question));
      if (sources.length < ENOUGH_LINES) {
        const more = keywords((await relatedWords(c.env, question)).join(" "));
        sources = await search(db, workspaceId, [...keywords(question), ...more]);
      }
      return answer(c.env, question, sources);
    });
    return c.json(reply);
  })

  .post("/transcribe", canEdit, async (c) => {
    if (c.req.header("content-type") !== "audio/wav") {
      throw new AppError(415, "not_audio", "Send the recording as WAV.");
    }
    const wav = await c.req.arrayBuffer();
    if (wav.byteLength < 1000 || new TextDecoder().decode(wav.slice(0, 4)) !== "RIFF") {
      throw new AppError(422, "invalid", "This is not a readable recording.");
    }
    const language = c.req.query("language");
    if (language !== undefined && !/^[a-z]{2,3}$/.test(language)) {
      throw new AppError(422, "invalid", "This language isn't known.");
    }
    const user = c.get("user");
    return c.json(await metered(c.env, user, COSTS.minuteOfAudio, () => transcribe(c.env, wav, language)));
  })

  .patch("/meetings/:meeting", canEdit, async (c) => {
    const { title } = await readBody(
      c,
      z.object({ title: z.string().trim().min(1, "Give the meeting a title.").max(140) }),
    );
    const { id } = await meetingInWorkspace(c);
    await c.env.DB.prepare("UPDATE meetings SET title = ? WHERE id = ?").bind(title, id).run();
    return c.body(null, 204);
  })

  .patch("/notes/:note", canEdit, async (c) => {
    const { text } = await readBody(
      c,
      z.object({ text: z.string().trim().min(1, "Write something, or delete it.").max(400) }),
    );
    const row = await c.env.DB.prepare(`UPDATE notes SET body = ? WHERE id = ? AND ${OWN_NOTE} RETURNING id`)
      .bind(text, c.req.param("note"), c.get("workspaceId"))
      .first();
    if (!row) throw notFound("This note");
    return c.body(null, 204);
  })

  .delete("/notes/:note", canEdit, async (c) => {
    const row = await c.env.DB.prepare(`DELETE FROM notes WHERE id = ? AND ${OWN_NOTE} RETURNING id`)
      .bind(c.req.param("note"), c.get("workspaceId"))
      .first();
    if (!row) throw notFound("This note");
    return c.body(null, 204);
  });

export function insertLines(db: D1Database, meetingId: string, workspaceId: string, lines: Line[]) {
  return db
    .prepare(
      `INSERT INTO transcript_lines (meeting_id, scope, line_no, speaker, body)
       SELECT ?1, ?2, value ->> 'no', value ->> 'speaker', value ->> 'text' FROM json_each(?3)`,
    )
    .bind(meetingId, scopeOf(workspaceId), JSON.stringify(lines));
}

/** The best-matching lines plus their neighbours, because an answer often sits next to the match. */
export async function search(db: D1Database, workspaceId: string, words: string[]): Promise<Source[]> {
  const terms = [...new Set(words)].slice(0, 24);
  if (!terms.length) return [];
  const match = `scope : ${scopeOf(workspaceId)} AND {speaker body} : (${terms.map((t) => `"${t}"`).join(" OR ")})`;
  const { results } = await db
    .prepare(
      `WITH hits AS (
         SELECT l.meeting_id, l.line_no, bm25(lines_fts, 0.0, 2.0, 1.0) AS score
         FROM lines_fts JOIN transcript_lines l ON l.id = lines_fts.rowid
         WHERE lines_fts MATCH ?1 ORDER BY score LIMIT 12
       )
       SELECT l.meeting_id AS meetingId, m.title AS meetingTitle, m.held_on AS heldOn,
              l.line_no AS line, l.speaker, l.body AS text
       FROM hits h
       JOIN transcript_lines l ON l.meeting_id = h.meeting_id AND l.line_no BETWEEN h.line_no - 1 AND h.line_no + 2
       JOIN meetings m ON m.id = l.meeting_id
       WHERE m.workspace_id = ?2
       GROUP BY l.id ORDER BY m.held_on, m.id, l.line_no`,
    )
    .bind(match, workspaceId)
    .all<Omit<Source, "n">>();
  return results.map((row, i) => ({ ...row, n: i + 1 }));
}
