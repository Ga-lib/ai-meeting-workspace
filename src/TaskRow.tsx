import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "wouter";
import type { Task, TaskStatus, Workspace } from "../shared/types";
import { api } from "./api";
import { Button, Dialog, Field, fieldErrors, Problem, showDate, today } from "./ui";

export const STATUS: Record<TaskStatus, string> = { open: "To do", doing: "In progress", done: "Done" };

export function TaskRow({
  task,
  workspace,
  inMeeting,
}: {
  task: Task;
  workspace: Workspace;
  inMeeting?: boolean;
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const canEdit = workspace.role !== "viewer";
  const move = useMutation({
    mutationFn: (status: TaskStatus) =>
      api("PATCH", `/workspaces/${workspace.id}/tasks/${task.id}`, { status, version: task.version }),
    // Reload after a conflict too, so the row shows the latest version.
    onSettled: () => client.invalidateQueries({ queryKey: [workspace.id] }),
  });
  const status = move.isPending ? move.variables : task.status;
  const late = task.dueOn && status !== "done" && task.dueOn < today();
  const source = `#line-${task.line}`;
  return (
    <li className={`task ${status}`}>
      {task.line ? (
        inMeeting ? (
          <a className="no" href={source} aria-label={`Line ${task.line}`}>
            {task.line}
          </a>
        ) : (
          <Link
            className="no"
            href={`/w/${workspace.id}/meetings/${task.meetingId}${source}`}
            aria-label={`Line ${task.line} in ${task.meetingTitle}`}
          >
            {task.line}
          </Link>
        )
      ) : (
        <span className="no" aria-hidden="true">
          –
        </span>
      )}
      <div className="task-text">
        <p>{task.title}</p>
        <p className="muted">
          {task.owner ?? "No owner"}
          {task.dueOn ? (
            <span className={late ? "late" : ""}>
              {" "}
              · {late ? "Overdue, " : "Due "}
              {showDate(task.dueOn)}
            </span>
          ) : (
            task.dueText && ` · “${task.dueText}”`
          )}
          {!inMeeting && task.meetingTitle && ` · ${task.meetingTitle}`}
        </p>
        <Problem error={move.error} />
      </div>
      {canEdit ? (
        <div className="task-actions">
          <select
            aria-label={`Status of “${task.title}”`}
            value={status}
            disabled={move.isPending}
            onChange={(event) => move.mutate(event.target.value as TaskStatus)}
          >
            {Object.entries(STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <Button kind="plain" aria-label={`Edit “${task.title}”`} onClick={() => setEditing(true)}>
            Edit
          </Button>
        </div>
      ) : (
        <span className="muted">{STATUS[status]}</span>
      )}
      {editing && <TaskForm workspace={workspace} task={task} onClose={() => setEditing(false)} />}
    </li>
  );
}

export function TaskForm({
  workspace,
  task,
  onClose,
}: {
  workspace: Workspace;
  task?: Task;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const path = `/workspaces/${workspace.id}/tasks`;
  const done = {
    onSuccess: () => {
      client.invalidateQueries({ queryKey: [workspace.id] });
      onClose();
    },
  };
  const save = useMutation({
    mutationFn: (body: object) =>
      task ? api("PATCH", `${path}/${task.id}`, { ...body, version: task.version }) : api("POST", path, body),
    ...done,
  });
  const remove = useMutation({ mutationFn: () => api("DELETE", `${path}/${task?.id}`), ...done });
  const errors = fieldErrors(save.error);
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (save.isPending) return;
    save.mutate({ title: form.get("title"), owner: form.get("owner"), dueOn: form.get("dueOn") || null });
  }
  return (
    <Dialog title={task ? "Edit task" : "Add a task"} onClose={onClose}>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field label="Task" error={errors.title}>
          {(props) => <input {...props} name="title" defaultValue={task?.title} maxLength={400} />}
        </Field>
        <Field label="Owner" error={errors.owner} hint="Leave empty if nobody has it yet.">
          {(props) => <input {...props} name="owner" defaultValue={task?.owner ?? ""} maxLength={80} />}
        </Field>
        <Field label="Due date" error={errors.dueOn}>
          {(props) => <input {...props} name="dueOn" type="date" defaultValue={task?.dueOn ?? ""} />}
        </Field>
        <Problem error={save.error ?? remove.error} />
        <div className="actions">
          <Button type="submit" busy={save.isPending}>
            {task ? "Save" : "Add task"}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          {task && (
            <Button kind="plain" busy={remove.isPending} onClick={() => remove.mutate()}>
              Delete task
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
