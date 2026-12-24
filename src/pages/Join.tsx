import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation } from "wouter";
import type { Role } from "../../shared/types";
import { api } from "../api";
import { Button, Loading, Page, Problem } from "../ui";

export function Join() {
  const [token] = useState(() => location.hash.slice(1));
  const [, go] = useLocation();
  const client = useQueryClient();
  const invite = useQuery({
    queryKey: ["invite", token],
    queryFn: () => api<{ workspace: string; role: Role }>("POST", "/invites/preview", { token }),
    retry: false,
  });
  const accept = useMutation({
    mutationFn: () => api<{ id: string }>("POST", "/invites/accept", { token }),
    onSuccess: async ({ id }) => {
      await client.invalidateQueries({ queryKey: ["me"] });
      go(`/w/${id}/meetings`);
    },
  });
  return (
    <Page title="Join a workspace">
      {invite.isPending && <Loading rows={2} />}
      {invite.error && (
        <p className="problem" role="alert">
          This invite link has expired or was already used.
        </p>
      )}
      {invite.data && (
        <div className="stack">
          <p className="summary">
            You're invited to “{invite.data.workspace}” as{" "}
            {invite.data.role === "editor" ? "an editor" : "a viewer"}.
          </p>
          <Problem error={accept.error} />
          <div className="actions">
            <Button busy={accept.isPending} onClick={() => accept.mutate()}>
              Join
            </Button>
          </div>
        </div>
      )}
    </Page>
  );
}
