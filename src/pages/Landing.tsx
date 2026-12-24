import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useLocation } from "wouter";
import type { Me } from "../../shared/types";
import { api } from "../api";
import { Button, Field, fieldErrors, Problem } from "../ui";

const LINES = [
  [9, "Tanvir", "The rider contract still isn't signed. I'm not comfortable launching on Monday."],
  [10, "Nadia", "Then we move the launch back by one week."],
  [11, "Imran", "I'll get the rider contract signed by Thursday."],
  [12, "Tanvir", "I'll put the price and the refund rule on the website tomorrow."],
  [13, "Farah", "I'll email the waiting list with the new date."],
  [14, "Nadia", "Who answers the phone during launch week?"],
] as const;
const FOUND = [
  [10, "Decision", "Move the launch back by one week"],
  [11, "Task", "Get the rider contract signed", "Imran, by Thursday"],
  [12, "Task", "Put the price and the refund rule on the website", "Tanvir, tomorrow"],
  [14, "Open question", "Who answers the phone during launch week?"],
] as const;

export function Landing() {
  const [path] = useLocation();
  const client = useQueryClient();
  const [active, setActive] = useState<number>(11);
  const [isNew, setNew] = useState(true);
  const demo = useMutation({
    mutationFn: () => api<Me>("POST", "/auth/demo"),
    onSuccess: (me) => client.setQueryData(["me"], me),
  });
  const invited = path === "/join";
  return (
    <>
      <header className="bar">
        <span className="mark">Afterword</span>
        <div className="bar-end">
          <Button
            kind="plain"
            onClick={() => {
              setNew(false);
              document.getElementById("account")?.scrollIntoView();
            }}
          >
            Sign in
          </Button>
        </div>
      </header>
      <main className="landing" id="main">
        <section className="hero">
          <h1>Every task, traced to the line where it was said.</h1>
          <div className="hero-side">
            <p>
              Add a recording or a transcript of your meeting. Afterword lists the decisions, the tasks and
              who owns them, and links each one back to the transcript so you can check it.
            </p>
            {invited ? (
              <p className="strong">
                You've been invited to a workspace. Sign in or create an account below to join.
              </p>
            ) : (
              <>
                <Button busy={demo.isPending} onClick={() => demo.mutate()}>
                  {demo.isPending ? "Preparing your demo" : "Try the demo"}
                </Button>
                <p className="hint">No sign-up. You get a private copy with three sample meetings.</p>
              </>
            )}
            <Problem error={demo.error} />
          </div>
        </section>

        <section className="specimen" aria-label="Example">
          <ol className="transcript">
            {LINES.map(([no, speaker, text]) => (
              <li key={no} className={no === active ? "lit" : ""}>
                <span className="no">{no}</span>
                <p>
                  <b>{speaker}</b> {text}
                </p>
              </li>
            ))}
          </ol>
          <ul className="found">
            {FOUND.map(([no, kind, text, detail]) => (
              <li key={no}>
                <button type="button" aria-pressed={no === active} onClick={() => setActive(no)}>
                  <span className="no">{no}</span>
                  <span>
                    <span className="kind">{kind}</span>
                    {text}
                    {detail && <small>{detail}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="facts">
          <h2>What it does with a meeting</h2>
          <dl>
            <div>
              <dt>Reads it</dt>
              <dd>
                Works with recordings, plain notes, chat-style transcripts, and VTT or SRT captions from a
                call.
              </dd>
            </div>
            <div>
              <dt>Checks itself</dt>
              <dd>
                An item is dropped if the transcript doesn't back it up. Owners and deadlines must appear in
                the text.
              </dd>
            </div>
            <div>
              <dt>Remembers</dt>
              <dd>
                Ask a question across all your meetings. You get an answer with its sources, or a plain “not
                found”.
              </dd>
            </div>
          </dl>
        </section>

        <SignIn key={String(isNew)} isNew={isNew} setNew={setNew} />
      </main>
      <footer className="foot">
        <span>Afterword is a portfolio project.</span>
        <a href="https://github.com/Ga-lib/ai-meeting-workspace">Source code on GitHub</a>
      </footer>
    </>
  );
}

function SignIn({ isNew, setNew }: { isNew: boolean; setNew: (isNew: boolean) => void }) {
  const client = useQueryClient();
  const submit = useMutation({
    mutationFn: (body: object) => api<Me>("POST", isNew ? "/auth/register" : "/auth/login", body),
    onSuccess: (me) => client.setQueryData(["me"], me),
  });
  const errors = fieldErrors(submit.error);
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!submit.isPending) submit.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  }
  return (
    <section className="sign-in" id="account">
      <h2>{isNew ? "Create a free account" : "Sign in"}</h2>
      <form onSubmit={onSubmit} noValidate>
        {isNew && (
          <Field label="Your name" error={errors.name}>
            {(props) => <input {...props} name="name" autoComplete="name" maxLength={80} />}
          </Field>
        )}
        <Field label="Email" error={errors.email}>
          {(props) => <input {...props} name="email" type="email" autoComplete="email" />}
        </Field>
        <Field
          label="Password"
          error={errors.password}
          {...(isNew ? { hint: "At least 10 characters." } : {})}
        >
          {(props) => (
            <input
              {...props}
              name="password"
              type="password"
              maxLength={128}
              autoComplete={isNew ? "new-password" : "current-password"}
            />
          )}
        </Field>
        <Problem error={submit.error} />
        <div className="actions">
          <Button type="submit" busy={submit.isPending}>
            {isNew ? "Create account" : "Sign in"}
          </Button>
          <Button kind="plain" onClick={() => setNew(!isNew)}>
            {isNew ? "I already have an account" : "Create an account instead"}
          </Button>
        </div>
      </form>
    </section>
  );
}
