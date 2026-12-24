import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import type { Me } from "../../shared/types";
import { api, forgetUser } from "../api";
import { Button, Dialog, Field, fieldErrors, Page, Problem } from "../ui";

const values = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};

export function Account({ me }: { me: Me }) {
  const client = useQueryClient();
  const [, go] = useLocation();
  const [deleting, setDeleting] = useState(false);
  const passwordForm = useRef<HTMLFormElement>(null);
  const create = useMutation({
    mutationFn: (body: object) => api<{ id: string }>("POST", "/workspaces", body),
    onSuccess: async ({ id }) => {
      await client.invalidateQueries({ queryKey: ["me"] });
      go(`/w/${id}/meetings`);
    },
  });
  const password = useMutation({
    mutationFn: (body: object) => api("POST", "/account/password", body),
    onSuccess: () => passwordForm.current?.reset(),
  });
  const erase = useMutation({
    mutationFn: (body: object) => api("POST", "/account/delete", body),
    onSuccess: () => {
      go("/");
      forgetUser();
    },
  });
  if (me.user.isDemo) {
    return (
      <Page title="Account">
        <p className="empty">This is a demo account. Everything in it is deleted after 24 hours.</p>
      </Page>
    );
  }
  return (
    <Page
      title="Account"
      aside={
        <p className="muted">
          {me.user.name}
          <br />
          {me.user.email}
        </p>
      }
    >
      <section className="stack">
        <h2>Workspaces</h2>
        <ul className="people">
          {me.workspaces.map((w) => (
            <li key={w.id}>
              <Link href={`/w/${w.id}/meetings`}>{w.name}</Link>
              <span className="muted">{w.role}</span>
            </li>
          ))}
        </ul>
        <form className="row tight" noValidate onSubmit={(event) => create.mutate(values(event))}>
          <Field label="New workspace" error={fieldErrors(create.error).name}>
            {(props) => <input {...props} name="name" maxLength={80} />}
          </Field>
          <Button type="submit" kind="quiet" busy={create.isPending}>
            Create
          </Button>
        </form>
        <Problem error={create.error} />
      </section>
      <section>
        <h2>Password</h2>
        <form
          ref={passwordForm}
          className="stack"
          noValidate
          onSubmit={(event) => password.mutate(values(event))}
        >
          <Field label="Current password" error={fieldErrors(password.error).current}>
            {(props) => <input {...props} name="current" type="password" autoComplete="current-password" />}
          </Field>
          <Field
            label="New password"
            error={fieldErrors(password.error).next}
            hint="At least 10 characters. Your other devices are signed out."
          >
            {(props) => <input {...props} name="next" type="password" autoComplete="new-password" />}
          </Field>
          <Problem error={password.error} />
          {password.isSuccess && (
            <p role="status" className="strong">
              Password changed.
            </p>
          )}
          <div className="actions">
            <Button type="submit" busy={password.isPending}>
              Change password
            </Button>
          </div>
        </form>
      </section>
      <section className="stack">
        <h2>Delete account</h2>
        <p className="muted">Deletes you and every workspace that nobody else belongs to.</p>
        <div className="actions">
          <Button kind="quiet" onClick={() => setDeleting(true)}>
            Delete account
          </Button>
        </div>
      </section>
      {deleting && (
        <Dialog title="Delete your account?" onClose={() => setDeleting(false)}>
          <form className="stack" noValidate onSubmit={(event) => erase.mutate(values(event))}>
            <p>This can't be undone. Enter your password to confirm.</p>
            <Field label="Password" error={fieldErrors(erase.error).password}>
              {(props) => (
                <input {...props} name="password" type="password" autoComplete="current-password" />
              )}
            </Field>
            <Problem error={erase.error} />
            <div className="actions">
              <Button type="submit" busy={erase.isPending}>
                Delete account
              </Button>
              <Button kind="quiet" onClick={() => setDeleting(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </Page>
  );
}
