import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import type { Meeting, Note, Workspace } from "../../shared/types";
import { api } from "../api";
import { FollowUp, NoteForm, RenameForm } from "../MeetingDialogs";
import { TaskRow } from "../TaskRow";
import { Button, Confirm, Loading, Page, Problem, showDate } from "../ui";

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const update = () => setHash(location.hash);
    addEventListener("hashchange", update);
    return () => removeEventListener("hashchange", update);
  }, []);
  return hash;
}

export function MeetingPage({ workspace, id }: { workspace: Workspace; id: string }) {
  const client = useQueryClient();
  const [path, go] = useLocation();
  const search = useSearch();
  const endpoint = `/workspaces/${workspace.id}/meetings/${id}`;
  const key = [workspace.id, "meeting", id];
  const canEdit = workspace.role !== "viewer";
  const [open, setOpen] = useState<"follow-up" | "rename" | "delete" | null>(null);
  const close = () => setOpen(null);
  const meeting = useQuery({
    queryKey: key,
    queryFn: () => api<Meeting>("GET", endpoint),
    refetchInterval: (query) => (query.state.data?.status === "reading" ? 3000 : false),
  });
  const read = useMutation({
    mutationFn: () => api("POST", `${endpoint}/read`),
    onSettled: () => client.invalidateQueries({ queryKey: [workspace.id] }),
  });
  const remove = useMutation({
    mutationFn: () => api("DELETE", endpoint),
    onSuccess: () => {
      client.removeQueries({ queryKey: key });
      client.invalidateQueries({ queryKey: [workspace.id] });
      go(`/w/${workspace.id}/meetings`);
    },
  });

  const status = meeting.data?.status;
  const started = useRef(false);
  const { mutate } = read;
  useEffect(() => {
    if (search !== "read" || status !== "new" || started.current) return;
    started.current = true;
    go(path, { replace: true });
    mutate();
  }, [search, status, path, go, mutate]);

  const line = Number(useHash().match(/^#line-(\d+)$/)?.[1]);
  const loaded = Boolean(meeting.data);
  useEffect(() => {
    if (loaded && line) document.getElementById(`line-${line}`)?.scrollIntoView({ block: "center" });
  }, [line, loaded]);

  if (!meeting.data) {
    return (
      <Page title="Meeting">
        {meeting.isPending ? (
          <Loading rows={8} />
        ) : (
          <Problem error={meeting.error} retry={() => meeting.refetch()} />
        )}
      </Page>
    );
  }
  const { title, heldOn, summary, lines, notes, tasks } = meeting.data;
  const reading = read.isPending || status === "reading";
  return (
    <Page
      title={title}
      aside={
        <>
          <time className="muted" dateTime={heldOn}>
            {showDate(heldOn)}
          </time>
          {status === "ready" && (
            <Button kind="quiet" onClick={() => setOpen("follow-up")}>
              Write a follow-up
            </Button>
          )}
          {canEdit && (
            <div className="actions">
              <Button kind="plain" onClick={() => setOpen("rename")}>
                Rename
              </Button>
              <Button kind="plain" onClick={() => setOpen("delete")}>
                Delete meeting
              </Button>
            </div>
          )}
        </>
      }
    >
      <div className="meeting">
        <div className="outcomes" aria-live="polite">
          {reading ? (
            <div className="reading">
              <p>Reading {lines.length} lines. This usually takes under 20 seconds.</p>
              <Loading rows={6} />
            </div>
          ) : status === "ready" ? (
            <>
              <p className="summary">{summary}</p>
              <Notes
                workspace={workspace}
                title="Decisions"
                none="No decisions were made."
                notes={notes.filter((n) => n.kind === "decision")}
              />
              <section>
                <h2>Tasks</h2>
                {tasks.length ? (
                  <ul className="tasks">
                    {tasks.map((task) => (
                      <TaskRow key={task.id} task={task} workspace={workspace} inMeeting />
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Nobody took on a task.</p>
                )}
              </section>
              <Notes
                workspace={workspace}
                title="Open questions"
                none="Nothing was left open."
                notes={notes.filter((n) => n.kind === "question")}
              />
            </>
          ) : (
            <div className="stack">
              <p>
                {status === "failed"
                  ? "The AI couldn't read this meeting. The transcript is safe."
                  : "This meeting hasn't been read yet."}
              </p>
              <Problem error={read.error} />
              {canEdit && (
                <Button onClick={() => read.mutate()}>
                  {status === "failed" ? "Try again" : "Read it now"}
                </Button>
              )}
            </div>
          )}
        </div>
        <section className="transcript-side">
          <h2>Transcript</h2>
          <ol className="transcript">
            {lines.map((l) => (
              <li key={l.no} id={`line-${l.no}`} className={l.no === line ? "lit" : ""}>
                <span className="no">{l.no}</span>
                <p>
                  {l.speaker && <b>{l.speaker}</b>} {l.text}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>
      {open === "follow-up" && <FollowUp meeting={meeting.data} onClose={close} />}
      {open === "rename" && <RenameForm workspace={workspace} meeting={meeting.data} onClose={close} />}
      {open === "delete" && (
        <Confirm
          title="Delete this meeting?"
          text="Its transcript, decisions and tasks are deleted for everyone. This can't be undone."
          action="Delete meeting"
          busy={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate()}
          onClose={close}
        />
      )}
    </Page>
  );
}

function Notes({
  workspace,
  title,
  none,
  notes,
}: {
  workspace: Workspace;
  title: string;
  none: string;
  notes: Note[];
}) {
  const [editing, setEditing] = useState<Note | null>(null);
  return (
    <section>
      <h2>{title}</h2>
      {notes.length ? (
        <ul className="notes">
          {notes.map((note) => (
            <li key={note.id}>
              <a className="no" href={`#line-${note.line}`} aria-label={`Line ${note.line}`}>
                {note.line}
              </a>
              <p>{note.text}</p>
              {workspace.role !== "viewer" && (
                <Button kind="plain" aria-label={`Edit “${note.text}”`} onClick={() => setEditing(note)}>
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{none}</p>
      )}
      {editing && <NoteForm workspace={workspace} note={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
