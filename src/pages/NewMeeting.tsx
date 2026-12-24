import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { LANGUAGES, LIMITS, type Workspace } from "../../shared/types";
import { api } from "../api";
import { isAudio, transcribeFile } from "../audio";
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
  const [recording, setRecording] = useState<{ done: number } | null>(null);
  const [fromRecording, setFromRecording] = useState(false);
  const [language, setLanguage] = useState("");
  const stop = useRef<AbortController>(null);
  useEffect(() => () => stop.current?.abort(), []);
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
    if (isAudio(file)) return openRecording(file);
    if (file.size > 300_000) return setFileError("This file is too large. Use one under 300 KB.");
    const text = await file.text();
    if (text.includes("\u0000"))
      return setFileError("This isn't a text file. Use a recording, or .txt, .md, .vtt or .srt.");
    setTranscript(text);
    setFromRecording(false);
    nameAfter(file);
  }
  function nameAfter(file: File) {
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ""));
  }
  async function openRecording(file: File) {
    const controller = new AbortController();
    stop.current = controller;
    setRecording({ done: 0 });
    let written = "";
    try {
      const addText = (lines: string, done: number) => {
        if (controller.signal.aborted) return;
        if (lines) written += written ? `\n${lines}` : lines;
        setTranscript(written);
        setFromRecording(true);
        setRecording({ done });
      };
      await transcribeFile(file, workspace.id, language, addText, controller.signal);
      nameAfter(file);
      if (!written && !controller.signal.aborted) setFileError("No speech was found in this recording.");
    } catch (error) {
      if (!controller.signal.aborted)
        setFileError(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      if (stop.current === controller) setRecording(null);
    }
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending && !recording) save.mutate();
  }
  return (
    <Page
      title="Add a meeting"
      aside={
        <p className="muted">
          Only people in this workspace can see the transcript. Cloudflare's AI reads it, and sees matching
          lines again when someone asks a question. A recording of up to {LIMITS.audioMinutes} minutes is
          turned into text, and the sound is not kept.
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
        <div className="actions source">
          <label className="filter">
            Language of a recording
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              disabled={Boolean(recording)}
            >
              <option value="">Find it for me</option>
              {Object.entries(LANGUAGES).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="button quiet" aria-disabled={Boolean(recording) || undefined}>
            Open a recording or file
            <input
              className="sr"
              type="file"
              accept="audio/*,video/mp4,video/webm,.m4a,.txt,.md,.vtt,.srt,text/*"
              disabled={Boolean(recording)}
              onChange={openFile}
            />
          </label>
          <Button
            kind="plain"
            busy={Boolean(recording)}
            onClick={() => {
              save.reset();
              setFileError(undefined);
              setFromRecording(false);
              setTranscript(EXAMPLE);
              setTitle("Staff room catch-up");
            }}
          >
            Use an example
          </Button>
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
              readOnly={Boolean(recording)}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
            />
          )}
        </Field>
        <div role="status">
          {recording ? (
            <div className="progress">
              <p>
                {recording.done
                  ? `Writing down the recording: ${Math.round(recording.done * 100)}%`
                  : "Opening the recording"}
              </p>
              <progress value={recording.done} max={1} aria-label="Recording written down" />
              <Button
                kind="plain"
                onClick={() => {
                  stop.current?.abort();
                  setRecording(null);
                }}
              >
                Stop here
              </Button>
            </div>
          ) : (
            fromRecording &&
            transcript && (
              <p>
                <b>Check the text before you save it.</b> A recording doesn't say who spoke. Add names, like
                “Sadia: I'll call them”, so each task gets the right owner.
              </p>
            )
          )}
        </div>
        <Problem error={save.error} />
        <div className="actions">
          <Button type="submit" busy={save.isPending || Boolean(recording)}>
            {save.isPending ? "Saving" : "Save and read it"}
          </Button>
        </div>
      </form>
    </Page>
  );
}
