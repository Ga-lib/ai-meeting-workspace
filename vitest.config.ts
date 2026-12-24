import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => ({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      remoteBindings: false,
      miniflare: {
        bindings: { TEST_MIGRATIONS: await readD1Migrations("./migrations") },
        // Generous limits, so tests do not trip over each other. One test checks the limiter itself.
        ratelimits: {
          API_LIMIT: { namespace_id: "1", simple: { limit: 100_000, period: 60 } },
          AUTH_LIMIT: { namespace_id: "2", simple: { limit: 100_000, period: 60 } },
        },
      },
    }),
  ],
  test: { include: ["tests/*.test.ts"], setupFiles: ["./tests/setup.ts"] },
}));
