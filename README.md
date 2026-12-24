# Afterword

[![CI](https://github.com/Ga-lib/ai-meeting-workspace/actions/workflows/ci.yml/badge.svg)](https://github.com/Ga-lib/ai-meeting-workspace/actions/workflows/ci.yml)

Add a recording or a transcript of a meeting. Afterword lists the decisions, the tasks and who owns them, and links each one to the line where it was said.

**Live:** <https://afterword.xahangalib19.workers.dev> (press **Try the demo**, no sign-up)

![A meeting with its decisions and tasks on the left and the numbered transcript on the right](docs/meeting.png)

## What it does

- **Reads a meeting.** Recordings up to 20 minutes, plain notes, chat-style transcripts, and VTT or SRT captions.
- **Checks the model.** An item is dropped if no nearby line supports it. An owner or deadline must appear in the transcript. Dates are worked out in code, not by the model.
- **Answers questions** across all meetings, with sources, or says it did not find anything. If the words of the question find little, it searches again with related words.
- **Leaves people in charge.** Fix or delete anything the AI got wrong, edit and copy a follow-up message, and download due dates for a calendar.
- **Works for a team.** Owners, editors and viewers, one-time invite links, and a task board that never silently overwrites someone else's change.

## How well the AI does

Eight hand-labelled meetings in [`evals/`](evals/cases.ts), including one in Bangla, one that tries to give the AI orders, and one where nothing was decided. Results of one run on 24 December 2026:

| Check                                          | Result                  |
| ---------------------------------------------- | ----------------------- |
| Tasks found                                    | 14 of 15, none invented |
| Task owner / due date                          | 14 of 14 / 12 of 12     |
| Decisions found                                | 8 of 8, plus 2 extra    |
| Open questions found                           | 5 of 5, plus 1 extra    |
| Questions answered, with the right source line | 9 of 9                  |
| Says "not found" when the answer is missing    | 5 of 5                  |

Results change a little from run to run. The run before this one, with an earlier prompt, answered 7 of 9.

These scores start from text. Recordings were only tried by hand with two short computer-voice clips. The English one came back word for word. The Bangla one was first heard as English, and the model made up fluent sentences. So the app now asks for the language when the model is not sure, and warns that Bangla is less accurate.

Two of the eight meetings were added after the prompts were final. This is a small set, so treat it as a regression check, not as proof for every meeting. The first version scored 0 of 6 on answers, because the model left its sources out and unsourced answers are refused. Sources are now a required field.

## Built to run for free

| Part     | Choice                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------ |
| Web app  | React, TypeScript, Vite                                                                                |
| API      | Hono on Cloudflare Workers. It does not go to sleep.                                                   |
| Database | Cloudflare D1 (SQLite) with migrations, foreign keys and full-text search                              |
| AI       | Workers AI: gpt-oss-120b reads meetings, gpt-oss-20b answers questions, Whisper writes down recordings |
| Tests    | Vitest in the real Workers runtime, Playwright, axe                                                    |

There is no payment card and no API key anywhere in the project. [Architecture](docs/architecture.md) explains how the parts fit, and [Security](SECURITY.md) lists what is protected and what is not.

## Run it

Needs Node.js 22 or newer.

```bash
npm install
npm run build
npm run dev
```

Open <http://localhost:5173>. Everything except the AI works offline. The AI needs a free Cloudflare account: run `npx wrangler login` once.

| Command            | What it does                                                             |
| ------------------ | ------------------------------------------------------------------------ |
| `npm run check`    | Lint and type-check                                                      |
| `npm test`         | 68 API and text tests                                                    |
| `npm run test:e2e` | 5 browser journeys on desktop and phone sizes, with accessibility checks |
| `npm run eval`     | Scores the real model on the labelled meetings                           |

## Deploy your own

1. `npx wrangler login`
2. `npx wrangler d1 create afterword`, then put the new ID in `wrangler.jsonc`
3. `npm run deploy`

Or add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as repository secrets and run **Actions → Deploy**.

## Known limits

- No email is sent, so addresses are not verified and a forgotten password cannot be reset.
- The free AI allowance is shared by all visitors. When it runs out, reading and asking pause until 00:00 UTC. Everything else keeps working.
- A transcript can have up to 40,000 characters or 800 lines. A recording can be 20 minutes long and does not say who spoke, so names must be added by hand.
- Search matches words. The AI suggests related words when needed, but a question can still miss a line that is worded very differently.
- Spoken dates are understood in English only. In other languages the words are kept and the date stays empty.

## License

[MIT](LICENSE)
