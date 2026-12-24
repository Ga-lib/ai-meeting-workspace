import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import type { Meeting, Note, Workspace } from "../shared/types";
import { api } from "./api";
import { followUp } from "./followUp";
import { Button, Dialog, Field, fieldErrors, Problem } from "./ui";

export function NoteForm({
  workspace,
  note,
  onClose,
}: {
  workspace: Workspace;
  note: Note;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const path = `/workspaces/${workspace.id}/notes/${note.id}`;
  const done = {
    onSuccess: () => {
      client.invalidateQueries({ queryKey: [workspace.id] });
      onClose();
    },
  };
  const save = useMutation({ mutationFn: (text: string) => api("PATCH", path, { text }), ...done });
  const remove = useMutation({ mutationFn: () => api("DELETE", path), ...done });
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!save.isPending) save.mutate(String(new FormData(event.currentTarget).get("text")));
  }
  const kind = note.kind === "decision" ? "decision" : "question";
  return (
    <Dialog title={`Edit ${kind}`} onClose={onClose}>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Text" error={fieldErrors(save.error).text}>
          {(props) => <textarea {...props} name="text" rows={4} defaultValue={note.text} maxLength={400} />}
        </Field>
        <Problem error={save.error ?? remove.error} />
        <div className="actions">
          <Button type="submit" busy={save.isPending}>
            Save
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button kind="plain" busy={remove.isPending} onClick={() => remove.mutate()}>
            Delete {kind}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function RenameForm({
  workspace,
  meeting,
  onClose,
}: {
  workspace: Workspace;
  meeting: Meeting;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (title: string) =>
      api("PATCH", `/workspaces/${workspace.id}/meetings/${meeting.id}`, { title }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: [workspace.id] });
      onClose();
    },
  });
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!save.isPending) save.mutate(String(new FormData(event.currentTarget).get("title")));
  }
  return (
    <Dialog title="Rename meeting" onClose={onClose}>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Title" error={fieldErrors(save.error).title}>
          {(props) => <input {...props} name="title" defaultValue={meeting.title} maxLength={140} />}
        </Field>
        <Problem error={save.error} />
        <div className="actions">
          <Button type="submit" busy={save.isPending}>
            Save
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function FollowUp({ meeting, onClose }: { meeting: Meeting; onClose: () => void }) {
  const [text, setText] = useState(() => followUp(meeting));
  const [result, setResult] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setResult("Copied. Paste it into your email or chat.");
    } catch {
      setResult("Your browser blocked copying. Select the text and copy it yourself.");
    }
  }
  return (
    <Dialog title="Follow-up message" onClose={onClose}>
      <div className="stack">
        <Field label="Message" hint="Change anything you like. This doesn't change the meeting.">
          {(props) => (
            <textarea
              {...props}
              rows={12}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setResult("");
              }}
            />
          )}
        </Field>
        <div className="actions">
          <Button onClick={copy}>Copy</Button>
          <Button kind="quiet" onClick={onClose}>
            Close
          </Button>
        </div>
        <p role="status">{result}</p>
      </div>
    </Dialog>
  );
}
