const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  ten: 10,
};
const DAY_MS = 86_400_000;

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function calendarDate(year: number, month: number, day: number): string | null {
  const ms = Date.UTC(year, month, day);
  return new Date(ms).getUTCMonth() === month ? iso(ms) : null;
}

/**
 * Turns the words people say ("by Friday", "end of the month") into a date, counted from the
 * meeting day. The model only copies the words: language models are unreliable at calendars.
 */
export function resolveDue(phrase: string, heldOn: string): string | null {
  const text = phrase.toLowerCase();
  const base = Date.parse(`${heldOn}T00:00:00Z`);
  const start = new Date(base);
  const weekday = start.getUTCDay();

  const exact = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (exact) return calendarDate(Number(exact[1]), Number(exact[2]) - 1, Number(exact[3]));

  if (/\bday after tomorrow\b/.test(text)) return iso(base + 2 * DAY_MS);
  if (/\btomorrow\b/.test(text)) return iso(base + DAY_MS);
  if (/\b(today|tonight|end of (the )?day|eod)\b/.test(text)) return iso(base);

  const month = MONTHS.findIndex((m) => new RegExp(`\\b(${m}|${m.slice(0, 3)})\\b`).test(text));
  const dayNumber = text.match(/\b(\d{1,2})(st|nd|rd|th)?\b/);
  if (month >= 0 && dayNumber) {
    const year = start.getUTCFullYear();
    const thisYear = calendarDate(year, month, Number(dayNumber[1]));
    return thisYear && thisYear < heldOn ? calendarDate(year + 1, month, Number(dayNumber[1])) : thisYear;
  }

  const span = text.match(/\b(?:in|within)\s+(\d+|[a-z]+)\s+(day|week)s?\b/);
  if (span?.[1]) {
    const count = Number(span[1]) || NUMBERS[span[1]];
    if (count) return iso(base + count * (span[2] === "week" ? 7 : 1) * DAY_MS);
  }

  const next = /\bnext\b/.test(text);
  const monday = base - ((weekday + 6) % 7) * DAY_MS;
  const named = DAYS.findIndex((d) => text.includes(d));
  if (named >= 0) {
    if (next) return iso(monday + (7 + ((named + 6) % 7)) * DAY_MS);
    return iso(base + ((named - weekday + 7) % 7 || 7) * DAY_MS);
  }
  if (/\bend of (the |this |next )?month\b/.test(text)) {
    return iso(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + (next ? 2 : 1), 0));
  }
  if (/\b(end of (the |this |next )?week|this week|next week)\b/.test(text)) {
    return iso(Math.max(base, monday + (next ? 11 : 4) * DAY_MS));
  }
  return null;
}
