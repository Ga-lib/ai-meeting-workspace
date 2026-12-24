import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import type { MeetingRow, Workspace } from "../../shared/types";
import { api } from "../api";
import { Button, Loading, Page, Problem, showDate } from "../ui";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function Meetings({ workspace }: { workspace: Workspace }) {
  const home = `/workspaces/${workspace.id}`;
  const list = useInfiniteQuery({
    queryKey: [workspace.id, "meetings"],
    queryFn: ({ pageParam }) =>
      api<{ meetings: MeetingRow[]; next: string | null }>(
        "GET",
        `${home}/meetings${pageParam && `?after=${pageParam}`}`,
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next,
  });
  const meetings = list.data?.pages.flatMap((page) => page.meetings) ?? [];
  const canEdit = workspace.role !== "viewer";
  return (
    <Page
      title="Meetings"
      aside={
        <>
          <p className="muted">{workspace.name}</p>
          {canEdit && (
            <Link className="button main" href={`/w/${workspace.id}/meetings/new`}>
              Add a meeting
            </Link>
          )}
        </>
      }
    >
      {list.isPending && <Loading rows={5} />}
      <Problem error={list.error} retry={() => list.refetch()} />
      {list.isSuccess && !meetings.length && (
        <p className="empty">
          No meetings yet.{" "}
          {canEdit ? "Add your first transcript to see its decisions and tasks." : "An editor can add one."}
        </p>
      )}
      <ul className="meeting-list">
        {meetings.map((m) => (
          <li key={m.id}>
            <Link href={`/w/${workspace.id}/meetings/${m.id}`}>
              <time dateTime={m.heldOn}>{showDate(m.heldOn)}</time>
              <div>
                <h2>{m.title}</h2>
                <p>
                  {m.summary ??
                    (m.status === "reading" ? "Being read now." : "Not read yet. Open it to start.")}
                </p>
              </div>
              <p className="counts">
                {m.status === "ready" && (
                  <>
                    <span>{plural(m.decisions, "decision")}</span>
                    <span>{plural(m.openTasks, "open task")}</span>
                  </>
                )}
              </p>
            </Link>
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <Button kind="quiet" busy={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
          Show older meetings
        </Button>
      )}
    </Page>
  );
}
