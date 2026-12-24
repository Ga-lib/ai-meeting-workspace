import type { Line, User } from "../shared/types";
import { resolveDue } from "./due";
import { insertLines } from "./meetings";

type Task = [
  line: number,
  title: string,
  owner: string | null,
  dueText: string | null,
  status?: "doing" | "done",
];
interface Sample {
  title: string;
  daysAgo: number;
  summary: string;
  lines: string[];
  decisions: [number, string][];
  questions: [number, string][];
  tasks: Task[];
}

// A made-up company. No real people or businesses.
const SAMPLES: Sample[] = [
  {
    title: "Launch planning",
    daysAgo: 16,
    summary:
      "The team set the scope of the first Tiffin Box release: weekly plans only, with cash on delivery. Office orders move to a later release. Kitchen capacity is the main unknown.",
    lines: [
      "Nadia: Let's agree on what goes into the first release and what waits.",
      "Imran: Weekly plans are the core. Daily orders double the packing work.",
      "Nadia: Agreed. First release is weekly plans only.",
      "Farah: People keep asking for office orders of twenty boxes and up.",
      "Imran: The kitchen can't absorb that yet. I'd rather do it well later.",
      "Nadia: Fine, office orders move to the second release.",
      "Farah: For payment, most of the people I interviewed want cash on delivery.",
      "Tanvir: Cash on delivery is also quicker to build. Cards need two more weeks.",
      "Nadia: Then we launch with cash on delivery only.",
      "Tanvir: I'll set up the order database and the admin page this week.",
      "Farah: I'll turn the interviews into a one-page summary.",
      "Imran: I still don't know how many boxes we can pack before eleven in the morning.",
      "Nadia: Can you time a full packing run, Imran?",
      "Imran: Yes, I'll time one with forty boxes.",
    ],
    decisions: [
      [3, "The first release has weekly plans only."],
      [6, "Office orders move to the second release."],
      [9, "Launch with cash on delivery only."],
    ],
    questions: [[12, "How many boxes can the kitchen pack before 11:00?"]],
    tasks: [
      [10, "Set up the order database and the admin page", "Tanvir", "this week", "done"],
      [11, "Turn the interviews into a one-page summary", "Farah", null, "done"],
      [14, "Time a full packing run with forty boxes", "Imran", null, "done"],
    ],
  },
  {
    title: "Kitchen and delivery check-in",
    daysAgo: 9,
    summary:
      "The packing test showed the kitchen can finish 60 boxes before 11:00, so the launch is capped at 60 customers. Delivery starts in Banani and Gulshan. Late refunds still need a rule.",
    lines: [
      "Nadia: Imran, how did the packing test go?",
      "Imran: Forty boxes took fifty minutes. With one more person we can do sixty before eleven.",
      "Nadia: So sixty is our ceiling for launch week.",
      "Imran: Yes. Please cap sign-ups at sixty customers.",
      "Nadia: Decided. Sixty customers, then a waiting list.",
      "Tanvir: I'll add the cap and a waiting list to the sign-up form by Sunday.",
      "Farah: Which areas do we deliver to first?",
      "Imran: Banani and Gulshan. One rider can cover both before one o'clock.",
      "Nadia: Good, we start with Banani and Gulshan.",
      "Farah: What happens if a box arrives late? Do we refund the day?",
      "Nadia: I don't know yet. Let's look at what it would cost us.",
      "Farah: I'll write the first draft of the delivery message templates.",
      "Imran: And I'll hire one packing assistant before the end of the month.",
      "Tanvir: One warning: the text message provider needs a trade licence before it lets us send.",
      "Nadia: I'll send them the licence tomorrow.",
    ],
    decisions: [
      [5, "Cap the launch at 60 customers, then use a waiting list."],
      [9, "Start delivery in Banani and Gulshan."],
    ],
    questions: [[10, "Do customers get a refund when a box arrives late?"]],
    tasks: [
      [
        6,
        "Add the 60-customer cap and a waiting list to the sign-up form",
        "Tanvir",

        "by Sunday",
        "done",
      ],
      [12, "Write the first draft of the delivery message templates", "Farah", null, "doing"],
      [13, "Hire one packing assistant", "Imran", "before the end of the month", "doing"],
      [15, "Send the trade licence to the text message provider", "Nadia", "tomorrow", "done"],
    ],
  },
  {
    title: "Pricing and launch date",
    daysAgo: 2,
    summary:
      "The weekly plan will cost 1,450 taka for five lunches, and late boxes are refunded in full. The launch moves back one week because the rider contract is not signed.",
    lines: [
      "Nadia: Two things today, the price and the date.",
      "Farah: I tested three prices. At 1,450 taka a week, seven of ten people said yes.",
      "Farah: At 1,700 it fell to three of ten.",
      "Imran: Food and packing cost us 980 a week, so 1,450 still works.",
      "Nadia: Then it's 1,450 taka for five lunches.",
      "Farah: And late boxes? Support needs an answer.",
      "Imran: If it arrives after one thirty, refund that day in full. It happened twice in forty test runs.",
      "Nadia: OK, late boxes get a full refund for the day.",
      "Tanvir: The rider contract still isn't signed. I'm not comfortable launching on Monday.",
      "Nadia: Then we move the launch back by one week.",
      "Imran: I'll get the rider contract signed by Thursday.",
      "Tanvir: I'll put the price and the refund rule on the website tomorrow.",
      "Farah: I'll email the waiting list with the new date.",
      "Nadia: Who answers the phone during launch week?",
      "Farah: We haven't settled that.",
    ],
    decisions: [
      [5, "The weekly plan costs 1,450 taka for five lunches."],
      [8, "Boxes that arrive after 13:30 are refunded in full for that day."],
      [10, "Move the launch back by one week."],
    ],
    questions: [[14, "Who answers the phone during launch week?"]],
    tasks: [
      [11, "Get the rider contract signed", "Imran", "by Thursday"],
      [12, "Put the price and the refund rule on the website", "Tanvir", "tomorrow"],
      [13, "Email the waiting list with the new launch date", "Farah", null],
    ],
  },
];

/** Creates a throwaway user with a private copy of the sample workspace. */
export async function seedDemo(db: D1Database, expiresAt: number): Promise<User> {
  const now = Date.now();
  const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString().slice(0, 10);
  const user: User = {
    id: crypto.randomUUID(),
    name: "Guest",
    email: `guest-${crypto.randomUUID()}@demo.invalid`,
    isDemo: true,
  };
  const workspace = crypto.randomUUID();
  const statements = [
    db
      .prepare("INSERT INTO users (id, email, name, demo_expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(user.id, user.email, user.name, expiresAt, now),
    db
      .prepare(
        "INSERT INTO workspaces (id, name, created_by, created_at) VALUES (?, 'Tiffin Box (sample)', ?, ?)",
      )
      .bind(workspace, user.id, now),
    db
      .prepare("INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)")
      .bind(workspace, user.id, now),
  ];
  for (const sample of SAMPLES) {
    const id = crypto.randomUUID();
    const heldOn = day(-sample.daysAgo);
    const lines: Line[] = sample.lines.map((entry, i) => {
      const [speaker = "", ...rest] = entry.split(": ");
      return { no: i + 1, speaker, text: rest.join(": ") };
    });
    const notes = [
      ...sample.decisions.map(([line, text]) => ({ id: crypto.randomUUID(), kind: "decision", line, text })),
      ...sample.questions.map(([line, text]) => ({ id: crypto.randomUUID(), kind: "question", line, text })),
    ];
    const tasks = sample.tasks.map(([line, title, owner, dueText, status = "open"]) => ({
      id: crypto.randomUUID(),
      line,
      title,
      owner,
      dueOn: dueText && resolveDue(dueText, heldOn),
      dueText,
      status,
    }));
    statements.push(
      db
        .prepare(
          `INSERT INTO meetings (id, workspace_id, title, held_on, status, status_at, summary, created_by, created_at)
           VALUES (?1, ?2, ?3, ?4, 'ready', ?5, ?6, ?7, ?5)`,
        )
        .bind(id, workspace, sample.title, heldOn, now, sample.summary, user.id),
      insertLines(db, id, workspace, lines),
      db
        .prepare(
          `INSERT INTO notes (id, meeting_id, kind, body, line_no)
           SELECT value ->> 'id', ?1, value ->> 'kind', value ->> 'text', value ->> 'line' FROM json_each(?2)`,
        )
        .bind(id, JSON.stringify(notes)),
      db
        .prepare(
          `INSERT INTO tasks (id, workspace_id, meeting_id, line_no, title, owner_name, due_on, due_text, status, created_at, updated_at)
           SELECT value ->> 'id', ?1, ?2, value ->> 'line', value ->> 'title', value ->> 'owner', value ->> 'dueOn',
                  value ->> 'dueText', value ->> 'status', ?3, ?3 FROM json_each(?4)`,
        )
        .bind(workspace, id, now, JSON.stringify(tasks)),
    );
  }
  await db.batch(statements);
  return user;
}
