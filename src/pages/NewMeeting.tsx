import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type FormEvent, useState } from "react";
import { useLocation } from "wouter";
import { LIMITS, type Workspace } from "../../shared/types";
import { api } from "../api";
import { Button, Field, fieldErrors, Page, Problem, today } from "../ui";

const EXAMPLE = `Sadia: Three things today: the school visit, the broken projector and the budget.
Kamal: The museum can take us on the 14th or the 21st of January.
Sadia: The 14th clashes with exams. Let's take the 21st.
Kamal: OK, the 21st it is. I'll book the museum tomorrow.
Rima: We need a bus for forty-two children. I'll ask two companies for a price by Friday.
Sadia: The projector in room 3 died again.
Kamal: Repairing it costs almost as much as a new one.
Sadia: Then we stop repairing it and buy a new one.
Rima: Do we still have money left in this year's equipment budget?
Sadia: I'm not sure. I need to check with accounts.
Kamal: One more thing, the parents need to sign a permission form.
Rima: I'll write the form and send it out next Monday.`;

export function NewMeeting({ workspace }: { workspace: Workspace }) {
  const [, go] = useLocation();
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [heldOn, setHeldOn] = useState(today());
  const [transcript, setTranscript] = useState("");
  const [fileError, setFileError] = useState<string>();
  const save = useMutation({
    mutationFn: () =>
      api<{ id: string }>("POST", `/workspaces/${workspace.id}/meetings`, { title, heldOn, transcript }),
    onSuccess: ({ id }) => {
      client.invalidateQueries({ queryKey: [workspace.id, "meetings"] });
      // The meeting page starts the AI reading when it sees ?read.
      go(`/w/${workspace.id}/meetings/${id}?read`);
    },
  });
  const errors = fieldErrors(save.error);

  async function openFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setFileError(undefined);
    if (!file) return;
    if (file.size > 300_000) return setFileError("This file is too large. Use one under 300 KB.");
    const text = await file.text();
    if (text.includes("\u0000")) return setFileError("This isn't a text file. Use .txt, .md, .vtt or .srt.");
    setTranscript(text);
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending) save.mutate();
  }
  return (
    <Page
      title="Add a meeting"
      aside={
        <p className="muted">
          Only people in this workspace can see the transcript. Cloudflare's AI reads it, and sees matching
          lines again when someone asks a question.
        </p>
      }
    >
      <form className="stack" onSubmit={onSubmit} noValidate>
        <div className="row">
          <Field label="Title" error={errors.title}>
            {(props) => (
              <input {...props} value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} />
            )}
          </Field>
          <Field label="Date of the meeting" error={errors.heldOn}>
            {(props) => (
              <input {...props} type="date" value={heldOn} onChange={(e) => setHeldOn(e.target.value)} />
            )}
          </Field>
        </div>
        <Field
          label="Transcript or notes"
          error={errors.transcript ?? fileError}
          hint={`${transcript.length.toLocaleString("en")} of ${LIMITS.transcriptChars.toLocaleString("en")} characters. “Name: what they said” on each line works best.`}
        >
          {(props) => (
            <textarea
              {...props}
              rows={14}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
            />
          )}
        </Field>
        <Problem error={save.error} />
        <div className="actions">
          <Button type="submit" busy={save.isPending}>
            {save.isPending ? "Saving" : "Save and read it"}
          </Button>
          <label className="button quiet">
            Open a file
            <input className="sr" type="file" accept=".txt,.md,.vtt,.srt,text/*" onChange={openFile} />
          </label>
          <Button
            kind="plain"
            onClick={() => {
              save.reset();
              setTranscript(EXAMPLE);
              setTitle("Staff room catch-up");
            }}
          >
            Use an example
          </Button>
        </div>
      </form>
    </Page>
  );
}
