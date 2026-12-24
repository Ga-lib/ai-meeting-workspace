import { describe, expect, it } from "vitest";
import type { Task } from "../shared/types";
import { signUp, TRANSCRIPT } from "./client";

type Person = Awaited<ReturnType<typeof signUp>>;

async function join(owner: Person, name: string, role: "editor" | "viewer") {
  const { data } = await owner.post(`${owner.home}/invites`, { role });
  const token = new URL(data.url).hash.slice(1);
  const person = await signUp(name);
  expect((await person.post("/invites/accept", { token })).data.id).toBe(owner.workspace);
  return Object.assign(person, { token });
}

describe("who can do what", () => {
  it("hides a workspace from everyone outside it, on every route", async () => {
    const [owner, stranger] = [await signUp("Rafi"), await signUp("Eve")];
    const { data } = await owner.post(`${owner.home}/tasks`, { title: "Secret", owner: null, dueOn: null });
    const tries = await Promise.all([
      stranger.get(`${owner.home}/meetings`),
      stranger.get(`${owner.home}/tasks`),
      stranger.get(`${owner.home}/members`),
      stranger.post(`${owner.home}/ask`, { question: "anything?" }),
      stranger.post(`${owner.home}/invites`, { role: "editor" }),
      stranger.patch(owner.home, { name: "Mine now" }),
      stranger.delete(owner.home),
      stranger.patch(`${owner.home}/tasks/${data.id}`, { version: 1, status: "done" }),
      // Through the stranger's own workspace, with the other workspace's task ID.
      stranger.patch(`${stranger.home}/tasks/${data.id}`, { version: 1, status: "done" }),
      stranger.delete(`${stranger.home}/tasks/${data.id}`),
    ]);
    expect(tries.map((t) => t.status)).toEqual(tries.map(() => 404));
  });

  it("lets viewers read but not write, and editors write but not manage", async () => {
    const owner = await signUp("Rafi");
    const viewer = await join(owner, "Vera", "viewer");
    const editor = await join(owner, "Edan", "editor");
    const meeting = { title: "T", heldOn: "2026-12-02", transcript: TRANSCRIPT };
    const task = { title: "Task", owner: null, dueOn: null };
    expect((await viewer.get(`${owner.home}/tasks`)).status).toBe(200);
    expect((await viewer.post(`${owner.home}/meetings`, meeting)).status).toBe(403);
    expect((await viewer.post(`${owner.home}/tasks`, task)).status).toBe(403);
    expect((await editor.post(`${owner.home}/tasks`, task)).status).toBe(201);
    expect((await editor.post(`${owner.home}/invites`, { role: "editor" })).status).toBe(403);
    expect((await editor.patch(`${owner.home}/members/${editor.id}`, { role: "owner" })).status).toBe(403);
    expect((await editor.delete(`${owner.home}/members/${viewer.id}`)).status).toBe(403);
    expect((await editor.delete(owner.home)).status).toBe(403);
  });

  it("uses an invite once and removes access at once", async () => {
    const owner = await signUp("Rafi");
    const editor = await join(owner, "Edan", "editor");
    const late = await signUp("Late");
    expect((await late.post("/invites/accept", { token: editor.token })).status).toBe(404);
    expect((await owner.delete(`${owner.home}/members/${editor.id}`)).status).toBe(204);
    expect((await editor.get(`${owner.home}/tasks`)).status).toBe(404);
  });

  it("always keeps one owner", async () => {
    const owner = await signUp("Rafi");
    const editor = await join(owner, "Edan", "editor");
    const self = `${owner.home}/members/${owner.id}`;
    expect((await owner.patch(self, { role: "viewer" })).data.error.code).toBe("last_owner");
    expect((await owner.delete(self)).status).toBe(409);
    expect((await owner.post("/account/delete", { password: "correct horse battery" })).status).toBe(409);
    expect((await owner.patch(`${owner.home}/members/${editor.id}`, { role: "owner" })).status).toBe(204);
    // Both try to leave together. One of them must stay.
    const both = await Promise.all([owner.delete(self), editor.delete(`${owner.home}/members/${editor.id}`)]);
    expect(both.map((r) => r.status).sort()).toEqual([204, 409]);
  });
});

describe("tasks", () => {
  it("creates, edits, clears and deletes a task", async () => {
    const user = await signUp("Rafi");
    const { data } = await user.post(`${user.home}/tasks`, {
      title: " Call Mitu ",
      owner: "Rafi",
      dueOn: "2026-12-09",
    });
    const path = `${user.home}/tasks/${data.id}`;
    expect((await user.patch(path, { version: 1, status: "doing" })).data.version).toBe(2);
    expect((await user.patch(path, { version: 2, dueOn: null, owner: "" })).status).toBe(200);
    const [task] = (await user.get(`${user.home}/tasks`)).data.tasks as Task[];
    expect(task).toMatchObject({ title: "Call Mitu", status: "doing", owner: null, dueOn: null });
    expect((await user.delete(path)).status).toBe(204);
    expect((await user.delete(path)).status).toBe(404);
  });

  it("does not overwrite a change it has not seen", async () => {
    const user = await signUp("Rafi");
    const { data } = await user.post(`${user.home}/tasks`, { title: "Task", owner: null, dueOn: null });
    const path = `${user.home}/tasks/${data.id}`;
    await user.patch(path, { version: 1, title: "First edit" });
    const stale = await user.patch(path, { version: 1, title: "Second edit" });
    expect([stale.status, stale.data.error.code]).toEqual([409, "changed"]);
  });
});
