import { env, runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { cleanUp } from "../worker/index";
import { Client, PASSWORD, signUp } from "./client";

describe("accounts", () => {
  it("registers, signs out and signs back in", async () => {
    const user = await signUp("Rafi");
    expect((await user.get("/me")).data).toMatchObject({
      user: { name: "Rafi", isDemo: false },
      workspaces: [{ name: "Rafi's workspace", role: "owner" }],
    });
    const oldCookie = user.cookie;
    expect((await user.post("/auth/logout")).status).toBe(204);
    user.cookie = oldCookie;
    expect((await user.get("/me")).status).toBe(401);
    expect(
      (await user.post("/auth/login", { email: user.email.toUpperCase(), password: PASSWORD })).status,
    ).toBe(200);
    expect((await user.get("/me")).status).toBe(200);
  });

  it("sets a locked-down cookie and never stores the token or password as text", async () => {
    const user = await signUp("Mitu");
    const { headers } = await user.post("/auth/login", { email: user.email, password: PASSWORD });
    const cookie = headers.get("set-cookie") ?? "";
    for (const part of ["__Host-session=", "HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) {
      expect(cookie).toContain(part);
    }
    const token = user.cookie.split("=")[1];
    const { results } = await env.DB.prepare("SELECT * FROM sessions JOIN users ON users.id = user_id").all();
    expect(JSON.stringify(results)).not.toContain(token);
    expect(JSON.stringify(results)).not.toContain(PASSWORD);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const user = await signUp("Rafi");
    const wrong = await new Client().post("/auth/login", { email: user.email, password: "not the password" });
    const unknown = await new Client().post("/auth/login", {
      email: "nobody@example.com",
      password: "whatever",
    });
    expect([wrong.status, wrong.data.error.message]).toEqual([unknown.status, unknown.data.error.message]);
    expect(wrong.status).toBe(401);
  });

  it("locks after eight wrong passwords, for that address only, then unlocks", async () => {
    const user = await signUp("Rafi");
    const attacker = new Client({}, "198.51.100.7");
    const guesses = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        attacker.post("/auth/login", { email: user.email, password: `guess ${i}` }),
      ),
    );
    expect(guesses.filter((g) => g.status === 401)).toHaveLength(8);
    const right = { email: user.email, password: PASSWORD };
    expect((await attacker.post("/auth/login", right)).data.error.code).toBe("locked");
    expect((await new Client({}, "203.0.113.9").post("/auth/login", right)).status).toBe(200);
    const stub = env.GUARD.get(env.GUARD.idFromName(`login:${user.email}|198.51.100.7`));
    await runDurableObjectAlarm(stub);
    expect((await attacker.post("/auth/login", right)).status).toBe(200);
  });

  it("explains what is wrong with a form", async () => {
    const { status, data } = await new Client().post("/auth/register", {
      name: " ",
      email: "nope",
      password: "short",
    });
    expect(status).toBe(422);
    expect(Object.keys(data.error.fields)).toEqual(["name", "email", "password"]);
    expect(data.error.requestId).toBeTruthy();
  });

  it("refuses a second account with the same email", async () => {
    const user = await signUp("Rafi");
    const again = await new Client().post("/auth/register", {
      name: "Copy",
      email: user.email.toUpperCase(),
      password: PASSWORD,
    });
    expect([again.status, again.data.error.code]).toEqual([409, "email_taken"]);
  });

  it("signs out other devices when the password changes", async () => {
    const laptop = await signUp("Rafi");
    const phone = new Client();
    await phone.post("/auth/login", { email: laptop.email, password: PASSWORD });
    const change = (current: string) =>
      laptop.post("/account/password", { current, next: "a brand new password" });
    expect((await change("wrong one here")).status).toBe(403);
    expect((await change(PASSWORD)).status).toBe(204);
    expect((await phone.get("/me")).status).toBe(401);
    expect((await laptop.get("/me")).status).toBe(200);
  });

  it("deletes an account with everything only it could reach", async () => {
    const user = await signUp("Rafi");
    expect((await user.post("/account/delete", { password: PASSWORD })).status).toBe(204);
    const left = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM users WHERE id = ?1) + (SELECT COUNT(*) FROM workspaces WHERE id = ?2) AS n",
    )
      .bind(user.id, user.workspace)
      .first("n");
    expect(left).toBe(0);
  });
});

describe("requests", () => {
  it("rejects writes from another site, bad JSON and oversized bodies", async () => {
    const user = await signUp("Rafi");
    const foreign = await user.send("POST", "/auth/logout", {}, { origin: "https://evil.example" });
    expect([foreign.status, foreign.data.error.code]).toEqual([403, "bad_origin"]);
    expect((await user.send("POST", "/auth/login", "{oops")).data.error.code).toBe("bad_json");
    const big = JSON.stringify({ name: "x".repeat(300_000) });
    expect(
      (await user.send("POST", "/workspaces", big, { "content-length": String(big.length) })).status,
    ).toBe(413);
    expect((await user.get("/nope")).status).toBe(404);
  });

  it("answers 429 when a rate limit is reached", async () => {
    const full = { limit: async () => ({ success: false }) };
    expect((await new Client({ API_LIMIT: full }).get("/health")).status).toBe(429);
    expect((await new Client({ AUTH_LIMIT: full }).post("/auth/demo")).status).toBe(429);
  });

  it("hides internal errors but gives a request ID", async () => {
    const broken = {
      prepare: () => {
        throw new Error("secret table name");
      },
    };
    const { status, data } = await new Client({ DB: broken }).get("/health");
    expect(status).toBe(500);
    expect(JSON.stringify(data)).not.toContain("secret");
    expect(data.error.requestId).toBeTruthy();
  });
});

describe("demo", () => {
  it("gives every visitor a private copy and removes it after a day", async () => {
    const [a, b] = [new Client(), new Client()];
    const first = (await a.post("/auth/demo")).data;
    const second = (await b.post("/auth/demo")).data;
    const home = `/workspaces/${first.workspaces[0].id}`;
    expect((await a.get(`${home}/meetings`)).data.meetings).toHaveLength(3);
    expect((await a.get(`${home}/tasks`)).data.tasks).toHaveLength(10);
    expect((await b.get(`${home}/meetings`)).status).toBe(404);
    expect((await a.post(`${home}/invites`, { role: "editor" })).status).toBe(403);

    const keeper = await signUp("Rafi");
    await cleanUp(env.DB, Date.now() + 25 * 3_600_000);
    expect((await a.get("/me")).status).toBe(401);
    expect((await keeper.get("/me")).status).toBe(200);
    const left = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM users WHERE id IN (?1, ?2)) + (SELECT COUNT(*) FROM transcript_lines) AS n",
    )
      .bind(first.user.id, second.user.id)
      .first("n");
    expect(left).toBe(0);
  });
});
