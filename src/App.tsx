import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import type { Me, Workspace } from "../shared/types";
import { api, forgetUser, RequestError } from "./api";
import { Account } from "./pages/Account";
import { Ask } from "./pages/Ask";
import { Join } from "./pages/Join";
import { Landing } from "./pages/Landing";
import { MeetingPage } from "./pages/MeetingPage";
import { Meetings } from "./pages/Meetings";
import { NewMeeting } from "./pages/NewMeeting";
import { Tasks } from "./pages/Tasks";
import { Team } from "./pages/Team";
import { Button, Loading, Problem } from "./ui";

export function App() {
  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<Me>("GET", "/me");
      } catch (error) {
        if (error instanceof RequestError && error.status === 401) return null;
        throw error;
      }
    },
  });
  if (me.isPending)
    return (
      <main className="alone">
        <Loading />
      </main>
    );
  if (me.data === undefined) {
    return (
      <main className="alone">
        <Problem error={me.error} retry={() => me.refetch()} />
      </main>
    );
  }
  if (!me.data) return <Landing />;
  return <Shell me={me.data} />;
}

function Shell({ me }: { me: Me }) {
  const [path, go] = useLocation();
  const id = path.split("/")[1] === "w" ? path.split("/")[2] : undefined;
  const workspace = me.workspaces.find((w) => w.id === id) ?? (id ? undefined : me.workspaces[0]);
  const signOut = useMutation({
    mutationFn: () => api("POST", "/auth/logout"),
    onSuccess: () => {
      go("/");
      forgetUser();
    },
  });

  // Move keyboard and screen reader focus to the new page after navigation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the path changes
  useEffect(() => {
    if (!location.hash) window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [path]);

  const home = workspace && `/w/${workspace.id}`;
  const tabs = home
    ? [
        [`${home}/meetings`, "Meetings"],
        [`${home}/tasks`, "Tasks"],
        [`${home}/ask`, "Ask"],
        [`${home}/team`, "Team"],
      ]
    : [];
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="bar">
        <Link className="mark" href="/">
          Afterword
        </Link>
        <nav aria-label="Main">
          {tabs.map(([href, label]) => (
            <Link
              key={label}
              href={href ?? "/"}
              aria-current={path.startsWith(href ?? "-") ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="bar-end">
          {me.workspaces.length > 1 && (
            <select
              aria-label="Workspace"
              value={workspace?.id ?? ""}
              onChange={(event) => go(`/w/${event.target.value}/meetings`)}
            >
              {me.workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          <Link href="/account" aria-current={path === "/account" ? "page" : undefined}>
            Account
          </Link>
          <Button kind="plain" busy={signOut.isPending} onClick={() => signOut.mutate()}>
            Sign out
          </Button>
        </div>
      </header>
      {me.user.isDemo && (
        <p className="demo-note">
          You're in a private demo with made-up data. It is deleted after 24 hours. Sign out to create a free
          account.
        </p>
      )}
      <Problem error={signOut.error} />
      <Switch>
        <Route path="/account">
          <Account me={me} />
        </Route>
        <Route path="/join">
          <Join />
        </Route>
        {workspace && (
          <Route path="/w/:id/*">
            <WorkspacePages key={workspace.id} workspace={workspace} me={me} />
          </Route>
        )}
        <Route path="/">
          {home ? <Redirect to={`${home}/meetings`} replace /> : <Redirect to="/account" replace />}
        </Route>
        <Route>
          <Missing />
        </Route>
      </Switch>
    </>
  );
}

function WorkspacePages({ workspace, me }: { workspace: Workspace; me: Me }) {
  return (
    <Switch>
      <Route path="/w/:id/meetings">
        <Meetings workspace={workspace} />
      </Route>
      <Route path="/w/:id/meetings/new">
        <NewMeeting workspace={workspace} />
      </Route>
      <Route path="/w/:id/meetings/:meeting">
        {(params) => <MeetingPage key={params.meeting} workspace={workspace} id={params.meeting} />}
      </Route>
      <Route path="/w/:id/tasks">
        <Tasks workspace={workspace} />
      </Route>
      <Route path="/w/:id/ask">
        <Ask workspace={workspace} />
      </Route>
      <Route path="/w/:id/team">
        <Team workspace={workspace} me={me} />
      </Route>
      <Route>
        <Missing />
      </Route>
    </Switch>
  );
}

function Missing() {
  return (
    <main className="alone" id="main" tabIndex={-1}>
      <h1>There's nothing here.</h1>
      <p>The link may be wrong, or you no longer have access.</p>
      <Link className="button main" href="/">
        Go to your meetings
      </Link>
    </main>
  );
}
