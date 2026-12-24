import { env } from "cloudflare:test";
import type { Me } from "../shared/types";
import { app } from "../worker/index";

export const ORIGIN = "https://afterword.test";
export const PASSWORD = "correct horse battery";

/** Stands in for Workers AI. Each call returns the next reply; an Error is thrown. */
export function fakeAi(...replies: (object | string | Error)[]) {
  const calls: { messages: { content: string }[] }[] = [];
  return {
    calls,
    run: async (_model: string, input: { messages: { content: string }[] }) => {
      calls.push(input);
      const reply = replies.length > 1 ? replies.shift() : replies[0];
      if (reply instanceof Error) throw reply;
      return {
        choices: [{ message: { content: typeof reply === "string" ? reply : JSON.stringify(reply) } }],
      };
    },
  };
}

export class Client {
  cookie = "";
  constructor(
    readonly bindings: Record<string, unknown> = {},
    readonly ip = "192.0.2.1",
  ) {}

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await app.request(
      `${ORIGIN}/api${path}`,
      {
        method,
        headers: { origin: ORIGIN, cookie: this.cookie, "cf-connecting-ip": this.ip, ...headers },
        ...(body === undefined
          ? {}
          : { body: typeof body === "string" || body instanceof ArrayBuffer ? body : JSON.stringify(body) }),
      },
      { ...env, ...this.bindings },
    );
    const set = response.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0] ?? "";
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      data: (text ? JSON.parse(text) : null) as any,
    };
  }
  get = (path: string) => this.send("GET", path);
  post = (path: string, body: unknown = {}) => this.send("POST", path, body);
  patch = (path: string, body: unknown) => this.send("PATCH", path, body);
  delete = (path: string) => this.send("DELETE", path);
}

let people = 0;
export async function signUp(name: string, bindings: Record<string, unknown> = {}) {
  const client = new Client(bindings);
  const email = `person${++people}-${crypto.randomUUID()}@example.com`;
  const { data } = await client.post("/auth/register", { name, email, password: PASSWORD });
  const me = data as Me;
  const workspace = me.workspaces[0]?.id ?? "";
  return Object.assign(client, { email, id: me.user.id, workspace, home: `/workspaces/${workspace}` });
}

export const TRANSCRIPT = `Rafi: Let's settle the invoice export today.
Mitu: We agreed to drop the PDF export and ship CSV only.
Rafi: I will send the pilot invoice to the client by Friday.
Mitu: Who is going to train the support team?`;

export const EXTRACTION = {
  summary: "CSV export ships first. The pilot invoice goes out on Friday.",
  decisions: [{ text: "Drop the PDF export and ship CSV only", line: 2 }],
  tasks: [{ text: "Send the pilot invoice to the client", line: 3, owner: "Rafi", due: "by Friday" }],
  questions: [{ text: "Who will train the support team?", line: 4 }],
};
