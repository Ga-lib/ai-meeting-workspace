import type { Task } from "../shared/types";

const clean = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
const day = (iso: string, plus = 0) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + plus);
  return date.toISOString().slice(0, 10).replaceAll("-", "");
};

/** Long lines must be folded at 75 bytes, without cutting a letter in half. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let result = "";
  let size = 0;
  for (const letter of line) {
    const bytes = encoder.encode(letter).length;
    if (size + bytes > 74) {
      result += "\r\n ";
      size = 1;
    }
    result += letter;
    size += bytes;
  }
  return result;
}

export const withDueDate = (tasks: Task[]) => tasks.filter((task) => task.dueOn && task.status !== "done");

/** All-day events. The task id is the event id, so importing again updates instead of copying. */
export function calendarFile(tasks: Task[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const events = withDueDate(tasks).flatMap((task) => [
    "BEGIN:VEVENT",
    `UID:${task.id}@afterword`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${task.version}`,
    `DTSTART;VALUE=DATE:${day(task.dueOn ?? "")}`,
    `DTEND;VALUE=DATE:${day(task.dueOn ?? "", 1)}`,
    `SUMMARY:${clean(task.owner ? `${task.title} (${task.owner})` : task.title)}`,
    ...(task.meetingTitle ? [`DESCRIPTION:${clean(`From the meeting “${task.meetingTitle}”`)}`] : []),
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  ]);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Afterword//Tasks//EN",
    ...events,
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

export function saveFile(name: string, type: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
