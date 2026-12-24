import type { User } from "../shared/types";
import { AppError } from "./http";

export const COSTS = { extract: 3, ask: 1, minuteOfAudio: 1 } as const;
const USER_UNITS = 45;
const DEMO_UNITS = 9;

/**
 * Takes units from today's allowance, runs the work, and gives them back if it fails.
 * There are two allowances: one per person, and one for the whole site so nobody can drain it.
 */
export async function metered<T>(env: Env, user: User, units: number, work: () => Promise<T>): Promise<T> {
  const day = new Date().toISOString().slice(0, 10);
  const take = async (subject: string, limit: number) => {
    const row = await env.DB.prepare(
      `INSERT INTO ai_usage (day, subject, units) SELECT ?1, ?2, ?3 WHERE ?3 <= ?4
       ON CONFLICT DO UPDATE SET units = units + ?3 WHERE units + ?3 <= ?4 RETURNING units`,
    )
      .bind(day, subject, units, limit)
      .first();
    return row !== null;
  };
  const giveBack = (subject: string) =>
    env.DB.prepare("UPDATE ai_usage SET units = units - ? WHERE day = ? AND subject = ?")
      .bind(units, day, subject)
      .run();

  if (!(await take(user.id, user.isDemo ? DEMO_UNITS : USER_UNITS))) {
    throw new AppError(
      429,
      "ai_limit",
      user.isDemo
        ? "The demo's AI allowance is used up. Create a free account for more."
        : "You have used today's AI allowance. It resets at 00:00 UTC.",
    );
  }
  if (!(await take("site", Number(env.AI_DAILY_UNITS)))) {
    await giveBack(user.id);
    throw new AppError(503, "ai_quota", "Today's free AI allowance is used up. It resets at 00:00 UTC.");
  }
  try {
    return await work();
  } catch (error) {
    await Promise.all([giveBack(user.id), giveBack("site")]);
    throw error;
  }
}
