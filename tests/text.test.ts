import { describe, expect, it } from "vitest";
import { cite, ground } from "../worker/ai";
import { resolveDue } from "../worker/due";
import { parseTranscript } from "../worker/transcript";

describe("dates from words, for a meeting on Wednesday 2 December 2026", () => {
  it.each([
    ["by Friday", "2026-12-04"],
    ["Wednesday", "2026-12-09"],
    ["next Monday", "2026-12-07"],
    ["next Friday", "2026-12-11"],
    ["tomorrow", "2026-12-03"],
    ["the day after tomorrow", "2026-12-04"],
    ["end of day", "2026-12-02"],
    ["this week", "2026-12-04"],
    ["by the end of next week", "2026-12-11"],
    ["before the end of the month", "2026-12-31"],
    ["in two weeks", "2026-12-16"],
    ["within 3 days", "2026-12-05"],
    ["by 15 December", "2026-12-15"],
    ["January 5th", "2027-01-05"],
    ["2027-02-01", "2027-02-01"],
    ["31 February", null],
    ["soon", null],
    ["after the launch", null],
  ])("%s", (phrase, date) => expect(resolveDue(phrase, "2026-12-02")).toBe(date));
});

describe("transcripts", () => {
  it("reads names, times and plain notes", () => {
    const text = "[00:01:05] Rafi Khan: Hello there\nMitu (00:07): Hi\nDecision: ship it\n\n  a plain note  ";
    expect(parseTranscript(text)).toEqual([
      { no: 1, speaker: "Rafi Khan", text: "Hello there" },
      { no: 2, speaker: "Mitu", text: "Hi" },
      { no: 3, speaker: null, text: "Decision: ship it" },
      { no: 4, speaker: null, text: "a plain note" },
    ]);
  });
  it("joins captions that were cut mid-sentence", () => {
    const vtt =
      "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\n<v Rafi>We ship\n\n2\n00:00:03.000 --> 00:00:05.000\n<v Rafi>on Friday.\n\n3\n00:00:05.000 --> 00:00:06.000\n<v Mitu>Fine.";
    expect(parseTranscript(vtt)).toEqual([
      { no: 1, speaker: "Rafi", text: "We ship on Friday." },
      { no: 2, speaker: "Mitu", text: "Fine." },
    ]);
  });
  it("does not mistake a sentence with a colon or a link for a name", () => {
    expect(parseTranscript("We have two options for the next launch: now or later")[0]?.speaker).toBeNull();
    expect(parseTranscript("see https://example.com/a: ok")[0]?.speaker).toBeNull();
  });
  it("reads Bangla", () => {
    expect(parseTranscript("মিতু: আমি কাল পাঠাব।")).toEqual([{ no: 1, speaker: "মিতু", text: "আমি কাল পাঠাব।" }]);
  });
});

describe("checking the model's output against the transcript", () => {
  const lines = parseTranscript(
    "Rafi: I will send the invoice by Friday\nMitu: We drop the PDF export\nRafi: Thanks all",
  );
  const base = { summary: "s", decisions: [], tasks: [], questions: [] };
  it("drops invented and repeated items, and corrects a line that is off by one", () => {
    const decision = { text: "Drop the PDF export", line: 1 };
    const result = ground(
      { ...base, decisions: [decision, decision, { text: "Hire astronauts", line: 2 }] },
      lines,
      "2026-12-02",
    );
    expect(result.decisions).toEqual([{ text: "Drop the PDF export", line: 2 }]);
  });
  it("keeps the model's line when it fits, even if a neighbour shares more words", () => {
    const visit = parseTranscript(
      "Kamal: The museum is free on the 14th or 21st\nSadia: Let's take the 21st",
    );
    const decision = { text: "Visit the museum on the 21st", line: 2 };
    expect(ground({ ...base, decisions: [decision] }, visit, "2026-12-02").decisions[0]?.line).toBe(2);
  });
  it("drops an owner or a deadline nobody mentioned", () => {
    const task = { text: "Send the invoice", line: 1, owner: "Zed", due: "by Monday" };
    expect(ground({ ...base, tasks: [task] }, lines, "2026-12-02").tasks[0]).toMatchObject({
      owner: null,
      dueText: null,
      dueOn: null,
    });
  });
  it("renumbers citations in reading order", () => {
    const source = (n: number) => ({
      n,
      meetingId: "m",
      meetingTitle: "M",
      heldOn: "2026-12-02",
      line: n,
      speaker: null,
      text: "t",
    });
    const result = cite(
      [
        { text: "B.", sources: [3, 1] },
        { text: "Again.", sources: [3] },
      ],
      [source(1), source(2), source(3)],
    );
    expect(result.text).toBe("B.[1][2] Again.[1]");
    expect(result.sources.map((s) => s.line)).toEqual([3, 1]);
  });
});
