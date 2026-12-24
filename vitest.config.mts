import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve("src") } },
  test: {
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // integration tests share one database
    fileParallelism: false,
    // the local server from `npm run db`; this replaces any DATABASE_URL in the shell
    env: { DATABASE_URL: "postgres://meditrack:meditrack@127.0.0.1:54329/meditrack_test" },
  },
});
