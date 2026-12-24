import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Meeting } from "../shared/types";
import { toWav } from "../src/audio";
import { EXTRACTION, fakeAi, signUp, TRANSCRIPT } from "./client";

const HELD_ON = "2026-12-02"; // a Wednesday
type Person = Awaited<ReturnType<typeof signUp>>;

async function addMeeting(user: Person, transcript = TRANSCRIPT) {
  const { data } = await user.post(`${user.home}/meetings`, {
    title: "Invoices",
    heldOn: HELD_ON,
    transcript,
  });
  return `${user.home}/meetings/${data.id}`;
}

describe("reading a meeting", () => {
  it("saves the summary, decisions, questions and dated tasks with their lines", async () => {
    const user = await signUp("Rafi", { AI: fakeAi(EXTRACTION) });
    const path = await addMeeting(user);
    expect((await user.post(`${path}/read`)).status).toBe(204);
    const meeting = (await user.get(path)).data as Meeting;
    expect(meeting.status).toBe("ready");
    expect(meeting.lines).toHaveLength(4);
    expect(meeting.notes.map((n) => [n.kind, n.line])).toEqual([
      ["decision", 2],
      ["question", 4],
    ]);
    expect(meeting.tasks[0]).toMatchObject({
      owner: "Rafi",
      dueOn: "2026-12-04",
      dueText: "by Friday",
      line: 3,
    });
  });

  it("creates one set of tasks when two people press the button together", async () => {
    const user = await signUp("Rafi", { AI: fakeAi(EXTRACTION) });
    const path = await addMeeting(user);
    const results = await Promise.all([user.post(`${path}/read`), user.post(`${path}/read`)]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((await user.get(path)).data.tasks).toHaveLength(1);
  });

  it("keeps the transcript when the model fails, gives the allowance back, and can retry", async () => {
    const ai = fakeAi("not json", new Error("model is down"), EXTRACTION);
    const user = await signUp("Rafi", { AI: ai });
    const path = await addMeeting(user);
    const failed = await user.post(`${path}/read`);
    expect([failed.status, failed.data.error.code]).toEqual([502, "ai_failed"]);
    expect(ai.calls).toHaveLength(2);
    expect((await user.get(path)).data).toMatchObject({ status: "failed", tasks: [] });
    const used = await env.DB.prepare("SELECT units FROM ai_usage WHERE subject = ?")
      .bind(user.id)
      .first("units");
    expect(used).toBe(0);
    expect((await user.post(`${path}/read`)).status).toBe(204);
  });

  it("stops at the personal daily limit and at the limit for the whole site", async () => {
    const user = await signUp("Rafi", { AI: fakeAi(EXTRACTION) });
    await env.DB.prepare("INSERT INTO ai_usage VALUES (?, ?, 45)")
      .bind(new Date().toISOString().slice(0, 10), user.id)
      .run();
    expect((await user.post(`${await addMeeting(user)}/read`)).data.error.code).toBe("ai_limit");
    const other = await signUp("Mitu", { AI: fakeAi(EXTRACTION), AI_DAILY_UNITS: "2" });
    expect((await other.post(`${await addMeeting(other)}/read`)).data.error.code).toBe("ai_quota");
  });

  it("checks the transcript before saving it", async () => {
    const user = await signUp("Rafi");
    const send = (transcript: string, heldOn = HELD_ON) =>
      user.post(`${user.home}/meetings`, { title: "T", heldOn, transcript });
    expect((await send("too short")).data.error.fields.transcript).toBeTruthy();
    expect((await send("A line.\n".repeat(801))).data.error.fields.transcript).toContain("800");
    expect((await send("x".repeat(40_001))).status).toBe(422);
    expect((await send(TRANSCRIPT, "2026-02-31")).data.error.fields.heldOn).toBeTruthy();
  });

  it("pages through a long list without gaps or repeats", async () => {
    const user = await signUp("Rafi");
    for (let i = 0; i < 23; i++) await addMeeting(user);
    const first = (await user.get(`${user.home}/meetings`)).data;
    const second = (await user.get(`${user.home}/meetings?after=${first.next}`)).data;
    const ids = [...first.meetings, ...second.meetings].map((m: Meeting) => m.id);
    expect(new Set(ids).size).toBe(23);
    expect(second.next).toBeNull();
  });
});

describe("asking", () => {
  it("answers with real citations and drops invented ones", async () => {
    const ai = fakeAi({
      found: true,
      sentences: [
        { text: "They dropped the PDF export.", sources: [2, 99] },
        { text: "It was too expensive.", sources: [99] },
      ],
    });
    const user = await signUp("Rafi", { AI: ai });
    await addMeeting(user);
    const { data } = await user.post(`${user.home}/ask`, { question: "What happened to the PDF export?" });
    expect(data.text).toBe("They dropped the PDF export.[1]");
    expect(data.sources).toMatchObject([{ n: 1, line: 2, speaker: "Mitu", meetingTitle: "Invoices" }]);
  });

  it("says it does not know when nothing matches, even with related words", async () => {
    const ai = fakeAi({ words: ["animal", "stripes"] });
    const user = await signUp("Rafi", { AI: ai });
    await addMeeting(user);
    expect((await user.post(`${user.home}/ask`, { question: "Where is the zebra?" })).data.found).toBe(false);
    expect(ai.calls).toHaveLength(1);
  });

  it("finds a line that uses other words than the question", async () => {
    const ai = fakeAi(
      { words: ["bill", "invoice", "client"] },
      { found: true, sentences: [{ text: "Rafi sends the pilot invoice by Friday.", sources: [3] }] },
    );
    const user = await signUp("Rafi", { AI: ai });
    await addMeeting(user);
    const { data } = await user.post(`${user.home}/ask`, { question: "When do customers get billed?" });
    expect(data).toMatchObject({ found: true, sources: [{ line: 3 }] });
  });

  it("refuses an answer that has no citation", async () => {
    const user = await signUp("Rafi", {
      AI: fakeAi({ found: true, sentences: [{ text: "Trust me.", sources: [] }] }),
    });
    await addMeeting(user);
    expect((await user.post(`${user.home}/ask`, { question: "Is the invoice sent?" })).data.found).toBe(
      false,
    );
  });

  it("never searches another workspace, and forgets deleted meetings", async () => {
    const ai = fakeAi({ found: true, words: [], sentences: [{ text: "Yes.", sources: [1] }] });
    const [a, b] = [await signUp("Rafi", { AI: ai }), await signUp("Mitu", { AI: ai })];
    const path = await addMeeting(a);
    const ask = (user: Person) => user.post(`${user.home}/ask`, { question: "invoice export" });
    expect((await ask(b)).data.found).toBe(false);
    expect((await ask(a)).data.found).toBe(true);
    expect((await a.delete(path)).status).toBe(204);
    expect((await ask(a)).data.found).toBe(false);
  });

  it("treats search operators in a question as plain words", async () => {
    const user = await signUp("Rafi", {
      AI: fakeAi({ found: true, sentences: [{ text: "Yes.", sources: [1] }] }),
    });
    await addMeeting(user);
    const { status } = await user.post(`${user.home}/ask`, {
      question: `invoice") OR scope:* NEAR("a* '; DROP TABLE`,
    });
    expect(status).toBe(200);
  });
});

describe("correcting a meeting", () => {
  it("lets an editor change or delete a decision and rename the meeting", async () => {
    const user = await signUp("Rafi", { AI: fakeAi(EXTRACTION) });
    const path = await addMeeting(user);
    await user.post(`${path}/read`);
    const [decision, question] = ((await user.get(path)).data as Meeting).notes;
    expect((await user.patch(`${user.home}/notes/${decision?.id}`, { text: "CSV only" })).status).toBe(204);
    expect((await user.patch(`${user.home}/notes/${decision?.id}`, { text: " " })).status).toBe(422);
    expect((await user.delete(`${user.home}/notes/${question?.id}`)).status).toBe(204);
    expect((await user.patch(path, { title: "Export plan" })).status).toBe(204);
    const meeting = (await user.get(path)).data as Meeting;
    expect(meeting.title).toBe("Export plan");
    expect(meeting.notes.map((n) => n.text)).toEqual(["CSV only"]);
  });

  it("refuses people from other workspaces", async () => {
    const owner = await signUp("Rafi", { AI: fakeAi(EXTRACTION) });
    const path = await addMeeting(owner);
    await owner.post(`${path}/read`);
    const note = ((await owner.get(path)).data as Meeting).notes[0]?.id;
    const other = await signUp("Mitu");
    expect((await other.patch(`${other.home}/notes/${note}`, { text: "Mine" })).status).toBe(404);
    expect((await other.delete(`${other.home}/notes/${note}`)).status).toBe(404);
    expect((await other.delete(`${owner.home}/notes/${note}`)).status).toBe(404);
    const id = path.split("/").at(-1);
    expect((await other.patch(`${other.home}/meetings/${id}`, { title: "Mine" })).status).toBe(404);
  });
});

describe("recordings", () => {
  const wav = (seconds = 1) => toWav(new Float32Array(16_000 * seconds)).arrayBuffer();
  const whisper = (reply: string | Error, language_probability = 0.99) => ({
    run: async (_model: string, input: { language?: string }) => {
      if (reply instanceof Error) throw reply;
      const segments = reply.split("|").map((text) => ({ text }));
      return { segments, transcription_info: { language: input.language ?? "en", language_probability } };
    },
  });
  const send = async (user: Person, body?: ArrayBuffer | string, type = "audio/wav") =>
    user.send("POST", `${user.home}/transcribe`, body ?? (await wav()), { "content-type": type });
  const used = (user: Person) =>
    env.DB.prepare("SELECT units FROM ai_usage WHERE subject = ?").bind(user.id).first("units");

  it("turns a minute of sound into text and counts it", async () => {
    const user = await signUp("Rafi", { AI: whisper(" Hello there. We can start.| no full stop here") });
    expect((await send(user, await wav(60))).data).toEqual({
      text: "Hello there.\nWe can start.\nno full stop here",
      language: "en",
    });
    expect(await used(user)).toBe(1);
  });

  it("refuses to guess the language, because the model then invents sentences", async () => {
    const user = await signUp("Rafi", { AI: whisper("I am not going to be a good job.", 0.38) });
    expect((await send(user)).data.error.code).toBe("language");
    expect(await used(user)).toBe(0);
    const chosen = await user.send("POST", `${user.home}/transcribe?language=bn`, await wav(), {
      "content-type": "audio/wav",
    });
    expect([chosen.status, chosen.data.language]).toEqual([200, "bn"]);
  });

  it("gives the allowance back when the model fails", async () => {
    const user = await signUp("Rafi", { AI: whisper(new Error("down")) });
    expect((await send(user)).data.error.code).toBe("ai_failed");
    expect(await used(user)).toBe(0);
  });

  it("refuses files that are not sound, and pieces that are too long", async () => {
    const user = await signUp("Rafi", { AI: whisper("x") });
    expect((await send(user, "x".repeat(2000))).status).toBe(422);
    expect((await send(user, undefined, "text/plain")).status).toBe(415);
    expect((await send(user, await wav(90))).status).toBe(413);
  });
});
