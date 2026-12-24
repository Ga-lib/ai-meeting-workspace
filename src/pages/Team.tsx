import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation } from "wouter";
import type { Invite, Me, Member, Role, Workspace } from "../../shared/types";
import { api } from "../api";
import { Button, Confirm, Field, Loading, Page, Problem } from "../ui";

const ROLES: Record<Role, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export function Team({ workspace, me }: { workspace: Workspace; me: Me }) {
  const client = useQueryClient();
  const [, go] = useLocation();
  const home = `/workspaces/${workspace.id}`;
  const isOwner = workspace.role === "owner";
  const [inviteRole, setInviteRole] = useState<Role>("editor");
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState<Member>();
  const [deleting, setDeleting] = useState(false);
  const team = useQuery({
    queryKey: [workspace.id, "team"],
    queryFn: () => api<{ members: Member[]; invites: Invite[] }>("GET", `${home}/members`),
  });
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [workspace.id, "team"] }),
      client.invalidateQueries({ queryKey: ["me"] }),
    ]);
  const setRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) =>
      api("PATCH", `${home}/members/${id}`, { role }),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (member: Member) => api("DELETE", `${home}/members/${member.id}`),
    onSuccess: async (_, member) => {
      setLeaving(undefined);
      if (member.id === me.user.id) go("/account");
      await refresh();
    },
  });
  const invite = useMutation({
    mutationFn: () => api<{ url: string }>("POST", `${home}/invites`, { role: inviteRole }),
    onSuccess: refresh,
    onMutate: () => setCopied(false),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api("DELETE", `${home}/invites/${id}`),
    onSuccess: refresh,
  });
  const destroy = useMutation({
    mutationFn: () => api("DELETE", home),
    onSuccess: () => {
      go("/account");
      return refresh();
    },
  });
  return (
    <Page
      title="Team"
      aside={
        <p className="muted">
          Editors add meetings and change tasks. Viewers only read. Owners also manage the team.
        </p>
      }
    >
      {team.isPending && <Loading />}
      <Problem error={team.error} retry={() => team.refetch()} />
      <Problem error={setRole.error} />
      <ul className="people">
        {team.data?.members.map((member) => {
          const self = member.id === me.user.id;
          return (
            <li key={member.id}>
              <div>
                <p className="strong">
                  {member.name}
                  {self && " (you)"}
                </p>
                {!me.user.isDemo && <p className="muted">{member.email}</p>}
              </div>
              {isOwner && !me.user.isDemo ? (
                <select
                  aria-label={`Role of ${member.name}`}
                  value={member.role}
                  disabled={setRole.isPending}
                  onChange={(event) => setRole.mutate({ id: member.id, role: event.target.value })}
                >
                  {Object.entries(ROLES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{ROLES[member.role]}</span>
              )}
              {(isOwner || self) && !me.user.isDemo && (
                <Button kind="plain" onClick={() => setLeaving(member)}>
                  {self ? "Leave" : "Remove"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {me.user.isDemo && (
        <p className="empty">Inviting people needs a free account, so your demo stays private.</p>
      )}
      {isOwner && !me.user.isDemo && (
        <>
          <section className="stack">
            <h2>Invite someone</h2>
            <div className="row tight">
              <Field label="They join as">
                {(props) => (
                  <select
                    {...props}
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as Role)}
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                )}
              </Field>
              <Button busy={invite.isPending} onClick={() => invite.mutate()}>
                Create an invite link
              </Button>
            </div>
            <Problem error={invite.error ?? revoke.error} />
            {invite.data && (
              <Field label="Invite link" hint="Works once, for 7 days. This is the only time it is shown.">
                {(props) => (
                  <div className="row tight">
                    <input {...props} readOnly value={invite.data.url} onFocus={(e) => e.target.select()} />
                    <Button
                      kind="quiet"
                      onClick={() =>
                        navigator.clipboard.writeText(invite.data.url).then(
                          () => setCopied(true),
                          () => {},
                        )
                      }
                    >
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                )}
              </Field>
            )}
            {Boolean(team.data?.invites.length) && (
              <ul className="people">
                {team.data?.invites.map((i) => (
                  <li key={i.id}>
                    <div>
                      <p>Unused {ROLES[i.role].toLowerCase()} link</p>
                      <p className="muted">
                        Expires{" "}
                        {new Date(i.expiresAt).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                        })}
                      </p>
                    </div>
                    <Button kind="plain" busy={revoke.isPending} onClick={() => revoke.mutate(i.id)}>
                      Cancel link
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="stack">
            <h2>Delete this workspace</h2>
            <p className="muted">Removes every meeting and task in “{workspace.name}” for everyone.</p>
            <div className="actions">
              <Button kind="quiet" onClick={() => setDeleting(true)}>
                Delete workspace
              </Button>
            </div>
          </section>
        </>
      )}
      {leaving && (
        <Confirm
          title={leaving.id === me.user.id ? `Leave “${workspace.name}”?` : `Remove ${leaving.name}?`}
          text="Access ends at once. An owner can send a new invite later."
          action={leaving.id === me.user.id ? "Leave" : "Remove"}
          busy={remove.isPending}
          error={remove.error}
          onConfirm={() => remove.mutate(leaving)}
          onClose={() => {
            setLeaving(undefined);
            remove.reset();
          }}
        />
      )}
      {deleting && (
        <Confirm
          title={`Delete “${workspace.name}”?`}
          text="Every meeting, transcript and task in it is deleted for everyone. This can't be undone."
          action="Delete workspace"
          busy={destroy.isPending}
          error={destroy.error}
          onConfirm={() => destroy.mutate()}
          onClose={() => setDeleting(false)}
        />
      )}
    </Page>
  );
}
