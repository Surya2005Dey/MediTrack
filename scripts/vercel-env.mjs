/*
 * Puts the live site's secret settings on Vercel (Production only). You run it yourself:
 *
 *   node scripts/vercel-env.mjs
 *
 * DATABASE_URL is read from .env.local. AUTH_SECRET and CRON_SECRET are made new here and are
 * never printed or saved on this computer. Running it again replaces all three, which signs
 * everyone out of the live site.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

try {
  process.loadEnvFile(".env.local");
} catch {
  console.error("No .env.local here. Run this from the project folder.");
  process.exit(1);
}

const database = process.env.DATABASE_URL ?? "";
if (!database || /@(localhost|127\.0\.0\.1)[:/]/.test(database)) {
  console.error("DATABASE_URL in .env.local must be the live (pooled Neon) address.");
  process.exit(1);
}

const settings = {
  DATABASE_URL: database,
  AUTH_SECRET: randomBytes(32).toString("hex"),
  CRON_SECRET: randomBytes(32).toString("hex"),
};

for (const [name, value] of Object.entries(settings)) {
  // the value goes in on standard input, so it does not appear in any command line
  const { status } = spawnSync(`vercel env add ${name} production --sensitive --force`, {
    shell: true,
    input: value,
    stdio: ["pipe", "inherit", "inherit"],
  });
  if (status !== 0) {
    console.error(`Could not set ${name}. Sign in with "vercel login" and try again.`);
    process.exit(1);
  }
}
console.log("\nDone: the three secret settings are on Vercel.");
