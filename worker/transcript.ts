import type { Line } from "../shared/types";

const TIMING = /^\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{3}\s*-->/;
const LEADING_TIME = /^[[(]?\d{1,2}:\d{2}(:\d{2})?([.,]\d+)?[\])]?\s*[-–]?\s*/;
const SPEAKER =
  /^([\p{L}][\p{L}\p{M}.'’-]*(?: [\p{L}\p{M}.'’()-]+){0,3})\s*(?:[[(]\d[\d:.]*[\])])?\s*:\s+(.+)$/u;
const LABELS = new Set(
  "action,actions,action item,action items,agenda,attendees,date,decision,decisions,due,next steps,note,notes,present,question,summary,time,todo,topic,update,warning".split(
    ",",
  ),
);

/** Turns pasted notes, chat-style transcripts, WebVTT or SRT into numbered lines. */
export function parseTranscript(raw: string): Line[] {
  const lines: Line[] = [];
  const isCaptions = /-->/.test(raw);
  for (const rawLine of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    let text = rawLine.trim();
    if (!text || TIMING.test(text) || /^WEBVTT\b/.test(text)) continue;
    if (isCaptions && /^\d+$/.test(text)) continue;
    let speaker: string | null = null;
    const voice = text.match(/^<v(?:\.[^ >]*)? ([^>]+)>(.*)$/);
    if (voice?.[1]) {
      speaker = voice[1].trim();
      text = voice[2] ?? "";
    }
    text = text
      .replace(/<\/?[a-z][^>]*>/gi, "")
      .replace(LEADING_TIME, "")
      .trim();
    const named = speaker ? null : text.match(SPEAKER);
    if (named?.[1] && named[2] && !LABELS.has(named[1].toLowerCase())) {
      speaker = named[1];
      text = named[2].trim();
    }
    if (!text) continue;
    const last = lines.at(-1);
    // Captions cut one sentence into pieces. Join them again.
    if (
      isCaptions &&
      last &&
      last.speaker === speaker &&
      !/[.!?।]$/.test(last.text) &&
      last.text.length < 400
    ) {
      last.text += ` ${text}`;
    } else {
      lines.push({ no: lines.length + 1, speaker, text });
    }
  }
  return lines;
}

const STOP = new Set(
  "a about an and any are as at be been by can did do does for from had has have how i in is it its me my of on or our say said should that the their them there they this to us was we were what when where which who whom why will with would you your".split(
    " ",
  ),
);

/** The distinct words that carry meaning, for searching and for comparing texts. */
export function keywords(text: string): string[] {
  const all = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? [];
  return [...new Set(all)].filter((word) => !STOP.has(word));
}
