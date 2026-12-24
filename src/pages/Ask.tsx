import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "wouter";
import type { Answer, Source, Workspace } from "../../shared/types";
import { api } from "../api";
import { Button, Field, fieldErrors, Loading, Page, Problem, showDate } from "../ui";

const EXAMPLES = [
  "What price did we agree on?",
  "Which areas do we deliver to first?",
  "What happens when a box is late?",
];

export function Ask({ workspace }: { workspace: Workspace }) {
  const [question, setQuestion] = useState("");
  const ask = useMutation({
    mutationFn: (text: string) => api<Answer>("POST", `/workspaces/${workspace.id}/ask`, { question: text }),
  });
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!ask.isPending) ask.mutate(question);
  }
  const link = (s: Source) => `/w/${workspace.id}/meetings/${s.meetingId}#line-${s.line}`;
  return (
    <Page
      title="Ask"
      aside={
        <p className="muted">
          Searches every meeting in {workspace.name} and shows where the answer comes from.
        </p>
      }
    >
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Your question" error={fieldErrors(ask.error).question}>
          {(props) => (
            <input
              {...props}
              value={question}
              maxLength={300}
              onChange={(e) => setQuestion(e.target.value)}
            />
          )}
        </Field>
        <div className="actions">
          <Button type="submit" busy={ask.isPending}>
            Ask
          </Button>
        </div>
        {workspace.name === "Tiffin Box (sample)" && (
          <ul className="examples" aria-label="Example questions">
            {EXAMPLES.map((text) => (
              <li key={text}>
                <Button
                  kind="quiet"
                  busy={ask.isPending}
                  onClick={() => {
                    setQuestion(text);
                    ask.mutate(text);
                  }}
                >
                  {text}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </form>
      <Problem error={ask.error} />
      <div aria-live="polite">
        {ask.isPending && <Loading rows={3} />}
        {ask.data && !ask.isPending && (
          <article className="answer">
            <p className="summary">
              {ask.data.text.split(/(\[\d+\])/).map((part, i) => {
                const source = ask.data.sources.find((s) => part === `[${s.n}]`);
                return source ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the text never reorders
                  <Link key={i} className="cite" href={link(source)} aria-label={`Source ${source.n}`}>
                    {source.n}
                  </Link>
                ) : (
                  part
                );
              })}
            </p>
            {!ask.data.found && (
              <p className="muted">Try other words, or a name that was used in the meeting.</p>
            )}
            {ask.data.sources.length > 0 && (
              <>
                <h2>Sources</h2>
                <ol className="sources">
                  {ask.data.sources.map((s) => (
                    <li key={s.n}>
                      <span className="no">{s.n}</span>
                      <div>
                        <p>
                          {s.speaker && <b>{s.speaker}</b>} {s.text}
                        </p>
                        <Link href={link(s)}>
                          {s.meetingTitle}, {showDate(s.heldOn)}, line {s.line}
                        </Link>
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </article>
        )}
      </div>
    </Page>
  );
}
