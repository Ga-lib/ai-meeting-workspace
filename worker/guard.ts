import { DurableObject } from "cloudflare:workers";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const COST = { N: 16384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 };
const MAX_FAILURES = 8;
const LOCK_MS = 15 * 60_000;

function hash(password: string, salt: Uint8Array): Buffer {
  return scryptSync(password.normalize("NFKC"), salt, 32, COST);
}

// Used when the email is unknown, so both cases take the same time.
const DECOY = `scrypt$${Buffer.alloc(16).toString("base64")}$${Buffer.alloc(32).toString("base64")}`;

/**
 * Hashes passwords and counts failed logins. It is a Durable Object because a safe hash needs
 * more CPU time than a free-plan Worker request gets, and because the count must be exact.
 */
export class LoginGuard extends DurableObject<Env> {
  createHash(password: string): string {
    const salt = randomBytes(16);
    return `scrypt$${salt.toString("base64")}$${hash(password, salt).toString("base64")}`;
  }

  async check(password: string, stored: string | null): Promise<"ok" | "wrong" | "locked"> {
    const failures = (await this.ctx.storage.get<number>("failures")) ?? 0;
    if (failures >= MAX_FAILURES) return "locked";
    // Counted before the slow hash, so parallel guesses cannot slip past the limit.
    await this.ctx.storage.put("failures", failures + 1);
    await this.ctx.storage.setAlarm(Date.now() + LOCK_MS);
    const [, salt = "", expected = ""] = (stored ?? DECOY).split("$");
    const matches = timingSafeEqual(
      hash(password, Buffer.from(salt, "base64")),
      Buffer.from(expected, "base64"),
    );
    if (!matches || !stored) return "wrong";
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return "ok";
  }

  override async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
