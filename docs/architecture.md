# Architecture

```mermaid
flowchart LR
  B[Browser] -->|static files| A[Workers assets]
  B -->|/api| W[Worker: Hono]
  W --> D[(D1 database)]
  W --> G[LoginGuard: Durable Object]
  W --> M[Workers AI]
  C[Daily cron] --> W
```

## Data

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ memberships : has
  workspaces ||--o{ memberships : has
  workspaces ||--o{ invites : has
  workspaces ||--o{ meetings : has
  workspaces ||--o{ tasks : has
  meetings ||--o{ transcript_lines : has
  meetings ||--o{ notes : "decisions, questions"
  meetings |o--o{ tasks : "found in"
```

Deleting a workspace or meeting removes everything under it through foreign keys. Triggers keep the full-text index in step.

## Writing down a recording

1. The browser opens the file and turns it into 16 kHz mono sound. The original file is not uploaded.
2. It cuts the sound into pieces of up to a minute, at the quietest moment near the end, and sends them one by one. A failure halfway keeps the text so far.
3. Whisper returns the text. If it is less than 70% sure of the language, the text is refused, because it then tends to invent sentences.
4. The text goes into the form for a person to check. Nothing is saved until they press save, and the sound is never stored.

## Reading a meeting

1. The transcript is split into numbered lines and saved first, so an AI failure never loses it.
2. One `UPDATE ... WHERE status IN (...)` claims the meeting. A second click gets a 409 and no duplicate tasks.
3. The model returns JSON that must fit a schema. A bad reply is retried once.
4. Code checks each item against the transcript, then turns words like "by Friday" into a date counted from the meeting day.
5. Summary, notes and tasks are saved in one transaction.

## Asking

Full-text search picks up to 12 matching lines plus their neighbours, only from the current workspace. The model must name source lines for every sentence. A sentence without a real source is removed, and an answer without any becomes "not found". With fewer than six lines, the small model suggests related words and the search runs once more. If there are still no lines, the answer is "not found" without asking the model.

## Decisions

| Decision                                                | Why                                                                                                                         |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare instead of a sleeping free server            | The demo opens at once, and database and AI are on the same free plan                                                       |
| Passwords are hashed in a Durable Object                | A safe scrypt hash needs far more than the 10 ms of CPU a free Worker request gets                                          |
| Every workspace route goes through one membership check | A new route is protected by default                                                                                         |
| Outsiders get 404, not 403                              | It does not reveal that a workspace exists                                                                                  |
| Tasks carry a version number                            | Two people editing at once get a clear conflict, not a lost change                                                          |
| AI use is counted per person and for the whole site     | One visitor cannot use up the free allowance                                                                                |
| Two models                                              | The larger one was better at reading and ignored planted instructions. The smaller one answered every test question, faster |
