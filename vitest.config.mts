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
    env: { MONGODB_URI: "mongodb://127.0.0.1:27018/meditrack_test?replicaSet=rs0" },
  },
});
