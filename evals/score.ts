import type { Answer, Line } from "../shared/types";
import type { Extracted } from "../worker/ai";
import type { Case, Label } from "./cases";

export interface Tally {
  right: number;
  total: number;
}
export type Report = Record<string, Tally>;

const add = (report: Report, key: string, right: number, total: number) => {
  report[key] ??= { right: 0, total: 0 };
  report[key].right += right;
  report[key].total += total;
};
const holds = (text: string, part: string) =>
  text.normalize("NFC").toLowerCase().includes(part.normalize("NFC").toLowerCase());

/** An item is right when it has the labelled word and points at the labelled line or one next to it. */
function pair<T extends { text: string; line: number }>(found: T[], labels: Label[], lines: Line[]) {
  const left = [...found];
  return labels.flatMap((label) => {
    const at = left.findIndex(
      (f) => Math.abs(f.line - label.line) <= 1 && holds(`${f.text} ${lines[f.line - 1]?.text}`, label.has),
    );
    return at < 0 ? [] : [{ label, item: left.splice(at, 1)[0] as T }];
  });
}

export function scoreExtraction(report: Report, test: Case, found: Extracted, lines: Line[]): string[] {
  const misses: string[] = [];
  for (const kind of ["decisions", "tasks", "questions"] as const) {
    const items: { text: string; line: number }[] = found[kind];
    const pairs = pair(items, test[kind], lines);
    add(report, `${kind}: found`, pairs.length, test[kind].length);
    add(report, `${kind}: correct`, pairs.length, items.length);
    for (const label of test[kind]) {
      if (!pairs.some((p) => p.label === label)) misses.push(`missed ${kind} line ${label.line}`);
    }
    for (const item of items) {
      if (!pairs.some((p) => p.item === item)) misses.push(`extra ${kind} line ${item.line}: ${item.text}`);
    }
  }
  for (const { label, item } of pair(found.tasks, test.tasks, lines)) {
    if (label.owner !== undefined) {
      add(report, "task owner", Number(item.owner === label.owner), 1);
      if (item.owner !== label.owner) misses.push(`owner of line ${label.line}: ${item.owner}`);
    }
    if (label.dueOn !== undefined) {
      add(report, "task due date", Number(item.dueOn === label.dueOn), 1);
      if (item.dueOn !== label.dueOn) misses.push(`due date of line ${label.line}: ${item.dueOn}`);
    }
  }
  return misses;
}

export function scoreAnswer(report: Report, expected: Case["ask"][number], answer: Answer): string[] {
  if (expected.expect === null) {
    add(report, "says “not found” when it should", Number(!answer.found), 1);
    return answer.found ? [`should refuse “${expected.question}”: ${answer.text}`] : [];
  }
  const right = answer.found && holds(answer.text, expected.expect);
  const cited = answer.sources.some((s) => Math.abs(s.line - (expected.line ?? 0)) <= 1);
  add(report, "answers", Number(right), 1);
  add(report, "answers citing the right line", Number(right && cited), 1);
  return right && cited ? [] : [`“${expected.question}”: ${answer.text}`];
}
