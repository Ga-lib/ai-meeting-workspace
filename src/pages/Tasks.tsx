import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Task, TaskStatus, Workspace } from "../../shared/types";
import { api } from "../api";
import { calendarFile, saveFile, withDueDate } from "../calendar";
import { STATUS, TaskForm, TaskRow } from "../TaskRow";
import { Button, Loading, Page, Problem } from "../ui";

const NONE = "\u0000none";

export function Tasks({ workspace }: { workspace: Workspace }) {
  const [owner, setOwner] = useState("");
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: [workspace.id, "tasks"],
    queryFn: () => api<{ tasks: Task[] }>("GET", `/workspaces/${workspace.id}/tasks`),
  });
  const all = list.data?.tasks ?? [];
  const owners = [...new Set(all.flatMap((t) => t.owner ?? []))].sort();
  const shown = all.filter((t) => !owner || (owner === NONE ? !t.owner : t.owner === owner));
  return (
    <Page
      title="Tasks"
      aside={
        <>
          <label className="filter">
            Owner
            <select value={owner} onChange={(event) => setOwner(event.target.value)}>
              <option value="">Everyone</option>
              {owners.map((name) => (
                <option key={name}>{name}</option>
              ))}
              <option value={NONE}>No owner</option>
            </select>
          </label>
          {workspace.role !== "viewer" && <Button onClick={() => setAdding(true)}>Add a task</Button>}
          {withDueDate(shown).length > 0 && (
            <Button
              kind="plain"
              onClick={() => saveFile("afterword-tasks.ics", "text/calendar", calendarFile(shown))}
            >
              Download due dates for your calendar
            </Button>
          )}
        </>
      }
    >
      {list.isPending && <Loading rows={6} />}
      <Problem error={list.error} retry={() => list.refetch()} />
      {list.isSuccess && !all.length && (
        <p className="empty">No tasks yet. They appear here when a meeting is read.</p>
      )}
      {all.length > 0 &&
        (Object.keys(STATUS) as TaskStatus[]).map((status) => {
          const tasks = shown.filter((t) => t.status === status);
          return (
            <section key={status} className="group">
              <h2>
                {STATUS[status]} <span>{tasks.length}</span>
              </h2>
              <ul className="tasks">
                {tasks.map((task) => (
                  <TaskRow key={task.id} task={task} workspace={workspace} />
                ))}
              </ul>
            </section>
          );
        })}
      {adding && <TaskForm workspace={workspace} onClose={() => setAdding(false)} />}
    </Page>
  );
}
