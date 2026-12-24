import { describe, expect, it } from "vitest";
import type { Meeting, Task } from "../shared/types";
import { quietCut } from "../src/audio";
import { calendarFile } from "../src/calendar";
import { followUp } from "../src/followUp";

const task = (values: Partial<Task>): Task => ({
  id: "t1",
  title: "Book the museum",
  owner: "Kamal",
  dueOn: "2026-12-31",
  dueText: null,
  status: "open",
  version: 1,
  line: 4,
  meetingId: "m1",
  meetingTitle: "Staff room",
  ...values,
});

describe("calendar file", () => {
  const unfold = (text: string) => text.replaceAll("\r\n ", "");

  it("has one all-day event for each unfinished task with a date", () => {
    const text = calendarFile([
      task({}),
      task({ id: "t2", dueOn: null }),
      task({ id: "t3", status: "done" }),
    ]);
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(text).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n");
    expect(text).toContain("SUMMARY:Book the museum (Kamal)\r\n");
  });

  it("escapes special characters and folds long lines without breaking letters", () => {
    const title = `Buy pens, paper; and ${"বাংলা ".repeat(20)}\nBEGIN:VEVENT`;
    const text = calendarFile([task({ title })]);
    for (const line of text.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(unfold(text)).toContain("Buy pens\\, paper\\; and বাংলা");
    expect(text.split("\r\n").filter((line) => line === "BEGIN:VEVENT")).toHaveLength(1);
  });
});

it("writes a follow-up message without finished tasks or empty sections", () => {
  const meeting: Meeting = {
    id: "m1",
    title: "Staff room",
    heldOn: "2026-12-24",
    status: "ready",
    summary: "The trip has a date.",
    lines: [],
    notes: [{ id: "n1", kind: "decision", text: "Go on the 21st", line: 3 }],
    tasks: [
      task({}),
      task({ id: "t2", title: "Write the form", owner: null, dueOn: null, dueText: "soon" }),
      task({ status: "done", title: "Old" }),
    ],
  };
  expect(followUp(meeting)).toBe(
    `Staff room, 24 Dec 2026

The trip has a date.

Decisions
- Go on the 21st

Tasks
- Book the museum (Kamal, by 31 Dec 2026)
- Write the form (no owner yet, soon)`,
  );
});

it("cuts a recording in a quiet moment and never beyond a minute", () => {
  const sound = new Float32Array(100 * 16_000).fill(0.5);
  sound.fill(0, 57 * 16_000, 58 * 16_000);
  const cut = quietCut(sound, 0);
  expect(cut / 16_000).toBeGreaterThan(57);
  expect(cut / 16_000).toBeLessThan(58);
  expect(quietCut(sound, cut)).toBe(sound.length);
});
