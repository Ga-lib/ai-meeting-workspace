import type { Meeting } from "../shared/types";
import { showDate } from "./ui";

/** The meeting as a plain message that reads well in email and chat apps. */
export function followUp(meeting: Meeting): string {
  const list = (title: string, items: string[]) =>
    items.length ? `\n\n${title}\n${items.map((item) => `- ${item}`).join("\n")}` : "";
  const notes = (kind: "decision" | "question") =>
    meeting.notes.filter((n) => n.kind === kind).map((n) => n.text);
  const tasks = meeting.tasks
    .filter((task) => task.status !== "done")
    .map((task) => {
      const due = task.dueOn ? `by ${showDate(task.dueOn)}` : task.dueText;
      const who = [task.owner ?? "no owner yet", due].filter(Boolean).join(", ");
      return `${task.title} (${who})`;
    });
  return (
    `${meeting.title}, ${showDate(meeting.heldOn)}\n\n${meeting.summary ?? ""}` +
    list("Decisions", notes("decision")) +
    list("Tasks", tasks) +
    list("Open questions", notes("question"))
  );
}
