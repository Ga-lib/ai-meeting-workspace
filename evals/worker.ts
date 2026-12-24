import { answer, extract } from "../worker/ai";
import { parseTranscript } from "../worker/transcript";
import { CASES } from "./cases";
import { type Report, scoreAnswer, scoreExtraction } from "./score";

/** GET / scores the real model on every case. ?case=0 runs one, ?model=@cf/... tries another model. */
export default {
  async fetch(request, defaults) {
    const query = new URL(request.url).searchParams;
    const only = query.get("case");
    const model = query.get("model");
    const env = model ? { ...defaults, AI_READ_MODEL: model, AI_ASK_MODEL: model } : defaults;
    const report: Report = {};
    const misses: string[] = [];
    for (const test of only === null ? CASES : CASES.slice(Number(only), Number(only) + 1)) {
      const lines = parseTranscript(test.transcript);
      const note = (list: string[]) => misses.push(...list.map((m) => `${test.name}: ${m}`));
      const sources = lines.map((l) => ({
        n: l.no,
        meetingId: "eval",
        meetingTitle: test.name,
        heldOn: test.heldOn,
        line: l.no,
        speaker: l.speaker,
        text: l.text,
      }));
      try {
        note(scoreExtraction(report, test, await extract(env, test.name, test.heldOn, lines), lines));
        for (const q of test.ask) note(scoreAnswer(report, q, await answer(env, q.question, sources)));
      } catch (error) {
        note([`error: ${error instanceof Error ? error.message : error}`]);
      }
    }
    return Response.json({ read: env.AI_READ_MODEL, ask: env.AI_ASK_MODEL, report, misses });
  },
} satisfies ExportedHandler<Env>;
